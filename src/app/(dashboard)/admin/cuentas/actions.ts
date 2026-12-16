"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/queries";
import { requireAdmin, type Permiso } from "@/lib/permissions";
import { registrarEvento } from "@/lib/historial";
import { ESTADOS_ABIERTOS, pendienteDe } from "@/lib/cuotas";
import { calcularIntereses } from "@/lib/contabilidad/cobranza";
import { notificar, perfilesDeUnidad } from "@/lib/notificaciones";
import { enviarEmail } from "@/lib/email/send";
import { emailsDeUnidad, marcaDeOrg } from "@/lib/email/recipients";
import { formatoMonedaCorreo, pagoAprobado } from "@/lib/email/templates";
import { todayInTimeZone, zonedToISO } from "@/lib/utils";
import { usd } from "@/lib/format";
import { adjuntarPagadoPor, normalizarPagadoPor } from "@/lib/pagado-por";

type Resultado = { error: string } | { success: true; mensaje?: string; comprobante?: string };

const r2 = (n: number) => Math.round(n * 100) / 100;

async function admin(permiso: Permiso = "administrar") {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile, permiso);
  if (guard) return { guard };
  const db = createAdminClient();
  const { data: org } = await db
    .from("organizations")
    .select("id, timezone, late_fee_pct")
    .eq("id", profile!.organization_id!)
    .single();
  return { profile: profile!, db, orgId: profile!.organization_id!, tz: (org?.timezone as string) || "America/Caracas", org };
}

async function unidadDelCondominio(db: ReturnType<typeof createAdminClient>, unitId: string, orgId: string) {
  const { data } = await db.from("units").select("id").eq("id", unitId).eq("organization_id", orgId).maybeSingle();
  return !!data;
}

/** Tasa BCV vigente en una fecha (la última publicada hasta ese día). */
async function tasaEn(db: ReturnType<typeof createAdminClient>, orgId: string, fecha: string): Promise<number | null> {
  const { data } = await db
    .from("exchange_rates")
    .select("rate")
    .eq("organization_id", orgId)
    .lte("effective_date", fecha)
    .order("effective_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? Number(data.rate) : null;
}

function refrescar(unitId?: string) {
  revalidatePath("/admin/cuentas");
  if (unitId) {
    revalidatePath(`/admin/cuentas/${unitId}`);
    revalidatePath(`/admin/units/${unitId}`);
  }
  revalidatePath("/admin");
  revalidatePath("/pagos");
  revalidatePath("/dashboard");
}

// ─── Pago recibido por la administración ─────────────────────────────────────

/**
 * Un pago que la administración recibió directamente (efectivo en la oficina,
 * una transferencia que el vecino no reportó). Se aplica a los recibos más
 * antiguos primero; lo que sobre queda como saldo a favor. Entra aprobado.
 */
export async function registrarPagoRecibido(fd: FormData): Promise<Resultado> {
  const a = await admin("aprobar_pagos");
  if ("guard" in a) return a.guard!;
  const { db, orgId, profile, tz } = a;

  const unitId = String(fd.get("unit_id") ?? "");
  const enBolivares = String(fd.get("moneda") ?? "USD") === "VES";
  const escrito = r2(Number(String(fd.get("monto") ?? "").replace(/\s/g, "").replace(",", ".")));
  const metodo = String(fd.get("metodo") ?? "transfer");
  const referencia = String(fd.get("referencia") ?? "").trim().slice(0, 60) || null;
  const fecha = String(fd.get("fecha") ?? "") || todayInTimeZone(tz);
  const nota = String(fd.get("nota") ?? "").trim().slice(0, 200) || null;
  const pagadoPor = normalizarPagadoPor(String(fd.get("pagado_por") ?? ""));

  if (!(await unidadDelCondominio(db, unitId, orgId))) return { error: "Esa unidad no es de este condominio." };
  if (!(escrito > 0)) return { error: "Escribe un monto mayor que cero." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > todayInTimeZone(tz)) return { error: "La fecha no puede ser futura." };
  if (metodo !== "cash" && !referencia) return { error: "Escribe la referencia bancaria: es lo que permite conciliar con el banco." };

  // Un pago en bolívares se convierte a la tasa BCV del día del pago, no a la de hoy:
  // así los bolívares guardados son los mismos que entraron al banco.
  const tasa = await tasaEn(db, orgId, fecha);
  if (enBolivares && !tasa) return { error: "No hay tasa BCV cargada para esa fecha: registra el pago en dólares o carga la tasa primero." };
  const montoBs = enBolivares ? escrito : null;
  const monto = enBolivares ? r2(escrito / (tasa as number)) : escrito;
  if (!(monto > 0)) return { error: "Ese monto en bolívares no llega a un centavo de dólar." };
  if (!enBolivares && monto >= 3000 && fd.get("confirmar_monto_alto") !== "1") {
    return {
      error: `Estás registrando ${usd(monto)} en dólares. Si ese monto es en bolívares, cambia «Recibido en» a Bolívares; si realmente son dólares, marca la casilla de confirmación.`,
    };
  }

  const { data: cuotas } = await db
    .from("invoices")
    .select("id, amount, paid_amount, currency, due_date, receipt_number, transactions(status)")
    .eq("unit_id", unitId)
    .in("status", [...ESTADOS_ABIERTOS])
    .order("due_date")
    .order("receipt_number", { nullsFirst: true });

  // 1) Evitar que un pago manual salte comprobantes que el vecino ya reportó por aprobar.
  const hayPendientesRevision = (cuotas ?? []).some((c) =>
    ((c.transactions ?? []) as { status: string }[]).some((t) => t.status === "pending"),
  );
  if (hayPendientesRevision && fd.get("confirmar_con_pendientes") !== "1") {
    return {
      error:
        "Esta unidad ya tiene un comprobante reportado por aprobar. Apruébalo o recházalo primero en Cobranza, o marca la confirmación si es un pago distinto.",
    };
  }

  // 2) Protección anti-duplicado: misma referencia y monto aproximado ya registrados en esta unidad.
  if (referencia) {
    const [{ data: dupTx }, { data: dupCred }] = await Promise.all([
      db
        .from("transactions")
        .select("id, amount, reference, invoices!inner(unit_id)")
        .eq("invoices.unit_id", unitId)
        .eq("status", "approved")
        .ilike("reference", referencia)
        .limit(10),
      db
        .from("unit_credits")
        .select("id, amount, reference")
        .eq("unit_id", unitId)
        .eq("kind", "deposit")
        .ilike("reference", referencia)
        .limit(10),
    ]);
    const sumaDupTx = (dupTx ?? []).reduce((s, x) => s + Number(x.amount), 0);
    const yaExisteEnTx = (dupTx ?? []).length > 0 && Math.abs(sumaDupTx - monto) <= 0.1;
    const yaExisteEnCred = (dupCred ?? []).some((x) => Math.abs(Number(x.amount) - monto) <= 0.1);
    if (yaExisteEnTx || yaExisteEnCred) {
      return {
        error: `Ya existe un pago registrado en esta unidad con la referencia «${referencia}» por ${usd(monto)}. Revisa los movimientos o saldos a favor antes de cargarlo de nuevo.`,
      };
    }
  }

  const cuando = zonedToISO(fecha, "12:00", tz);
  // Todas las filas de un mismo pago comparten grupo: el comprobante las junta.
  const grupo = crypto.randomUUID();
  let resta = monto;
  const filas: Record<string, unknown>[] = [];
  for (const c of cuotas ?? []) {
    if (resta <= 0) break;
    // Una cuota con comprobante en revisión se salta: lo resuelve esa revisión.
    if (((c.transactions ?? []) as { status: string }[]).some((t) => t.status === "pending")) continue;
    const falta = pendienteDe(c);
    if (falta <= 0) continue;
    const aplica = r2(Math.min(resta, falta));
    filas.push({
      invoice_id: c.id,
      amount: aplica,
      currency: c.currency,
      payment_method: metodo,
      reference: referencia,
      paid_by: null,
      paid_at: cuando,
      status: "approved",
      reviewed_by: profile.id,
      reviewed_at: new Date().toISOString(),
      notes: adjuntarPagadoPor(
        nota ? `Registrado por la administración. ${nota}` : "Registrado por la administración",
        pagadoPor,
      ),
      currency_paid: c.currency,
      payment_group_id: grupo,
      exchange_rate: tasa,
      amount_bs: montoBs != null ? r2((montoBs * aplica) / monto) : tasa ? r2(aplica * tasa) : null,
    });
    resta = r2(resta - aplica);
  }
  // En bolívares, la suma de las filas tiene que dar exactamente lo que entró al banco.
  if (montoBs != null && filas.length && resta <= 0) {
    const otras = filas.slice(0, -1).reduce((t, x) => t + Number(x.amount_bs), 0);
    filas[filas.length - 1].amount_bs = r2(montoBs - otras);
  }

  let comprobante: string | undefined;
  if (filas.length) {
    const { data: creadas, error } = await db.from("transactions").insert(filas).select("id");
    if (error) return { error: error.message };
    comprobante = creadas?.[0]?.id as string | undefined;
  }
  if (resta > 0) {
    // Lo que no encontró recibo queda como saldo a favor, con los datos del pago
    // para poder darle su comprobante (un pago adelantado no tiene recibo todavía).
    const bsAplicados = filas.reduce((t, x) => t + Number(x.amount_bs ?? 0), 0);
    const { data: saldo, error } = await db
      .from("unit_credits")
      .insert({
        organization_id: orgId,
        unit_id: unitId,
        amount: resta,
        kind: "deposit",
        note: adjuntarPagadoPor(
          `Pago recibido${referencia ? ` (ref. ${referencia})` : ""}: ${filas.length ? "excedente sobre los recibos pendientes" : "pago adelantado, sin recibos pendientes"}`,
          pagadoPor,
        ),
        created_by: profile.id,
        payment_method: metodo,
        reference: referencia,
        paid_at: cuando,
        exchange_rate: tasa,
        amount_bs: montoBs != null ? r2(montoBs - bsAplicados) : tasa ? r2(resta * tasa) : null,
        payment_group_id: grupo,
      })
      .select("id")
      .single();
    if (error) return { error: error.message };
    comprobante ??= `saldo/${saldo.id as string}`;
  }

  await notificar(orgId, await perfilesDeUnidad(unitId), {
    tipo: "pago_revisado",
    titulo: `La administración registró tu pago de ${usd(monto)}`,
    cuerpo:
      resta > 0
        ? `Se aplicó a tus recibos pendientes y ${usd(resta)} quedó como saldo a favor.`
        : "Se aplicó a tus recibos pendientes, empezando por el más antiguo.",
    enlace: comprobante ? `/pagos/comprobante/${comprobante}` : "/pagos",
    correo: false,
  });

  // Correo de confirmación con enlace directo al comprobante de pago.
  try {
    const [marca, para, { data: uInfo }] = await Promise.all([
      marcaDeOrg(orgId),
      emailsDeUnidad(unitId),
      db.from("units").select("unit_number, block").eq("id", unitId).maybeSingle(),
    ]);
    if (para.length > 0) {
      const etiquetaUnidad = uInfo
        ? `${uInfo.block ? `${uInfo.block as string} · ` : ""}${uInfo.unit_number as string}`
        : "tu unidad";
      const concepto =
        filas.length === 0
          ? "pago adelantado (saldo a favor)"
          : filas.length === 1
            ? "tu cuota de condominio"
            : `${filas.length} recibos de condominio`;
      const plantilla = pagoAprobado({
        condominio: marca.nombre,
        logoUrl: marca.logoUrl,
        concepto,
        monto: formatoMonedaCorreo(monto, "USD"),
        unidad: etiquetaUnidad,
        enlace: comprobante ? `/pagos/comprobante/${comprobante}` : "/pagos",
      });
      await enviarEmail({
        para,
        asunto: plantilla.asunto,
        html: plantilla.html,
        evento: "pago_registrado_admin",
      });
    }
  } catch (e) {
    console.error("[email] registrarPagoRecibido falló:", e instanceof Error ? e.message : e);
  }

  await registrarEvento({
    orgId,
    actorId: profile.id,
    evento: "payment_registered",
    datos: {
      unit_id: unitId,
      monto,
      ...(montoBs != null ? { bolivares: montoBs, tasa } : {}),
      metodo,
      referencia,
      recibos: filas.length,
      saldo_a_favor: resta,
      ...(pagadoPor ? { pagado_por: pagadoPor } : {}),
    },
  });

  refrescar(unitId);
  return {
    success: true,
    comprobante,
    mensaje:
      filas.length === 0
        ? `No había recibos pendientes: ${usd(monto)} quedó como saldo a favor.`
        : `Aplicado a ${filas.length} recibo${filas.length !== 1 ? "s" : ""}${resta > 0 ? `; ${usd(resta)} quedó como saldo a favor` : ""}.`,
  };
}

/** La tasa BCV de una fecha, para mostrar la equivalencia antes de registrar. */
export async function tasaDelDia(fecha: string): Promise<{ tasa: number | null }> {
  const a = await admin("aprobar_pagos");
  if ("guard" in a || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { tasa: null };
  return { tasa: await tasaEn(a.db, a.orgId, fecha) };
}

// ─── Anular un abono ─────────────────────────────────────────────────────────

/**
 * Un pago que se registró donde no era (otro apartamento, monto equivocado).
 * No se borra: queda anulado con su motivo, el recibo recupera su saldo y el
 * registro sigue en el historial. Solo dinero real: lo aplicado con saldo a
 * favor se devuelve al anular el recibo.
 */
export async function anularAbono(txId: string, motivo: string): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const { db, orgId, profile } = a;
  const m = motivo.replace(/\s+/g, " ").trim().slice(0, 200);
  if (m.length < 10) return { error: "Escribe el motivo (mínimo 10 caracteres). Queda en el historial de la unidad." };

  const { data: tx } = await db
    .from("transactions")
    .select("id, amount, status, payment_method, reference, invoices!inner(unit_id, organization_id)")
    .eq("id", txId)
    .eq("invoices.organization_id", orgId)
    .maybeSingle();
  if (!tx) return { error: "Ese abono no existe." };
  if (tx.status !== "approved") return { error: "Ese abono ya no está aplicado." };
  if (tx.payment_method === "credit") return { error: "Eso es saldo a favor aplicado, no un pago: se devuelve al anular el recibo." };
  const unitId = ((Array.isArray(tx.invoices) ? tx.invoices[0] : tx.invoices) as { unit_id: string }).unit_id;

  const { data: hecho, error } = await db
    .from("transactions")
    .update({
      status: "rejected",
      rejection_reason: `Abono anulado por la administración: ${m}`,
      reviewed_at: new Date().toISOString(),
      reviewed_by: profile.id,
    })
    .eq("id", txId)
    .eq("status", "approved")
    .select("id")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!hecho) return { error: "Ese abono ya no está aplicado." };

  await notificar(orgId, await perfilesDeUnidad(unitId), {
    tipo: "pago_revisado",
    titulo: `La administración anuló un abono de ${usd(Number(tx.amount))}`,
    cuerpo: `Motivo: ${m}. El recibo vuelve a mostrar ese saldo como pendiente.`,
    enlace: "/pagos",
    correo: false,
  });
  await registrarEvento({
    orgId,
    actorId: profile.id,
    evento: "payment_voided",
    datos: { unit_id: unitId, transaccion: txId, monto: Number(tx.amount), referencia: tx.reference, motivo: m },
  });
  refrescar(unitId);
  return { success: true, mensaje: "Abono anulado. El recibo recuperó su saldo pendiente." };
}

// ─── Volver a emitir un recibo anulado ───────────────────────────────────────

/**
 * Un recibo anulado no se reactiva: su nota de crédito ya está emitida. Si se
 * anuló por error, se emite otro igual (mismo concepto, monto y vencimiento),
 * y los dos documentos quedan en el estado de cuenta.
 */
export async function reemitirRecibo(invoiceId: string): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const { db, orgId, profile } = a;

  const { data: r } = await db
    .from("invoices")
    .select("id, unit_id, amount, currency, description, due_date, kind, exchange_rate, amount_bs, reserve_amount, contingency_amount, status")
    .eq("id", invoiceId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!r) return { error: "Ese recibo no existe." };
  if (r.status !== "cancelled") return { error: "Ese recibo no está anulado." };

  const { data: nuevo, error } = await db
    .from("invoices")
    .insert({
      organization_id: orgId,
      unit_id: r.unit_id,
      amount: r.amount,
      currency: r.currency,
      description: r.description,
      due_date: r.due_date,
      kind: r.kind,
      exchange_rate: r.exchange_rate,
      amount_bs: r.amount_bs,
      reserve_amount: r.reserve_amount,
      contingency_amount: r.contingency_amount,
      status: "pending",
      created_by: profile.id,
    })
    .select("id")
    .single();
  if (error) {
    return { error: error.code === "23505" ? "Ya hay un recibo activo con ese mismo concepto y vencimiento: no hace falta emitirlo otra vez." : error.message };
  }
  await registrarEvento({
    orgId,
    actorId: profile.id,
    evento: "invoice_reissued",
    datos: { unit_id: r.unit_id, recibo: nuevo.id, concepto: r.description, monto: Number(r.amount), vence: r.due_date },
  });
  refrescar(r.unit_id as string);
  return { success: true, mensaje: "Recibo emitido de nuevo." };
}

// ─── Anular un recibo ────────────────────────────────────────────────────────

export async function anularRecibo(invoiceId: string, motivo: string): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const { db, orgId, profile } = a;
  const m = motivo.replace(/\s+/g, " ").trim().slice(0, 200);
  if (m.length < 10) return { error: "Escribe el motivo (mínimo 10 caracteres). Queda en la nota de crédito." };

  const { data: cuota } = await db
    .from("invoices")
    .select("id, unit_id, organization_id")
    .eq("id", invoiceId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!cuota) return { error: "Ese recibo no existe." };

  const { data, error } = await db.rpc("anular_recibos", { p_invoices: [invoiceId], p_actor: profile.id, p_motivo: m });
  if (error) return { error: error.message };
  const r = (data ?? {}) as { anuladas?: number; saltadas?: number };
  if (!r.anuladas) {
    return {
      error: r.saltadas
        ? "Este recibo tiene pagos en dinero aplicados: no se puede anular. Si el cobro estuvo mal, emite un ajuste en un recibo nuevo."
        : "Ese recibo ya estaba anulado.",
    };
  }
  await registrarEvento({ orgId, actorId: profile.id, evento: "invoice_voided", datos: { recibo: invoiceId, unit_id: cuota.unit_id, motivo: m } });
  refrescar(cuota.unit_id as string);
  return { success: true, mensaje: "Recibo anulado. Se emitió la nota de crédito." };
}

// ─── Convenios de pago ───────────────────────────────────────────────────────

export async function crearConvenio(fd: FormData): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const { db, orgId, profile, tz } = a;

  const unitId = String(fd.get("unit_id") ?? "");
  const total = r2(Number(String(fd.get("total") ?? "").replace(",", ".")));
  const cuotas = Math.round(Number(fd.get("cuotas")));
  const primera = String(fd.get("primera") ?? "");
  const notas = String(fd.get("notas") ?? "").trim().slice(0, 500) || null;

  if (!(await unidadDelCondominio(db, unitId, orgId))) return { error: "Esa unidad no es de este condominio." };
  if (!(total > 0)) return { error: "El total del convenio tiene que ser mayor que cero." };
  if (!(cuotas >= 2 && cuotas <= 36)) return { error: "El convenio va de 2 a 36 cuotas mensuales." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(primera) || primera < todayInTimeZone(tz)) {
    return { error: "La primera cuota tiene que ser hoy o una fecha futura." };
  }

  const { error } = await db.from("payment_plans").insert({
    organization_id: orgId,
    unit_id: unitId,
    total,
    installments: cuotas,
    first_due: primera,
    notes: notas,
    created_by: profile.id,
  });
  if (error) {
    return { error: error.code === "23505" ? "Esta unidad ya tiene un convenio activo." : error.message };
  }
  await notificar(orgId, await perfilesDeUnidad(unitId), {
    tipo: "recordatorio_pago",
    titulo: `Convenio de pago registrado: ${cuotas} cuotas de ${usd(r2(total / cuotas))}`,
    cuerpo: "Mientras cumplas el calendario, tu cuenta figura al día y puedes reservar las áreas comunes.",
    enlace: "/pagos",
    correo: false,
  });
  refrescar(unitId);
  return { success: true, mensaje: "Convenio registrado." };
}

export async function cerrarConvenio(planId: string, estado: "completed" | "cancelled", motivo: string): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const { db, orgId } = a;
  const m = motivo.trim().slice(0, 200);
  if (estado === "cancelled" && m.length < 5) return { error: "Escribe por qué se deja sin efecto el convenio." };
  const { data, error } = await db
    .from("payment_plans")
    .update({ status: estado, closed_at: new Date().toISOString(), closed_reason: m || null })
    .eq("id", planId)
    .eq("organization_id", orgId)
    .eq("status", "active")
    .select("unit_id")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "Ese convenio ya no está activo." };
  await registrarEvento({ orgId, actorId: a.profile.id, evento: "payment_plan_closed", datos: { convenio: planId, unit_id: data.unit_id, estado, motivo: m || null } });
  refrescar(data.unit_id as string);
  return { success: true };
}

// ─── Intereses de mora ───────────────────────────────────────────────────────

export async function guardarTasaMora(pct: number | null, acta: string): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  if (pct !== null && !(pct >= 0 && pct <= 99)) return { error: "La tasa va de 0 a 99 % anual." };
  const actaLimpia = acta.trim().slice(0, 200);
  if (pct !== null && pct > 3 && actaLimpia.length < 5) {
    return { error: "Una tasa mayor al 3 % anual necesita el acta o el artículo del documento de condominio que la aprueba." };
  }
  const { error } = await a.db
    .from("organizations")
    .update({ late_fee_pct: pct, late_fee_acta: actaLimpia || null })
    .eq("id", a.orgId);
  if (error) return { error: error.message };
  await registrarEvento({ orgId: a.orgId, actorId: a.profile.id, evento: "late_fee_rate_updated", datos: { tasa_anual: pct, acta: actaLimpia || null } });
  revalidatePath("/admin/cuentas/intereses");
  return { success: true };
}

export async function emitirIntereses(params: {
  desde: string;
  hasta: string;
  vence: string;
  excluirConvenioAlDia: boolean;
}): Promise<Resultado> {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const { db, orgId, tz, org } = a;
  const tasaAnual = Number(org?.late_fee_pct ?? 0);
  if (!(tasaAnual > 0)) return { error: "Primero configura la tasa de interés de mora." };
  if (!(params.desde <= params.hasta) || params.hasta > todayInTimeZone(tz)) {
    return { error: "El período tiene que terminar hoy o antes, y empezar antes de terminar." };
  }
  if (!(params.vence >= todayInTimeZone(tz))) return { error: "El vencimiento de los recibos de interés no puede ser pasado." };

  const filas = (await calcularIntereses(db, orgId, { ...params, tasaAnual, hoy: todayInTimeZone(tz) })).filter(
    (f) => !f.excluida,
  );
  if (filas.length === 0) return { error: "No hay intereses que cobrar en ese período." };

  const [y, mo] = params.hasta.split("-");
  const concepto = `Intereses de mora ${mo}/${y}`;
  const tasa = await tasaEn(db, orgId, todayInTimeZone(tz));
  const { error } = await db.from("invoices").insert(
    filas.map((f) => ({
      organization_id: orgId,
      unit_id: f.unitId,
      amount: f.interes,
      currency: "USD",
      description: concepto,
      due_date: params.vence,
      status: "pending",
      kind: "interest",
      exchange_rate: tasa,
      amount_bs: tasa ? r2(f.interes * tasa) : null,
    })),
  );
  if (error) {
    return {
      error: error.code === "23505" ? `Ya se emitieron «${concepto}» con ese vencimiento.` : error.message,
    };
  }
  await db.from("auth_events").insert({
    organization_id: orgId,
    actor_id: a.profile.id,
    event: "late_fees_issued",
    payload: { ...params, tasa_anual: tasaAnual, unidades: filas.length, total: r2(filas.reduce((s, f) => s + f.interes, 0)) },
  });
  refrescar();
  return { success: true, mensaje: `Se emitieron ${filas.length} recibos de intereses.` };
}

/** Para la vista previa del cálculo (no escribe nada). */
export async function previsualizarIntereses(params: {
  desde: string;
  hasta: string;
  excluirConvenioAlDia: boolean;
}) {
  const a = await admin();
  if ("guard" in a) return a.guard!;
  const tasaAnual = Number(a.org?.late_fee_pct ?? 0);
  if (!(tasaAnual > 0)) return { error: "Primero configura la tasa de interés de mora." };
  const filas = await calcularIntereses(a.db, a.orgId, { ...params, tasaAnual, hoy: todayInTimeZone(a.tz) });
  return { filas, tasaAnual };
}
