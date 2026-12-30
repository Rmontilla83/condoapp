/**
 * Helpers puros para reglas de reserva (espera entre reservas y coincidencia
 * de áreas hermanas como "Parrillera 1" y "Parrillera 2"). Sin imports `@/`
 * para poder probarlos directamente con Node.js.
 */

const MESES_CORTOS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

const PALABRAS_VACIAS = new Set([
  "del",
  "las",
  "los",
  "para",
  "area",
  "areas",
  "con",
  "por",
  "una",
  "uno",
  "sobre",
  "junto",
]);

function norm(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

function escaparRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fechaBonita(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const mesIdx = Number(m[2]) - 1;
  const mes = MESES_CORTOS[mesIdx] ?? m[2];
  return `${Number(m[3])} ${mes}`;
}

/** Diferencia exacta de días calendario (`b - a`) entre fechas `YYYY-MM-DD`. */
export function diasCalendarioEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Suma `dias` a una fecha `YYYY-MM-DD` devolviendo `YYYY-MM-DD`. */
export function sumarDiasCalendario(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export type ResultadoEspera =
  | { bloqueada: false }
  | {
      bloqueada: true;
      fechaConflicto: string;
      proximaFechaDisponible: string;
      mensaje: string;
    };

/**
 * Con `cooldownDays = 5` y reserva el `2026-12-30`:
 * - `2026-12-30` (diff 0), `2026-12-31` (+1) … `2027-01-04` (+5) quedan bloqueados.
 * - `2027-01-05` (+6) ya queda libre.
 * También bloquea fechas anteriores dentro de 5 días para impedir saltarse la regla.
 */
export function verificarEsperaEntreReservas(params: {
  fechaNueva: string;
  fechasExistentes: string[];
  cooldownDays: number | null | undefined;
  etiquetaArea: string;
}): ResultadoEspera {
  const { fechaNueva, fechasExistentes, cooldownDays, etiquetaArea } = params;
  if (!cooldownDays || cooldownDays <= 0) return { bloqueada: false };

  const conflictos = fechasExistentes
    .map((fecha) => ({ fecha, diff: diasCalendarioEntre(fecha, fechaNueva) }))
    .filter((c) => Math.abs(c.diff) <= cooldownDays);

  if (conflictos.length === 0) return { bloqueada: false };

  const mismoDia = conflictos.find((c) => c.diff === 0);
  const posteriores = conflictos.filter((c) => c.diff > 0).sort((a, b) => (a.fecha > b.fecha ? -1 : 1));
  const anteriores = conflictos.filter((c) => c.diff < 0).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  const elegido = mismoDia ?? posteriores[0] ?? anteriores[0];
  const proximaFechaDisponible = sumarDiasCalendario(elegido.fecha, cooldownDays + 1);

  if (elegido.diff === 0) {
    return {
      bloqueada: true,
      fechaConflicto: elegido.fecha,
      proximaFechaDisponible,
      mensaje: `Ya tienes una reserva en ${etiquetaArea} para el ${fechaBonita(elegido.fecha)}. Debe pasar un mínimo de ${cooldownDays} días entre reservas.`,
    };
  }
  if (elegido.diff > 0) {
    return {
      bloqueada: true,
      fechaConflicto: elegido.fecha,
      proximaFechaDisponible,
      mensaje: `No puedes reservar todavía: ya tienes una reserva el ${fechaBonita(elegido.fecha)} y deben pasar más de ${cooldownDays} días entre reservas (podrás reservar nuevamente desde el ${fechaBonita(proximaFechaDisponible)}).`,
    };
  }
  return {
    bloqueada: true,
    fechaConflicto: elegido.fecha,
    proximaFechaDisponible,
    mensaje: `Esa fecha queda a menos de ${cooldownDays + 1} días de tu reserva del ${fechaBonita(elegido.fecha)}. Deben pasar más de ${cooldownDays} días entre reservas.`,
  };
}

/**
 * Busca áreas coincidentes:
 * 1) Si existe coincidencia exacta (sin acentos ni mayúsculas), devuelve solo esa.
 * 2) Si no, devuelve todas las coincidencias parciales ordenadas por nombre.
 */
export function buscarAreasCoincidentes<T extends { name: string }>(
  areas: T[],
  consulta: string,
): { exacta: boolean; coincidencias: T[] } {
  const buscado = norm(consulta);
  if (!buscado) return { exacta: false, coincidencias: [] };

  const exacta = areas.find((a) => norm(a.name) === buscado);
  if (exacta) return { exacta: true, coincidencias: [exacta] };

  const parciales = areas
    .filter((a) => {
      const n = norm(a.name);
      return n.includes(buscado) || buscado.includes(n);
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  return { exacta: false, coincidencias: parciales };
}

/**
 * Detecta en un texto qué área (o palabra base compartida como "parrillera")
 * está preguntando el vecino en el modo demo de Atri.
 */
export function detectarConsultaAreaEnTexto(
  nombres: string[],
  textoNormalizado: string,
): string | null {
  const t = norm(textoNormalizado);
  if (!t || nombres.length === 0) return null;

  // 1) Coincidencia con nombre completo (más largos primero: "Parrillera 2" antes que "Parrillera").
  const porLargo = [...nombres].sort((a, b) => norm(b).length - norm(a).length);
  for (const nombre of porLargo) {
    const n = norm(nombre);
    if (!n) continue;
    const re = new RegExp(`(?:^|[^a-z0-9])${escaparRegex(n)}(?:$|[^a-z0-9])`);
    if (re.test(t)) return nombre;
  }

  // 2) Palabra significativa compartida (ej. "parrillera" → Parrillera 1 y Parrillera 2).
  const palabras = new Set<string>();
  for (const nombre of nombres) {
    for (const token of norm(nombre).split(/[^a-z0-9]+/)) {
      if (token.length < 3) continue;
      if (/^\d+$/.test(token)) continue;
      if (PALABRAS_VACIAS.has(token)) continue;
      palabras.add(token);
    }
  }

  const palabrasOrdenadas = [...palabras].sort((a, b) => b.length - a.length);
  for (const palabra of palabrasOrdenadas) {
    const re = new RegExp(`(?:^|[^a-z0-9])${escaparRegex(palabra)}s?(?:$|[^a-z0-9])`);
    if (re.test(t)) return palabra;
  }

  return null;
}

/**
 * Redacta el sujeto gramatical ("Tu apartamento", "Torre B · 5-3",
 * "Torre B · 3-1 y Torre B · 5-3", "A, B y C") y el verbo correspondiente
 * para avisos de bloqueo por cuotas vencidas.
 */
export function sujetoDeudaUnidades(unidades?: string[]): {
  sujeto: string;
  verbo: "tiene" | "tienen";
} {
  const limpias = [...new Set((unidades ?? []).map((u) => u.trim()).filter(Boolean))];
  if (limpias.length === 0) return { sujeto: "Tu apartamento", verbo: "tiene" };
  if (limpias.length === 1) return { sujeto: limpias[0], verbo: "tiene" };
  if (limpias.length === 2) return { sujeto: `${limpias[0]} y ${limpias[1]}`, verbo: "tienen" };
  return {
    sujeto: `${limpias.slice(0, -1).join(", ")} y ${limpias[limpias.length - 1]}`,
    verbo: "tienen",
  };
}
