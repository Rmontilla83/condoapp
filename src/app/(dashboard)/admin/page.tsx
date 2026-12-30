import { pendienteDe } from "@/lib/cuotas";
import { usd } from "@/lib/format";
import Link from "next/link";
import { cobranzaDelMes } from "@/lib/contabilidad/cobranza-del-mes";
import { redirect } from "next/navigation";
import {
  getCurrentProfile,
  getEffectiveRole,
  getAdminStats,
  getOrgMaintenance,
  getCurrentRate,
  getFeeTypeAmounts,
} from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { signStorageRefs, signStorageRefRows } from "@/lib/storage";
import { todayInTimeZone, isInvoiceOverdue } from "@/lib/utils";
import { RequestManager } from "./request-manager";
import { PaymentReviewer } from "./payment-reviewer";
import { MorososLista } from "./morosos-lista";
import { RateUpdater } from "./rate-updater";
import { GenerateInvoicesDialog } from "./generate-invoices-dialog";
import { VoidInvoiceRunDialog, type InvoiceRun } from "./void-invoice-run-dialog";
import { AddUnitDialog } from "./add-unit-dialog";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import type { FeeTypeAmount, Organization } from "@/types/database";

export default async function AdminPage() {
  const profile = await getCurrentProfile();

  if (!profile?.organization_id) return null;
  const effectiveRole = getEffectiveRole(profile);
  if (effectiveRole !== "admin" && effectiveRole !== "super_admin") {
    redirect("/dashboard");
  }

  const supabase = await createClient();

  const rateData = await getCurrentRate(profile.organization_id);

  const [stats, maintenance, pendingPaymentsRes, morosRes, orgRes, unitsRes, feeTypeAmounts] = await Promise.all([
    getAdminStats(profile.organization_id),
    getOrgMaintenance(profile.organization_id),
    supabase
      .from("transactions")
      .select("*, invoices(unit_id, description, units(unit_number, block))")
      .eq("status", "pending")
      .order("paid_at", { ascending: false }),
    supabase
      .from("invoices")
      .select("unit_id, amount, paid_amount, status, due_date, currency, kind, description, units(unit_number, block)")
      .eq("organization_id", profile.organization_id)
      .order("due_date", { ascending: false }),
    supabase
      .from("organizations")
      .select("*")
      .eq("id", profile.organization_id)
      .single<Organization>(),
    supabase
      .from("units")
      .select("id, unit_number, block, type, aliquot")
      .eq("organization_id", profile.organization_id)
      .order("block", { ascending: true })
      .order("unit_number", { ascending: true }),
    getFeeTypeAmounts(profile.organization_id),
  ]);

  const org = orgRes.data;
  // Grupos de prorrateo (migration 047) para el modo "por grupo" al emitir.
  const { data: gruposRaw } = await createAdminClient()
    .from("charge_groups")
    .select("id, name, aliquot, charge_group_members(unit_id, weight)")
    .eq("organization_id", profile.organization_id)
    .eq("active", true)
    .order("name");
  const grupos = (gruposRaw ?? []).map((g) => ({
    id: g.id as string,
    name: g.name as string,
    aliquot: g.aliquot === null || g.aliquot === undefined ? null : Number(g.aliquot),
    weights: Object.fromEntries(
      ((g.charge_group_members ?? []) as { unit_id: string; weight: number }[]).map((m) => [m.unit_id, Number(m.weight)]),
    ),
  }));
  const nombreCondominio = org?.name ?? "tu condominio";
  const units = (unitsRes.data ?? []).map((u) => ({
    id: u.id as string,
    unit_number: u.unit_number as string,
    block: (u.block as string | null) ?? null,
    type: (u.type as string) ?? "apartment",
    aliquot: u.aliquot === null || u.aliquot === undefined ? null : Number(u.aliquot),
  }));

  const pendingPaymentsRaw = pendingPaymentsRes.data ?? [];
  const overdueInvoices = morosRes.data ?? [];

  // Los buckets son privados (migration 030): lo guardado es una referencia
  // `bucket/path`, no una URL navegable. Se firma acá, en el servidor, y a los
  // componentes cliente les llega ya una URL utilizable y de vida corta.
  const [firmasComprobantes, firmasFotos] = await Promise.all([
    signStorageRefs(pendingPaymentsRaw.map((p) => p.receipt_url as string | null)),
    signStorageRefRows(maintenance.map((m) => m.photo_urls as string[] | null)),
  ]);

  const pendingPayments = pendingPaymentsRaw.map((p, i) => ({
    ...p,
    receipt_url: firmasComprobantes[i],
  }));
  const maintenanceSigned = maintenance.map((m, i) => ({
    ...m,
    photo_urls: firmasFotos[i],
  }));

  // Solo cuentan como morosidad las cuotas cuya fecha ya pasó. La consulta trae
  // todas las impagas porque también alimenta el detalle; el corte por fecha va
  // acá, con la zona horaria del condominio.
  const hoy = todayInTimeZone(org?.timezone ?? undefined);
  const cobranza = await cobranzaDelMes(createAdminClient(), profile.organization_id, hoy, org?.timezone ?? "America/Caracas");
  // Tandas de cuotas, para poder anular una mal emitida. Se agrupa por
  // (fecha, tipo, descripción normalizada), que es como se emiten.
  const runsMap = new Map<string, InvoiceRun>();
  for (const inv of overdueInvoices) {
    // El saldo anterior no es una emisión: no se ofrece para anular por tanda.
    if (inv.kind === "opening") continue;
    const desc = (inv.description as string) ?? "";
    const clave = `${inv.due_date}|${inv.kind}|${desc.trim().toLocaleLowerCase("es")}`;
    const actual = runsMap.get(clave) ?? {
      dueDate: inv.due_date as string,
      kind: (inv.kind as string) ?? "monthly",
      description: desc,
      total: 0,
      currency: (inv.currency as string) ?? "USD",
      cuotas: 0,
      pagadas: 0,
      anuladas: 0,
    };
    actual.cuotas += 1;
    actual.total += Number(inv.amount);
    if (inv.status === "paid") actual.pagadas += 1;
    if (inv.status === "cancelled") actual.anuladas += 1;
    runsMap.set(clave, actual);
  }
  const invoiceRuns = [...runsMap.values()].slice(0, 24);

  const morosMap: Record<string, { id: string; unit: string; total: number; count: number; oldest: string }> = {};
  for (const inv of overdueInvoices) {
    // La consulta ahora trae TODAS las cuotas (para agrupar tandas), así que la
    // morosidad tiene que descartar explícitamente pagadas y anuladas.
    if (inv.status === "paid" || inv.status === "cancelled") continue;
    if (!isInvoiceOverdue({ status: inv.status as string, due_date: inv.due_date as string }, hoy)) {
      continue;
    }
    const key = inv.unit_id;
    const unitData = Array.isArray(inv.units) ? inv.units[0] : inv.units;
    // Con la torre: en Costa de Plata "5-3" existe en dos torres y la lista
    // mostraba dos "Apto 5-3" con montos distintos, sin forma de saber cuál era cuál.
    const unitNum = unitData?.unit_number
      ? `${unitData.unit_number}${unitData.block ? ` · ${unitData.block}` : ""}`
      : "?";
    // `oldest` como mínimo real, no como "la primera fila que vi".
    //
    // La consulta pasó a ordenar por due_date DESCENDENTE para agrupar las
    // tandas; con la versión anterior, la primera fila de cada unidad era la
    // cuota MÁS NUEVA y la tarjeta de morosos decía "3 CUOTAS · DESDE AGO 2026"
    // cuando la deuda venía desde enero. El total y el conteo estaban bien; lo
    // único falso era la antigüedad, que es justo lo que decide a quién llamar.
    if (!morosMap[key]) {
      morosMap[key] = { id: key as string, unit: unitNum, total: 0, count: 0, oldest: inv.due_date as string };
    } else if ((inv.due_date as string) < morosMap[key].oldest) {
      morosMap[key].oldest = inv.due_date as string;
    }
    morosMap[key].total += pendienteDe(inv);
    morosMap[key].count += 1;
  }
  const morosos = Object.values(morosMap).sort((a, b) => b.total - a.total);

  // Propietario y teléfono de cada unidad morosa, para el recordatorio por WhatsApp.
  const { data: duenos } = morosos.length
    ? // Admin client: la RLS de profiles con "ver como" da resultados vacíos (ver memoria).
      await createAdminClient()
        .from("unit_members")
        .select("unit_id, profiles(full_name, phone)")
        .in("unit_id", morosos.map((m) => m.id))
        .eq("role", "owner")
        .eq("active", true)
    : { data: [] };
  const contacto = new Map<string, { nombre: string | null; telefono: string | null }>();
  for (const d of duenos ?? []) {
    if (contacto.has(d.unit_id as string)) continue;
    const pr = (Array.isArray(d.profiles) ? d.profiles[0] : d.profiles) as { full_name?: string; phone?: string } | null;
    contacto.set(d.unit_id as string, { nombre: pr?.full_name || null, telefono: pr?.phone || null });
  }
  const enRevisionPorUnidad = new Set<string>();
  for (const p of pendingPaymentsRaw) {
    const inv = (Array.isArray(p.invoices) ? p.invoices[0] : p.invoices) as { unit_id?: string } | null;
    if (inv?.unit_id) enRevisionPorUnidad.add(inv.unit_id);
  }
  const morososConContacto = morosos.map((m) => ({
    ...m,
    ...(contacto.get(m.id) ?? { nombre: null, telefono: null }),
    enRevision: enRevisionPorUnidad.has(m.id),
  }));

  // Desglose de mantenimiento abierto (para que el KPI sea claro)
  const openMaintenance = maintenance.filter(
    (m) => m.status !== "resolved" && m.status !== "cancelled",
  );
  const newMaintenanceCount = openMaintenance.filter((m) => m.status === "new").length;
  const inProgressMaintenanceCount = openMaintenance.filter(
    (m) => m.status === "in_review" || m.status === "in_progress",
  ).length;

  return (
    <div className="flex flex-col gap-10">
      <div className="order-1">
        <span className="font-meta-loose text-cyan-ink">ADMINISTRACIÓN</span>
        <h1 className="mt-4 font-display text-[clamp(2rem,4.5vw,3.25rem)] leading-[1.05] tracking-[-0.035em] text-marine-deep">
          Hoy
        </h1>
        <p className="mt-3 text-[15px] text-mute">
          {stats.totalUnits} unidades · {cobranza.pctCobranza === null ? "sin cuotas este mes" : `${cobranza.pctCobranza.toLocaleString("es-VE")} % de cobranza en ${cobranza.mes}`} · {stats.openRequests} solicitud{stats.openRequests !== 1 ? "es" : ""} de mantenimiento abierta{stats.openRequests !== 1 ? "s" : ""}
        </p>
      </div>

      <nav aria-label="Acciones de todos los días" className="order-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["/admin/units", "Buscar una unidad", "Su ficha, sus personas y su deuda; ahí se registra un pago recibido"],
            ["/finanzas", "Registrar un gasto", "O un ingreso que no es cuota"],
            ["/comunicados", "Publicar un comunicado", "Con fotos, para todos los vecinos"],
            ["/admin/cuentas", "Ver cuentas por cobrar", "Quién debe y desde cuándo"],
          ] as const
        ).map(([href, titulo, detalle]) => (
          <Link key={href} href={href} className="group flex min-h-[92px] flex-col justify-center rounded-2xl border border-border bg-card px-5 py-4 transition-colors hover:border-marine/40 hover:bg-frost">
            <span className="flex items-center justify-between gap-3 text-[17px] font-semibold text-marine-deep">
              {titulo}
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 text-mute transition-transform group-hover:translate-x-0.5">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </span>
            <span className="mt-1 text-[14px] text-mute">{detalle}</span>
          </Link>
        ))}
      </nav>

      {/* Cobranza del mes: lo que entró, lo que falta de este mes y lo que viene arrastrado */}
      <section aria-label={`Cobranza de ${cobranza.mes}`} className="order-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-meta text-mute">COBRANZA DE {cobranza.mes.toUpperCase()}</p>
          <Link href="/admin/cuentas" className="text-[13px] text-cyan-ink hover:underline">
            Ver cuentas por cobrar
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-2xl bg-card border border-border p-5">
            <p className="font-meta text-mute">RECAUDADO EN EL MES</p>
            <p className="mt-3 font-display text-[26px] leading-none tracking-[-0.02em] text-marine-deep tabular-nums">{usd(cobranza.recaudado)}</p>
            <p className="mt-2 text-[12px] text-mute">
              {cobranza.pagos === 0
                ? "Todavía no hay pagos registrados este mes"
                : `${cobranza.pagos} pago${cobranza.pagos !== 1 ? "s" : ""}: ${usd(cobranza.recaudadoACuotasDelMes)} a cuotas del mes y ${usd(cobranza.recaudadoADeudaAnterior)} a deuda anterior`}
            </p>
          </div>
          <div className="rounded-2xl bg-card border border-border p-5">
            <p className="font-meta text-mute">COBRANZA DEL MES</p>
            <p className="mt-3 font-display text-[26px] leading-none tracking-[-0.02em] text-cyan tabular-nums">
              {cobranza.pctCobranza === null ? "—" : `${cobranza.pctCobranza.toLocaleString("es-VE")} %`}
            </p>
            <p className="mt-2 text-[12px] text-mute">
              {cobranza.pctCobranza === null ? "Este mes no hay cuotas emitidas" : `${usd(cobranza.cobradoDelMes)} cobrados de ${usd(cobranza.facturadoDelMes)}`}
            </p>
          </div>
          <div className="rounded-2xl bg-card border border-border p-5">
            <p className="font-meta text-mute">DEUDA DEL MES</p>
            <p className="mt-3 font-display text-[26px] leading-none tracking-[-0.02em] text-marine-deep tabular-nums">{usd(cobranza.deudaDelMes)}</p>
            <p className="mt-2 text-[12px] text-mute">
              {cobranza.unidadesConDeudaDelMes} de {cobranza.totalUnidades} unidades deben la cuota del mes
            </p>
          </div>
          <div className="rounded-2xl bg-card border border-border p-5">
            <p className="font-meta text-mute">DEUDA ANTERIOR</p>
            <p className={`mt-3 font-display text-[26px] leading-none tracking-[-0.02em] tabular-nums ${cobranza.deudaAnterior > 0 ? "text-destructive" : "text-marine-deep"}`}>{usd(cobranza.deudaAnterior)}</p>
            <p className="mt-2 text-[12px] text-mute">
              Lo que se debe de meses anteriores, de los {usd(cobranza.totalPorCobrar)} por cobrar en total
            </p>
          </div>
          <div className="rounded-2xl bg-card border border-border p-5 col-span-2 lg:col-span-1">
            <p className="font-meta text-mute">MOROSIDAD</p>
            <p className={`mt-3 font-display text-[26px] leading-none tracking-[-0.02em] tabular-nums ${(cobranza.pctMorosidad ?? 0) > 0 ? "text-destructive" : "text-marine-deep"}`}>
              {cobranza.pctMorosidad === null ? "—" : `${cobranza.pctMorosidad.toLocaleString("es-VE")} %`}
            </p>
            <p className="mt-2 text-[12px] text-mute">
              {cobranza.pctMorosidad === null
                ? "No hay unidades cargadas"
                : `${cobranza.unidadesMorosas} de ${cobranza.totalUnidades} unidades deben meses anteriores; ${cobranza.unidadesAlDia} están al día`}
            </p>
          </div>
        </div>
        <details className="rounded-2xl border border-border bg-card px-4 py-3 text-[13px] text-marine-deep/85">
          <summary className="cursor-pointer font-medium text-marine-deep">Cómo se calculan estas cifras</summary>
          <ul className="mt-3 space-y-2">
            <li>
              <strong>Cada recibo pertenece al mes en que vence.</strong> Los que vencen en {cobranza.mes} son «del mes»; los que vencieron antes son «deuda anterior».
            </li>
            <li>
              <strong>Recaudado en el mes:</strong> la suma de los pagos aprobados con fecha de este mes, sin importar a qué recibo se aplicaron. No cuenta el saldo a favor que se usa para pagar, porque ese dinero ya se contó cuando entró.
            </li>
            <li>
              <strong>Cobranza del mes:</strong> lo cobrado de los recibos del mes, dividido entre lo facturado en el mes. Un pago a una deuda vieja sube lo recaudado, pero no este porcentaje.
            </li>
            <li>
              <strong>Deuda del mes:</strong> lo que falta por cobrar de los recibos que vencen este mes.
            </li>
            <li>
              <strong>Deuda anterior:</strong> lo que falta por cobrar de recibos de meses pasados.
            </li>
            <li>
              <strong>Morosidad:</strong> las unidades que deben algún mes anterior, divididas entre todas las unidades. Se mide por unidades y no por montos: dice cuántos apartamentos no están al día. Una unidad que solo debe el mes en curso no cuenta como morosa hasta que el mes termine.
            </li>
          </ul>
        </details>
        {cobranza.mesDeApertura && (
          <p className="text-[12px] text-mute">
            La cuota de {cobranza.mes} entró como saldo anterior. Su porcentaje de cobranza se mide sobre lo que estaba pendiente el día de corte, y lo recaudado cuenta desde ese día: lo cobrado antes quedó fuera de Atryum.
          </p>
        )}
      </section>

      {/* KPI cards — manual style con count-up */}
      <div className="order-7 grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="group rounded-2xl bg-card border border-border p-5 transition-[border-color,box-shadow,transform,background-color] duration-200 hover:border-cyan/40 hover:-translate-y-0.5 hover:shadow-[0_18px_50px_-18px_rgb(15,46,90,0.18)]">
          <p className="font-meta text-mute">UNIDADES</p>
          <p className="mt-3 font-display text-[32px] leading-none tracking-[-0.02em] text-marine-deep tabular-nums">
            <AnimatedCounter animate={false} value={stats.totalUnits} duration={1200} />
          </p>
        </div>
        <div className="group rounded-2xl bg-card border border-border p-5 transition-[border-color,box-shadow,transform,background-color] duration-200 hover:border-destructive/40 hover:-translate-y-0.5 hover:shadow-[0_18px_50px_-18px_rgb(15,46,90,0.18)]">
          <p className="font-meta text-mute">UNIDADES CON ATRASO</p>
          <p className="mt-3 font-display text-[32px] leading-none tracking-[-0.02em] text-destructive tabular-nums">
            <AnimatedCounter animate={false} value={morosos.length} duration={1100} />
          </p>
        </div>
        <div className="group rounded-2xl bg-card border border-border p-5 transition-[border-color,box-shadow,transform,background-color] duration-200 hover:border-ember/40 hover:-translate-y-0.5 hover:shadow-[0_18px_50px_-18px_rgb(15,46,90,0.18)]">
          <p className="font-meta text-mute">MANTENIMIENTO PENDIENTE</p>
          <p className="mt-3 font-display text-[32px] leading-none tracking-[-0.02em] text-ember tabular-nums">
            <AnimatedCounter animate={false} value={stats.openRequests} duration={1100} />
          </p>
          <p className="mt-2 font-meta text-mute">
            {newMaintenanceCount} NUEVA{newMaintenanceCount !== 1 ? "S" : ""} · {inProgressMaintenanceCount} EN PROCESO
          </p>
        </div>
      </div>

      {/* Tasa, emisión de cuotas y unidades */}
      <div className="order-6 grid gap-3 md:grid-cols-3">
        <RateUpdater currentRate={Number(rateData.rate)} effectiveDate={rateData.effective_date} />
        <div className="rounded-2xl bg-card border border-border p-5 flex flex-col justify-between gap-4">
          <div>
            <p className="font-meta text-mute">COBRANZA</p>
            <p className="mt-2 text-[14px] text-marine-deep/80 leading-relaxed">
              Genera cuotas para todas las unidades de un mes.
            </p>
          </div>
          {org && (
            <div className="flex flex-wrap gap-2">
              <GenerateInvoicesDialog
                org={org}
                units={units}
                feeTypeAmounts={feeTypeAmounts as FeeTypeAmount[]}
                exchangeRate={Number(rateData.rate) || null}
                groups={grupos}
              />
              <VoidInvoiceRunDialog runs={invoiceRuns} />
            </div>
          )}
        </div>
        <div className="rounded-2xl bg-card border border-border p-5 flex flex-col justify-between gap-4">
          <div>
            <p className="font-meta text-mute">UNIDADES</p>
            <p className="mt-2 text-[14px] text-marine-deep/80 leading-relaxed">
              {stats.totalUnits} unidad{stats.totalUnits !== 1 ? "es" : ""} registrada{stats.totalUnits !== 1 ? "s" : ""}.
            </p>
          </div>
          <AddUnitDialog />
        </div>
      </div>

      {/* Estos dos bloques se ordenan por separado: los comprobantes van arriba y los morosos más abajo. */}
      <div className="contents">
        {/* Comprobantes */}
        <div id="pagos" className="order-2 rounded-2xl bg-card border border-border p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <p className="font-meta text-mute">COMPROBANTES POR REVISAR</p>
              <p className="mt-2 text-[15px] font-medium text-marine-deep">
                {pendingPayments.length} pendiente{pendingPayments.length !== 1 ? "s" : ""} de aprobación
              </p>
            </div>
          </div>
          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
          <PaymentReviewer payments={pendingPayments as any} />
        </div>

        {/* Morosos */}
        <div className="order-8 rounded-2xl bg-card border border-border p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <p className="font-meta text-mute">MOROSOS</p>
              <p className="mt-2 text-[15px] font-medium text-marine-deep">
                Unidades con cuotas pendientes
              </p>
            </div>
          </div>

          {morosos.length === 0 ? (
            <div className="py-6 text-center">
              <p className="font-meta text-cyan-ink">TODAS AL DÍA · GRACIAS</p>
            </div>
          ) : (
            <MorososLista morosos={morososConContacto} condominio={nombreCondominio} />
          )}
        </div>
      </div>

      {/* Solicitudes — gestión. Con reportes abiertos sube junto a lo pendiente. */}
      <div className={`rounded-2xl bg-card border border-border p-6 ${openMaintenance.length > 0 ? "order-3" : "order-9"}`}>
        <div className="mb-5">
          <p className="font-meta text-mute">SOLICITUDES DE MANTENIMIENTO</p>
          <p className="mt-2 text-[15px] font-medium text-marine-deep">
            Toca una para gestionar — asignar responsable, cambiar estado
          </p>
        </div>
        <RequestManager requests={maintenanceSigned} />
      </div>

      {/* Resumen financiero */}
      <div className="order-10 rounded-2xl bg-card border border-border p-6">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-meta text-mute">RESUMEN FINANCIERO · ACUMULADO</p>
          <p className="text-[13px] text-mute">{stats.periodo}. En dólares; los gastos en bolívares, a la tasa BCV de su día.</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl bg-cloud/40 border border-border p-4">
            <p className="font-meta text-mute">RECAUDADO</p>
            <p className="mt-3 font-display text-[22px] leading-none text-cyan">
              {usd(stats.totalIncome)}
            </p>
          </div>
          <div className="rounded-xl bg-cloud/40 border border-border p-4">
            <p className="font-meta text-mute">GASTOS</p>
            <p className="mt-3 font-display text-[22px] leading-none text-marine-deep">
              {usd(stats.totalExpenses)}
            </p>
          </div>
          <div className="rounded-xl bg-cloud/40 border border-border p-4">
            <p className="font-meta text-mute">BALANCE</p>
            <p
              className={`mt-3 font-display text-[22px] leading-none ${
                stats.balance >= 0 ? "text-marine-deep" : "text-destructive"
              }`}
            >
              {usd(stats.balance)}
            </p>
          </div>
          <div className="rounded-xl bg-cloud/40 border border-border p-4">
            <p className="font-meta text-mute">COBRANZA</p>
            <p className="mt-3 font-display text-[22px] leading-none text-marine-deep">
              {stats.paymentRate}
              <span className="text-mute text-[14px]">%</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
