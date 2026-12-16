/**
 * Categorías del directorio de servicios (migration 045 + rubros extendidos).
 * El orden es el de la pantalla: primero lo que más se pide en un edificio.
 */
export const CATEGORIAS_SERVICIO = [
  { id: "aire_acondicionado", nombre: "Aires acondicionados" },
  { id: "plomeria", nombre: "Plomería" },
  { id: "electricidad", nombre: "Electricidad" },
  { id: "linea_blanca", nombre: "Línea blanca" },
  { id: "carpinteria", nombre: "Carpintería" },
  { id: "albanileria", nombre: "Albañilería" },
  { id: "pintura", nombre: "Pintura" },
  { id: "cerrajeria", nombre: "Cerrajería" },
  { id: "fumigacion", nombre: "Fumigación" },
  { id: "tecnologia", nombre: "Internet y cámaras" },
  { id: "herreria", nombre: "Herrería" },
  { id: "vidrieria", nombre: "Vidrios y ventanas" },
  { id: "limpieza", nombre: "Limpieza" },
  { id: "jardineria", nombre: "Jardinería" },
  { id: "piscina", nombre: "Piscinas" },
  { id: "mudanzas", nombre: "Mudanzas" },
  { id: "gastronomia", nombre: "Gastronomía y eventos" },
  { id: "otro", nombre: "Otros" },
] as const;

export type CategoriaServicio = (typeof CATEGORIAS_SERVICIO)[number]["id"];

/** Categorías aceptadas por el CHECK de la tabla `service_providers`. */
const CATEGORIAS_DB = new Set<string>([
  "aire_acondicionado",
  "plomeria",
  "electricidad",
  "albanileria",
  "pintura",
  "cerrajeria",
  "fumigacion",
  "jardineria",
  "piscina",
  "limpieza",
  "mudanzas",
  "tecnologia",
  "linea_blanca",
  "herreria",
  "vidrieria",
  "otro",
]);

export const NOMBRE_CATEGORIA: Record<string, string> = Object.fromEntries(
  CATEGORIAS_SERVICIO.map((c) => [c.id, c.nombre]),
);

const RUBRO_RE = /^\[RUBRO:([a-z_]+)\]\s*/i;

/** Resuelve la categoría visible (incluyendo rubros extendidos como carpintería o gastronomía). */
export function categoriaRealDe(dbCategory: string, notes?: string | null): string {
  if (notes) {
    const m = notes.match(RUBRO_RE);
    if (m && NOMBRE_CATEGORIA[m[1]]) return m[1];
  }
  return NOMBRE_CATEGORIA[dbCategory] ? dbCategory : "otro";
}

/** Limpia el prefijo interno `[RUBRO:...]` antes de mostrar las notas al usuario. */
export function limpiarNotasServicio(notes?: string | null): string {
  if (!notes) return "";
  return notes.replace(RUBRO_RE, "").trim();
}

/** Convierte una categoría de UI a `(category DB, notes con prefijo si es rubro extendido)`. */
export function empacarCategoriaYNotas(
  uiCategory: string,
  cleanNotes: string | null,
): { dbCategory: string; dbNotes: string | null } {
  const limpio = (cleanNotes ?? "").replace(RUBRO_RE, "").trim();
  if (CATEGORIAS_DB.has(uiCategory)) {
    return { dbCategory: uiCategory, dbNotes: limpio || null };
  }
  const prefijo = `[RUBRO:${uiCategory}]`;
  return {
    dbCategory: "otro",
    dbNotes: limpio ? `${prefijo} ${limpio}` : prefijo,
  };
}

/**
 * Palabras con las que un vecino pide cada servicio. Las usa el conserje en
 * modo demo para entender "se me dañó el aire" o "necesito un cerrajero".
 */
export const PALABRAS_SERVICIO: Record<CategoriaServicio, RegExp> = {
  aire_acondicionado: /\b(aires?( acondicionados?)?|a\/?c|split|climatizaci\w*|no enfria)\b/,
  plomeria: /\b(plomer\w*|tuberi\w*|fuga\w*|bote de agua|destap\w*|griferi\w*|calentador|filtracion\w*|poceta|lavamanos)\b/,
  electricidad: /\b(electricist\w*|breaker|brequer|enchufe\w*|tomacorriente\w*|corto ?circuito|cableado|electric\w*)\b/,
  carpinteria: /\b(carpinter\w*|madera|closet|gabinete|mueble\w*|puerta de madera)\b/,
  albanileria: /\b(albanil\w*|friso|ceramica\w*|remodel\w*|obra|pared\w*|piso\w*)\b/,
  pintura: /\b(pint\w*)\b/,
  cerrajeria: /\b(cerrajer\w*|cerradura\w*|llave\w*|me quede afuera)\b/,
  fumigacion: /\b(fumig\w*|cucaracha\w*|plaga\w*|termita\w*|comejen|zancudo\w*|chiripa\w*)\b/,
  linea_blanca: /\b(nevera\w*|lavadora\w*|secadora\w*|cocina\w*|horno\w*|linea blanca)\b/,
  tecnologia: /\b(internet|wifi|router|camara\w*|cctv|computador\w*|tecnico de redes)\b/,
  herreria: /\b(herrer\w*|reja\w*|soldad\w*|porton\w*)\b/,
  vidrieria: /\b(vidri\w*|ventana\w*|ventanal\w*|puerta de vidrio)\b/,
  limpieza: /\b(limpieza|limpiar|senora de limpieza)\b/,
  jardineria: /\b(jardin\w*|poda\w*|grama)\b/,
  piscina: /\b(piscina\w*)\b/,
  mudanzas: /\b(mudanza\w*|flete\w*)\b/,
  gastronomia: /\b(paella\w*|catering|comida|evento\w*|gastronom\w*|banquete\w*)\b/,
  otro: /$^/,
};

/** Número venezolano a formato wa.me: "0414-555-0142" → "https://wa.me/584145550142". */
export function enlaceWhatsApp(numero: string | null | undefined, mensaje?: string): string | null {
  if (!numero) return null;
  let d = numero.replace(/\D/g, "");
  if (d.startsWith("0")) d = `58${d.slice(1)}`;
  if (d.length < 11) return null;
  const base = `https://wa.me/${d}`;
  return mensaje ? `${base}?text=${encodeURIComponent(mensaje)}` : base;
}
