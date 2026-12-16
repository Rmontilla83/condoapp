"use client";

const ESTILO_CATEGORIA: Record<string, { bg: string; fg: string; path: string }> = {
  aire_acondicionado: {
    bg: "bg-sky-50 border-sky-200/80",
    fg: "text-sky-700",
    path: "M12 3v18m0-18l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12h18M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5",
  },
  plomeria: {
    bg: "bg-blue-50 border-blue-200/80",
    fg: "text-blue-700",
    path: "M12 3.5c-3.8 4.8-6 7.8-6 10.7a6 6 0 0012 0c0-2.9-2.2-5.9-6-10.7z",
  },
  electricidad: {
    bg: "bg-amber-50 border-amber-200/80",
    fg: "text-amber-700",
    path: "M13 2.5L4.5 13h6.5l-1 8.5L19.5 11H13l0-8.5z",
  },
  linea_blanca: {
    bg: "bg-indigo-50 border-indigo-200/80",
    fg: "text-indigo-700",
    path: "M5 3.5h14a1.5 1.5 0 011.5 1.5v14a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 19V5A1.5 1.5 0 015 3.5zM3.5 8.5h17M12 16.5a3 3 0 100-6 3 3 0 000 6z",
  },
  carpinteria: {
    bg: "bg-orange-50 border-orange-200/80",
    fg: "text-orange-800",
    path: "M4 7.5l8-4 8 4v9l-8 4-8-4v-9zM4 7.5l8 4 8-4M12 11.5v9",
  },
  albanileria: {
    bg: "bg-stone-100 border-stone-300/80",
    fg: "text-stone-700",
    path: "M3.5 6.5h17v4h-17zm0 7h17v4h-17zM9 6.5v4m6 3v4",
  },
  pintura: {
    bg: "bg-fuchsia-50 border-fuchsia-200/80",
    fg: "text-fuchsia-700",
    path: "M4 5.5h13a2 2 0 012 2v2a2 2 0 01-2 2H4v-6zm15 3h1.5v5.5H12v6.5",
  },
  cerrajeria: {
    bg: "bg-yellow-50 border-yellow-200/80",
    fg: "text-yellow-800",
    path: "M15 7.5a4 4 0 11-7.4 2.1L3.5 13.7V17h3.3l1.2-1.2V14h1.8l1.2-1.2A4 4 0 0015 7.5z",
  },
  fumigacion: {
    bg: "bg-lime-50 border-lime-200/80",
    fg: "text-lime-700",
    path: "M12 3a4 4 0 00-4 4v2H6l-2 3m16 0l-2-3h-2V7a4 4 0 00-4-4zm-4 6v7a4 4 0 008 0V9H8z",
  },
  tecnologia: {
    bg: "bg-cyan-50 border-cyan-200/80",
    fg: "text-cyan-800",
    path: "M4.5 9.5a11 11 0 0115 0m-12 3a7 7 0 019 0m-6 3a3 3 0 013 0M12 18.5h.01",
  },
  herreria: {
    bg: "bg-slate-100 border-slate-300/80",
    fg: "text-slate-700",
    path: "M14.7 6.3a4 4 0 01-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 005.4-5.4l-2.2 2.2-2-2 2.2-2.2z",
  },
  vidrieria: {
    bg: "bg-teal-50 border-teal-200/80",
    fg: "text-teal-700",
    path: "M4 4h16v16H4V4zm8 0v16M4 12h16",
  },
  limpieza: {
    bg: "bg-emerald-50 border-emerald-200/80",
    fg: "text-emerald-700",
    path: "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3zm6 12l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9L18 15z",
  },
  jardineria: {
    bg: "bg-green-50 border-green-200/80",
    fg: "text-green-700",
    path: "M12 21V11m0 0C12 6.5 8 4 4 5c0 4 2.5 7 8 6zm0 0c0-4.5 4-7 8-6 0 4-2.5 7-8 6z",
  },
  piscina: {
    bg: "bg-sky-50 border-sky-200/80",
    fg: "text-sky-700",
    path: "M3 16c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0M3 20c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0M8 12V6a2 2 0 014 0M16 12V6a2 2 0 014 0M8 9h8",
  },
  mudanzas: {
    bg: "bg-amber-50 border-amber-200/80",
    fg: "text-amber-800",
    path: "M3 7h11v9H3V7zm11 3h4l3 3v3h-7v-6zM7.5 18a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm9 0a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  },
  gastronomia: {
    bg: "bg-rose-50 border-rose-200/80",
    fg: "text-rose-700",
    path: "M4 15h16a8 8 0 00-16 0zm0 0h16v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm8-8v-2m-2 0h4",
  },
  otro: {
    bg: "bg-frost border-border",
    fg: "text-marine-deep",
    path: "M12 6.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM12 3v2m0 14v2m9-9h-2M5 12H3",
  },
};

export function LogoProveedor({
  category,
  name,
  logoUrl,
}: {
  category: string;
  name: string;
  logoUrl?: string | null;
}) {
  if (logoUrl) {
    return (
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-border bg-white p-1.5 shadow-xs flex items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoUrl} alt={`Logo de ${name}`} className="h-full w-full object-contain" />
      </div>
    );
  }
  const estilo = ESTILO_CATEGORIA[category] ?? ESTILO_CATEGORIA.otro;
  return (
    <div
      aria-hidden="true"
      className={`h-14 w-14 shrink-0 rounded-2xl border ${estilo.bg} ${estilo.fg} flex items-center justify-center`}
    >
      <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" stroke="currentColor">
        <path d={estilo.path} />
      </svg>
    </div>
  );
}
