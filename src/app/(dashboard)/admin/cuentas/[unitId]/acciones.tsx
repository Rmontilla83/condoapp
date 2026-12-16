"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { bs, tasa as fmtTasa, usd } from "@/lib/format";
import { anularAbono, anularRecibo, cerrarConvenio, crearConvenio, reemitirRecibo, registrarPagoRecibido, tasaDelDia } from "../actions";

const campo = "h-10 w-full rounded-lg border border-border bg-background px-3 text-[15px] md:text-[14px]";
const etiqueta = "text-[13px] font-medium text-marine-deep";

function Aviso({ error, ok }: { error?: string | null; ok?: string | null }) {
  if (error) return <p className="rounded-lg bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{error}</p>;
  if (ok) return <p className="rounded-lg bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">{ok}</p>;
  return null;
}

export interface PendienteRevision {
  id: string;
  amount: number;
  reference: string | null;
  concepto: string;
}

export function AccionesCuenta({
  unitId,
  hoy,
  deudaVencida,
  tieneConvenio,
  pendientesRevision = [],
  inquilinos = [],
}: {
  unitId: string;
  hoy: string;
  deudaVencida: number;
  tieneConvenio: boolean;
  pendientesRevision?: PendienteRevision[];
  inquilinos?: string[];
}) {
  return (
    <>
      <RegistrarPago unitId={unitId} hoy={hoy} pendientesRevision={pendientesRevision} inquilinos={inquilinos} />
      {!tieneConvenio && deudaVencida > 0 && <NuevoConvenio unitId={unitId} hoy={hoy} deudaVencida={deudaVencida} />}
    </>
  );
}

function RegistrarPago({
  unitId,
  hoy,
  pendientesRevision = [],
  inquilinos = [],
}: {
  unitId: string;
  hoy: string;
  pendientesRevision?: PendienteRevision[];
  inquilinos?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [comprobante, setComprobante] = useState<string | null>(null);
  const [metodo, setMetodo] = useState("transfer");
  const [moneda, setMoneda] = useState<"USD" | "VES">("VES");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [tasa, setTasa] = useState<number | null>(null);
  const [confirmarConPendientes, setConfirmarConPendientes] = useState(false);
  const [confirmarMontoAlto, setConfirmarMontoAlto] = useState(false);
  const [pagadoPor, setPagadoPor] = useState("");

  // La equivalencia se calcula con la tasa BCV del día del pago, no con la de hoy.
  useEffect(() => {
    if (!open) return;
    let vigente = true;
    tasaDelDia(fecha).then((r) => {
      if (vigente) setTasa(r.tasa);
    });
    return () => {
      vigente = false;
    };
  }, [open, fecha]);

  const valor = Number(monto.replace(/\s/g, "").replace(",", "."));
  const montoSospechosoUsd = moneda === "USD" && valor >= 3000;
  const equivalencia =
    valor > 0 && tasa
      ? moneda === "VES"
        ? `Equivale a ${usd(Math.round((valor / tasa) * 100) / 100)}`
        : `Equivale a ${bs(Math.round(valor * tasa * 100) / 100)}`
      : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) {
          setError(null);
          setMoneda("VES");
          setConfirmarConPendientes(false);
          setConfirmarMontoAlto(false);
          setPagadoPor("");
          if (ok) window.location.reload();
        }
      }}
    >
      <DialogTrigger render={<Button />}>Registrar pago recibido</DialogTrigger>
      <DialogContent className="sm:max-w-md max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar pago recibido</DialogTitle>
          <DialogDescription>
            Un pago que llegó a la administración sin reporte del vecino. Se aplica a los recibos más antiguos; si sobra,
            queda como saldo a favor. Si te pagaron en bolívares, escribe los bolívares exactos del comprobante.
          </DialogDescription>
        </DialogHeader>
        {ok ? (
          <div className="space-y-4">
            <Aviso ok={ok} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => window.location.reload()}>Listo</Button>
              {comprobante && (
                <Link
                  href={`/pagos/comprobante/${comprobante}`}
                  className="inline-flex h-9 items-center rounded-lg border border-border px-3.5 text-[13px] font-medium text-marine-deep hover:bg-frost"
                >
                  Ver el comprobante de pago
                </Link>
              )}
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            action={(fd) => {
              fd.set("unit_id", unitId);
              if (confirmarConPendientes) fd.set("confirmar_con_pendientes", "1");
              if (confirmarMontoAlto) fd.set("confirmar_monto_alto", "1");
              setError(null);
              start(async () => {
                const r = await registrarPagoRecibido(fd);
                if ("error" in r) setError(r.error);
                else {
                  setComprobante(r.comprobante ?? null);
                  setOk(r.mensaje ?? "Pago registrado.");
                }
              });
            }}
          >
            {pendientesRevision.length > 0 && (
              <div role="alert" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[12.5px] text-amber-950">
                <p className="font-semibold">
                  ¡Ojo! Esta unidad tiene {pendientesRevision.length} comprobante{pendientesRevision.length > 1 ? "s" : ""} reportado{pendientesRevision.length > 1 ? "s" : ""} por aprobar:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[12px]">
                  {pendientesRevision.map((p) => (
                    <li key={p.id}>
                      {p.concepto} · <strong>{usd(p.amount)}</strong>
                      {p.reference ? ` · Ref. ${p.reference}` : ""}
                    </li>
                  ))}
                </ul>
                <p>
                  Si registras un pago manual ahora sin aprobar o rechazar esos comprobantes primero, el sistema los saltará y mandará este pago a <strong>Saldo a favor</strong>.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Link
                    href="/admin"
                    onClick={() => setOpen(false)}
                    className="font-semibold text-marine-deep underline hover:text-cyan-ink"
                  >
                    Ir a Comprobantes por aprobar →
                  </Link>
                </div>
                <label className="flex items-start gap-2 pt-1 text-[12px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmarConPendientes}
                    onChange={(e) => setConfirmarConPendientes(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-marine-deep"
                  />
                  <span>Es un pago distinto / adelanto y quiero registrarlo igual.</span>
                </label>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className={etiqueta}>Recibido en</span>
                <select
                  name="moneda"
                  value={moneda}
                  onChange={(e) => {
                    setMoneda(e.target.value as "USD" | "VES");
                    setConfirmarMontoAlto(false);
                  }}
                  className={campo}
                >
                  <option value="VES">Bolívares</option>
                  <option value="USD">Dólares</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className={etiqueta}>Fecha del pago</span>
                <input name="fecha" type="date" required max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} className={campo} />
              </label>
            </div>
            <label className="block space-y-1">
              <span className={etiqueta}>{moneda === "VES" ? "Monto en bolívares, como salió en el banco" : "Monto en dólares"}</span>
              <input
                name="monto"
                inputMode="decimal"
                required
                value={monto}
                onChange={(e) => {
                  setMonto(e.target.value);
                  setConfirmarMontoAlto(false);
                }}
                className={campo}
                placeholder="0,00"
              />
            </label>
            <p className="rounded-lg bg-frost px-3 py-2 text-[13px] text-marine-deep">
              {tasa ? (
                <>
                  Tasa BCV de esa fecha: <strong>{fmtTasa(tasa)}</strong> Bs por dólar.
                  {equivalencia ? <> {equivalencia}.</> : null}
                </>
              ) : (
                "No hay tasa BCV cargada para esa fecha: el pago solo se puede registrar en dólares."
              )}
            </p>
            <label className="block space-y-1">
              <span className={etiqueta}>Método</span>
              <select name="metodo" value={metodo} onChange={(e) => setMetodo(e.target.value)} className={campo}>
                <option value="transfer">Transferencia</option>
                <option value="mobile_payment">Pago móvil</option>
                <option value="zelle">Zelle</option>
                <option value="cash">Efectivo</option>
                <option value="binance">Binance</option>
                <option value="other">Otro</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className={etiqueta}>Referencia {metodo === "cash" ? "(opcional)" : ""}</span>
              <input name="referencia" className={campo} placeholder="Número de la operación bancaria" />
            </label>
            <div className="space-y-1.5">
              <label className="block space-y-1">
                <span className={etiqueta}>Pagado por — inquilino o tercero (opcional)</span>
                <input
                  name="pagado_por"
                  value={pagadoPor}
                  onChange={(e) => setPagadoPor(e.target.value)}
                  maxLength={80}
                  className={campo}
                  placeholder="Déjalo vacío si pagó el propietario"
                />
              </label>
              {inquilinos.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] text-mute">Inquilino registrado:</span>
                  {inquilinos.map((nombre) => (
                    <button
                      key={nombre}
                      type="button"
                      onClick={() => setPagadoPor(nombre)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                        pagadoPor === nombre
                          ? "border-marine-deep bg-marine-deep text-frost"
                          : "border-border bg-frost text-marine-deep hover:border-marine/50"
                      }`}
                    >
                      {nombre}
                    </button>
                  ))}
                  {pagadoPor && (
                    <button
                      type="button"
                      onClick={() => setPagadoPor("")}
                      className="text-[11.5px] text-mute hover:text-marine-deep underline"
                    >
                      Quitar
                    </button>
                  )}
                </div>
              )}
              <p className="text-[11.5px] text-mute">
                Si lo llenas, el comprobante mostrará al propietario y debajo «Pagado por» con este nombre.
              </p>
            </div>
            <label className="block space-y-1">
              <span className={etiqueta}>Nota (opcional)</span>
              <input name="nota" className={campo} placeholder="Ej.: recibido en la oficina por la administradora" />
            </label>
            {montoSospechosoUsd && (
              <div role="alert" className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3 text-[12.5px] text-red-950">
                <p className="font-semibold">
                  ¡Ojo! Estás registrando {usd(valor)} en DÓLARES.
                </p>
                <p>
                  Si ese monto corresponde a <strong>bolívares</strong>, cambia «Recibido en» a Bolívares para que el sistema lo convierta a la tasa BCV y no genere un saldo a favor gigante.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMoneda("VES");
                      setConfirmarMontoAlto(false);
                    }}
                    className="rounded-lg bg-marine-deep px-3 py-1.5 text-[12px] font-medium text-frost hover:bg-marine-deep/90"
                  >
                    Cambiar a Bolívares
                  </button>
                </div>
                <label className="flex items-start gap-2 pt-1 text-[12px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmarMontoAlto}
                    onChange={(e) => setConfirmarMontoAlto(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-red-700"
                  />
                  <span>Confirmo que realmente se recibieron {usd(valor)} USD en dólares.</span>
                </label>
              </div>
            )}
            <Aviso error={error} />
            <Button
              type="submit"
              disabled={
                pending ||
                (pendientesRevision.length > 0 && !confirmarConPendientes) ||
                (montoSospechosoUsd && !confirmarMontoAlto)
              }
              className="w-full"
            >
              {pending ? "Registrando…" : "Registrar y aplicar"}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NuevoConvenio({ unitId, hoy, deudaVencida }: { unitId: string; hoy: string; deudaVencida: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(deudaVencida.toFixed(2));
  const [cuotas, setCuotas] = useState(6);
  const primeraSugerida = (() => {
    const d = new Date(`${hoy}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1, 1);
    return d.toISOString().slice(0, 10);
  })();
  const t = Number(total.replace(",", "."));

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setError(null); }}>
      <DialogTrigger render={<Button variant="outline" />}>Acordar convenio de pago</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Convenio de pago</DialogTitle>
          <DialogDescription>
            La deuda vencida se paga en cuotas mensuales. Los recibos no cambian: el convenio es un calendario, y mientras
            se cumpla la unidad figura al día y puede reservar.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          action={(fd) => {
            fd.set("unit_id", unitId);
            setError(null);
            start(async () => {
              const r = await crearConvenio(fd);
              if ("error" in r) setError(r.error);
              else window.location.reload();
            });
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className={etiqueta}>Total (USD)</span>
              <input name="total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} className={campo} />
            </label>
            <label className="space-y-1">
              <span className={etiqueta}>Cuotas mensuales</span>
              <input name="cuotas" type="number" min={2} max={36} value={cuotas} onChange={(e) => setCuotas(Number(e.target.value))} className={campo} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className={etiqueta}>Primera cuota</span>
            <input name="primera" type="date" min={hoy} defaultValue={primeraSugerida} className={campo} />
          </label>
          <label className="block space-y-1">
            <span className={etiqueta}>Condiciones o referencia del acuerdo (opcional)</span>
            <textarea name="notas" rows={2} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-[14px]" placeholder="Ej.: acordado con la junta el 29/09/2026" />
          </label>
          {t > 0 && cuotas >= 2 && (
            <p className="rounded-lg bg-frost px-3 py-2 text-[13px] text-marine-deep">
              {cuotas} cuotas de aproximadamente <strong>{usd(Math.round((t / cuotas) * 100) / 100)}</strong>.
            </p>
          )}
          <Aviso error={error} />
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Guardando…" : "Registrar convenio"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AnularRecibo({ invoiceId, numero }: { invoiceId: string; numero: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setError(null); }}>
      <DialogTrigger render={<button type="button" className="text-[12px] font-medium text-red-600 hover:underline" />}>
        Anular
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Anular el recibo {numero}</DialogTitle>
          <DialogDescription>
            Un recibo emitido no se borra ni se edita: se anula con una nota de crédito numerada que queda en el estado de
            cuenta. Si tenía saldo a favor aplicado, ese saldo vuelve a la unidad.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={3}
          placeholder="Motivo (queda escrito en la nota de crédito)"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-[14px]"
        />
        <Aviso error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Volver
          </Button>
          <Button
            disabled={pending || motivo.trim().length < 10}
            className="bg-red-600 hover:bg-red-700"
            onClick={() =>
              start(async () => {
                const r = await anularRecibo(invoiceId, motivo);
                if ("error" in r) setError(r.error);
                else window.location.reload();
              })
            }
          >
            {pending ? "Anulando…" : "Anular con nota de crédito"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Anula un pago que se registró donde no era. El recibo recupera su saldo. */
export function AnularAbono({ txId, monto, referencia }: { txId: string; monto: number; referencia?: string | null }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setError(null); }}>
      <DialogTrigger render={<button type="button" className="text-[12px] font-medium text-red-600 hover:underline" />}>
        Anular abono
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Anular el abono de {usd(monto)}</DialogTitle>
          <DialogDescription>
            {referencia ? `Referencia ${referencia}. ` : ""}Úsalo cuando el pago se registró en el apartamento equivocado o con un monto que no
            era. El abono queda anulado con su motivo y el recibo vuelve a mostrar ese saldo como pendiente. El recibo no se anula.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={3}
          placeholder="Motivo (queda en el historial de la unidad)"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-[14px]"
        />
        <Aviso error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Volver
          </Button>
          <Button
            disabled={pending || motivo.trim().length < 10}
            className="bg-red-600 hover:bg-red-700"
            onClick={() =>
              start(async () => {
                const r = await anularAbono(txId, motivo);
                if ("error" in r) setError(r.error);
                else window.location.reload();
              })
            }
          >
            {pending ? "Anulando…" : "Anular este abono"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Un recibo anulado por error se emite otra vez, igual al anterior. */
export function ReemitirRecibo({ invoiceId, concepto, monto }: { invoiceId: string; concepto: string; monto: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setError(null); }}>
      <DialogTrigger render={<button type="button" className="text-[12px] font-medium text-cyan-ink hover:underline" />}>
        Volver a emitir
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Volver a emitir este recibo</DialogTitle>
          <DialogDescription>
            «{concepto}», por {usd(monto)}. Un recibo anulado no se reactiva, porque su nota de crédito ya quedó emitida: se emite
            otro igual, con el mismo concepto, monto y vencimiento. Los dos quedan en el estado de cuenta.
          </DialogDescription>
        </DialogHeader>
        <Aviso error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Volver
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await reemitirRecibo(invoiceId);
                if ("error" in r) setError(r.error);
                else window.location.reload();
              })
            }
          >
            {pending ? "Emitiendo…" : "Emitir de nuevo"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CerrarConvenio({ planId, completado }: { planId: string; completado: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1" data-print-hide>
      <div className="flex gap-2">
        {completado && (
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await cerrarConvenio(planId, "completed", "Convenio cumplido");
                if ("error" in r) setError(r.error);
                else window.location.reload();
              })
            }
          >
            Marcar cumplido
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => {
            const motivo = window.prompt("¿Por qué se deja sin efecto el convenio?");
            if (!motivo) return;
            start(async () => {
              const r = await cerrarConvenio(planId, "cancelled", motivo);
              if ("error" in r) setError(r.error);
              else window.location.reload();
            });
          }}
        >
          Dejar sin efecto
        </Button>
      </div>
      {error && <p className="text-[12px] text-destructive">{error}</p>}
    </div>
  );
}
