"use client";

import { usd, bs } from "@/lib/format";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { generateMonthlyInvoices, resumenGastosDelMes } from "./admin-actions";
import {
  computeInvoiceAmounts,
  type ComputeUnit,
} from "@/lib/cobranza/compute-invoices";
import {
  FEE_MODES,
  FEE_MODE_DESCRIPTIONS,
  FEE_MODE_LABELS,
  UNIT_TYPE_LABELS,
} from "@/lib/schemas/fee-config";
import type { FeeMode, FeeTypeAmount, InvoiceKind, Organization } from "@/types/database";

type StepperStep = "kind" | "period" | "mode" | "manual" | "preview" | "done";

interface DialogProps {
  org: Organization;
  units: Array<ComputeUnit & { unit_number: string; block: string | null }>;
  feeTypeAmounts: FeeTypeAmount[];
  exchangeRate: number | null;
  /** Grupos de prorrateo (migration 047): la marina, etc. */
  groups?: Array<{ id: string; name: string; aliquot?: number | null; weights: Record<string, number> }>;
}

interface FormState {
  kind: InvoiceKind;
  // monthly
  month: string;
  year: string;
  due_day: string;
  // extraordinary
  due_date: string;
  description: string;
  // mode
  mode: FeeMode;
  flat_amount: string;
  total_amount: string; // divide_total
  base_amount: string;
  manual_amounts: Record<string, string>; // unit_id -> string
  group_id: string;
  group_total: string;
  /** Mes de los gastos que cobra esta emisión (YYYY-MM), o vacío. */
  expense_month: string;
  /** Sumar a la cuota mensual el aporte al fondo de reserva. */
  incluir_fondo: boolean;
  /** Incluir grupos con alícuota propia (ej. Marina) en el mismo recibo. */
  incluir_grupos: boolean;
  /** La derrama completa va a un fondo. */
  fondo_todo: boolean;
  /** A cuál fondo va la derrama. */
  fondo_destino: "reserva" | "contingencia";
}

function defaultMonthYear() {
  const now = new Date();
  const next = now.getMonth() + 2;
  const month = next > 12 ? "1" : String(next);
  const year = next > 12 ? String(now.getFullYear() + 1) : String(now.getFullYear());
  return { month, year };
}

const MONTH_LABELS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

export function GenerateInvoicesDialog({ org, units, feeTypeAmounts, exchangeRate, groups = [] }: DialogProps) {
  const { month: defMonth, year: defYear } = defaultMonthYear();

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<StepperStep>("kind");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [postWarnings, setPostWarnings] = useState<string[]>([]);

  const [form, setForm] = useState<FormState>(() => ({
    kind: "monthly",
    month: defMonth,
    year: defYear,
    due_day: "15",
    due_date: "",
    description: "",
    mode: (org.fee_mode ?? "flat") as FeeMode,
    flat_amount: "",
    total_amount: "",
    base_amount: org.fee_base_amount ? String(org.fee_base_amount) : "",
    manual_amounts: Object.fromEntries(units.map((u) => [u.id, ""])),
    group_id: groups[0]?.id ?? "",
    group_total: "",
    expense_month: "",
    incluir_fondo: Number(org.reserve_fund_pct ?? 0) + Number(org.contingency_fund_pct ?? 0) > 0,
    incluir_grupos: groups.some((g) => Number(g.aliquot ?? 0) > 0),
    fondo_todo: false,
    fondo_destino: "reserva",
  }));

  const typeAmountsMap = useMemo(
    () => Object.fromEntries(feeTypeAmounts.map((r) => [r.unit_type, Number(r.amount)])),
    [feeTypeAmounts],
  );

  const dueDateResolved = useMemo(() => {
    if (form.kind === "extraordinary") return form.due_date;
    if (!form.month || !form.year) return "";
    // «31» en un mes de 30 es su último día: así «vence el último día del mes» sirve todo el año.
    const finDeMes = new Date(Date.UTC(parseInt(form.year), parseInt(form.month), 0)).getUTCDate() || 28;
    const day = String(Math.min(Math.max(parseInt(form.due_day || "15") || 15, 1), finDeMes)).padStart(2, "0");
    return `${form.year}-${form.month.padStart(2, "0")}-${day}`;
  }, [form.kind, form.month, form.year, form.due_day, form.due_date]);

  const descriptionResolved = useMemo(() => {
    if (form.description.trim()) return form.description.trim();
    if (form.kind === "monthly") {
      const monthName = MONTH_LABELS[parseInt(form.month) - 1] ?? form.month;
      // Por grupo: "Marina Octubre 2026", no "Cuota…", que chocaría con la cuota del mes.
      const grupo = form.mode === "by_group" ? groups.find((g) => g.id === form.group_id)?.name : null;
      return `${grupo ?? "Cuota"} ${monthName} ${form.year}`;
    }
    return "Derrama extraordinaria";
  }, [form.description, form.kind, form.month, form.year, form.mode, form.group_id, groups]);

  const previewResult = useMemo(() => {
    if (step !== "preview") return null;
    return computeInvoiceAmounts({
      organization_id: org.id,
      fee_mode: form.mode,
      due_date: dueDateResolved,
      description: descriptionResolved,
      kind: form.kind,
      currency: org.currency || "USD",
      units,
      exchange_rate: exchangeRate,
      flat_amount: form.flat_amount ? parseFloat(form.flat_amount) : undefined,
      divide_total_amount: form.total_amount ? parseFloat(form.total_amount) : undefined,
      base_amount: form.base_amount ? parseFloat(form.base_amount) : undefined,
      type_amounts: form.mode === "by_type" ? typeAmountsMap : undefined,
      manual_amounts:
        form.mode === "manual"
          ? Object.fromEntries(
              Object.entries(form.manual_amounts).map(([k, v]) => [k, parseFloat(v) || 0]),
            )
          : undefined,
      group_weights: form.mode === "by_group" ? groups.find((g) => g.id === form.group_id)?.weights : undefined,
      group_total: form.mode === "by_group" && form.group_total ? parseFloat(form.group_total) : undefined,
      group_aliquot_sum: groups.reduce((s, g) => s + Number(g.aliquot ?? 0), 0),
      extra_groups:
        form.mode === "by_aliquot" && form.incluir_grupos
          ? groups
              .filter((g) => Number(g.aliquot ?? 0) > 0)
              .map((g) => ({ name: g.name, aliquot: Number(g.aliquot), weights: g.weights }))
          : undefined,
      reserve_pct: form.kind === "monthly" && form.incluir_fondo ? Number(org.reserve_fund_pct ?? 0) : 0,
      contingency_pct: form.kind === "monthly" && form.incluir_fondo ? Number(org.contingency_fund_pct ?? 0) : 0,
      reserve_all: form.kind === "extraordinary" && form.fondo_todo,
      fund_all: form.fondo_destino,
    });
  }, [step, org.reserve_fund_pct, org.contingency_fund_pct, org.id, org.currency, form, dueDateResolved, descriptionResolved, units, exchangeRate, typeAmountsMap, groups]);

  function reset() {
    const d = defaultMonthYear();
    setStep("kind");
    setError("");
    setResultMsg(null);
    setPostWarnings([]);
    setForm({
      kind: "monthly",
      month: d.month,
      year: d.year,
      due_day: "15",
      due_date: "",
      description: "",
      mode: (org.fee_mode ?? "flat") as FeeMode,
      flat_amount: "",
      total_amount: "",
      base_amount: org.fee_base_amount ? String(org.fee_base_amount) : "",
      manual_amounts: Object.fromEntries(units.map((u) => [u.id, ""])),
      group_id: groups[0]?.id ?? "",
      group_total: "",
    expense_month: "",
      incluir_fondo: Number(org.reserve_fund_pct ?? 0) + Number(org.contingency_fund_pct ?? 0) > 0,
      incluir_grupos: groups.some((g) => Number(g.aliquot ?? 0) > 0),
      fondo_todo: false,
      fondo_destino: "reserva",
    });
  }

  function nextStep() {
    setError("");
    if (step === "kind") return setStep("period");
    if (step === "period") {
      if (form.kind === "extraordinary" && !form.due_date) {
        setError("Selecciona fecha de vencimiento");
        return;
      }
      if (form.kind === "extraordinary" && !form.description.trim()) {
        setError("Las derramas requieren descripción");
        return;
      }
      return setStep("mode");
    }
    if (step === "mode") {
      if (form.mode === "flat" && (!form.flat_amount || parseFloat(form.flat_amount) <= 0)) {
        setError("Indica un monto > 0");
        return;
      }
      if (form.mode === "divide_total" && (!form.total_amount || parseFloat(form.total_amount) <= 0)) {
        setError("Indica el costo total a repartir (> 0)");
        return;
      }
      if (form.mode === "by_aliquot" && (!form.base_amount || parseFloat(form.base_amount) <= 0)) {
        setError("Indica un monto base > 0");
        return;
      }
      if (form.mode === "by_type") {
        const missing = units
          .map((u) => u.type)
          .filter((t) => typeAmountsMap[t] === undefined);
        if (missing.length > 0) {
          setError(`Faltan montos para tipos: ${[...new Set(missing)].join(", ")}. Configúralos en Ajustes.`);
          return;
        }
      }
      if (form.mode === "by_group" && (!form.group_id || !form.group_total || parseFloat(form.group_total) <= 0)) {
        setError("Elige el grupo e indica el total a repartir (> 0)");
        return;
      }
      if (form.mode === "manual") return setStep("manual");
      return setStep("preview");
    }
    if (step === "manual") {
      const missing = units.filter((u) => !form.manual_amounts[u.id] || isNaN(parseFloat(form.manual_amounts[u.id])));
      if (missing.length > 0) {
        setError(`Faltan ${missing.length} monto(s)`);
        return;
      }
      return setStep("preview");
    }
  }

  function prevStep() {
    setError("");
    if (step === "preview" && form.mode === "manual") return setStep("manual");
    if (step === "preview") return setStep("mode");
    if (step === "manual") return setStep("mode");
    if (step === "mode") return setStep("period");
    if (step === "period") return setStep("kind");
  }

  async function handleSubmit() {
    setLoading(true);
    setError("");
    setPostWarnings([]);
    const fd = new FormData();
    fd.set("kind", form.kind);
    fd.set("mode", form.mode);
    fd.set("description", descriptionResolved);
    if (form.kind === "monthly" && form.incluir_fondo) fd.set("incluir_fondo", "on");
    if (form.kind === "extraordinary" && form.fondo_todo) {
      fd.set("fondo_todo", "on");
      fd.set("fondo_destino", form.fondo_destino);
    }
    if (form.kind === "extraordinary") {
      fd.set("due_date", form.due_date);
    } else {
      fd.set("month", form.month);
      fd.set("year", form.year);
      fd.set("due_day", form.due_day);
    }
    if (form.mode === "flat") fd.set("flat_amount", form.flat_amount);
    if (form.mode === "divide_total") fd.set("total_amount", form.total_amount);
    if (form.mode === "by_aliquot") {
      fd.set("base_amount", form.base_amount);
      if (form.incluir_grupos) fd.set("incluir_grupos", "on");
    }
    if (form.kind === "monthly" && form.expense_month && (form.mode === "by_aliquot" || form.mode === "by_group")) {
      fd.set("expense_month", form.expense_month);
    }
    if (form.mode === "by_group") {
      fd.set("group_id", form.group_id);
      fd.set("group_total", form.group_total);
    }
    if (form.mode === "manual") {
      const cleaned = Object.fromEntries(
        Object.entries(form.manual_amounts).map(([k, v]) => [k, parseFloat(v) || 0]),
      );
      fd.set("manual_amounts", JSON.stringify(cleaned));
    }

    const res = await generateMonthlyInvoices(fd);
    if ("error" in res && res.error) {
      setError(res.error);
      setLoading(false);
      return;
    }
    if ("count" in res) {
      setResultMsg(`${res.count} cuota${res.count !== 1 ? "s" : ""} generada${res.count !== 1 ? "s" : ""}`);
      if ("warnings" in res && res.warnings && res.warnings.length > 0) {
        setPostWarnings(res.warnings);
      }
    }
    setStep("done");
    setLoading(false);
  }

  function close() {
    setOpen(false);
    setTimeout(() => reset(), 200);
    if (step === "done") {
      window.location.reload();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setTimeout(() => reset(), 200);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <svg
          className="mr-1.5 h-4 w-4"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={1.5}
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        Generar cuotas
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Generar cuotas</DialogTitle>
          <DialogDescription>
            {step === "done"
              ? "Listo"
              : `Paso ${stepIndex(step, form.mode)} de ${totalSteps(form.mode)} · ${stepLabel(step)}`}
          </DialogDescription>
        </DialogHeader>

        {step === "kind" && (
          <KindStep form={form} onChange={setForm} />
        )}

        {step === "period" && (
          <PeriodStep form={form} onChange={setForm} />
        )}

        {step === "mode" && (
          <ModeStep
            form={form}
            onChange={setForm}
            feeTypeAmounts={feeTypeAmounts}
            unitsTypes={[...new Set(units.map((u) => u.type))]}
            groups={groups}
            pctFondo={Number(org.reserve_fund_pct ?? 0)}
            pctConting={Number(org.contingency_fund_pct ?? 0)}
          />
        )}

        {step === "manual" && (
          <ManualStep
            units={units}
            currency={org.currency || "USD"}
            manual_amounts={form.manual_amounts}
            onChange={(map) => setForm((f) => ({ ...f, manual_amounts: map }))}
          />
        )}

        {step === "preview" && previewResult && (
          <PreviewStep
            result={previewResult}
            units={units}
            currency={org.currency || "USD"}
            description={descriptionResolved}
            dueDate={dueDateResolved}
            kind={form.kind}
          />
        )}

        {step === "done" && (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
              <svg
                className="h-7 w-7 text-emerald-600"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2.5}
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <p className="text-sm font-semibold">{resultMsg}</p>
            {postWarnings.length > 0 && (
              <div className="text-left text-[12px] bg-amber-50 border border-amber-200 rounded p-2 space-y-1">
                {postWarnings.map((w, i) => (
                  <p key={i} className="text-amber-800">
                    {w}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="text-sm text-destructive border border-destructive/30 bg-destructive/5 rounded p-2">
            {error}
          </p>
        )}

        <div className="flex gap-3 pt-2">
          {step === "done" ? (
            <Button onClick={close} className="flex-1">
              Entendido
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                disabled={loading || step === "kind"}
                onClick={prevStep}
              >
                Volver
              </Button>
              {step === "preview" ? (
                <Button
                  type="button"
                  className="flex-1"
                  disabled={
                    loading ||
                    !previewResult ||
                    previewResult.errors.length > 0
                  }
                  onClick={handleSubmit}
                >
                  {loading ? "Generando…" : "Confirmar y generar"}
                </Button>
              ) : (
                <Button type="button" className="flex-1" disabled={loading} onClick={nextStep}>
                  Siguiente
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Helpers ──────────────────────────────────────────────

function stepOrder(mode: FeeMode): StepperStep[] {
  // El paso "manual" (montos unidad por unidad) solo aplica en modo manual.
  // "done" es la pantalla de confirmación, no cuenta como paso del wizard.
  return mode === "manual"
    ? ["kind", "period", "mode", "manual", "preview"]
    : ["kind", "period", "mode", "preview"];
}

function stepIndex(s: StepperStep, mode: FeeMode): number {
  const i = stepOrder(mode).indexOf(s);
  return i === -1 ? stepOrder(mode).length : i + 1;
}

function totalSteps(mode: FeeMode): number {
  return stepOrder(mode).length;
}

/** Convierte ISO "yyyy-mm-dd" a "dd/mm/yyyy" sin riesgo de off-by-one por zona horaria. */
function formatDueDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function stepLabel(s: StepperStep): string {
  switch (s) {
    case "kind": return "Tipo";
    case "period": return "Período";
    case "mode": return "Modo de cobranza";
    case "manual": return "Montos por unidad";
    case "preview": return "Vista previa";
    default: return "";
  }
}

// ── Steps ──────────────────────────────────────────────

function KindStep({
  form,
  onChange,
}: {
  form: FormState;
  onChange: (f: FormState | ((p: FormState) => FormState)) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-[14px] text-marine-deep/80">
        ¿Qué tipo de cobro quieres generar?
      </p>
      <div className="grid grid-cols-1 gap-3">
        <label
          className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition ${
            form.kind === "monthly" ? "border-primary bg-primary/5" : "hover:border-primary"
          }`}
        >
          <input
            type="radio"
            name="kind"
            checked={form.kind === "monthly"}
            onChange={() => onChange((p) => ({ ...p, kind: "monthly" }))}
            className="mt-1 h-4 w-4 cursor-pointer"
          />
          <div className="flex-1">
            <p className="text-sm font-semibold">Cuota mensual</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cobro recurrente del mes. Una por unidad.
            </p>
          </div>
        </label>

        <label
          className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition ${
            form.kind === "extraordinary" ? "border-primary bg-primary/5" : "hover:border-primary"
          }`}
        >
          <input
            type="radio"
            name="kind"
            checked={form.kind === "extraordinary"}
            onChange={() => onChange((p) => ({ ...p, kind: "extraordinary" }))}
            className="mt-1 h-4 w-4 cursor-pointer"
          />
          <div className="flex-1">
            <p className="text-sm font-semibold">Derrama extraordinaria</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cobro puntual con fecha libre y descripción obligatoria. Pintura de fachada, reparación de techo,
              cuota especial aprobada en asamblea, etc.
            </p>
          </div>
        </label>
      </div>
    </div>
  );
}

function PeriodStep({
  form,
  onChange,
}: {
  form: FormState;
  onChange: (f: FormState | ((p: FormState) => FormState)) => void;
}) {
  if (form.kind === "extraordinary") {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="ext-due-date">Fecha de vencimiento</Label>
          <Input
            id="ext-due-date"
            type="date"
            value={form.due_date}
            onChange={(e) => onChange((p) => ({ ...p, due_date: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ext-desc">Descripción</Label>
          <Input
            id="ext-desc"
            value={form.description}
            placeholder="Ej: Reparación portón, pintura fachada"
            maxLength={120}
            onChange={(e) => onChange((p) => ({ ...p, description: e.target.value }))}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="month">Mes</Label>
          <select
            id="month"
            value={form.month}
            onChange={(e) => onChange((p) => ({ ...p, month: e.target.value }))}
            className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm"
          >
            {MONTH_LABELS.map((m, i) => (
              <option key={i} value={String(i + 1)}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="year">Año</Label>
          <Input
            id="year"
            type="number"
            min="2024"
            max="2099"
            value={form.year}
            onChange={(e) => onChange((p) => ({ ...p, year: e.target.value }))}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="due_day">Día de vencimiento</Label>
        <Input
          id="due_day"
          type="number"
          min="1"
          max="31"
          value={form.due_day}
          onChange={(e) => onChange((p) => ({ ...p, due_day: e.target.value }))}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="month-desc">Descripción (opcional)</Label>
        <Input
          id="month-desc"
          value={form.description}
          placeholder={`Cuota ${MONTH_LABELS[parseInt(form.month) - 1] ?? ""} ${form.year}`}
          maxLength={120}
          onChange={(e) => onChange((p) => ({ ...p, description: e.target.value }))}
        />
      </div>
    </div>
  );
}

function ModeStep({
  form,
  onChange,
  feeTypeAmounts,
  unitsTypes,
  groups,
  pctFondo,
  pctConting,
}: {
  form: FormState;
  onChange: (f: FormState | ((p: FormState) => FormState)) => void;
  feeTypeAmounts: FeeTypeAmount[];
  unitsTypes: string[];
  groups: Array<{ id: string; name: string; aliquot?: number | null; weights: Record<string, number> }>;
  pctFondo: number;
  pctConting: number;
}) {
  const pctFondos = pctFondo + pctConting;
  const pc = (n: number) => `${n.toLocaleString("es-VE")} %`;

  // Gastos del mes que se cobra: el condominio reparte los gastos reales a mes vencido.
  type Resumen = { total: number; gastos: number; porAlicuota: number; grupos: { id: string; nombre: string; pct: number; monto: number }[] };
  // Se guarda junto al mes al que pertenece: lo que llegó para otro mes no se muestra.
  const [cargado, setCargado] = useState<{ mes: string; datos: Resumen | null } | null>(null);
  const mesGastos = form.expense_month;
  useEffect(() => {
    if (!mesGastos) return;
    let vigente = true;
    resumenGastosDelMes(mesGastos).then((r) => {
      if (vigente) setCargado({ mes: mesGastos, datos: "error" in r ? null : r });
    });
    return () => {
      vigente = false;
    };
  }, [mesGastos]);
  const resumen = cargado && cargado.mes === mesGastos ? cargado.datos : null;
  const cargandoResumen = !!mesGastos && cargado?.mes !== mesGastos;
  const mesesRecientes = Array.from({ length: 6 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const valor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { valor, texto: `${MONTH_LABELS[d.getMonth()]} ${d.getFullYear()}` };
  });
  const gruposConAlicuota = groups.filter((g) => Number(g.aliquot ?? 0) > 0);
  const grupoElegido = resumen?.grupos.find((g) => g.id === form.group_id) ?? null;
  const montoSugerido =
    form.mode === "by_group"
      ? (grupoElegido?.monto ?? null)
      : form.incluir_grupos && gruposConAlicuota.length > 0
        ? (resumen?.total ?? null)
        : (resumen?.porAlicuota ?? null);
  const detalleFondos = [pctFondo > 0 ? `reserva ${pc(pctFondo)}` : null, pctConting > 0 ? `contingencia ${pc(pctConting)}` : null]
    .filter(Boolean)
    .join(" y ");
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {[...FEE_MODES, ...(groups.length ? (["by_group"] as const) : [])].map((m) => (
          <label
            key={m}
            className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition ${
              form.mode === m ? "border-primary bg-primary/5" : "hover:border-primary"
            }`}
          >
            <input
              type="radio"
              name="mode"
              checked={form.mode === m}
              // Un grupo como la marina no lleva aporte al fondo salvo que lo marquen.
              onChange={() => onChange((p) => ({ ...p, mode: m, incluir_fondo: m !== "by_group" && pctFondos > 0 }))}
              className="mt-1 h-4 w-4 cursor-pointer"
            />
            <div className="flex-1">
              <p className="text-sm font-semibold">{FEE_MODE_LABELS[m]}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{FEE_MODE_DESCRIPTIONS[m]}</p>
            </div>
          </label>
        ))}
      </div>

      {form.mode === "flat" && (
        <div className="space-y-2 rounded-lg bg-cyan/5 border border-cyan/20 p-3">
          <Label htmlFor="flat-amount">Monto por unidad</Label>
          <Input
            id="flat-amount"
            type="number"
            step="0.01"
            min="0"
            value={form.flat_amount}
            placeholder="85.00"
            onChange={(e) => onChange((p) => ({ ...p, flat_amount: e.target.value }))}
          />
        </div>
      )}

      {form.mode === "by_group" && (
        <div className="space-y-3 rounded-lg bg-cyan/5 border border-cyan/20 p-3">
          <div className="space-y-2">
            <Label htmlFor="group-id">Grupo</Label>
            <select
              id="group-id"
              value={form.group_id}
              onChange={(e) => onChange((p) => ({ ...p, group_id: e.target.value }))}
              className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {Object.keys(g.weights).length} unidades
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="group-total">Total a repartir entre el grupo</Label>
            <Input
              id="group-total"
              type="number"
              step="0.01"
              min="0"
              value={form.group_total}
              placeholder="1008.75"
              onChange={(e) => onChange((p) => ({ ...p, group_total: e.target.value }))}
            />
          </div>
          <p className="text-[12px] text-mute">
            Solo las unidades del grupo reciben cuota, en proporción a su peso. El total es exacto al centavo.
          </p>
        </div>
      )}

      {form.mode === "divide_total" && (
        <div className="space-y-2 rounded-lg bg-cyan/5 border border-cyan/20 p-3">
          <Label htmlFor="total-amount">Costo total a repartir</Label>
          <Input
            id="total-amount"
            type="number"
            step="0.01"
            min="0"
            value={form.total_amount}
            placeholder="10000.00"
            onChange={(e) => onChange((p) => ({ ...p, total_amount: e.target.value }))}
          />
          <p className="text-[12px] text-mute">
            El sistema lo divide en partes iguales entre todas las unidades. Lo verás dividido en la vista previa.
          </p>
        </div>
      )}

      {form.mode === "by_aliquot" && (
        <div className="space-y-3 rounded-lg bg-cyan/5 border border-cyan/20 p-3">
          <div className="space-y-2">
            <Label htmlFor="base-amount">Total a repartir entre las unidades</Label>
            <Input
              id="base-amount"
              type="number"
              step="0.01"
              min="0"
              value={form.base_amount}
              placeholder="5200.00"
              onChange={(e) => onChange((p) => ({ ...p, base_amount: e.target.value }))}
            />
            <p className="text-[12px] text-mute">
              Se reparte proporcional a la alícuota de cada unidad. El total cobrado siempre es exacto.
              {gruposConAlicuota.length > 0 && !form.incluir_grupos &&
                ` No incluyas aquí ${gruposConAlicuota.map((g) => g.name).join(", ")}: se emite aparte, por grupo.`}
            </p>
          </div>
          {gruposConAlicuota.length > 0 && (
            <label className="flex items-start gap-3 rounded-lg border border-border bg-background p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.incluir_grupos}
                onChange={(e) => onChange((p) => ({ ...p, incluir_grupos: e.target.checked }))}
                className="mt-0.5 h-4 w-4 cursor-pointer"
              />
              <span className="text-[13px]">
                <span className="block font-semibold text-marine-deep">
                  Incluir {gruposConAlicuota.map((g) => `${g.name} (${pc(Math.round(Number(g.aliquot) * 100) / 100)})`).join(", ")} en el mismo recibo
                </span>
                <span className="block text-[12px] text-mute mt-0.5">
                  Cada apartamento recibe un solo recibo y un solo correo con su cuota y su parte del grupo sumadas.
                </span>
              </span>
            </label>
          )}
        </div>
      )}

      {form.kind === "monthly" && (form.mode === "by_aliquot" || form.mode === "by_group") && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <Label htmlFor="expense-month">Gastos del mes que cobra este recibo</Label>
          <select
            id="expense-month"
            value={form.expense_month}
            onChange={(e) => onChange((p) => ({ ...p, expense_month: e.target.value }))}
            className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm"
          >
            <option value="">No tomar el monto de los gastos</option>
            {mesesRecientes.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.texto}
              </option>
            ))}
          </select>
          {form.expense_month && cargandoResumen && <p className="text-[12px] text-mute">Sumando los gastos…</p>}
          {form.expense_month && !cargandoResumen && resumen && resumen.total <= 0 && (
            <p className="text-[12px] text-destructive">Ese mes no tiene gastos cargados. Cárgalos en Gastos e ingresos antes de emitir.</p>
          )}
          {form.expense_month && !cargandoResumen && resumen && resumen.total > 0 && (
            <div className="space-y-1.5 text-[13px]">
              <div className="flex justify-between">
                <span>Gastos del mes ({resumen.gastos})</span>
                <span className="font-mono">{usd(resumen.total)}</span>
              </div>
              <div className="flex justify-between">
                <span>Se reparte por alícuota</span>
                <span className="font-mono">{usd(resumen.porAlicuota)}</span>
              </div>
              {resumen.grupos.map((g) => (
                <div key={g.id} className="flex justify-between">
                  <span>
                    {g.nombre} ({pc(Math.round(g.pct * 100) / 100)})
                    {form.mode === "by_aliquot" && form.incluir_grupos ? ", incluido en el mismo recibo" : ", se emite aparte"}
                  </span>
                  <span className="font-mono">{usd(g.monto)}</span>
                </div>
              ))}
              {montoSugerido != null && montoSugerido > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onChange((p) =>
                      p.mode === "by_group"
                        ? { ...p, group_total: montoSugerido.toFixed(2), incluir_fondo: pctFondos > 0 }
                        : { ...p, base_amount: montoSugerido.toFixed(2) },
                    )
                  }
                >
                  Usar {usd(montoSugerido)} como total a repartir
                </Button>
              ) : (
                form.mode === "by_group" && <p className="text-[12px] text-mute">Este grupo no tiene un porcentaje de los gastos: escribe su total a mano.</p>
              )}
              <p className="text-[12px] text-mute">
                Los fondos se suman aparte, sobre ese monto. El recibo llevará la lista de estos gastos con la parte que le toca a cada unidad.
              </p>
            </div>
          )}
        </div>
      )}

      {form.mode === "by_type" && (
        <div className="space-y-2 rounded-lg bg-cyan/5 border border-cyan/20 p-3">
          <p className="text-[13px] font-semibold text-marine-deep">Montos por tipo (Ajustes)</p>
          {unitsTypes.length === 0 ? (
            <p className="text-[12px] text-mute italic">No hay tipos de unidad detectados.</p>
          ) : (
            <div className="space-y-1.5 text-[13px]">
              {unitsTypes.map((t) => {
                const amt = feeTypeAmounts.find((r) => r.unit_type === t)?.amount;
                return (
                  <div key={t} className="flex items-center justify-between">
                    <span>{UNIT_TYPE_LABELS[t] ?? t}</span>
                    <span className={amt === undefined ? "text-destructive" : "font-mono"}>
                      {amt === undefined ? "Sin configurar" : `${usd(Number(amt))}`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-[12px] text-mute">
            Configura los montos en{" "}
            <a href="/admin/settings" className="text-cyan underline">
              /admin/settings
            </a>
            .
          </p>
        </div>
      )}

      {form.kind === "monthly" && pctFondos > 0 && (
        <label className="flex items-start gap-3 rounded-lg border border-border p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={form.incluir_fondo}
            onChange={(e) => onChange((p) => ({ ...p, incluir_fondo: e.target.checked }))}
            className="mt-1 h-4 w-4 cursor-pointer"
          />
          <span>
            <span className="block text-sm font-semibold">Sumar el aporte a los fondos ({detalleFondos})</span>
            <span className="block text-xs text-muted-foreground mt-0.5">
              Se suma al monto que escribiste, y en la vista previa ves cuánto va a cada fondo.
            </span>
          </span>
        </label>
      )}
      {form.kind === "monthly" && pctFondos <= 0 && (
        <p className="text-[12px] text-mute">
          Este condominio no tiene porcentaje para sus fondos. Se define en{" "}
          <a href="/admin/fondo-reserva" className="text-cyan underline">Fondos</a>.
        </p>
      )}
      {form.kind === "extraordinary" && (
        <label className="flex items-start gap-3 rounded-lg border border-border p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={form.fondo_todo}
            onChange={(e) => onChange((p) => ({ ...p, fondo_todo: e.target.checked }))}
            className="mt-1 h-4 w-4 cursor-pointer"
          />
          <span>
            <span className="block text-sm font-semibold">Esta derrama va completa a un fondo</span>
            <span className="block text-xs text-muted-foreground mt-0.5">
              Márcalo solo si la Asamblea la aprobó para el fondo.
            </span>
          </span>
        </label>
      )}
      {form.kind === "extraordinary" && form.fondo_todo && (
        <label className="block text-sm">
          <span className="mb-1 block font-medium">¿A cuál fondo?</span>
          <select
            value={form.fondo_destino}
            onChange={(e) => onChange((p) => ({ ...p, fondo_destino: e.target.value === "contingencia" ? "contingencia" : "reserva" }))}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="reserva">Fondo de reserva</option>
            <option value="contingencia">Fondo de contingencia</option>
          </select>
        </label>
      )}
    </div>
  );
}

function ManualStep({
  units,
  currency,
  manual_amounts,
  onChange,
}: {
  units: Array<ComputeUnit & { unit_number: string; block: string | null }>;
  currency: string;
  manual_amounts: Record<string, string>;
  onChange: (map: Record<string, string>) => void;
}) {
  const [bulk, setBulk] = useState("");

  function applyBulk() {
    if (!bulk) return;
    const parsed = parseFloat(bulk);
    if (isNaN(parsed)) return;
    const next: Record<string, string> = {};
    for (const u of units) next[u.id] = bulk;
    onChange(next);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1">
          <Label htmlFor="bulk-amount">Aplicar a todas</Label>
          <Input
            id="bulk-amount"
            type="number"
            step="0.01"
            min="0"
            value={bulk}
            placeholder="85.00"
            onChange={(e) => setBulk(e.target.value)}
          />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={applyBulk}>
          Llenar todo
        </Button>
      </div>

      <div className="max-h-[300px] overflow-y-auto rounded-lg border border-border">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-card border-b border-border">
            <tr>
              <th className="text-left px-3 py-2 font-meta text-mute">UNIDAD</th>
              <th className="text-left px-3 py-2 font-meta text-mute">TIPO</th>
              <th className="text-right px-3 py-2 font-meta text-mute">MONTO ({currency})</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.id} className="border-b border-border last:border-0">
                <td className="px-3 py-1.5">
                  {u.block ? `${u.block} · ` : ""}{u.unit_number}
                </td>
                <td className="px-3 py-1.5 text-mute">
                  {UNIT_TYPE_LABELS[u.type] ?? u.type}
                </td>
                <td className="px-3 py-1.5">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={manual_amounts[u.id] ?? ""}
                    onChange={(e) => onChange({ ...manual_amounts, [u.id]: e.target.value })}
                    className="h-8 text-right"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PreviewStep({
  result,
  units,
  currency,
  description,
  dueDate,
  kind,
}: {
  result: ReturnType<typeof computeInvoiceAmounts>;
  units: Array<ComputeUnit & { unit_number: string; block: string | null }>;
  currency: string;
  description: string;
  dueDate: string;
  kind: InvoiceKind;
}) {
  const total = result.invoices.reduce((s, i) => s + i.amount, 0);
  const totalBs = result.invoices.reduce((s, i) => s + (i.amount_bs ?? 0), 0);
  const totalFondo = result.invoices.reduce((s, i) => s + (i.reserve_amount ?? 0), 0);
  const totalConting = result.invoices.reduce((s, i) => s + (i.contingency_amount ?? 0), 0);

  const unitsById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-cloud/40 border border-border p-3 text-[13px] space-y-1">
        <div className="flex justify-between">
          <span className="text-mute">Tipo</span>
          <span className="font-medium">
            {kind === "monthly" ? "Cuota mensual" : "Derrama extraordinaria"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-mute">Descripción</span>
          <span className="font-medium truncate ml-2">{description}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-mute">Vencimiento</span>
          <span className="font-medium">{formatDueDate(dueDate)}</span>
        </div>
        <div className="flex justify-between border-t border-border pt-1 mt-1">
          <span className="text-mute">Total ({currency})</span>
          <span className="font-display text-[16px] text-marine-deep">{usd(total)}</span>
        </div>
        {totalBs > 0 && (
          <div className="flex justify-between text-mute text-[12px]">
            <span>Equivalente</span>
            <span>{bs(totalBs)}</span>
          </div>
        )}
        {totalFondo > 0 && (
          <div className="flex justify-between text-[12px]">
            <span className="text-mute">De ese total, al fondo de reserva</span>
            <span className="font-medium">{usd(totalFondo)}</span>
          </div>
        )}
        {totalConting > 0 && (
          <div className="flex justify-between text-[12px]">
            <span className="text-mute">De ese total, al fondo de contingencia</span>
            <span className="font-medium">{usd(totalConting)}</span>
          </div>
        )}
      </div>

      {result.errors.length > 0 && (
        <div className="rounded-lg bg-destructive/5 border border-destructive/30 p-3 space-y-1">
          {result.errors.map((e, i) => (
            <p key={i} className="text-[13px] text-destructive">
              {e}
            </p>
          ))}
        </div>
      )}

      {result.warnings.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-1">
          {result.warnings.map((w, i) => (
            <p key={i} className="text-[12px] text-amber-800">
              {w}
            </p>
          ))}
        </div>
      )}

      <div className="max-h-[260px] overflow-y-auto rounded-lg border border-border">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-card border-b border-border">
            <tr>
              <th className="text-left px-3 py-2 font-meta text-mute">UNIDAD</th>
              <th className="text-left px-3 py-2 font-meta text-mute">TIPO</th>
              <th className="text-right px-3 py-2 font-meta text-mute">ALÍCUOTA</th>
              <th className="text-right px-3 py-2 font-meta text-mute">MONTO</th>
            </tr>
          </thead>
          <tbody>
            {result.invoices.map((inv) => {
              const u = unitsById.get(inv.unit_id);
              return (
                <tr key={inv.unit_id} className="border-b border-border last:border-0">
                  <td className="px-3 py-1.5">
                    {u?.block ? `${u.block} · ` : ""}{u?.unit_number ?? inv.unit_id.slice(0, 6)}
                  </td>
                  <td className="px-3 py-1.5 text-mute">
                    {u ? (UNIT_TYPE_LABELS[u.type] ?? u.type) : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right text-mute">
                    {u && u.aliquot !== null ? `${u.aliquot.toFixed(2)}%` : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono">
                    {usd(inv.amount)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
