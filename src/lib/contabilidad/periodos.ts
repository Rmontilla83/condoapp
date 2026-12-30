/**
 * Helpers puros para agrupar cuentas por cobrar por mes/período y resumir el
 * último pago real de cada unidad. Sin imports de ruta `@/` para poder
 * probarlos directamente con Node.js.
 */

export interface ColumnaPeriodo {
  clave: string;
  texto: string;
  vencida: boolean;
  orden: number;
}

export interface UltimoPago {
  /** Fecha local en formato `YYYY-MM-DD`. */
  fecha: string;
  monto: number;
}

export interface MovimientoPagoEntrada {
  unitId: string;
  paidAt: string;
  fechaLocal: string;
  monto: number;
  groupId?: string | null;
  id: string;
}

const MESES_CORTOS = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
] as const;

const r2 = (n: number) => Math.round(n * 100) / 100;

export function clavePeriodoDe(cuota: { kind?: string | null; due_date: string }): string {
  if (cuota.kind === "opening") return "apertura";
  if (cuota.kind === "extraordinary") return "extraordinaria";
  if (cuota.kind === "interest") return "intereses";
  if (/^\d{4}-\d{2}/.test(cuota.due_date)) return cuota.due_date.slice(0, 7);
  return "otros";
}

export function etiquetaPeriodo(clave: string): string {
  if (clave === "apertura") return "Saldo anterior";
  if (clave === "extraordinaria") return "Extraordinarias";
  if (clave === "intereses") return "Intereses";
  if (clave === "otros") return "Otros";
  const m = /^(\d{4})-(\d{2})$/.exec(clave);
  if (!m) return clave;
  const mesIdx = Number(m[2]) - 1;
  if (mesIdx < 0 || mesIdx > 11) return clave;
  return `${MESES_CORTOS[mesIdx]} ${m[1]}`;
}

function ordenDePeriodo(clave: string): number {
  if (clave === "apertura") return 0;
  const m = /^(\d{4})-(\d{2})$/.exec(clave);
  if (m) return Number(m[1]) * 100 + Number(m[2]);
  if (clave === "extraordinaria") return 999901;
  if (clave === "intereses") return 999902;
  return 999903;
}

export function construirColumnasPeriodo(
  periodosPorUnidad: Record<string, number>[],
  hoy: string,
): ColumnaPeriodo[] {
  const mesActual = hoy.slice(0, 7);
  const claves = new Set<string>();
  for (const periodos of periodosPorUnidad) {
    for (const [clave, monto] of Object.entries(periodos)) {
      if (monto > 0) claves.add(clave);
    }
  }
  return [...claves]
    .map((clave) => ({
      clave,
      texto: etiquetaPeriodo(clave),
      vencida:
        clave === "apertura" ||
        clave === "intereses" ||
        (/^\d{4}-\d{2}$/.test(clave) && clave < mesActual),
      orden: ordenDePeriodo(clave),
    }))
    .sort((a, b) => a.orden - b.orden || a.clave.localeCompare(b.clave));
}

function compararPaidAt(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Agrupa pagos reales por `(unitId, groupId ?? id)` para sumar pagos
 * multi-recibo y excedentes en `unit_credits` que comparten el mismo grupo, y
 * devuelve el pago más reciente por unidad.
 */
export function agruparUltimoPago(movimientos: MovimientoPagoEntrada[]): Map<string, UltimoPago> {
  const grupos = new Map<string, { unitId: string; paidAt: string; fechaLocal: string; monto: number }>();

  for (const mov of movimientos) {
    if (!mov.unitId || !mov.paidAt || !(mov.monto > 0)) continue;
    const key = `${mov.unitId}::${mov.groupId ?? mov.id}`;
    const actual = grupos.get(key);
    if (!actual) {
      grupos.set(key, {
        unitId: mov.unitId,
        paidAt: mov.paidAt,
        fechaLocal: mov.fechaLocal,
        monto: r2(mov.monto),
      });
    } else {
      actual.monto = r2(actual.monto + mov.monto);
      if (compararPaidAt(mov.paidAt, actual.paidAt) > 0) {
        actual.paidAt = mov.paidAt;
        actual.fechaLocal = mov.fechaLocal;
      }
    }
  }

  const ultimoPorUnidad = new Map<string, { paidAt: string; fecha: string; monto: number }>();
  for (const g of grupos.values()) {
    const prev = ultimoPorUnidad.get(g.unitId);
    if (
      !prev ||
      compararPaidAt(g.paidAt, prev.paidAt) > 0 ||
      (compararPaidAt(g.paidAt, prev.paidAt) === 0 && g.monto > prev.monto)
    ) {
      ultimoPorUnidad.set(g.unitId, { paidAt: g.paidAt, fecha: g.fechaLocal, monto: g.monto });
    }
  }

  const salida = new Map<string, UltimoPago>();
  for (const [unitId, val] of ultimoPorUnidad) {
    salida.set(unitId, { fecha: val.fecha, monto: val.monto });
  }
  return salida;
}

/** `"2026-12-28"` → `"28/12/2026"`. */
export function fechaCortaLatina(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}
