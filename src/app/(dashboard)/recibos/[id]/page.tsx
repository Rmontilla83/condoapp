import { notFound, redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminRole } from "@/lib/permissions";
import { fechaLarga, membreteDe, puedeVerUnidad } from "@/lib/documentos";
import { ETIQUETA_TIPO, numeroNotaCredito, numeroRecibo, pendienteDe } from "@/lib/cuotas";
import { bs, tasa, usd } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { todayInTimeZone } from "@/lib/utils";
import { Dato, Documento } from "@/components/documentos/documento";
import { EnviarDocumento } from "@/components/documentos/enviar-documento";
import { nombreDelMes, type CategoriaDeGasto } from "@/lib/cobranza/relacion-gastos";
import { extraerPagadoPor } from "@/lib/pagado-por";

/**
 * Recibo de condominio. Con su número correlativo y, por la migration 052,
 * inmutable: lo que dice este papel es lo que se emitió.
 */
export default async function ReciboPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) redirect("/login");

  const db = createAdminClient();
  const { data: r } = await db
    .from("invoices")
    .select("id, organization_id, unit_id, receipt_number, description, kind, amount, reserve_amount, contingency_amount, paid_amount, currency, exchange_rate, amount_bs, due_date, status, created_at, relacion_id, units(unit_number, block, aliquot)")
    .eq("id", id)
    .maybeSingle();
  if (!r || !(await puedeVerUnidad(profile, r.unit_id as string))) notFound();

  const [membrete, { data: pagos }, { data: nota }, { data: miembrosUnidad }, { data: gruposOrg }] = await Promise.all([
    membreteDe(r.organization_id as string),
    db
      .from("transactions")
      .select("id, amount, payment_method, reference, paid_at, reviewed_at, exchange_rate, amount_bs, notes")
      .eq("invoice_id", id)
      .eq("status", "approved")
      .order("paid_at"),
    db.from("credit_notes").select("number, reason, created_at").eq("invoice_id", id).maybeSingle(),
    db
      .from("unit_members")
      .select("role, profiles(full_name, phone)")
      .eq("unit_id", r.unit_id as string)
      .in("role", ["owner", "tenant"])
      .eq("active", true),
    db
      .from("charge_groups")
      .select("name, aliquot, charge_group_members(unit_id, weight)")
      .eq("organization_id", r.organization_id as string)
      .eq("active", true)
      .not("aliquot", "is", null),
  ]);
  const u = (Array.isArray(r.units) ? r.units[0] : r.units) as { unit_number: string; block: string | null; aliquot: number | null } | null;
  const extraerPerfil = (m: { profiles: unknown }) =>
    (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as { full_name: string | null; phone?: string | null } | null;
  const perfilesDuenos = (miembrosUnidad ?? [])
    .filter((m) => m.role === "owner")
    .map(extraerPerfil)
    .filter((p): p is { full_name: string | null; phone?: string | null } => Boolean(p));
  const propietarios = perfilesDuenos
    .map((p) => p.full_name)
    .filter(Boolean)
    .join(", ");
  const inquilinos = (miembrosUnidad ?? [])
    .filter((m) => m.role === "tenant")
    .map(extraerPerfil)
    .map((p) => p?.full_name)
    .filter(Boolean)
    .join(", ");
  const telefonoDueno = perfilesDuenos.find((p) => p.phone)?.phone ?? null;

  // La relación de gastos que se cobró en este recibo, guardada al emitirlo.
  const { data: relacion } = r.relacion_id
    ? await db.from("relaciones_de_cobro").select("expense_month, total_gastos, reserve_pct, contingency_pct, detalle").eq("id", r.relacion_id as string).maybeSingle()
    : { data: null };
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const base = r2(Number(r.amount) - Number(r.reserve_amount ?? 0) - Number(r.contingency_amount ?? 0));
  const totalGastos = Number(relacion?.total_gastos ?? 0);
  // La parte de esta unidad en los gastos del mes: lo que se le cobró entre lo que se gastó.
  const parte = totalGastos > 0 ? base / totalGastos : 0;
  const categorias = (relacion?.detalle ?? []) as CategoriaDeGasto[];
  const pct = (n: number) => `${Number(n).toLocaleString("es-VE", { maximumFractionDigits: 3 })} %`;

  // Si la unidad pertenece a un grupo con alícuota propia (ej. Marina) y el recibo lo incluye:
  const extraGrupos = (gruposOrg ?? [])
    .map((g) => {
      const miembros = (g.charge_group_members ?? []) as { unit_id: string; weight: number }[];
      const sumW = miembros.reduce((s, m) => s + (Number(m.weight) > 0 ? Number(m.weight) : 0), 0);
      const mio = miembros.find((m) => m.unit_id === (r.unit_id as string));
      const pctGrupo = sumW > 0 && mio && Number(mio.weight) > 0 ? (Number(g.aliquot) * Number(mio.weight)) / sumW : 0;
      return { nombre: g.name as string, pct: pctGrupo };
    })
    .filter((g) => g.pct > 0);
  const incluyeGrupos =
    extraGrupos.length > 0 &&
    u?.aliquot != null &&
    totalGastos > 0 &&
    parte * 100 > Number(u.aliquot) + 0.001;

  const hoy = todayInTimeZone(membrete.timezone);
  const pendiente = r.status === "cancelled" ? 0 : pendienteDe(r);
  const vencido = pendiente > 0 && (r.due_date as string) < hoy;
  const sello =
    r.status === "cancelled"
      ? { texto: "Anulado", tono: "anulado" as const }
      : r.status === "paid"
        ? { texto: "Pagado", tono: "bien" as const }
        : vencido
          ? { texto: "Vencido", tono: "alerta" as const }
          : null;
  const apertura = r.kind === "opening";
  const esAdmin = isAdminRole(profile);
  const volver = esAdmin
    ? { href: `/admin/cuentas/${r.unit_id as string}`, texto: "Cuenta de la unidad" }
    : { href: "/pagos", texto: "Pagos" };
  const basePortal = process.env.NEXT_PUBLIC_PORTAL_URL ?? "https://portal.atryum.net";
  const etiquetaUnidad = u ? `${u.block ? `${u.block} · ` : ""}${u.unit_number}` : "tu unidad";
  const mensajeWa = [
    `Hola${propietarios ? ` ${propietarios}` : ""}, te compartimos tu recibo de ${membrete.nombre} (${etiquetaUnidad}):`,
    `• ${r.description as string}`,
    `• Monto: ${usd(Number(r.amount))} USD${r.amount_bs != null ? ` (${bs(Number(r.amount_bs))})` : ""}`,
    `• Vence: ${fechaLarga(r.due_date as string)}`,
    `Ver recibo completo y pagar: ${basePortal}/recibos/${r.id as string}`,
  ].join("\n");

  return (
    <Documento
      membrete={membrete}
      tipo={apertura ? "Saldo anterior" : "Recibo de condominio"}
      numero={apertura ? undefined : numeroRecibo(r.receipt_number as number)}
      fecha={`Emitido el ${fechaLarga(r.created_at as string, membrete.timezone)}`}
      volver={volver}
      acciones={
        esAdmin && r.status !== "cancelled" ? (
          <EnviarDocumento tipo="recibo" id={r.id as string} telefono={telefonoDueno} mensajeWa={mensajeWa} />
        ) : undefined
      }
      sello={sello}
      pie={
        apertura
          ? "Deuda registrada al empezar con Atryum, según la planilla de cuentas por cobrar de la administración."
          : "Conforme al artículo 14 de la Ley de Propiedad Horizontal, la liquidación de gastos de condominio tiene fuerza ejecutiva. Este recibo no admite enmiendas: si hubo un error, se anula con una nota de crédito."
      }
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-4">
        <Dato etiqueta="UNIDAD">{u ? `${u.block ? `${u.block} · ` : ""}${u.unit_number}` : "—"}</Dato>
        <Dato etiqueta="PROPIETARIO">{propietarios || "—"}</Dato>
        {inquilinos && <Dato etiqueta="INQUILINO">{inquilinos}</Dato>}
        {u?.aliquot != null && (
          <Dato etiqueta="ALÍCUOTA">
            {Number(u.aliquot).toLocaleString("es-VE", { maximumFractionDigits: 6 })} %
            {incluyeGrupos && (
              <span className="block text-[11px] font-normal text-mute">
                + {extraGrupos.map((g) => `${g.pct.toLocaleString("es-VE", { maximumFractionDigits: 6 })} % ${g.nombre}`).join(", ")}
              </span>
            )}
          </Dato>
        )}
        <Dato etiqueta="TIPO">{ETIQUETA_TIPO[r.kind as string] ?? "Cuota"}</Dato>
        <Dato etiqueta="VENCE">{fechaLarga(r.due_date as string)}</Dato>
        <Dato etiqueta="MONEDA">{r.currency as string}</Dato>
      </dl>

      <div className="mt-7 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 print:overflow-visible">
      <table className="w-full text-[13.5px] sm:text-[14px]">
        <thead>
          <tr className="border-b border-marine-deep/30 text-left text-[11px] uppercase tracking-[0.06em] text-mute">
            <th className="py-2 pr-3 font-medium">Concepto</th>
            <th className="py-2 text-right font-medium whitespace-nowrap">Monto</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-border">
            <td className="py-3 pr-3">
              {r.description as string}
              {Number(r.reserve_amount ?? 0) > 0 && (
                <span className="block text-[12px] text-mute">Incluye {usd(Number(r.reserve_amount))} para el fondo de reserva</span>
              )}
              {Number(r.contingency_amount ?? 0) > 0 && (
                <span className="block text-[12px] text-mute">Incluye {usd(Number(r.contingency_amount))} para el fondo de contingencia</span>
              )}
            </td>
            <td className="py-3 text-right tabular-nums whitespace-nowrap">{usd(Number(r.amount))}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td className="pt-3 pr-3 text-right font-meta text-mute">TOTAL DEL RECIBO</td>
            <td className="pt-3 text-right font-display text-[19px] sm:text-[20px] tabular-nums whitespace-nowrap">{usd(Number(r.amount))}</td>
          </tr>
          {r.exchange_rate != null && r.amount_bs != null && (
            <tr>
              <td className="pt-1 pr-3 text-right text-[12px] text-mute">Equivalente a la tasa BCV de emisión ({tasa(Number(r.exchange_rate))})</td>
              <td className="pt-1 text-right text-[13px] tabular-nums text-mute whitespace-nowrap">{bs(Number(r.amount_bs))}</td>
            </tr>
          )}
        </tfoot>
      </table>
      </div>

      {relacion && categorias.length > 0 && (
        <section className="mt-8">
          <p className="font-meta text-mute">RELACIÓN DE GASTOS DE {nombreDelMes((relacion.expense_month as string).slice(0, 7)).toUpperCase()}</p>
          <p className="mt-1 text-[12px] text-mute">
            Cada gasto del mes y la parte que le corresponde a esta unidad ({(parte * 100).toLocaleString("es-VE", { maximumFractionDigits: 4 })} % del total).
          </p>
          <div className="mt-3 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 print:overflow-visible">
          <table className="w-full text-[12px] sm:text-[12.5px]">
            <thead>
              <tr className="border-b border-marine-deep/30 text-left text-[10.5px] sm:text-[11px] uppercase tracking-[0.06em] text-mute">
                <th className="py-2 pr-2 font-medium">Descripción del gasto</th>
                <th className="py-2 text-right font-medium whitespace-nowrap">Monto</th>
                <th className="py-2 pl-2.5 sm:pl-4 text-right font-medium whitespace-nowrap">Su cuota</th>
              </tr>
            </thead>
            {categorias.map((c, i) => (
              <tbody key={i}>
                {/* La categoría puede partirse entre hojas; su título no se queda solo al pie. */}
                <tr className="break-after-avoid border-b border-border bg-frost/60 font-semibold">
                  <td className="px-1.5 sm:px-2 py-1.5">{c.nombre}</td>
                  <td className="py-1.5 text-right tabular-nums whitespace-nowrap">{usd(c.total)}</td>
                  <td className="py-1.5 pl-2.5 sm:pl-4 pr-1.5 sm:pr-2 text-right tabular-nums whitespace-nowrap">{usd(r2(c.total * parte))}</td>
                </tr>
                {c.lineas.map((l, j) => (
                  <tr key={j} className="border-b border-border/60">
                    <td className="py-1 pl-2.5 sm:pl-5 pr-2">
                      {l.proveedor ? `${l.proveedor}: ` : ""}
                      {l.descripcion}
                    </td>
                    <td className="py-1 text-right tabular-nums whitespace-nowrap">{usd(l.monto)}</td>
                    <td className="py-1 pl-2.5 sm:pl-4 pr-1.5 sm:pr-2 text-right tabular-nums whitespace-nowrap">{usd(r2(l.monto * parte))}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className="border-t border-marine-deep/30">
                <td className="py-1.5 pr-2 font-medium">Total de gastos del mes</td>
                <td className="py-1.5 text-right tabular-nums whitespace-nowrap">{usd(totalGastos)}</td>
                <td className="py-1.5 pl-2.5 sm:pl-4 pr-1.5 sm:pr-2 text-right tabular-nums whitespace-nowrap">{usd(base)}</td>
              </tr>
              {Number(r.reserve_amount ?? 0) > 0 && (
                <tr>
                  <td className="py-1 pr-2">Fondo de reserva ({pct(Number(relacion.reserve_pct))})</td>
                  <td className="py-1 text-right tabular-nums whitespace-nowrap">{usd(r2((totalGastos * Number(relacion.reserve_pct)) / 100))}</td>
                  <td className="py-1 pl-2.5 sm:pl-4 pr-1.5 sm:pr-2 text-right tabular-nums whitespace-nowrap">{usd(Number(r.reserve_amount))}</td>
                </tr>
              )}
              {Number(r.contingency_amount ?? 0) > 0 && (
                <tr>
                  <td className="py-1 pr-2">Fondo de contingencia ({pct(Number(relacion.contingency_pct))})</td>
                  <td className="py-1 text-right tabular-nums whitespace-nowrap">{usd(r2((totalGastos * Number(relacion.contingency_pct)) / 100))}</td>
                  <td className="py-1 pl-2.5 sm:pl-4 pr-1.5 sm:pr-2 text-right tabular-nums whitespace-nowrap">{usd(Number(r.contingency_amount))}</td>
                </tr>
              )}
              <tr className="border-t border-marine-deep/30 font-semibold">
                <td className="py-1.5 pr-2">Total de gastos comunes</td>
                <td className="py-1.5 text-right tabular-nums whitespace-nowrap">
                  {usd(r2(totalGastos * (1 + (Number(r.reserve_amount ?? 0) > 0 ? Number(relacion.reserve_pct) : 0) / 100 + (Number(r.contingency_amount ?? 0) > 0 ? Number(relacion.contingency_pct) : 0) / 100)))}
                </td>
                <td className="py-1.5 pl-2.5 sm:pl-4 pr-1.5 sm:pr-2 text-right tabular-nums whitespace-nowrap">{usd(Number(r.amount))}</td>
              </tr>
            </tfoot>
          </table>
          </div>
        </section>
      )}

      {(pagos ?? []).length > 0 && (
        <section className="mt-8">
          <p className="font-meta text-mute">PAGOS APLICADOS</p>
          <div className="mt-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 print:overflow-visible">
          <table className="w-full text-[13px]">
            <tbody>
              {(pagos ?? []).map((p, i) => (
                <tr key={i} className="border-b border-border">
                  <td className="py-2 pr-2 whitespace-nowrap">{fechaLarga(p.paid_at as string, membrete.timezone)}</td>
                  <td className="py-2 pr-2">
                    {PAYMENT_METHOD_LABELS[p.payment_method as string] ?? "Pago"}
                    {p.reference && p.payment_method !== "credit" ? ` · Ref. ${p.reference as string}` : ""}
                    {extraerPagadoPor(p.notes as string | null) ? (
                      <span className="block text-[11.5px] text-mute">
                        Pagado por: {extraerPagadoPor(p.notes as string | null)}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-right tabular-nums whitespace-nowrap">
                    {usd(Number(p.amount))}
                    {p.amount_bs != null && p.payment_method !== "credit" && (
                      <span className="block text-[11px] text-mute">
                        {bs(Number(p.amount_bs))}
                        {p.exchange_rate != null ? ` a ${tasa(Number(p.exchange_rate))}` : ""}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pl-3 text-right whitespace-nowrap print:hidden">
                    {p.payment_method !== "credit" && (
                      <a href={`/pagos/comprobante/${p.id as string}`} className="text-[12px] font-medium text-cyan-ink hover:underline">
                        Comprobante
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-frost px-4 py-3">
          <p className="font-meta text-mute">ABONADO</p>
          <p className="mt-1 font-display text-[18px] tabular-nums">{usd(Number(r.paid_amount ?? 0))}</p>
        </div>
        <div className={`rounded-xl px-4 py-3 ${pendiente > 0 ? "bg-ember/10" : "bg-emerald-50"}`}>
          <p className="font-meta text-mute">SALDO PENDIENTE</p>
          <p className={`mt-1 font-display text-[18px] tabular-nums ${pendiente > 0 ? "text-ember-ink" : "text-emerald-700"}`}>{usd(pendiente)}</p>
        </div>
      </div>

      {nota && (
        <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
          Anulado con la nota de crédito <strong>{numeroNotaCredito(nota.number as number)}</strong> el{" "}
          {fechaLarga(nota.created_at as string, membrete.timezone)}. Motivo: {nota.reason as string}
        </p>
      )}
      {pendiente > 0 && (
        <p className="mt-6 text-[13px] text-mute">Para pagar o reportar tu pago: portal.atryum.net → Pagos.</p>
      )}
    </Documento>
  );
}
