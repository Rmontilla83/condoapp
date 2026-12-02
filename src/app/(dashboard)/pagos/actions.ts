"use server";

import { ESTADOS_ABIERTOS, estaAbierta, pendienteDe } from "@/lib/cuotas";
import { anterioresSinElegir } from "@/lib/cobranza/orden-de-pago";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getCurrentProfile,
  getCurrentRate,
  getUnitIdsWithPayAccess,
} from "@/lib/queries";
import { funcionDe, puede } from "@/lib/permissions";
import { registrarEvento } from "@/lib/historial";
import { revalidatePath } from "next/cache";
import {
  MIN_REASON_LENGTH,
  normalizeRejectionReason,
} from "@/lib/rejection-reasons";
import { enviarEmail } from "@/lib/email/send";
import { notificar } from "@/lib/notificaciones";
import { formatoMonedaCorreo, pagoAprobado, pagoRechazado } from "@/lib/email/templates";
import { emailsDeUnidad, emailDePerfil, marcaDeOrg } from "@/lib/email/recipients";
import { DEFAULT_TIME_ZONE, todayInTimeZone, zonedToISO } from "@/lib/utils";

/** Tasa BCV vigente en una fecha (la última publicada hasta ese día). */
async function tasaEnFecha(orgId: string, fecha: string): Promise<number | null> {
  const { data } = await createAdminClient()
    .from("exchange_rates")
    .select("rate")
    .eq("organization_id", orgId)
    .lte("effective_date", fecha)
    .order("effective_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? Number(data.rate) : null;
}

/** Permite al propietario ver la tasa BCV de un día anterior al reportar un pago viejo. */
export async function tasaParaFecha(fecha: string): Promise<{ tasa: number | null }> {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return { tasa: null };
  }
  return { tasa: await tasaEnFecha(profile.organization_id, fecha) };
}

/**
 * Sube 1 comprobante que cubre N invoices (n>=1). Crea N transactions
 * vinculadas con el mismo payment_group_id. Bloquea currency mismatch.
 *
 * formData: invoice_ids (JSON string array), method, reference?, receipt (File)
 */
export async function submitPaymentForMultipleInvoices(formData: FormData) {
  const profile = await getCurrentProfile();
  if (!profile) return { error: "No autenticado" };

  const idsRaw = formData.get("invoice_ids");
  if (typeof idsRaw !== "string") return { error: "Falta selección de cuotas" };

  let invoiceIds: string[];
  try {
    const parsed = JSON.parse(idsRaw);
    if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== "string")) {
      return { error: "Selección inválida" };
    }
    invoiceIds = parsed as string[];
  } catch {
    return { error: "Selección inválida (JSON)" };
  }
  if (invoiceIds.length === 0) return { error: "Selecciona al menos una cuota" };

  const reference = (formData.get("reference") as string)?.trim();
  const method = (formData.get("method") as string) || "transfer";
  const photo = formData.get("receipt") as File;
  const paidDateRaw = (formData.get("paid_date") as string)?.trim() || "";

  // La misma regla que aplica el diálogo, pero acá, que es donde vale: el
  // cliente puede tener el bundle viejo, o alguien puede llamar la acción
  // directamente. Sin comprobante ni referencia el admin no tiene con qué
  // confirmar el pago, y la cuota igual desaparecía del saldo accionable.
  if (!reference && (!photo || photo.size === 0)) {
    return {
      error:
        "Necesitamos la captura o el número de referencia para que el administrador pueda confirmar tu pago.",
    };
  }

  const supabase = await createClient();

  // Permiso de PAGAR. El propietario puede habérselo quitado a su inquilino en
  // /mi-unidad; hasta ahora ese interruptor no lo miraba nadie.
  const unidadesPermitidas = await getUnitIdsWithPayAccess(profile.id);
  if (unidadesPermitidas.length === 0) {
    return {
      error:
        "El propietario de tu unidad no habilitó el registro de pagos desde tu cuenta. Háblalo con él.",
    };
  }

  // Validar todas las invoices existen y están pending/overdue
  const { data: invoices } = await supabase
    .from("invoices")
    .select("id, amount, paid_amount, currency, status, unit_id, due_date")
    .in("id", invoiceIds);

  if (!invoices || invoices.length !== invoiceIds.length) {
    return { error: "Una o más cuotas no son válidas" };
  }

  // Y que todas sean de una unidad en la que este perfil puede pagar. La RLS lo
  // cubre para unidades ajenas, pero no distingue al inquilino sin permiso.
  const ajenas = invoices.filter((i) => !unidadesPermitidas.includes(i.unit_id as string));
  if (ajenas.length > 0) {
    return { error: "Hay cuotas que no corresponden a tu unidad." };
  }

  const allPayable = invoices.every((i) => estaAbierta(i.status as string) && pendienteDe(i) > 0);
  if (!allPayable) {
    return { error: "Hay cuotas que ya no están pendientes" };
  }

  // Primero lo más antiguo: no se reporta el pago de un recibo reciente con uno
  // anterior sin pagar en la misma unidad. Un recibo con comprobante en revisión
  // ya está atendido y no bloquea.
  const unidadesDelPago = [...new Set(invoices.map((i) => i.unit_id as string))];
  const { data: abiertas } = await createAdminClient()
    .from("invoices")
    .select("id, unit_id, due_date, description, amount, paid_amount, status, transactions(status)")
    .in("unit_id", unidadesDelPago)
    .in("status", [...ESTADOS_ABIERTOS]);
  const sinAtender = (abiertas ?? [])
    .filter((a) => pendienteDe(a) > 0 && !((a.transactions ?? []) as { status: string }[]).some((t) => t.status === "pending"))
    .map((a) => ({ id: a.id as string, unit_id: a.unit_id as string, due_date: a.due_date as string, description: a.description as string }));
  const anteriores = anterioresSinElegir(
    invoices.map((i) => ({ id: i.id as string, unit_id: i.unit_id as string, due_date: i.due_date as string })),
    sinAtender,
  );
  if (anteriores.length > 0) {
    return {
      error:
        anteriores.length === 1
          ? `Primero hay que pagar el recibo más antiguo: «${anteriores[0].description}». Selecciónalo junto con este, o págalo antes.`
          : `Primero hay que pagar los ${anteriores.length} recibos más antiguos, empezando por «${anteriores[0].description}». Selecciónalos junto con este, o págalos antes.`,
    };
  }

  // Abono: solo sobre UNA cuota, mayor que cero y menor que lo que falta.
  const abonoRaw = formData.get("amount");
  let abono: number | null = null;
  if (typeof abonoRaw === "string" && abonoRaw.trim() !== "") {
    abono = Math.round(Number(abonoRaw.replace(",", ".")) * 100) / 100;
    if (invoices.length !== 1) return { error: "Un abono se hace sobre una sola cuota." };
    if (!(abono > 0) || abono >= pendienteDe(invoices[0])) {
      return { error: `El abono tiene que ser mayor que cero y menor que ${pendienteDe(invoices[0]).toFixed(2)}.` };
    }
  }

  // Currency mismatch
  const currencies = new Set(invoices.map((i) => i.currency as string));
  if (currencies.size > 1) {
    return { error: "No puedes pagar cuotas de distintas monedas con un solo comprobante" };
  }

  // Upload comprobante 1 sola vez
  let receiptUrl: string | null = null;
  if (photo && photo.size > 0) {
    if (photo.size > 5 * 1024 * 1024) {
      return { error: "El comprobante no puede pesar más de 5MB" };
    }
    const ext = (photo.name.split(".").pop() ?? "jpg").toLowerCase();
    const path = `${profile.organization_id}/group-${Date.now()}-${profile.id.slice(0, 8)}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("payment-receipts")
      .upload(path, photo, { contentType: photo.type });
    if (uploadError) return { error: `Error subiendo comprobante: ${uploadError.message}` };
    // Guardamos la referencia `bucket/path`, no una URL pública: desde la
    // migration 030 el bucket es privado y se firma al momento de mostrarla.
    receiptUrl = `payment-receipts/${path}`;
  }

  const groupId = invoices.length > 1 ? crypto.randomUUID() : null;

  // Fecha real del pago (puede ser pasada si el vecino tardó en reportarlo).
  const { data: orgTz } = await createAdminClient()
    .from("organizations")
    .select("timezone")
    .eq("id", profile.organization_id as string)
    .maybeSingle();
  const tz = (orgTz?.timezone as string) || DEFAULT_TIME_ZONE;
  const hoy = todayInTimeZone(tz);
  if (paidDateRaw && (!/^\d{4}-\d{2}-\d{2}$/.test(paidDateRaw) || paidDateRaw > hoy)) {
    return { error: "La fecha del pago no puede ser futura." };
  }
  const fechaPago = paidDateRaw || hoy;
  const paidAt = fechaPago === hoy ? new Date().toISOString() : zonedToISO(fechaPago, "12:00", tz);

  // Tasa del día del pago, congelada en la transacción.
  // Si el pago es de un día anterior, se toma la tasa BCV vigente en esa fecha.
  let tasa = 0;
  if (fechaPago === hoy) {
    const rateData = await getCurrentRate(profile.organization_id as string);
    tasa = Number(rateData?.rate) || 0;
  } else {
    tasa = (await tasaEnFecha(profile.organization_id as string, fechaPago)) ?? 0;
  }

  const txInserts = invoices.map((inv) => ({
    invoice_id: inv.id as string,
    // Lo que falta de la cuota, o el abono. Nunca el monto emitido: una cuota
    // ya abonada en parte se cobraría dos veces.
    amount: abono ?? pendienteDe(inv),
    currency: inv.currency as string,
    payment_method: method,
    reference: reference || null,
    receipt_url: receiptUrl,
    paid_by: profile.id,
    paid_at: paidAt,
    status: "pending" as const,
    payment_group_id: groupId,
    // `amount_bs` y `exchange_rate` son la EQUIVALENCIA del día del pago.
    amount_bs: tasa > 0 ? Math.round((abono ?? pendienteDe(inv)) * tasa * 100) / 100 : null,
    currency_paid: inv.currency as string,
    exchange_rate: tasa > 0 ? tasa : null,
  }));

  const { error } = await supabase.from("transactions").insert(txInserts);
  if (error) {
    // 23505 contra el índice parcial de la migration 037: ya hay un comprobante
    // en revisión para esa cuota. Antes el filtro vivía solo en la UI.
    if ((error as { code?: string }).code === "23505") {
      return {
        error:
          "Ya tienes un comprobante en revisión para una de esas cuotas. Espera a que el administrador lo revise.",
      };
    }
    return { error: error.message };
  }

  revalidatePath("/pagos");
  revalidatePath("/admin");
  return {
    success: true as const,
    count: invoices.length,
    group_id: groupId,
  };
}

export async function approvePayment(transactionId: string) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id || !puede(profile, "aprobar_pagos")) {
    return { error: "No autorizado" };
  }

  const supabase = createAdminClient();

  // Get transaction — verify it belongs to this org via invoice
  const { data: tx } = await supabase
    .from("transactions")
    .select(
      "invoice_id, status, amount, currency, paid_by, invoices!inner(organization_id, unit_id, description)",
    )
    .eq("id", transactionId)
    .eq("invoices.organization_id", profile.organization_id)
    .single();

  if (!tx) return { error: "Transacción no encontrada" };
  // Doble clic, doble pestaña o reintento tras un error de red: sin este corte
  // se podía rechazar un pago ya aprobado y dejar la cuota en 'paid' con la
  // transacción en 'rejected'.
  if (tx.status !== "pending") {
    return { error: "Este comprobante ya fue revisado." };
  }
  // Quien reporta un pago no lo aprueba. La cuenta sin separación de tareas
  // queda exenta: en un condominio con una sola persona no habría quién.
  if (tx.paid_by === profile.id && funcionDe(profile) !== "completa") {
    return { error: "No puedes aprobar un pago que tú reportaste. Debe revisarlo otra persona." };
  }

  const { error: txError } = await supabase
    .from("transactions")
    .update({
      status: "approved",
      reviewed_at: new Date().toISOString(),
      reviewed_by: profile.id,
      // rejection_reason NO se borra: si un admin rechazó y otro aprobó la misma
      // transacción, el motivo del primer rechazo es justo la traza que hay que
      // conservar. El residente no lo ve igual, porque
      // getLatestRejectionsByInvoice solo reporta si la ÚLTIMA quedó rechazada.
    })
    .eq("id", transactionId);

  if (txError) return { error: txError.message };
  await registrarEvento({
    orgId: profile.organization_id,
    actorId: profile.id,
    evento: "payment_approved",
    datos: { transaccion: transactionId, monto: Number(tx.amount), moneda: tx.currency, reportado_por: tx.paid_by },
  });

  // El estado de la cuota (pagada o abonada) lo recalcula la base con el
  // trigger de la migration 052 a partir de los pagos aprobados.

  // El propietario subía el comprobante y no se enteraba nunca de nada. El
  // correo va después de escribir: si falla, el pago igual quedó aprobado.
  await notificarPago({ ...tx, id: transactionId }, profile.organization_id, "aprobado");
  // NOTA: si el comprobante cubría varias cuotas (payment_group_id), el admin
  // las aprueba una por una y cada aprobación es un correo. Agrupar la revisión
  // por grupo es el siguiente paso; mientras tanto el asunto lleva el concepto
  // de cada cuota, así que al menos no son idénticos.

  revalidatePath("/pagos");
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { success: true };
}

type TxParaEmail = {
  id?: string;
  amount?: unknown;
  currency?: unknown;
  paid_by?: unknown;
  invoices?: unknown;
};

/**
 * Avisa al residente. Nunca lanza: un fallo de correo no puede deshacer una
 * aprobación ni un rechazo que ya se escribieron en la base.
 */
async function notificarPago(
  tx: TxParaEmail,
  orgId: string,
  tipo: "aprobado" | "rechazado",
  motivo?: string,
) {
  try {
    const inv = (Array.isArray(tx.invoices) ? tx.invoices[0] : tx.invoices) as
      | { unit_id?: string; description?: string }
      | null
      | undefined;
    if (!inv?.unit_id) return;

    // Le escribimos a QUIEN subió el comprobante, no a toda la unidad. Un
    // rechazo con su motivo es una conversación entre la administración y esa
    // persona; mandárselo también al propietario cuando lo subió el inquilino
    // (o al revés) convierte una corrección en una denuncia ante el otro.
    // Si por alguna razón no sabemos quién pagó, cae a los miembros activos.
    const [porPagador, deLaUnidad, marca] = await Promise.all([
      emailDePerfil(tx.paid_by as string | null),
      emailsDeUnidad(inv.unit_id),
      marcaDeOrg(orgId),
    ]);
    const para = porPagador.length > 0 ? porPagador : deLaUnidad;
    if (para.length === 0) return;

    const monto = formatoMonedaCorreo(tx.amount as number, (tx.currency as string) ?? "USD");
    const concepto = inv.description ?? "tu cuota";

    const plantilla =
      tipo === "aprobado"
        ? pagoAprobado({
            condominio: marca.nombre,
            logoUrl: marca.logoUrl,
            concepto,
            monto,
            unidad: "tu unidad",
            enlace: tx.id ? `/pagos/comprobante/${tx.id}` : "/pagos",
          })
        : pagoRechazado({ condominio: marca.nombre, logoUrl: marca.logoUrl, concepto, monto, motivo: motivo ?? "Sin motivo" });

    await enviarEmail({
      para,
      asunto: plantilla.asunto,
      html: plantilla.html,
      evento: `pago_${tipo}`,
    });

    // La campana de quien pagó (el correo ya salió arriba).
    if (tx.paid_by) {
      await notificar(orgId, [{ id: tx.paid_by as string, email: null }], {
        tipo: "pago_revisado",
        titulo: tipo === "aprobado" ? `Pago aprobado: ${concepto}` : `Pago rechazado: ${concepto}`,
        cuerpo: tipo === "aprobado" ? `${monto}. Ya puedes descargar tu constancia.` : `Motivo: ${motivo ?? "sin motivo"}. Puedes volver a reportarlo.`,
        enlace: "/pagos",
        correo: false,
      });
    }
  } catch (e) {
    console.error("[email] notificarPago falló:", e instanceof Error ? e.message : e);
  }
}

export async function rejectPayment(transactionId: string, reason: string) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id || !puede(profile, "aprobar_pagos")) {
    return { error: "No autorizado" };
  }

  const motivo = normalizeRejectionReason(reason);
  if (motivo.length < MIN_REASON_LENGTH) {
    return {
      error:
        "Escribe el motivo del rechazo. El residente lo va a ver y necesita saber qué corregir.",
    };
  }

  const supabase = createAdminClient();

  const { data: check } = await supabase
    .from("transactions")
    .select(
      "id, status, amount, currency, paid_by, invoices!inner(organization_id, unit_id, description)",
    )
    .eq("id", transactionId)
    .eq("invoices.organization_id", profile.organization_id)
    .single();

  if (!check) return { error: "Transacción no encontrada" };
  if (check.status !== "pending") {
    return { error: "Este comprobante ya fue revisado." };
  }

  const { error } = await supabase
    .from("transactions")
    .update({
      status: "rejected",
      rejection_reason: motivo,
      reviewed_at: new Date().toISOString(),
      reviewed_by: profile.id,
    })
    .eq("id", transactionId);

  if (error) return { error: error.message };
  await registrarEvento({
    orgId: profile.organization_id,
    actorId: profile.id,
    evento: "payment_rejected",
    datos: { transaccion: transactionId, monto: Number(check.amount), moneda: check.currency, motivo },
  });

  await notificarPago(check, profile.organization_id, "rechazado", motivo);

  revalidatePath("/pagos");
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { success: true };
}
