import Link from "next/link";
import { comoPendiente, estaAbierta } from "@/lib/cuotas";
import { usd, bs } from "@/lib/format";
import {
  getCurrentProfile,
  getUnitIdsWithFeeAccess,
  getUserUnitIds,
  getInvoicesForUser,
  getInvoiceIdsWithPendingTransactions,
  getLatestRejectionsByInvoice,
  getApprovedPaymentsByInvoice,
  getFeeBreakdown,
  getCurrentRate,
  getOrganization,
} from "@/lib/queries";
import { todayInTimeZone } from "@/lib/utils";
import { signStorageRefs } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { saldosPorUnidad } from "@/lib/saldos";
import { InvoiceRow } from "./invoice-row";
import { PendingInvoices } from "./pending-invoices";
import { PaymentMethods } from "./payment-methods";
import { SelectorUnidades } from "@/components/dashboard/selector-unidades";
import type { BankAccount, Organization } from "@/types/database";

export default async function PagosPage({
  searchParams,
}: {
  searchParams?: Promise<{ unidad?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return null;

  // Solo las unidades cuyas cuotas puede ver: el propietario puede haberle
  // ocultado las finanzas a su inquilino desde /mi-unidad.
  const [unitIds, todasSusUnidades] = await Promise.all([
    getUnitIdsWithFeeAccess(profile.id),
    getUserUnitIds(profile.id),
  ]);

  // Un inquilino sin permiso de ver cuotas no tiene que ver un saldo en cero y
  // un "estás al día": eso le está diciendo que no debe nada, que es distinto
  // de que no le toca verlo. Se lo decimos con todas las letras.
  const sinPermisoDeVerCuotas =
    unitIds.length === 0 && todasSusUnidades.length > 0;

  if (sinPermisoDeVerCuotas) {
    return (
      <div className="space-y-6">
        <div>
          <span className="font-meta-loose text-cyan-ink">CUOTAS · ATRYUM</span>
          <h1 className="mt-4 font-display text-[clamp(1.75rem,3.5vw,2.5rem)] leading-[1.1] tracking-[-0.03em] text-marine-deep">
            Tu estado de <em className="font-editorial text-cyan-ink">cuenta</em>
          </h1>
        </div>
        <div className="rounded-2xl border border-border bg-card p-6 md:p-7 max-w-2xl">
          <p className="font-meta text-mute">SIN ACCESO A LAS CUOTAS</p>
          <p className="mt-3 text-[15px] text-marine-deep leading-relaxed">
            El propietario de tu unidad no habilitó la parte financiera para tu cuenta, así que
            desde aquí no vas a ver el saldo ni las cuotas.
          </p>
          <p className="mt-2 text-[14px] text-mute leading-relaxed">
            No quiere decir que la unidad esté al día ni que esté en deuda: quiere decir que esa
            información la maneja el propietario. Si necesitas verla, háblalo con él.
          </p>
        </div>
      </div>
    );
  }
  const supabase = await createClient();
  const [todasInvoices, feeBreakdown, rateData, orgRaw, { data: unidadesData }] = await Promise.all([
    getInvoicesForUser(unitIds),
    getFeeBreakdown(profile.organization_id),
    getCurrentRate(profile.organization_id),
    getOrganization(profile.organization_id),
    unitIds.length > 0
      ? supabase.from("units").select("id, block, unit_number").in("id", unitIds)
      : Promise.resolve({ data: [] as Array<{ id: string; block: string | null; unit_number: string }> }),
  ]);

  const etiquetaPorUnidad = new Map(
    (unidadesData ?? []).map((u) => [
      u.id as string,
      u.block ? `${u.block as string} · ${u.unit_number as string}` : `Apto ${u.unit_number as string}`,
    ]),
  );
  const unidadActiva = sp.unidad && unitIds.includes(sp.unidad) ? sp.unidad : null;
  const unitIdsFiltrados = unidadActiva ? [unidadActiva] : unitIds;
  const saldos = await saldosPorUnidad(supabase, unitIdsFiltrados);
  const saldoAFavor = [...saldos.values()].reduce((s, v) => s + Math.max(v, 0), 0);

  // Saldo pendiente por unidad para la barra selectora (cuando tiene >1 unidad).
  const saldoAbiertoPorUnidad = new Map<string, number>();
  for (const inv of todasInvoices) {
    if (estaAbierta(inv.status)) {
      const p = comoPendiente(inv);
      if (p.amount > 0) {
        saldoAbiertoPorUnidad.set(
          inv.unit_id,
          Math.round(((saldoAbiertoPorUnidad.get(inv.unit_id) ?? 0) + p.amount) * 100) / 100,
        );
      }
    }
  }
  const opcionesUnidades = unitIds.map((id) => ({
    id,
    etiqueta: etiquetaPorUnidad.get(id) ?? "Unidad",
    saldo: saldoAbiertoPorUnidad.get(id) ?? 0,
  }));

  const invoices = unidadActiva
    ? todasInvoices.filter((i) => i.unit_id === unidadActiva)
    : todasInvoices;

  const org = orgRaw as Organization | null;
  const hoy = todayInTimeZone(org?.timezone ?? undefined);
  const bankAccounts: BankAccount[] = org && Array.isArray(org.bank_accounts) ? org.bank_accounts : [];

  const rate = Number(rateData.rate);
  // Las abiertas, con `amount` = lo que falta (una cuota abonada cobra el resto).
  const pendingInvoices = invoices
    .filter((i) => estaAbierta(i.status))
    .map(comoPendiente)
    .filter((i) => i.amount > 0)
    .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  const paidInvoices = invoices.filter((i) => i.status === "paid");

  // Comprobantes ya subidos esperando aprobación admin
  const pendingTxInvoiceIds = await getInvoiceIdsWithPendingTransactions(
    pendingInvoices.map((i) => i.id),
  );

  const inReviewInvoices = pendingInvoices.filter((i) => pendingTxInvoiceIds.has(i.id));
  const actionableInvoices = pendingInvoices.filter((i) => !pendingTxInvoiceIds.has(i.id));

  // Cuotas que volvieron a estar pendientes porque el admin rechazó el
  // comprobante. Antes reaparecían sin explicación ninguna.
  const rechazos = await getLatestRejectionsByInvoice(actionableInvoices.map((i) => i.id));

  // Pagos aprobados del historial: fecha, referencia y el comprobante que subió
  // el propio dueño. Sin esto, una cuota pagada solo decía "Pagado" y el
  // propietario no tenía con qué demostrarlo.
  const pagos = await getApprovedPaymentsByInvoice(paidInvoices.map((i) => i.id));
  const pagosLista = [...pagos.values()];
  const firmasComprobantes = await signStorageRefs(pagosLista.map((p) => p.receipt_url));
  const urlFirmadaPorTx = new Map(
    pagosLista.map((p, i) => [p.transaction_id, firmasComprobantes[i]]),
  );

  const inReviewTotal = inReviewInvoices.reduce((sum, i) => sum + Number(i.amount), 0);
  const actionableTotal = actionableInvoices.reduce((sum, i) => sum + Number(i.amount), 0);
  const pendingTotal = actionableTotal + inReviewTotal;
  const pendingTotalBs = pendingTotal * rate;
  const feeTotal = feeBreakdown.reduce((sum, f) => sum + Number(f.amount), 0);

  const lastPaid = paidInvoices[0];
  const nextDue = actionableInvoices[0];
  // La más antigua sin pagar puede estar ya vencida: entonces no es «próximo».
  const hoyVE = new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" });
  const nextDueVencida = !!nextDue && nextDue.due_date < hoyVE;

  // Último recibo emitido por unidad (prioriza recibos numerados con relación de gastos)
  // para dar un botón directo «Descargar recibo» en la cabecera de Pagos.
  const ultimoReciboPorUnidad = new Map<string, { id: string; description: string }>();
  for (const uId of unitIdsFiltrados) {
    const deUnidad = todasInvoices.filter((i) => i.unit_id === uId && i.status !== "cancelled");
    const numerado = deUnidad.find((i) => i.receipt_number != null);
    const elegido = numerado ?? deUnidad[0];
    if (elegido) {
      ultimoReciboPorUnidad.set(uId, { id: elegido.id, description: elegido.description });
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-5">
        <div>
          <span className="font-meta-loose text-cyan-ink">CUOTAS · ATRYUM</span>
          <h1 className="mt-4 font-display text-[clamp(1.75rem,3.5vw,2.5rem)] leading-[1.1] tracking-[-0.03em] text-marine-deep">
            Tu estado de <em className="font-editorial text-cyan-ink">cuenta</em>
          </h1>
          <div className="mt-3 flex flex-wrap gap-2">
            {unitIdsFiltrados.map((u) => {
              const rec = ultimoReciboPorUnidad.get(u);
              return rec ? (
                <Link
                  key={`rec-${u}`}
                  href={`/recibos/${rec.id}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-marine-deep px-3.5 text-[12.5px] font-medium text-frost hover:bg-marine-deep/90 transition-colors"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
                    <path d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 15.5h12" />
                  </svg>
                  {unitIdsFiltrados.length > 1
                    ? `Descargar recibo · ${etiquetaPorUnidad.get(u) ?? "Unidad"}`
                    : "Descargar recibo del mes"}
                </Link>
              ) : null;
            })}
            {unitIdsFiltrados.map((u) => (
              <Link
                key={u}
                href={`/estado-de-cuenta/${u}`}
                className="inline-flex h-8 items-center rounded-full border border-border px-3 text-[12.5px] font-medium text-marine-deep hover:bg-frost"
              >
                {unitIdsFiltrados.length > 1
                  ? `Estado de cuenta · ${etiquetaPorUnidad.get(u) ?? "Unidad"}`
                  : "Ver estado de cuenta"}
              </Link>
            ))}
          </div>
        </div>
        {rate > 0 && (
          <div className="text-right shrink-0">
            <p className="font-meta text-mute">TASA BCV</p>
            <p className="mt-1 font-display text-[20px] text-marine-deep">
              {bs(rate)}
              <span className="text-mute text-sm">/$</span>
            </p>
            <p className="font-meta text-mute">{rateData.effective_date}</p>
          </div>
        )}
      </div>

      <SelectorUnidades unidades={opcionesUnidades} actual={unidadActiva} basePath="/pagos" />

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="col-span-2 md:col-span-1 rounded-2xl bg-card border border-border p-5">
          <p className="font-meta text-mute">SALDO PENDIENTE</p>
          <p
            className={`mt-3 font-display text-[32px] leading-none tracking-[-0.02em] ${
              actionableTotal > 0 ? "text-marine-deep" : "text-cyan-ink"
            }`}
          >
            {usd(actionableTotal)}
          </p>
          {rate > 0 && actionableTotal > 0 && (
            <p className="mt-2 text-[13px] text-mute">{bs((actionableTotal * rate))}</p>
          )}
          {inReviewTotal > 0 && (
            <p className="mt-2 font-meta text-amber-700">
              {usd(inReviewTotal)} EN REVISIÓN
            </p>
          )}
          {pendingTotal === 0 && (
            <p className="mt-2 font-meta text-cyan-ink">AL DÍA</p>
          )}
          {saldoAFavor > 0 && (
            <p className="mt-3 rounded-lg bg-cyan/10 px-2.5 py-1.5 text-[13px] text-cyan-ink">
              Tienes <strong>{usd(saldoAFavor)}</strong> de saldo a favor. Se descuenta
              solo de tus próximas cuotas.
            </p>
          )}
        </div>
        <div className="rounded-2xl bg-card border border-border p-4 md:p-5 min-w-0">
          <p className="font-meta text-mute">ÚLTIMO PAGO</p>
          {lastPaid ? (
            <>
              <p className="mt-3 font-display text-[22px] md:text-[32px] leading-none tracking-[-0.02em] text-marine-deep tabular-nums">
                {usd(Number(lastPaid.amount))}
              </p>
              <p className="mt-2 text-[13px] text-mute truncate">
                {/* La cuota hermana del saldo a favor se llama "<concepto> · saldo a
                    favor"; dicho así parecía que el vecino había pagado un saldo. */}
                {lastPaid.description.endsWith(" · saldo a favor")
                  ? `${lastPaid.description.replace(/ · saldo a favor$/, "")} · con saldo a favor`
                  : lastPaid.description}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[15px] text-mute">Sin pagos</p>
          )}
        </div>
        <div className="rounded-2xl bg-card border border-border p-4 md:p-5 min-w-0">
          <p className={`font-meta ${nextDueVencida ? "text-ember-ink" : "text-mute"}`}>
            {nextDueVencida ? "VENCIDA DESDE" : "PRÓXIMO VENCIMIENTO"}
          </p>
          {nextDue ? (
            <>
              <p className="mt-3 font-display text-[22px] md:text-[28px] leading-none tracking-[-0.02em] text-marine-deep">
                {new Date(`${nextDue.due_date}T12:00:00Z`).toLocaleDateString("es", { day: "numeric", month: "long", timeZone: "UTC" })}
              </p>
              <p className="mt-2 text-[13px] text-mute">
                {usd(Number(nextDue.amount))}
                {rate > 0 ? ` · ${bs(Number(nextDue.amount) * rate)}` : ""}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[15px] text-mute">Sin pendientes</p>
          )}
        </div>
      </div>

      {/* Datos bancarios reales del condo (solo si hay invoices accionables) */}
      {actionableTotal > 0 && (
        <PaymentMethods
          accounts={bankAccounts}
          total={actionableTotal}
          rate={rate}
          pendingCount={actionableInvoices.length}
        />
      )}

      {/* Comprobantes en revisión */}
      {inReviewInvoices.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6">
          <div className="mb-4">
            <p className="font-meta text-amber-800">COMPROBANTES EN REVISIÓN</p>
            <p className="mt-2 text-[15px] font-medium text-amber-900">
              {inReviewInvoices.length} cuota{inReviewInvoices.length !== 1 ? "s" : ""} esperando
              aprobación del administrador
            </p>
            <p className="mt-1 text-[12px] text-amber-700/80">
              El admin del condominio revisará tu comprobante. El estado se actualiza en esta misma pantalla.
            </p>
          </div>
          <div className="space-y-3">
            {inReviewInvoices.map((invoice) => (
              <InvoiceRow
                key={invoice.id}
                invoice={invoice}
                rate={rate}
                today={hoy}
                inReview={true}
              />
            ))}
          </div>
        </div>
      )}

      {/* Comprobantes rechazados — lo primero que tiene que ver el residente,
          porque explica por qué le reapareció una deuda que creía resuelta. */}
      {rechazos.size > 0 && (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-6">
          <p className="font-meta text-destructive">
            COMPROBANTE{rechazos.size !== 1 ? "S" : ""} RECHAZADO{rechazos.size !== 1 ? "S" : ""}
          </p>
          <p className="mt-2 text-[15px] font-medium text-marine-deep">
            {rechazos.size === 1
              ? "El administrador no pudo confirmar uno de tus pagos"
              : `El administrador no pudo confirmar ${rechazos.size} de tus pagos`}
          </p>
          <ul className="mt-4 space-y-3">
            {actionableInvoices
              .filter((inv) => rechazos.has(inv.id))
              .map((inv) => {
                const r = rechazos.get(inv.id)!;
                return (
                  <li
                    key={inv.id}
                    className="rounded-xl bg-card border border-destructive/30 p-4"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <p className="text-[14px] font-medium text-marine-deep">
                        {inv.description}
                      </p>
                      <p className="font-mono text-[13px] text-mute tabular-nums">
                        {usd(Number(r.amount))}
                      </p>
                    </div>
                    <p className="mt-2 text-[14px] text-destructive">
                      {r.reason ?? "El administrador no indicó un motivo."}
                    </p>
                    {r.reviewed_at && (
                      <p className="mt-1 font-meta text-mute">
                        REVISADO EL{" "}
                        {new Date(r.reviewed_at).toLocaleDateString("es", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    )}
                  </li>
                );
              })}
          </ul>
          <p className="mt-4 text-[13px] text-mute">
            La cuota volvió a quedar pendiente. Puedes corregir lo que indica el
            motivo y volver a registrarla abajo.
          </p>
        </div>
      )}

      {/* Pendientes accionables (con selección múltiple) */}
      {actionableInvoices.length > 0 && (
        <div className="rounded-2xl bg-card border border-border p-6">
          <div className="mb-4">
            <p className="font-meta text-mute">CUOTAS PENDIENTES</p>
            <p className="mt-2 text-[15px] font-medium text-marine-deep">
              {actionableInvoices.length} pendiente{actionableInvoices.length !== 1 ? "s" : ""} de pago
            </p>
          </div>
          <PendingInvoices
            invoices={actionableInvoices}
            rate={rate}
            today={hoy}
            bankAccounts={bankAccounts}
          />
        </div>
      )}

      {/* Historial */}
      {paidInvoices.length > 0 && (
        <div className="rounded-2xl bg-card border border-border p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <p className="font-meta text-mute">HISTORIAL</p>
              <p className="mt-2 text-[15px] font-medium text-marine-deep">
                {paidInvoices.length} cuota{paidInvoices.length !== 1 ? "s" : ""} pagada{paidInvoices.length !== 1 ? "s" : ""}
              </p>
            </div>
          </div>
          <div className="space-y-3">
            {paidInvoices.map((invoice) => {
              const pago = pagos.get(invoice.id);
              return (
                <InvoiceRow
                  key={invoice.id}
                  invoice={invoice}
                  rate={rate}
                  today={hoy}
                  payment={
                    pago
                      ? {
                          transaction_id: pago.transaction_id,
                          paid_at: pago.paid_at,
                          reviewed_at: pago.reviewed_at,
                          payment_method: pago.payment_method,
                          reference: pago.reference,
                          receipt_url: urlFirmadaPorTx.get(pago.transaction_id) ?? null,
                          amount_bs: pago.amount_bs,
                          exchange_rate: pago.exchange_rate,
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Desglose */}
      {feeBreakdown.length > 0 && (
        <div className="rounded-2xl bg-card border border-border p-6">
          <p className="font-meta text-mute">DESGLOSE MENSUAL</p>
          <p className="mt-2 text-[15px] font-medium text-marine-deep mb-5">
            Referencia en USD · equivalente en Bs a tasa BCV
          </p>
          <div className="space-y-0">
            {feeBreakdown.map((fee) => (
              <div key={fee.id} className="flex items-center justify-between py-3 border-b border-border last:border-0">
                <span className="text-[14px] text-mute">{fee.concept}</span>
                <div className="text-right">
                  <span className="text-[14px] font-medium text-marine-deep">{usd(Number(fee.amount))}</span>
                  {rate > 0 && (
                    <span className="font-meta text-mute ml-3">
                      {bs((Number(fee.amount) * rate))}
                    </span>
                  )}
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between py-4 mt-1">
              <span className="text-[14px] font-medium text-marine-deep">Total</span>
              <div className="text-right">
                <span className="font-display text-[20px] text-marine-deep">{usd(feeTotal)}</span>
                {rate > 0 && (
                  <span className="font-meta text-mute ml-3">{bs((feeTotal * rate))}</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
