import { notFound, redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminRole } from "@/lib/permissions";
import { fechaLarga, membreteDe, puedeVerUnidad } from "@/lib/documentos";
import { numeroRecibo, pendienteDe } from "@/lib/cuotas";
import { bs, tasa, usd } from "@/lib/format";
import { montoEnLetras } from "@/lib/letras";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { todayInTimeZone } from "@/lib/utils";
import { estadoDeCuenta } from "@/lib/contabilidad/estado-cuenta";
import { Dato, Documento } from "@/components/documentos/documento";
import { EnviarDocumento } from "@/components/documentos/enviar-documento";
import { extraerPagadoPor } from "@/lib/pagado-por";

type Fila = {
  id: string;
  amount: number;
  amount_bs: number | null;
  exchange_rate: number | null;
  payment_method: string;
  reference: string | null;
  paid_at: string;
  created_at: string;
  status: string;
  rejection_reason: string | null;
  payment_group_id: string | null;
  notes: string | null;
  paid_by: string | null;
  profiles: { full_name: string | null } | { full_name: string | null }[] | null;
  invoices: { id: string; unit_id: string; organization_id: string; description: string; receipt_number: number | null; amount: number; paid_amount: number | null; status: string } | null;
};

const CAMPOS =
  "id, amount, amount_bs, exchange_rate, payment_method, reference, paid_at, created_at, status, rejection_reason, payment_group_id, notes, paid_by, profiles:paid_by(full_name), invoices!inner(id, unit_id, organization_id, description, receipt_number, amount, paid_amount, status)";

/**
 * Comprobante de pago: lo que el condominio recibió en UN pago, con sus
 * bolívares y su tasa, los recibos que cubrió y lo que la unidad queda
 * debiendo. A diferencia de la constancia, sale también cuando el pago es un
 * abono que no completa el recibo.
 */
export default async function ComprobantePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) redirect("/login");

  const db = createAdminClient();
  const { data: base } = await db.from("transactions").select(CAMPOS).eq("id", id).maybeSingle<Fila>();
  const recibo = base?.invoices ?? null;
  if (!base || !recibo || base.payment_method === "credit") notFound();
  const anulado = base.status === "rejected" && (base.rejection_reason ?? "").startsWith("Abono anulado");
  if (base.status !== "approved" && !anulado) notFound();
  if (!(await puedeVerUnidad(profile, recibo.unit_id))) notFound();

  // Las demás filas del mismo pago: un pago puede cubrir varios recibos.
  let consulta = db.from("transactions").select(CAMPOS).eq("invoices.unit_id", recibo.unit_id).eq("status", base.status).neq("payment_method", "credit");
  consulta = base.payment_group_id
    ? consulta.eq("payment_group_id", base.payment_group_id)
    : consulta.eq("paid_at", base.paid_at).eq("created_at", base.created_at).eq("payment_method", base.payment_method);
  const { data: grupo } = await consulta.returns<Fila[]>();
  const filas = (grupo ?? []).filter((f) => f.invoices && (base.payment_group_id || f.reference === base.reference));
  if (!filas.some((f) => f.id === base.id)) filas.push(base);
  filas.sort((a, b) => (a.invoices!.receipt_number ?? 0) - (b.invoices!.receipt_number ?? 0) || a.invoices!.description.localeCompare(b.invoices!.description));

  const [membrete, cuenta, { data: unidad }, { data: miembrosUnidad }] = await Promise.all([
    membreteDe(recibo.organization_id),
    estadoDeCuenta(db, recibo.unit_id),
    db.from("units").select("unit_number, block").eq("id", recibo.unit_id).maybeSingle(),
    db.from("unit_members").select("profile_id, role, profiles(full_name, phone)").eq("unit_id", recibo.unit_id).in("role", ["owner", "tenant"]).eq("active", true),
  ]);
  const telefonoDueno =
    (miembrosUnidad ?? [])
      .filter((d) => d.role === "owner")
      .map((d) => ((Array.isArray(d.profiles) ? d.profiles[0] : d.profiles) as { phone?: string | null } | null)?.phone)
      .find(Boolean) ?? null;
  const hoy = todayInTimeZone(membrete.timezone);
  // Si el pago fue mayor que lo pendiente, el resto quedó como saldo a favor.
  const { data: adelanto } = base.payment_group_id
    ? await db.from("unit_credits").select("amount, amount_bs, note").eq("payment_group_id", base.payment_group_id).eq("kind", "deposit").maybeSingle()
    : { data: null };
  const aFavor = Number(adelanto?.amount ?? 0);
  const total = Math.round((filas.reduce((s, f) => s + Number(f.amount), 0) + aFavor) * 100) / 100;
  const conBs = filas.every((f) => f.amount_bs != null) && (aFavor <= 0 || adelanto?.amount_bs != null);
  const totalBs = conBs ? Math.round((filas.reduce((s, f) => s + Number(f.amount_bs), 0) + Number(adelanto?.amount_bs ?? 0)) * 100) / 100 : null;
  const tasaPago = base.exchange_rate != null ? Number(base.exchange_rate) : null;
  const propietarios = (cuenta?.propietarios ?? []).map((p) => p.nombre).filter(Boolean).join(", ");
  // Quién realizó efectivamente el pago (inquilino o tercero): primero etiqueta explícita,
  // y si fue reportado desde la app por un inquilino de la unidad, su nombre de perfil.
  const pagadoPorNota =
    filas.map((f) => extraerPagadoPor(f.notes)).find(Boolean) ??
    extraerPagadoPor((adelanto?.note as string | null) ?? null);
  const rolesDelPagador = base.paid_by
    ? (miembrosUnidad ?? []).filter((m) => m.profile_id === base.paid_by).map((m) => m.role as string)
    : [];
  const nombrePagadorPerfil = (
    (Array.isArray(base.profiles) ? base.profiles[0] : base.profiles) as { full_name?: string | null } | null
  )?.full_name?.trim() || null;
  const pagadoPor =
    pagadoPorNota ??
    (rolesDelPagador.length > 0 && rolesDelPagador.every((r) => r === "tenant") ? nombrePagadorPerfil : null);
  const etiquetaUnidad = unidad ? `${unidad.block ? `${unidad.block as string} · ` : ""}${unidad.unit_number as string}` : "—";
  const conceptos = [...filas.map((f) => f.invoices!.description), ...(aFavor > 0 ? ["saldo a favor para el próximo recibo"] : [])].join("; ");
  const esAdmin = isAdminRole(profile);
  const volver = esAdmin
    ? { href: `/admin/cuentas/${recibo.unit_id}`, texto: "Cuenta de la unidad" }
    : { href: "/pagos", texto: "Pagos" };
  const basePortal = process.env.NEXT_PUBLIC_PORTAL_URL ?? "https://portal.atryum.net";
  const mensajeWa = [
    `Hola${propietarios ? ` ${propietarios}` : ""}, te compartimos tu comprobante de pago de ${membrete.nombre} (${etiquetaUnidad}):`,
    ...(pagadoPor ? [`• Pagado por: ${pagadoPor}`] : []),
    `• Monto recibido: ${usd(total)} USD${totalBs != null ? ` (${bs(totalBs)})` : ""}`,
    `• Concepto: ${conceptos}`,
    `• Fecha: ${fechaLarga(base.paid_at, membrete.timezone)}`,
    `Ver comprobante: ${basePortal}/pagos/comprobante/${base.id}`,
  ].join("\n");

  return (
    <Documento
      membrete={membrete}
      tipo="Comprobante de pago"
      numero={base.id.slice(0, 8).toUpperCase()}
      fecha={`Pago del ${fechaLarga(base.paid_at, membrete.timezone)}`}
      volver={volver}
      acciones={
        esAdmin && !anulado ? (
          <EnviarDocumento tipo="comprobante" id={base.id} telefono={telefonoDueno} mensajeWa={mensajeWa} />
        ) : undefined
      }
      sello={anulado ? { texto: "Anulado", tono: "anulado" } : null}
      pie="Este comprobante deja constancia de un pago recibido y aplicado por la administración. Los bolívares se calculan con la tasa oficial del BCV del día del pago."
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
        <Dato etiqueta="UNIDAD">{etiquetaUnidad}</Dato>
        <Dato etiqueta="PROPIETARIO">{propietarios || "—"}</Dato>
        <Dato etiqueta="REGISTRADO EL">{fechaLarga(base.created_at, membrete.timezone)}</Dato>
        {pagadoPor && <Dato etiqueta="PAGADO POR">{pagadoPor}</Dato>}
      </dl>

      <p className="mt-7 text-[15px] leading-relaxed">
        Hemos recibido
        {pagadoPor ? (
          <>
            {" "}de <strong>{pagadoPor}</strong>
            {propietarios ? (
              <> (por cuenta del propietario <strong>{propietarios}</strong>)</>
            ) : null}
          </>
        ) : propietarios ? (
          <> de <strong>{propietarios}</strong></>
        ) : null}
        , por la unidad <strong>{etiquetaUnidad}</strong>, la cantidad de{" "}
        <strong>
          {montoEnLetras(total)} ({usd(total)})
        </strong>
        , por concepto de: {conceptos}.
      </p>

      <div className="mt-7 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 print:overflow-visible">
      <table className="w-full text-[13px] sm:text-[14px]">
        <thead>
          <tr className="border-b border-marine-deep/30 text-left text-[11px] uppercase tracking-[0.06em] text-mute">
            <th className="py-2 pr-3 font-medium whitespace-nowrap">Forma de pago</th>
            <th className="py-2 pr-3 font-medium whitespace-nowrap">Fecha</th>
            <th className="py-2 pr-3 font-medium whitespace-nowrap">Referencia</th>
            <th className="py-2 pr-3 text-right font-medium whitespace-nowrap">Monto</th>
            <th className="py-2 text-right font-medium whitespace-nowrap">Bolívares</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-border">
            <td className="py-3 pr-3 whitespace-nowrap">{PAYMENT_METHOD_LABELS[base.payment_method] ?? "Pago"}</td>
            <td className="py-3 pr-3 whitespace-nowrap">{fechaLarga(base.paid_at, membrete.timezone)}</td>
            <td className="py-3 pr-3 font-mono text-[13px] whitespace-nowrap">{base.reference || "—"}</td>
            <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">{usd(total)}</td>
            <td className="py-3 text-right tabular-nums whitespace-nowrap">{totalBs != null ? bs(totalBs) : "—"}</td>
          </tr>
        </tbody>
      </table>
      </div>
      {totalBs != null && tasaPago != null && (
        <p className="mt-2 text-[13px] text-mute">
          Son {bs(totalBs)} a la tasa BCV de {tasa(tasaPago)} Bs por dólar, la del día del pago.
        </p>
      )}

      <section className="mt-8">
        <p className="font-meta text-mute">RECIBOS QUE CUBRE ESTE PAGO</p>
        <div className="mt-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 print:overflow-visible">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-marine-deep/30 text-left text-[11px] uppercase tracking-[0.06em] text-mute">
              <th className="py-2 pr-3 font-medium whitespace-nowrap">Recibo</th>
              <th className="py-2 pr-3 font-medium">Concepto</th>
              <th className="py-2 pr-3 text-right font-medium whitespace-nowrap">Aplicado</th>
              <th className="py-2 text-right font-medium whitespace-nowrap">Queda pendiente</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id} className="border-b border-border">
                <td className="py-2 pr-3 whitespace-nowrap font-mono text-[12px]">{numeroRecibo(f.invoices!.receipt_number)}</td>
                <td className="py-2 pr-3 min-w-[160px]">{f.invoices!.description}</td>
                <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{usd(Number(f.amount))}</td>
                <td className="py-2 text-right tabular-nums whitespace-nowrap">{f.invoices!.status === "cancelled" ? "—" : usd(pendienteDe(f.invoices!))}</td>
              </tr>
            ))}
            {aFavor > 0 && (
              <tr className="border-b border-border">
                <td className="py-2 pr-3 whitespace-nowrap font-mono text-[12px]">Saldo a favor</td>
                <td className="py-2 pr-3 min-w-[160px]">Se descuenta del próximo recibo de la unidad</td>
                <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{usd(aFavor)}</td>
                <td className="py-2 text-right tabular-nums whitespace-nowrap">—</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2} className="pt-3 pr-3 text-right font-meta text-mute whitespace-nowrap">TOTAL PAGADO</td>
              <td className="pt-3 pr-3 text-right font-display text-[17px] sm:text-[18px] tabular-nums whitespace-nowrap">{usd(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
        </div>
      </section>

      {anulado ? (
        <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">{base.rejection_reason}</p>
      ) : (
        cuenta && (
          <p className="mt-6 rounded-xl bg-frost px-4 py-3 text-[14px]">
            La deuda pendiente de la unidad {etiquetaUnidad} al {fechaLarga(hoy)} es de <strong>{usd(cuenta.deuda)}</strong>.
          </p>
        )
      )}

      <div className="mt-14 w-64 border-t border-marine-deep/50 pt-2 text-center text-[12px] text-mute">Firma y sello de la administración</div>
    </Documento>
  );
}
