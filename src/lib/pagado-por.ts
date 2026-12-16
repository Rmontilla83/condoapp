/**
 * Utilidades para registrar y leer «Pagado por» (inquilino o tercero) en pagos
 * y saldos a favor, sin alterar el titular propietario del inmueble.
 *
 * Se guarda como etiqueta estructurada `[PAGADO_POR:Nombre]` dentro de
 * `transactions.notes` o `unit_credits.note`, conviviendo sin conflicto con
 * `[ADELANTO:X]` y texto libre.
 */

const RE_PAGADO_POR = /\[PAGADO_POR:([^\]]+)\]/;
const RE_ETIQUETAS = /\[(?:PAGADO_POR|ADELANTO):[^\]]+\]\s*/g;

/** Normaliza el nombre de quien realizó el pago (inquilino o tercero). */
export function normalizarPagadoPor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const limpio = raw.replace(/[\[\]\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return limpio.length > 0 ? limpio : null;
}

/** Extrae el nombre de quien pagó desde `notes` / `note` si tiene `[PAGADO_POR:...]`. */
export function extraerPagadoPor(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const m = notes.match(RE_PAGADO_POR);
  return m ? normalizarPagadoPor(m[1]) : null;
}

/** Quita etiquetas internas (`[PAGADO_POR:...]`, `[ADELANTO:...]`) para mostrar la nota limpia. */
export function limpiarEtiquetasNota(notes: string | null | undefined): string {
  if (!notes) return "";
  return notes.replace(RE_ETIQUETAS, "").trim();
}

/** Adjunta `[PAGADO_POR:...]` sin borrar etiquetas existentes (como `[ADELANTO:...]`) ni la nota libre. */
export function adjuntarPagadoPor(
  notes: string | null | undefined,
  pagadoPor: string | null | undefined,
): string | null {
  const nombre = normalizarPagadoPor(pagadoPor);
  const base = (notes ?? "").replace(RE_PAGADO_POR, "").trim();
  if (!nombre) return base || null;
  return base ? `[PAGADO_POR:${nombre}] ${base}` : `[PAGADO_POR:${nombre}]`;
}
