"use client";

import { usd, bs, tasa as fmtTasa } from "@/lib/format";
import { todayInTimeZone } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PayToBlock } from "@/components/pagos/pay-to-block";
import { submitPaymentForMultipleInvoices, tasaParaFecha } from "./actions";
import type { BankAccount, Invoice } from "@/types/database";

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

interface PaymentTarget {
  invoices: Invoice[]; // las cuotas que se van a pagar
}

interface Props {
  target: PaymentTarget | null;
  rate: number;
  onClose: () => void;
  /** Cuentas del condominio, para no obligar a salir del diálogo a buscarlas. */
  bankAccounts?: BankAccount[];
}

export function MultiPayDialog({ target, rate, onClose, bankAccounts = [] }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [receiptName, setReceiptName] = useState("");
  const [reference, setReference] = useState("");
  const [pagadoPor, setPagadoPor] = useState("");
  // Abono / adelanto: pagar otro monto (en Bolívares o en Dólares).
  const [abono, setAbono] = useState(false);
  const [monedaAbono, setMonedaAbono] = useState<"VES" | "USD">(rate > 0 ? "VES" : "USD");
  const [montoAbono, setMontoAbono] = useState("");
  // Fecha real del pago: permite reportar transferencias hechas en días anteriores
  // usando la tasa BCV vigente de esa fecha.
  const hoy = todayInTimeZone();
  const [fechaPago, setFechaPago] = useState(hoy);
  const [tasaFecha, setTasaFecha] = useState<{ fecha: string; valor: number | null } | null>(null);

  useEffect(() => {
    if (target) {
      setOpen(true);
      setError("");
      setSuccess(false);
      setReceiptName("");
      setReference("");
      setPagadoPor("");
      setAbono(false);
      setMontoAbono("");
      setMonedaAbono(rate > 0 ? "VES" : "USD");
      setFechaPago(hoy);
      setTasaFecha(null);
    }
  }, [target, hoy, rate]);

  useEffect(() => {
    if (!open || !fechaPago || fechaPago === hoy) return;
    let vigente = true;
    tasaParaFecha(fechaPago).then((r) => {
      if (vigente) setTasaFecha({ fecha: fechaPago, valor: r.tasa });
    });
    return () => {
      vigente = false;
    };
  }, [open, fechaPago, hoy]);

  function handleClose() {
    setOpen(false);
    setTimeout(() => {
      onClose();
      setSuccess(false);
      setError("");
      setReceiptName("");
      setReference("");
      setPagadoPor("");
      setAbono(false);
      setMontoAbono("");
      setMonedaAbono(rate > 0 ? "VES" : "USD");
      setFechaPago(hoy);
      setTasaFecha(null);
    }, 200);
    if (success) {
      window.location.reload();
    }
  }

  if (!target) return null;

  const totalCuotas = Math.round(target.invoices.reduce((s, i) => s + Number(i.amount), 0) * 100) / 100;
  const unaSola = target.invoices.length === 1;
  const currency = target.invoices[0]?.currency ?? "USD";
  const mixedCurrency = new Set(target.invoices.map((i) => i.currency)).size > 1;
  const cargandoTasa = fechaPago !== hoy && tasaFecha?.fecha !== fechaPago;
  const tasaActiva =
    fechaPago === hoy
      ? rate
      : tasaFecha?.fecha === fechaPago
        ? (tasaFecha.valor ?? 0)
        : rate;

  const enBolivares = abono && monedaAbono === "VES";
  const montoEscrito = Math.round(Number(montoAbono.replace(/\s/g, "").replace(",", ".")) * 100) / 100;
  const abonoUsd =
    enBolivares
      ? tasaActiva > 0 && montoEscrito > 0
        ? Math.round((montoEscrito / tasaActiva) * 100) / 100
        : 0
      : montoEscrito > 0
        ? montoEscrito
        : 0;
  const esAbonoParcial = abono && unaSola && abonoUsd > 0 && abonoUsd < totalCuotas;
  const esPagoExacto = abono && abonoUsd > 0 && Math.abs(abonoUsd - totalCuotas) < 0.005;
  const esPagoConAdelanto = abono && abonoUsd > totalCuotas + 0.004;
  const excedente = esPagoConAdelanto ? Math.round((abonoUsd - totalCuotas) * 100) / 100 : 0;
  const abonoValido =
    abono &&
    abonoUsd > 0 &&
    (!enBolivares || tasaActiva > 0) &&
    (esAbonoParcial || esPagoConAdelanto || esPagoExacto);
  const total = abonoValido ? abonoUsd : totalCuotas;
  const totalBs = enBolivares && montoEscrito > 0 ? montoEscrito : tasaActiva > 0 ? total * tasaActiva : 0;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (mixedCurrency) {
      setError("No puedes pagar cuotas de distintas monedas con un solo comprobante");
      return;
    }
    // Sin comprobante ni referencia el admin no tiene con qué confirmar el
    // pago, y la cuota igual desaparecía del saldo accionable del dashboard: el
    // propietario creía haberlo resuelto hasta que alguien lo rechazaba en
    // silencio. Exigimos al menos uno de los dos.
    if (!receiptName && !reference.trim()) {
      setError(
        "Necesitamos la captura o el número de referencia para que el administrador pueda confirmar tu pago.",
      );
      return;
    }

    if (abono && enBolivares && !(tasaActiva > 0)) {
      setError(
        "No hay tasa BCV cargada para la fecha elegida. Cambia a Dólares (USD) o elige otra fecha.",
      );
      return;
    }

    if (abono && !abonoValido) {
      setError(
        unaSola
          ? `Escribe un monto mayor a cero en ${enBolivares ? "bolívares" : currency}.`
          : `Con varias cuotas seleccionadas puedes escribir un monto igual o mayor a ${enBolivares && tasaActiva > 0 ? bs(totalCuotas * tasaActiva) : usd(totalCuotas)} para dejar el excedente como saldo a favor. Para un abono parcial, selecciona solo la cuota más antigua.`,
      );
      return;
    }

    setLoading(true);
    setError("");

    const formEl = e.currentTarget;
    const formData = new FormData(formEl);
    formData.set("invoice_ids", JSON.stringify(target!.invoices.map((i) => i.id)));
    if (abonoValido) {
      formData.set("amount_currency", enBolivares ? "VES" : "USD");
      if (enBolivares) {
        formData.set("amount_bs", String(montoEscrito));
      } else {
        formData.set("amount", String(total));
      }
    }

    const photo = formData.get("receipt") as File | null;
    if (photo && photo.size > MAX_RECEIPT_BYTES) {
      setError("El comprobante no puede pesar más de 5MB");
      setLoading(false);
      return;
    }

    const res = await submitPaymentForMultipleInvoices(formData);
    if ("error" in res && res.error) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setSuccess(true);
    setLoading(false);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        {success ? (
          <>
            <DialogHeader>
              <DialogTitle>Pago registrado</DialogTitle>
              <DialogDescription>
                {target.invoices.length === 1
                  ? "Tu comprobante está siendo revisado por el administrador."
                  : `Tu comprobante cubre ${target.invoices.length} cuotas y está siendo revisado por el administrador.`}
              </DialogDescription>
            </DialogHeader>
            <div className="py-6 text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
                <svg className="h-7 w-7 text-emerald-600" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              </div>
              <p className="text-sm text-muted-foreground">
                Tu comprobante quedó registrado. El estado se actualiza en
                <span className="font-medium text-marine-deep"> Pagos</span> en
                cuanto el administrador lo revise.
              </p>
              <Button onClick={handleClose} className="mt-4">Entendido</Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                {target.invoices.length === 1 ? "Registrar pago" : `Pagar ${target.invoices.length} cuotas`}
              </DialogTitle>
              <DialogDescription>
                Total: {usd(total)} {currency}
                {totalBs > 0 ? ` · ${bs(totalBs)}` : ""}
              </DialogDescription>
            </DialogHeader>

            <div className="rounded-lg border border-border bg-cloud/40 p-3 max-h-[140px] overflow-y-auto">
              <ul className="space-y-1.5 text-[13px]">
                {target.invoices.map((inv) => (
                  <li key={inv.id} className="flex items-center justify-between gap-3">
                    <span className="truncate">{inv.description}</span>
                    <span className="font-mono text-mute shrink-0">
                      {usd(Number(inv.amount))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {mixedCurrency && (
              <p className="text-sm text-destructive border border-destructive/30 bg-destructive/5 rounded p-2">
                Has seleccionado cuotas en distintas monedas. Sepáralas para pagar con comprobantes distintos.
              </p>
            )}

            <div className="space-y-2 rounded-lg border border-border p-3">
              <label className="flex items-center gap-2 text-[14px] text-marine-deep cursor-pointer">
                <input
                  type="checkbox"
                  checked={abono}
                  onChange={(e) => {
                    setAbono(e.target.checked);
                    if (error) setError("");
                  }}
                  className="h-4 w-4"
                />
                {unaSola ? "Pagar otro monto (abono parcial o adelanto)" : "Pagar más del total (dejar adelanto a saldo a favor)"}
              </label>
              {abono && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-frost p-1" role="group" aria-label="Moneda del monto">
                    <button
                      type="button"
                      onClick={() => {
                        setMonedaAbono("VES");
                        setMontoAbono("");
                        if (error) setError("");
                      }}
                      className={`rounded-md py-1.5 text-[12.5px] font-medium transition-colors ${
                        monedaAbono === "VES"
                          ? "bg-marine-deep text-frost shadow-xs"
                          : "text-marine-deep/75 hover:text-marine-deep"
                      }`}
                    >
                      En Bolívares (Bs.)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMonedaAbono("USD");
                        setMontoAbono("");
                        if (error) setError("");
                      }}
                      className={`rounded-md py-1.5 text-[12.5px] font-medium transition-colors ${
                        monedaAbono === "USD"
                          ? "bg-marine-deep text-frost shadow-xs"
                          : "text-marine-deep/75 hover:text-marine-deep"
                      }`}
                    >
                      En Dólares ({currency})
                    </button>
                  </div>

                  <Input
                    inputMode="decimal"
                    placeholder={
                      enBolivares
                        ? "Ej.: 250000,00 (monto exacto en Bs. del comprobante)"
                        : unaSola
                          ? `Ej.: menos o más de ${usd(totalCuotas)} (${currency})`
                          : `Monto mayor a ${usd(totalCuotas)} (${currency})`
                    }
                    value={montoAbono}
                    onChange={(e) => {
                      setMontoAbono(e.target.value);
                      if (error) setError("");
                    }}
                    aria-label={enBolivares ? "Monto total transferido en bolívares" : "Monto total transferido en dólares"}
                  />

                  {enBolivares && !(tasaActiva > 0) ? (
                    <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900">
                      {cargandoTasa
                        ? "Buscando tasa BCV de esa fecha…"
                        : "No hay tasa BCV registrada para esa fecha. Cambia a Dólares o elige otra fecha."}
                    </p>
                  ) : enBolivares && montoEscrito > 0 && tasaActiva > 0 ? (
                    <p className="rounded-md bg-frost px-2.5 py-1.5 text-[12px] text-marine-deep">
                      <strong>{bs(montoEscrito)}</strong> equivalen a <strong>{usd(abonoUsd)}</strong> (tasa BCV {fmtTasa(tasaActiva)} Bs/$).
                    </p>
                  ) : !enBolivares && montoEscrito > 0 && tasaActiva > 0 ? (
                    <p className="rounded-md bg-frost px-2.5 py-1.5 text-[12px] text-marine-deep">
                      <strong>{usd(abonoUsd)}</strong> equivalen a <strong>{bs(abonoUsd * tasaActiva)}</strong> (tasa BCV {fmtTasa(tasaActiva)} Bs/$).
                    </p>
                  ) : null}

                  {esPagoConAdelanto ? (
                    <p className="rounded-md bg-cyan/10 px-2.5 py-1.5 text-[12px] text-cyan-ink">
                      <strong>{usd(totalCuotas)}</strong> cubrirán {unaSola ? "este recibo" : "estos recibos"} y{" "}
                      <strong>{usd(excedente)}</strong> quedarán como <strong>saldo a favor</strong> al aprobarse.
                    </p>
                  ) : esAbonoParcial ? (
                    <p className="text-[12px] text-mute">
                      Abono parcial: el resto ({usd(Math.round((totalCuotas - total) * 100) / 100)}) queda pendiente en la misma cuota.
                    </p>
                  ) : esPagoExacto ? (
                    <p className="text-[12px] text-emerald-700">
                      Cubre exactamente el total pendiente ({usd(totalCuotas)}).
                    </p>
                  ) : (
                    <p className="text-[12px] text-mute">
                      {enBolivares
                        ? unaSola
                          ? "Escribe el monto exacto en bolívares tal como salió en tu banco: lo convertimos automáticamente a la tasa BCV del día del pago."
                          : `Escribe el total transferido en bolívares (más de ${tasaActiva > 0 ? bs(totalCuotas * tasaActiva) : usd(totalCuotas)}) para dejar el excedente como saldo a favor.`
                        : unaSola
                          ? "Escribe el monto exacto que pagaste en USD: si es menor queda como abono; si es mayor, el excedente queda como saldo a favor."
                          : `Escribe el total transferido en ${currency} si pagaste más de ${usd(totalCuotas)} para dejar saldo a favor.`}
                    </p>
                  )}
                </div>
              )}
            </div>

            <PayToBlock
              accounts={bankAccounts}
              totalUsd={total}
              totalBs={totalBs}
              currency={currency}
            />

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="method">Método de pago</Label>
                  <select
                    id="method"
                    name="method"
                    className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm"
                    defaultValue="transfer"
                  >
                    <option value="transfer">Transferencia bancaria</option>
                    <option value="mobile_payment">Pago móvil</option>
                    <option value="zelle">Zelle</option>
                    <option value="paypal">PayPal</option>
                    <option value="binance">Binance</option>
                    <option value="cash">Efectivo</option>
                    <option value="other">Otro</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="paid_date">Fecha en que pagaste</Label>
                  <Input
                    id="paid_date"
                    name="paid_date"
                    type="date"
                    max={hoy}
                    required
                    value={fechaPago}
                    onChange={(e) => {
                      setFechaPago(e.target.value || hoy);
                      if (error) setError("");
                    }}
                    className="h-11"
                  />
                </div>
              </div>
              {fechaPago !== hoy && (
                <p className="rounded-lg bg-frost px-3 py-2 text-[12px] text-marine-deep">
                  {cargandoTasa ? (
                    "Buscando tasa BCV de esa fecha…"
                  ) : tasaActiva > 0 ? (
                    <>
                      Tasa BCV de esa fecha: <strong>{fmtTasa(tasaActiva)}</strong> Bs/USD · Equivale a{" "}
                      <strong>{bs(totalBs)}</strong>.
                    </>
                  ) : (
                    `No hay tasa BCV registrada para esa fecha; el pago se registrará en ${currency}.`
                  )}
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="reference">Número de referencia</Label>
                <Input
                  id="reference"
                  name="reference"
                  placeholder="Ej: REF-00123456"
                  value={reference}
                  onChange={(e) => {
                    setReference(e.target.value);
                    if (error) setError("");
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pagado_por">Pagado por (opcional — si paga un inquilino o tercero)</Label>
                <Input
                  id="pagado_por"
                  name="pagado_por"
                  maxLength={80}
                  placeholder="Déjalo vacío si paga el propietario"
                  value={pagadoPor}
                  onChange={(e) => setPagadoPor(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Si cancelas como inquilino o tercero, escribe tu nombre para que aparezca en el comprobante junto al del propietario.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="receipt">Comprobante (foto/captura)</Label>
                <Input
                  id="receipt"
                  name="receipt"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="text-sm"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > MAX_RECEIPT_BYTES) {
                        setError("El comprobante no puede pesar más de 5MB");
                        e.target.value = "";
                        setReceiptName("");
                        return;
                      }
                      setError("");
                      setReceiptName(f.name);
                    } else {
                      setReceiptName("");
                    }
                  }}
                />
                {receiptName && (
                  <p className="text-[12px] text-mute truncate">Adjunto: {receiptName}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  JPG/PNG/WebP, hasta 5MB. Asegúrate de que se vea claro el monto y la referencia.
                  Con la captura <em>o</em> el número de referencia alcanza.
                </p>
              </div>
              {error && (
                <p className="text-sm text-destructive border border-destructive/30 bg-destructive/5 rounded p-2">
                  {error}
                </p>
              )}
              {!receiptName && !reference.trim() && !error && (
                <p className="text-[13px] text-mute">
                  Adjunta la captura <em>o</em> escribe el número de referencia
                  para poder registrar el pago.
                </p>
              )}
              <div className="flex gap-3 pt-2">
                <Button type="button" variant="outline" className="flex-1" onClick={handleClose} disabled={loading}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  className="flex-1"
                  disabled={loading || mixedCurrency || (!receiptName && !reference.trim())}
                >
                  {loading ? "Enviando…" : "Registrar pago"}
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
