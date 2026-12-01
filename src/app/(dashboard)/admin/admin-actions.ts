"use server";

import { ESTADOS_ABIERTOS, estaAbierta, pendienteDe } from "@/lib/cuotas";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, getCurrentRate } from "@/lib/queries";
import { puede, requireAdmin, sinPermiso } from "@/lib/permissions";
import { registrarEvento } from "@/lib/historial";
import { revalidatePath } from "next/cache";
import { enviarLote } from "@/lib/email/send";
import { cuotaEmitida, formatoBsCorreo, formatoMonedaCorreo } from "@/lib/email/templates";
import { emailsPorUnidad, marcaDeOrg } from "@/lib/email/recipients";
import { computeInvoiceAmounts } from "@/lib/cobranza/compute-invoices";
import { aplicarSaldos } from "@/lib/saldos";
import { esMes, gastosDelMes, nombreDelMes } from "@/lib/cobranza/relacion-gastos";
import type { ComputeUnit } from "@/lib/cobranza/compute-invoices";
import type { FeeMode, InvoiceKind, Organization } from "@/types/database";

export async function updateExchangeRate(rate: number) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return { error: "No autorizado" };
  if (!puede(profile, "administrar")) return { error: sinPermiso(profile) };

  const supabase = createAdminClient();
  const today = new Date().toISOString().split("T")[0];
  const { error } = await supabase.from("exchange_rates").upsert(
    {
      organization_id: profile.organization_id,
      rate,
      source: "manual",
      effective_date: today,
    },
    { onConflict: "organization_id,effective_date,source" },
  );
  if (error) return { error: error.message };
  revalidatePath("/pagos");
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { success: true };
}

/**
 * Genera cuotas (mensuales o derramas extraordinarias) según el modo de
 * cobranza configurado en la organización. Soporta 5 modos:
 * - flat: monto plano por unidad (formData: flat_amount o amount legacy)
 * - divide_total: reparte un costo total en partes iguales (formData: total_amount)
 * - by_aliquot: reparte el total proporcional a la alícuota (formData: base_amount)
 * - by_type: lookup en fee_type_amounts según unit.type
 * - manual: amounts por unit_id (formData: manual_amounts JSON)
 *
 * formData esperado:
 * - kind: "monthly" | "extraordinary" (default monthly)
 * - mode: FeeMode (default = org.fee_mode)
 * - description: string (obligatorio si extraordinary)
 * - due_date: ISO date (extraordinary) | month + year + due_day (monthly)
 * - flat_amount | base_amount | manual_amounts (según mode)
 * - amount: legacy compat — se trata como flat_amount con mode='flat'
 */
/**
 * Compara dos descripciones con la misma regla que el índice único de la
 * migration 037: `lower(btrim(...))`.
 *
 * POR QUÉ NO SE USA `.ilike`
 *
 * PostgREST traduce `*` a `%` dentro de un patrón `ilike`, y esa traducción es
 * incondicional: no hay forma documentada de escapar un asterisco literal. Una
 * derrama llamada "Pintura *fachada*" se convertía en el patrón
 * `Pintura %fachada%` y hacía match con cuotas de OTROS conceptos del mismo mes
 * — que, en `voidInvoiceRun`, terminaba anulando cobros que nadie pidió anular.
 * Traer las filas del período y comparar en JS es exacto y no depende de cómo
 * PostgREST interprete el patrón.
 */
function mismaDescripcion(a: string | null, b: string): boolean {
  return (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Para el diálogo de emisión: cuánto se gastó en un mes y cómo se reparte
 * entre las alícuotas y los grupos que se cobran aparte (la marina).
 */
export async function resumenGastosDelMes(mes: string) {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile);
  if (guard) return guard;
  if (!esMes(mes)) return { error: "Mes inválido" };
  const supabase = createAdminClient();
  const orgId = profile!.organization_id!;
  const [relacion, { data: grupos }] = await Promise.all([
    gastosDelMes(supabase, orgId, mes),
    supabase.from("charge_groups").select("id, name, aliquot").eq("organization_id", orgId).eq("active", true).not("aliquot", "is", null),
  ]);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const porGrupo = (grupos ?? []).map((g) => ({
    id: g.id as string,
    nombre: g.name as string,
    pct: Number(g.aliquot),
    monto: r2((relacion.total * Number(g.aliquot)) / 100),
  }));
  return {
    total: relacion.total,
    gastos: relacion.categorias.reduce((s, c) => s + c.lineas.length, 0),
    // Lo que no va a los grupos se reparte por alícuota.
    porAlicuota: r2(relacion.total - porGrupo.reduce((s, g) => s + g.monto, 0)),
    grupos: porGrupo,
  };
}

export async function generateMonthlyInvoices(formData: FormData) {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile);
  if (guard) return guard;

  const supabase = createAdminClient();

  // Cargar org para defaults de modo + currency
  const { data: org } = await supabase
    .from("organizations")
    .select("*")
    .eq("id", profile!.organization_id!)
    .single<Organization>();
  if (!org) return { error: "Organización no encontrada" };

  const kind: InvoiceKind =
    (formData.get("kind") as InvoiceKind) === "extraordinary" ? "extraordinary" : "monthly";

  const mode: FeeMode =
    (formData.get("mode") as FeeMode) || (org.fee_mode ?? "flat");

  // Resolver due_date
  let dueDate: string;
  if (kind === "extraordinary") {
    const raw = (formData.get("due_date") as string)?.trim();
    if (!raw || !raw.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return { error: "Fecha de vencimiento inválida" };
    }
    dueDate = raw;
  } else {
    const month = formData.get("month") as string;
    const year = formData.get("year") as string;
    const dueDay = parseInt(formData.get("due_day") as string) || 15;
    if (!month || !year) return { error: "Completa mes y año" };
    // Un día que el mes no tiene (31 en un mes de 30) es su último día.
    const finDeMes = new Date(Date.UTC(parseInt(year), parseInt(month), 0)).getUTCDate() || 28;
    dueDate = `${year}-${month.padStart(2, "0")}-${String(Math.min(Math.max(dueDay, 1), finDeMes)).padStart(2, "0")}`;
  }

  // Description: obligatoria para extraordinary, default razonable para monthly
  const rawDesc = (formData.get("description") as string)?.trim();
  if (kind === "extraordinary" && !rawDesc) {
    return { error: "La descripción es obligatoria para derramas extraordinarias" };
  }
  const description =
    rawDesc || (kind === "monthly"
      ? `Cuota ${formData.get("month")}/${formData.get("year")}`
      : "Derrama extraordinaria");

  // Resolver inputs según modo
  let flat_amount: number | undefined;
  let divide_total_amount: number | undefined;
  let base_amount: number | undefined;
  let manual_amounts: Record<string, number> | undefined;
  let type_amounts: Record<string, number> | undefined;
  let group_weights: Record<string, number> | undefined;
  let group_total: number | undefined;

  // Fondo de reserva: el porcentaje sale de la base, no del formulario.
  const fondoTodo = kind === "extraordinary" && formData.get("fondo_todo") === "on";
  const conFondos = kind === "monthly" && formData.get("incluir_fondo") === "on";
  const pctFondo = conFondos ? Number(org.reserve_fund_pct ?? 0) : 0;
  const pctConting = conFondos ? Number(org.contingency_fund_pct ?? 0) : 0;
  const fondoDestino = formData.get("fondo_destino") === "contingencia" ? "contingencia" : "reserva";

  // El mes de los gastos que cobra esta emisión (se cobra a mes vencido). Si
  // viene, el recibo lleva la relación de esos gastos con la parte de cada unidad.
  const mesGastos = kind === "monthly" ? String(formData.get("expense_month") ?? "") : "";
  if (mesGastos && !esMes(mesGastos)) return { error: "El mes de los gastos no es válido" };

  if (mode === "flat") {
    const raw =
      (formData.get("flat_amount") as string) ?? (formData.get("amount") as string);
    flat_amount = parseFloat(raw ?? "");
    if (Number.isNaN(flat_amount)) return { error: "Monto plano requerido" };
  } else if (mode === "divide_total") {
    const raw = formData.get("total_amount") as string;
    divide_total_amount = parseFloat(raw ?? "");
    if (Number.isNaN(divide_total_amount) || divide_total_amount <= 0) {
      return { error: "Costo total a repartir requerido (> 0)" };
    }
  } else if (mode === "by_aliquot") {
    const raw = (formData.get("base_amount") as string) ?? String(org.fee_base_amount ?? "");
    base_amount = parseFloat(raw);
    if (Number.isNaN(base_amount)) return { error: "Monto base requerido" };
  } else if (mode === "manual") {
    const raw = formData.get("manual_amounts") as string;
    if (!raw) return { error: "Faltan los montos por unidad" };
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") throw new Error("not object");
      manual_amounts = {};
      for (const [k, v] of Object.entries(parsed)) {
        const n = typeof v === "string" ? parseFloat(v) : Number(v);
        if (Number.isNaN(n)) return { error: `Monto inválido para unidad ${k}` };
        manual_amounts[k] = n;
      }
    } catch {
      return { error: "Formato de manual_amounts inválido" };
    }
  } else if (mode === "by_group") {
    const groupId = String(formData.get("group_id") ?? "");
    group_total = parseFloat(String(formData.get("group_total") ?? ""));
    if (!groupId) return { error: "Elige el grupo" };
    if (Number.isNaN(group_total) || group_total <= 0) return { error: "Total del grupo requerido (> 0)" };
    // Los pesos salen de la base, no del formulario.
    const { data: grupo } = await supabase
      .from("charge_groups")
      .select("id, charge_group_members(unit_id, weight)")
      .eq("id", groupId)
      .eq("organization_id", profile!.organization_id!)
      .eq("active", true)
      .maybeSingle();
    if (!grupo) return { error: "Ese grupo no existe" };
    group_weights = Object.fromEntries(
      ((grupo.charge_group_members ?? []) as { unit_id: string; weight: number }[]).map((m) => [m.unit_id, Number(m.weight)]),
    );
  } else if (mode === "by_type") {
    const { data: rows } = await supabase
      .from("fee_type_amounts")
      .select("unit_type, amount")
      .eq("organization_id", profile!.organization_id!);
    type_amounts = Object.fromEntries(
      (rows ?? []).map((r) => [r.unit_type as string, Number(r.amount)]),
    );
  }

  // Cargar units (id, type, aliquot)
  const { data: rawUnits } = await supabase
    .from("units")
    .select("id, type, aliquot")
    .eq("organization_id", profile!.organization_id!);
  if (!rawUnits || rawUnits.length === 0) {
    return { error: "No hay unidades registradas" };
  }
  const units: ComputeUnit[] = rawUnits.map((u) => ({
    id: u.id as string,
    type: u.type as string,
    aliquot: u.aliquot === null || u.aliquot === undefined ? null : Number(u.aliquot),
  }));

  const rateData = await getCurrentRate(profile!.organization_id!);
  const exchange_rate = Number(rateData.rate) || null;

  const incluirGrupos = mode === "by_aliquot" && formData.get("incluir_grupos") === "on";
  const { data: gruposAparte } = await supabase
    .from("charge_groups")
    .select("name, aliquot, charge_group_members(unit_id, weight)")
    .eq("organization_id", profile!.organization_id!)
    .eq("active", true)
    .not("aliquot", "is", null);

  const extraGroups = incluirGrupos
    ? (gruposAparte ?? [])
        .filter((g) => Number(g.aliquot) > 0)
        .map((g) => ({
          name: g.name as string,
          aliquot: Number(g.aliquot),
          weights: Object.fromEntries(
            ((g.charge_group_members ?? []) as Array<{ unit_id: string; weight: number }>).map((m) => [
              m.unit_id,
              Number(m.weight),
            ]),
          ),
        }))
    : undefined;

  const result = computeInvoiceAmounts({
    organization_id: profile!.organization_id!,
    fee_mode: mode,
    due_date: dueDate,
    description,
    kind,
    currency: org.currency || "USD",
    units,
    exchange_rate,
    flat_amount,
    divide_total_amount,
    base_amount,
    type_amounts,
    manual_amounts,
    group_weights,
    group_total,
    group_aliquot_sum: (gruposAparte ?? []).reduce((s, g) => s + Number(g.aliquot), 0),
    extra_groups: extraGroups,
    reserve_pct: pctFondo,
    contingency_pct: pctConting,
    reserve_all: fondoTodo,
    fund_all: fondoDestino,
  });

  if (result.errors.length > 0) {
    return { error: result.errors.join(" · ") };
  }

  // Pre-check de duplicados (mejor mensaje que el 23505 de Postgres)
  // Case-insensitive: el `.eq("description", ...)` original dejó pasar la misma
  // derrama dos veces con 89 segundos de diferencia — "Reparacion..." y
  // "reparacion..." — y costó $700 en Costa de Plata. El índice único de la
  // migration 037 lo sostiene ahora en la base; esto solo da mejor mensaje.
  const { data: delPeriodo } = await supabase
    .from("invoices")
    .select("id, unit_id, description, status")
    .eq("organization_id", profile!.organization_id!)
    .eq("due_date", dueDate)
    .eq("kind", kind)
    .neq("status", "cancelled");

  // Vivas de ESTA misma descripción, indexadas por unidad.
  const yaEmitidasPorUnidad = new Set(
    (delPeriodo ?? [])
      .filter((i) => mismaDescripcion(i.description as string | null, description))
      .map((i) => i.unit_id as string),
  );

  // El chequeo es POR UNIDAD, no por tanda.
  //
  // Antes bastaba una sola cuota sobreviviente para abortar la emisión entera.
  // Eso creaba un callejón sin salida real: si emitías el mes con el monto
  // equivocado, tres vecinos pagaban y anulabas la tanda, `voidInvoiceRun`
  // dejaba en pie esas tres pagadas (correcto) — y desde ese momento no había
  // forma de re-emitirle a las once unidades restantes. Ni cambiando la
  // descripción, porque en las cuotas mensuales la genera la app y no hay campo
  // para editarla.
  const aEmitir = result.invoices.filter(
    (i) => !yaEmitidasPorUnidad.has(i.unit_id as string),
  );

  if (aEmitir.length === 0) {
    return {
      error: `Todas las unidades ya tienen "${description}" para el ${dueDate}. Anula esa tanda antes de regenerar.`,
    };
  }

  const omitidas = result.invoices.length - aEmitir.length;
  const r2 = (n: number) => Math.round(n * 100) / 100;

  // Copia de los gastos del mes, tal como están al emitir: el recibo no cambia
  // aunque después se anule o se cargue un gasto de ese mes.
  let relacionId: string | null = null;
  if (mesGastos) {
    const relacion = await gastosDelMes(supabase, profile!.organization_id!, mesGastos);
    if (relacion.total <= 0) {
      return { error: `No hay gastos cargados en ${nombreDelMes(mesGastos)}. Cárgalos en Gastos e ingresos o emite sin elegir el mes de los gastos.` };
    }
    const { data: guardada, error: errRelacion } = await supabase
      .from("relaciones_de_cobro")
      .insert({
        organization_id: profile!.organization_id!,
        expense_month: `${mesGastos}-01`,
        description,
        due_date: dueDate,
        total_gastos: relacion.total,
        reserve_pct: pctFondo,
        contingency_pct: pctConting,
        detalle: relacion.categorias,
        created_by: profile!.id,
      })
      .select("id")
      .single();
    if (errRelacion) return { error: errRelacion.message };
    relacionId = guardada.id as string;
  }

  const { data: insertadas, error } = await supabase
    .from("invoices")
    .insert(aEmitir.map((i) => ({ ...i, created_by: profile!.id, ...(relacionId ? { relacion_id: relacionId } : {}) })))
    .select("id, unit_id");
  if (error) {
    if (relacionId) await supabase.from("relaciones_de_cobro").delete().eq("id", relacionId);
    if ((error as { code?: string }).code === "23505") {
      return {
        error:
          "Ya existen cuotas con esa fecha y descripción (sin importar mayúsculas). Anúlalas desde el panel antes de regenerar.",
      };
    }
    return { error: error.message };
  }

  await registrarEvento({
    orgId: profile!.organization_id!,
    actorId: profile!.id,
    evento: "invoices_issued",
    datos: {
      descripcion: description,
      vence: dueDate,
      tipo: kind,
      modo: mode,
      recibos: aEmitir.length,
      total: r2(aEmitir.reduce((s, i) => s + i.amount, 0)),
      al_fondo_de_reserva: r2(aEmitir.reduce((s, i) => s + i.reserve_amount, 0)),
      al_fondo_de_contingencia: r2(aEmitir.reduce((s, i) => s + i.contingency_amount, 0)),
    },
  });

  // Saldo a favor: se descuenta de la cuota recién emitida, como la columna
  // CRÉDITO del recibo en Excel. Va ANTES del aviso por correo, para que el
  // correo diga lo que de verdad queda por pagar.
  const idsInsertados = (insertadas ?? []).map((i) => i.id as string);
  const conSaldo = await aplicarSaldos(
    supabase,
    [...new Set((insertadas ?? []).map((i) => i.unit_id as string))],
    profile!.id,
  );
  const idPorUnidad = new Map<string, string>(
    (insertadas ?? []).map((i) => [i.unit_id as string, i.id as string]),
  );
  let aAvisar: Array<(typeof aEmitir)[number] & { id?: string }> = aEmitir.map((i) => ({
    ...i,
    id: idPorUnidad.get(i.unit_id),
  }));
  if (conSaldo > 0 && idsInsertados.length) {
    const { data: actuales } = await supabase
      .from("invoices")
      .select("id, unit_id, description, currency, amount, paid_amount, amount_bs, exchange_rate, status")
      .in("id", idsInsertados);
    // Las cubiertas del todo con saldo no se avisan; las abonadas, por lo que falta.
    aAvisar = (actuales ?? [])
      .filter((i) => estaAbierta(i.status as string) && pendienteDe(i) > 0)
      .map((i) => {
        const falta = pendienteDe(i);
        const tasa = Number(i.exchange_rate ?? 0);
        return { ...aEmitir[0], ...i, id: i.id as string, amount: falta, amount_bs: tasa > 0 ? Math.round(falta * tasa * 100) / 100 : i.amount_bs };
      }) as Array<(typeof aEmitir)[number] & { id?: string }>;
  }

  // Aviso de cuota nueva. Es el evento de MÁS volumen (una por unidad), así que
  // va con cuidado:
  //  - las cuotas en $0 no generan correo: no hay nada que pagar y avisarlo
  //    solo entrena a la gente a ignorar los correos de Atryum
  //  - un correo por unidad, no por persona repetida
  //  - si el envío falla, las cuotas ya están emitidas igual
  try {
    const marca = await marcaDeOrg(profile!.organization_id!);
    // `aEmitir`, no `result.invoices`: si una parte de la tanda ya existía, esas
    // unidades no recibieron cuota nueva y no tienen por qué recibir el aviso.
    const conMonto = aAvisar.filter((inv) => Number(inv.amount) > 0);

    const vencimiento = new Date(`${dueDate}T12:00:00Z`).toLocaleDateString("es", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });

    // Una consulta para todas las unidades y UN lote de envío, en vez de dos
    // viajes por unidad: con 40 unidades eran 80 awaits secuenciales dentro de
    // una server action, de sobra para agotar el tiempo de la función.
    const porUnidad = await emailsPorUnidad(conMonto.map((inv) => inv.unit_id));

    const mensajes = conMonto.flatMap((inv) => {
      const plantilla = cuotaEmitida({
        condominio: marca.nombre,
        logoUrl: marca.logoUrl,
        concepto: inv.description,
        monto: formatoMonedaCorreo(inv.amount, inv.currency),
        vencimiento,
        // La tasa que se congeló al emitir la cuota, no la de hoy.
        equivalenteBs:
          inv.amount_bs && Number(inv.amount_bs) > 0
            ? formatoBsCorreo(inv.amount_bs)
            : null,
        enlace: inv.id ? `/recibos/${inv.id}` : undefined,
      });
      return (porUnidad.get(inv.unit_id) ?? []).map((para) => ({
        para,
        asunto: plantilla.asunto,
        html: plantilla.html,
      }));
    });

    await enviarLote(mensajes, "cuota_emitida");
  } catch (e) {
    console.error("[email] cuotas emitidas falló:", e instanceof Error ? e.message : e);
  }

  revalidatePath("/pagos");
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return {
    success: true as const,
    count: aEmitir.length,
    warnings: [
      ...result.warnings,
      ...(omitidas > 0
        ? [`${omitidas} unidad${omitidas !== 1 ? "es" : ""} ya tenía esta cuota emitida y se omitió.`]
        : []),
      ...(conSaldo > 0
        ? [`Se aplicó saldo a favor en ${conSaldo} cuota${conSaldo !== 1 ? "s" : ""}.`]
        : []),
    ],
  };
}

export async function addUnit(formData: FormData) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) {
    console.error("[addUnit] no organization_id", { profile });
    return { error: "No tienes un condominio asignado. Como super_admin, primero usa 'Entrar como admin' desde /super-admin." };
  }
  if (!puede(profile, "administrar")) return { error: sinPermiso(profile) };

  const unitNumber = (formData.get("unit_number") as string)?.trim();
  const floor = formData.get("floor") ? parseInt(formData.get("floor") as string) : null;
  const block = (formData.get("block") as string)?.trim() || null;
  const type = (formData.get("type") as string) || "apartment";

  if (!unitNumber) return { error: "Número de unidad es requerido" };

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("units")
    .insert({
      organization_id: profile.organization_id,
      unit_number: unitNumber,
      floor,
      block,
      type,
      // NULL = sin configurar. Antes se fijaba en 0, que era indistinguible de
      // "exenta a propósito" y dejaba el condominio descuadrado en silencio.
      aliquot: null,
    })
    .select("id, unit_number, organization_id")
    .single();

  if (error) {
    console.error("[addUnit] insert failed:", error);
    if (error.code === "23505") return { error: "Ya existe una unidad con ese número" };
    return { error: `No se pudo guardar: ${error.message}` };
  }

  await registrarEvento({
    orgId: profile.organization_id,
    actorId: profile.id,
    evento: "unit_created",
    datos: { unidad: unitNumber, torre: block },
  });

  revalidatePath("/admin");
  revalidatePath("/admin/units");
  revalidatePath("/dashboard");
  return { success: true, unit: data };
}


/**
 * Anula una tanda de cuotas completa.
 *
 * Desde siempre, generateMonthlyInvoices decía "Anúlalas antes de regenerar" y
 * NO existía ninguna forma de anular: `status='cancelled'` no lo escribía nadie
 * en toda la app. Una tanda mal emitida —el monto equivocado, el mes
 * equivocado— era irreversible, y la única salida era editar la base a mano
 * (que es exactamente lo que hubo que hacer con la derrama duplicada de $700).
 *
 * Se anula el LOTE entero (organización + fecha + tipo + descripción), porque
 * así es como se emite. Las cuotas ya pagadas NO se tocan: anular algo que
 * alguien pagó rompería su historial y su constancia.
 */
export async function voidInvoiceRun(params: {
  dueDate: string;
  kind: string;
  description: string;
  reason: string;
}) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return { error: "Sin organización" };
  if (!puede(profile, "administrar")) return { error: sinPermiso(profile) };

  const motivo = (params.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (motivo.length < 10) {
    return {
      error:
        "Escribe por qué anulas estas cuotas (mínimo 10 caracteres). Los residentes van a ver desaparecer una deuda.",
    };
  }

  const supabase = createAdminClient();

  const { data: delPeriodo } = await supabase
    .from("invoices")
    .select("id, status, amount, description")
    .eq("organization_id", profile.organization_id)
    .eq("due_date", params.dueDate)
    .eq("kind", params.kind);

  // Igualdad exacta en JS, no un patrón `ilike`: una descripción con `*` se
  // convertía en comodín y esta acción anula cuotas de verdad.
  // Con la hermana que crea el saldo a favor parcial (migration 043): anular la
  // tanda anula el cargo entero, no solo el resto.
  const filas = (delPeriodo ?? []).filter(
    (i) =>
      mismaDescripcion(i.description as string | null, params.description) ||
      mismaDescripcion(i.description as string | null, `${params.description} · saldo a favor`),
  );
  if (filas.length === 0) return { error: "No encontramos esas cuotas." };

  // Una cuota pagada SOLO con saldo a favor sí se anula: el saldo vuelve a la
  // unidad. Una pagada con dinero de verdad no se toca.
  const idsPagadas = filas.filter((i) => i.status === "paid").map((i) => i.id as string);
  const { data: txPagadas } = idsPagadas.length
    ? await supabase
        .from("transactions")
        .select("invoice_id, payment_method")
        .in("invoice_id", idsPagadas)
        .eq("status", "approved")
    : { data: [] };
  const conDinero = new Set(
    (txPagadas ?? []).filter((t) => t.payment_method !== "credit").map((t) => t.invoice_id as string),
  );
  const pagadas = filas.filter((i) => i.status === "paid" && conDinero.has(i.id as string));
  const anulables = filas.filter(
    (i) => i.status !== "cancelled" && !(i.status === "paid" && conDinero.has(i.id as string)),
  );

  if (anulables.length === 0) {
    return {
      error:
        pagadas.length > 0
          ? "Todas las cuotas de esa tanda ya fueron pagadas: no se pueden anular."
          : "Esa tanda ya estaba anulada.",
    };
  }

  // Anular es emitir una NOTA DE CRÉDITO por cada recibo (LPH art. 14): el
  // recibo queda con su número y estado «anulado», nunca se borra. La función
  // devuelve el saldo a favor abonado y rechaza los comprobantes en revisión.
  const { data: resultado, error } = await supabase.rpc("anular_recibos", {
    p_invoices: anulables.map((i) => i.id),
    p_actor: profile.id,
    p_motivo: motivo,
  });
  if (error) return { error: `No se pudo anular: ${error.message}` };
  const r = (resultado ?? {}) as { anuladas?: number; saltadas?: number; devuelto?: number };
  const devuelto = r.devuelto ?? 0;

  await supabase.from("auth_events").insert({
    organization_id: profile.organization_id,
    actor_id: profile.id,
    event: "invoice_run_voided",
    payload: {
      reason: motivo,
      due_date: params.dueDate,
      kind: params.kind,
      description: params.description,
      anuladas: r.anuladas ?? 0,
      pagadas_intactas: pagadas.length,
      monto_anulado: anulables.reduce((s, i) => s + Number(i.amount), 0),
      saldo_devuelto: Number(devuelto) || 0,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/pagos");
  revalidatePath("/dashboard");

  return {
    success: true as const,
    anuladas: r.anuladas ?? 0,
    pagadasIntactas: pagadas.length,
  };
}
