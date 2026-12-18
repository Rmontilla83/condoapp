import { usd, bs, tasa as fmtTasa } from "@/lib/format";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { saldosPorUnidad } from "@/lib/saldos";
import { isAdminRole } from "@/lib/permissions";
import {
  getCurrentProfile,
  getDashboardContext,
  getLatestRejectionsByInvoice,
} from "@/lib/queries";
import { todayInTimeZone, describeDueDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import { IdentityStrip } from "@/components/dashboard/identity-strip";
import { UrgentBanner } from "@/components/dashboard/urgent-banner";
import { UpcomingReservationCard } from "@/components/dashboard/upcoming-reservation-card";
import { PendingDecisionCard } from "@/components/dashboard/pending-decision-card";
import { RecentAnnouncementsLink } from "@/components/dashboard/recent-announcements-link";
import { SmartPayButton } from "./smart-pay-button";
import { CaraConserje, NOMBRE_CONSERJE } from "@/components/conserje/cara";
import type { BankAccount } from "@/types/database";
import { InicioMovil, type AccionInicio } from "@/components/dashboard/inicio-movil";
import { SelectorUnidades } from "@/components/dashboard/selector-unidades";

const statusLabels: Record<string, string> = {
  new: "NUEVO",
  in_review: "EN REVISIÓN",
  in_progress: "EN CURSO",
  resolved: "RESUELTO",
  cancelled: "CANCELADO",
};

const statusTone: Record<string, string> = {
  new: "bg-cyan/10 text-cyan-ink",
  in_review: "bg-ember/15 text-ember-ink",
  in_progress: "bg-ember/15 text-ember-ink",
  resolved: "bg-cyan/10 text-cyan-ink",
  cancelled: "bg-mute/15 text-mute",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ unidad?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return null;

  // El administrador aterrizaba en la vista de residente, mirando su propia
  // deuda. Su trabajo empieza en el panel; su estado de cuenta sigue en /pagos.
  if (isAdminRole(profile)) redirect("/admin");

  const ctx = await getDashboardContext(profile);
  if (!ctx) return null;

  const unidadesUsuario = ctx.memberships.map((m) => ({
    id: m.unit_id,
    etiqueta: m.unit.block ? `${m.unit.block} · ${m.unit.unit_number}` : `Apto ${m.unit.unit_number}`,
    puedeVerCuotas: m.role === "owner" || m.permissions?.can_see_fee !== false,
  }));
  const unidadActiva =
    sp.unidad && unidadesUsuario.some((u) => u.id === sp.unidad) ? sp.unidad : null;

  const pendingFiltradas = unidadActiva
    ? ctx.pendingInvoices.filter((i) => i.unit_id === unidadActiva)
    : ctx.pendingInvoices;
  const recentRequests = ctx.recentRequests;
  const actionableInvoices = pendingFiltradas.filter((i) => !ctx.inReviewInvoiceIds.has(i.id));
  const inReviewInvoices = pendingFiltradas.filter((i) => ctx.inReviewInvoiceIds.has(i.id));
  const actionableTotal = actionableInvoices.reduce((s, i) => s + Number(i.amount), 0);

  // Saldo pendiente por unidad para mostrar en las pestañas y el resumen multi-unidad.
  const saldoPorUnidad = new Map<string, number>();
  for (const inv of ctx.pendingInvoices) {
    if (!ctx.inReviewInvoiceIds.has(inv.id)) {
      saldoPorUnidad.set(inv.unit_id, (saldoPorUnidad.get(inv.unit_id) ?? 0) + Number(inv.amount));
    }
  }
  const opcionesUnidades = unidadesUsuario.map((u) => ({
    id: u.id,
    etiqueta: u.etiqueta,
    saldo: u.puedeVerCuotas ? Math.round((saldoPorUnidad.get(u.id) ?? 0) * 100) / 100 : undefined,
  }));
  // Los datos bancarios viajan hasta el diálogo de pago: tocar "Pagar ahora" no
  // puede terminar en un formulario que pide el comprobante de una transferencia
  // que el propietario todavía no sabe a dónde hacer.
  const bankAccounts: BankAccount[] = Array.isArray(ctx.org?.bank_accounts)
    ? (ctx.org.bank_accounts as BankAccount[])
    : [];

  const hoy = todayInTimeZone(ctx.org?.timezone ?? undefined);
  // La cuota más próxima a vencer: es la que responde "¿de qué es y para cuándo?"
  const proxima = [...actionableInvoices].sort((a, b) =>
    String(a.due_date).localeCompare(String(b.due_date)),
  )[0];
  const vencimiento = proxima ? describeDueDate(String(proxima.due_date), hoy) : null;
  const tasa = Number(ctx.rate?.rate ?? 0);
  const totalBs = tasa > 0 ? actionableTotal * tasa : 0;

  // El rechazo tiene que llegar a la PRIMERA pantalla: es acá donde el
  // propietario ve reaparecer una deuda que creía resuelta.
  const rechazos = await getLatestRejectionsByInvoice(actionableInvoices.map((i) => i.id));
  const inReviewTotal = inReviewInvoices.reduce((s, i) => s + Number(i.amount), 0);
  // Solo las unidades cuyas cuotas puede ver (mismo criterio que /pagos).
  const unidadesConCuotas = ctx.memberships
    .filter((m) => m.role === "owner" || m.permissions?.can_see_fee !== false)
    .map((m) => m.unit_id)
    .filter((id) => !unidadActiva || id === unidadActiva);
  const unidadesPaquetes = ctx.memberships
    .map((m) => m.unit_id)
    .filter((id) => !unidadActiva || id === unidadActiva);
  const saldos = await saldosPorUnidad(await createClient(), unidadesConCuotas);
  const saldoAFavor = [...saldos.values()].reduce((s, v) => s + Math.max(v, 0), 0);
  const supabase = await createClient();
  const { data: paquetes } = await supabase
    .from("packages")
    .select("id, description, received_at")
    .in("unit_id", unidadesPaquetes)
    .eq("status", "waiting")
    .order("received_at", { ascending: false });

  // Acceso directo al recibo más relevante desde la primera pantalla:
  // priorizamos siempre el último recibo emitido con número correlativo (ej. cuota del mes
  // con su relación de gastos) para que no caiga en un «Saldo anterior» sin desglose.
  let reciboDestacadoId: string | null = null;
  if (ctx.canSeeFee && unidadesConCuotas.length > 0) {
    const { data: ultimoNumerado } = await supabase
      .from("invoices")
      .select("id")
      .in("unit_id", unidadesConCuotas)
      .neq("status", "cancelled")
      .not("receipt_number", "is", null)
      .order("due_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    reciboDestacadoId =
      (ultimoNumerado?.id as string | undefined) ??
      proxima?.id ??
      inReviewInvoices[0]?.id ??
      null;
    if (!reciboDestacadoId) {
      const { data: ultimo } = await supabase
        .from("invoices")
        .select("id")
        .in("unit_id", unidadesConCuotas)
        .neq("status", "cancelled")
        .order("due_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      reciboDestacadoId = (ultimo?.id as string | undefined) ?? null;
    }
  }

  // ── El inicio en el teléfono: lo que Atri dice al entrar y sus botones ──
  const primerNombre = (ctx.profile.full_name || "").trim().split(/\s+/)[0] || "";
  const fechaLarga = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("es-VE", { day: "numeric", month: "long", timeZone: "UTC" });
  const lineasMovil: string[] = [];
  if (ctx.canSeeFee) {
    if (actionableTotal > 0 && proxima) {
      const vence = String(proxima.due_date);
      lineasMovil.push(
        `Debes ${usd(actionableTotal)}${actionableInvoices.length > 1 ? ` en ${actionableInvoices.length} recibos` : `: ${String(proxima.description).toLowerCase()}`}. ${
          vence < hoy ? `El más antiguo venció el ${fechaLarga(vence)}.` : `Vence el ${fechaLarga(vence)}.`
        }`,
      );
    } else if (inReviewTotal > 0) {
      lineasMovil.push(`Tu pago de ${usd(inReviewTotal)} está en revisión.`);
    } else {
      lineasMovil.push("Estás al día. Gracias.");
    }
    if (actionableTotal > 0 && inReviewTotal > 0) lineasMovil.push(`Además, ${usd(inReviewTotal)} están en revisión.`);
    if (saldoAFavor > 0) lineasMovil.push(`Tienes ${usd(saldoAFavor)} de saldo a favor.`);
    if (rechazos.size > 0) lineasMovil.push("Un comprobante tuyo fue rechazado: revísalo en Pagos.");
  }
  const nPaquetes = (paquetes ?? []).length;
  if (nPaquetes > 0) lineasMovil.push(nPaquetes === 1 ? "Tienes un paquete en la garita." : `Tienes ${nPaquetes} paquetes en la garita.`);
  const pagosHref = unidadActiva ? `/pagos?unidad=${unidadActiva}` : "/pagos";
  const accionesMovil: AccionInicio[] = [
    ctx.canSeeFee && actionableTotal > 0
      ? { href: pagosHref, texto: `Pagar ${usd(actionableTotal)}`, icono: "pagar", principal: true }
      : { href: pagosHref, texto: "Ver mis pagos", icono: "pagar" },
    ...(ctx.canSeeFee && reciboDestacadoId
      ? [{ href: `/recibos/${reciboDestacadoId}`, texto: "Ver / descargar recibo", icono: "recibo" as const }]
      : []),
    { href: "/mantenimiento", texto: "Reportar una avería", icono: "averia" },
    { href: "/visitantes", texto: "Invitar una visita (QR)", icono: "visita", deshabilitado: "En construcción" },
    { href: "/reservas", texto: "Reservar un área", icono: "reservar" },
    { href: "/comunicados", texto: "Ver los avisos", icono: "avisos", cuenta: (ctx.urgentAnnouncements.length || ctx.totalRecentAnnouncements) || undefined },
  ];

  return (
    <>
    {opcionesUnidades.length > 1 && (
      <div className="mb-3 md:hidden">
        <SelectorUnidades unidades={opcionesUnidades} actual={unidadActiva} basePath="/dashboard" />
      </div>
    )}
    {ctx.urgentAnnouncements.length > 0 && (
      <div className="mb-3 md:hidden">
        <UrgentBanner announcements={ctx.urgentAnnouncements} />
      </div>
    )}
    <InicioMovil saludo={primerNombre ? `Hola, ${primerNombre}.` : "Hola."} lineas={lineasMovil} acciones={accionesMovil} />
    <div className="hidden space-y-8 md:block md:space-y-10">
      <IdentityStrip ctx={ctx} />
      <SelectorUnidades unidades={opcionesUnidades} actual={unidadActiva} basePath="/dashboard" />

      {/* Banner urgent — única excepción a la jerarquía: si hay urgent, sale antes del saldo */}
      <UrgentBanner announcements={ctx.urgentAnnouncements} />

      {/* Saldo card — con count-up dramático. Oculto si tenant sin can_see_fee. */}
      {ctx.canSeeFee && (
        <div className="group rounded-2xl bg-card border border-border p-6 md:p-8 transition-[border-color,box-shadow,transform,background-color] duration-200 hover:border-marine/25 hover:shadow-[0_18px_50px_-18px_rgb(15,46,90,0.18)]">
          <div className="flex items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="font-meta text-mute">SALDO PENDIENTE · USD</p>
              <p
                className={`mt-4 font-display text-[clamp(2rem,9vw,4rem)] leading-none tracking-[-0.03em] tabular-nums ${
                  actionableTotal > 0 ? "text-marine-deep" : "text-cyan-ink"
                }`}
              >
                <AnimatedCounter animate={false}
                  value={actionableTotal}
                  decimals={2}
                  prefix="$"
                  duration={1600}
                />
              </p>
              {inReviewTotal > 0 && (
                <p className="mt-2 font-meta text-amber-700">
                  {usd(inReviewTotal)} EN REVISIÓN
                </p>
              )}
              {actionableTotal === 0 && inReviewTotal === 0 && (
                <p className="mt-3 font-meta text-cyan-ink">AL DÍA · GRACIAS</p>
              )}
              {saldoAFavor > 0 && (
                <p className="mt-3 inline-block rounded-lg bg-cyan/10 px-2.5 py-1 text-[13px] text-cyan-ink">
                  {usd(saldoAFavor)} de saldo a favor · se descuenta de tus próximas cuotas
                </p>
              )}

              {/* De qué es y para cuándo. Sin esto el número grande no termina
                  de responder la pregunta con la que el propietario abre la app. */}
              {proxima && vencimiento && (
                <div className="mt-3 space-y-1">
                  <p className="text-[14px] text-marine-deep/80">
                    {proxima.description}
                    {actionableInvoices.length > 1 && (
                      <span className="text-mute">
                        {" "}· y {actionableInvoices.length - 1} cuota
                        {actionableInvoices.length - 1 !== 1 ? "s" : ""} más
                      </span>
                    )}
                  </p>
                  <p
                    className={`font-meta ${
                      vencimiento.tone === "vencida"
                        ? "text-destructive"
                        : vencimiento.tone === "hoy" || vencimiento.tone === "pronto"
                          ? "text-ember-ink"
                          : "text-mute"
                    }`}
                  >
                    {vencimiento.label}
                  </p>
                </div>
              )}

              {/* Paga en bolívares: el monto convertido va acá, no una pantalla
                  más adentro, porque lo teclea en la app del banco. */}
              {totalBs > 0 && (
                <p className="mt-2 font-mono text-[13px] text-mute tabular-nums">
                  {bs(totalBs)}
                  <span className="font-sans"> · tasa {fmtTasa(tasa)}</span>
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <SmartPayButton
                actionable={actionableInvoices}
                inReview={inReviewInvoices}
                rate={ctx.rate.rate}
                canSeeFee={ctx.canSeeFee}
                bankAccounts={bankAccounts}
              />
              {reciboDestacadoId && (
                <Link
                  href={`/recibos/${reciboDestacadoId}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-frost/60 px-3 py-1.5 text-[13px] font-medium text-marine-deep transition-colors hover:border-marine/30 hover:bg-frost"
                >
                  Ver / descargar recibo
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Paquetes esperando en la garita. */}
      {(paquetes ?? []).length > 0 && (
        <div className="flex items-center gap-4 rounded-2xl border border-cyan/40 bg-cyan/5 p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-marine-deep text-frost" aria-hidden="true">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9" />
            </svg>
          </span>
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-marine-deep">
              {(paquetes ?? []).length === 1
                ? "Tienes un paquete en la garita"
                : `Tienes ${(paquetes ?? []).length} paquetes en la garita`}
            </p>
            <p className="text-[14px] text-mute truncate">
              {(paquetes ?? []).map((p) => p.description as string).join(" · ")}
            </p>
          </div>
        </div>
      )}

      {/* Un comprobante rechazado explica por qué volvió a subir el saldo. */}
      {rechazos.size > 0 && (
        <Link
          href="/pagos"
          className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-destructive/40 bg-destructive/5 p-5 transition-colors hover:bg-destructive/10"
        >
          <div className="min-w-0">
            <p className="font-meta text-destructive">
              COMPROBANTE{rechazos.size !== 1 ? "S" : ""} RECHAZADO{rechazos.size !== 1 ? "S" : ""}
            </p>
            <p className="mt-2 text-[15px] text-marine-deep">
              {rechazos.size === 1
                ? "El administrador no pudo confirmar uno de tus pagos."
                : `El administrador no pudo confirmar ${rechazos.size} de tus pagos.`}{" "}
              <span className="text-mute">Por eso la cuota sigue pendiente.</span>
            </p>
          </div>
          <span className="font-meta text-destructive shrink-0 transition-transform group-hover:translate-x-0.5">
            VER POR QUÉ →
          </span>
        </Link>
      )}

      {/* Conserje: la pregunta que el vecino le haría al conserje de carne y
          hueso, a un toque. Cada sugerencia abre el chat con la pregunta hecha. */}
      <div className="rounded-2xl bg-marine-deep text-frost p-5 md:p-6">
        <div className="flex items-center gap-3">
          <CaraConserje tam={52} className="shrink-0" />
          <div>
            <p className="text-[16px] font-semibold">{NOMBRE_CONSERJE}, tu conserje</p>
            <p className="text-[14px] text-frost/75">Pregúntale lo que necesites, o cuéntale si algo se dañó.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            "¿Cuánto debo?",
            "¿Cómo pago?",
            "¿Está libre el caney el sábado?",
            "¿Hay algún aviso?",
          ].map((q) => (
            <Link
              key={q}
              href={`/conserje?q=${encodeURIComponent(q)}`}
              className="rounded-full border border-frost/20 px-3.5 py-1.5 text-[13px] text-frost/90 transition-colors hover:border-cyan hover:text-cyan focus-visible:outline-2 focus-visible:outline-cyan"
            >
              {q}
            </Link>
          ))}
          <Link
            href="/conserje"
            className="rounded-full bg-cyan px-3.5 py-1.5 text-[13px] font-medium text-marine-deep transition-colors hover:bg-frost"
          >
            Escribir otra →
          </Link>
        </div>
      </div>

      {/* Decisión pendiente (si aplica) */}
      <PendingDecisionCard decisions={ctx.openDecisionsNotVoted} />

      {/* Próxima reserva (si aplica) */}
      <UpcomingReservationCard reservation={ctx.upcomingReservation} />

      {/* Counter de comunicados — descubrimiento sin imponer */}
      {ctx.totalRecentAnnouncements > 0 && (
        <RecentAnnouncementsLink count={ctx.totalRecentAnnouncements} />
      )}

      {/* Acciones rápidas */}
      <div>
        <p className="font-meta text-mute mb-4">ACCIONES RÁPIDAS</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <ActionTile
            href="/pagos"
            label="Pagar"
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />
              </svg>
            }
          />
          <ActionTile
            href="/mantenimiento"
            label="Reportar"
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17l-5.384 3.174A1 1 0 014.5 17.447V6.553a1 1 0 011.536-.897l5.384 3.174m0 0l5.384-3.174A1 1 0 0118.34 6.553v10.894a1 1 0 01-1.536.897l-5.384-3.174" />
              </svg>
            }
          />
          <ActionTile
            href="/visitantes"
            label="Generar QR"
            deshabilitado="En construcción"
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
              </svg>
            }
          />
          <ActionTile
            href="/reservas"
            label="Reservar"
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
              </svg>
            }
          />
        </div>
      </div>

      {/* MIS REPORTES — full-width al final */}
      <div className="rounded-2xl bg-card border border-border p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <p className="font-meta text-mute">MIS REPORTES</p>
            <p className="mt-2 text-[15px] font-medium text-marine-deep">Seguimiento</p>
          </div>
          <Link href="/mantenimiento" className="font-meta text-cyan-ink hover:text-marine-deep transition-colors">
            VER TODOS
          </Link>
        </div>

        {recentRequests.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-[13px] text-mute mb-4">No tienes reportes activos.</p>
            <Link href="/mantenimiento">
              <Button variant="outline" size="sm">Crear un reporte</Button>
            </Link>
          </div>
        ) : (
          <ul className="space-y-0 -mx-2" role="list">
            {recentRequests.map((r) => (
              <li key={r.id} className="px-2 py-3 border-b border-border last:border-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-marine-deep truncate">{r.title}</p>
                    <p className="mt-0.5 font-meta text-mute">
                      {new Date(r.created_at).toLocaleDateString("es", {
                        day: "numeric",
                        month: "short",
                      }).toUpperCase()}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-meta px-2.5 py-1 rounded-md ${
                      statusTone[r.status] ?? "bg-mute/10 text-mute"
                    }`}
                  >
                    {statusLabels[r.status] ?? r.status.toUpperCase()}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
    </>
  );
}

function ActionTile({
  href,
  label,
  icon,
  deshabilitado,
}: {
  href: string;
  label: string;
  icon: React.ReactNode;
  deshabilitado?: string;
}) {
  if (deshabilitado) {
    return (
      <div
        aria-disabled="true"
        className="flex cursor-not-allowed flex-col items-start gap-4 rounded-xl border border-border/70 bg-card/60 p-4 text-mute select-none"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-frost text-mute">
            {icon}
          </span>
          <span className="rounded-full bg-frost px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-mute">
            {deshabilitado}
          </span>
        </div>
        <span className="text-[14px] font-medium text-mute">{label}</span>
      </div>
    );
  }
  return (
    <Link
      href={href}
      className="group flex flex-col items-start gap-4 rounded-xl bg-card border border-border p-4 hover:border-marine/40 transition-colors"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-marine-deep text-frost group-hover:bg-cyan transition-colors">
        {icon}
      </span>
      <span className="text-[14px] font-medium text-marine-deep">{label}</span>
    </Link>
  );
}
