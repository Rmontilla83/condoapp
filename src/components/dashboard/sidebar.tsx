"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AtryumLogo } from "@/components/brand/atryum-logo";
import { CondoMarca } from "@/components/brand/condo-marca";

const navItems: Array<{ href: string; label: string; icon: string; enConstruccion?: boolean }> = [
  { href: "/dashboard", label: "Inicio", icon: "home" },
  { href: "/pagos", label: "Pagos", icon: "payments" },
  { href: "/mantenimiento", label: "Mantenimiento", icon: "maintenance" },
  { href: "/comunicados", label: "Comunicados", icon: "announcements" },
  { href: "/visitantes", label: "Visitantes (QR)", icon: "qr", enConstruccion: true },
  { href: "/reservas", label: "Reservas", icon: "reservas" },
  { href: "/decisiones", label: "Decisiones", icon: "votaciones" },
  { href: "/conserje", label: "Conserje", icon: "conserje" },
  { href: "/servicios", label: "Servicios", icon: "servicios" },
  { href: "/documentos", label: "Documentos", icon: "documentos" },
];

const adminItems = [
  { href: "/admin", label: "Panel admin", icon: "admin" },
  { href: "/admin/units", label: "Unidades", icon: "units" },
  { href: "/admin/contactos", label: "Contactos", icon: "contactos" },
  { href: "/admin/cuentas", label: "Cuentas por cobrar", icon: "payments" },
  { href: "/admin/libro", label: "Libro contable", icon: "finanzas" },
  { href: "/admin/fondo-reserva", label: "Fondos", icon: "finanzas" },
  { href: "/admin/budget", label: "Presupuesto", icon: "finanzas" },
  { href: "/admin/saldos", label: "Saldos a favor", icon: "payments" },
  { href: "/admin/grupos", label: "Grupos de prorrateo", icon: "units" },
  { href: "/admin/documentos", label: "Gestión de documentos", icon: "documentos" },
  { href: "/admin/censo", label: "Censo documental", icon: "contactos" },
  { href: "/admin/junta", label: "Tareas de la Junta", icon: "votaciones" },
  { href: "/admin/equipo", label: "Equipo y funciones", icon: "contactos" },
  { href: "/admin/historial", label: "Historial", icon: "documentos" },
  { href: "/admin/settings", label: "Configuración", icon: "settings" },
];

/**
 * El menú de quien administra: su trabajo primero, agrupado, y que quepa sin
 * deslizar. Lo que es del vecino (su estado de cuenta, invitar visitas, Atri)
 * queda al final, plegado.
 */
const GRUPOS_ADMIN: { titulo: string | null; plegable?: boolean; items: { href: string; label: string; icon: string }[] }[] = [
  { titulo: null, items: [{ href: "/admin", label: "Hoy", icon: "admin" }] },
  {
    titulo: "Cobranza",
    items: [
      { href: "/admin/cuentas", label: "Cuentas por cobrar", icon: "payments" },
      { href: "/admin/saldos", label: "Saldos a favor", icon: "payments" },
    ],
  },
  {
    titulo: "Condominio",
    items: [
      { href: "/admin/units", label: "Unidades", icon: "units" },
      { href: "/admin/contactos", label: "Contactos", icon: "contactos" },
      { href: "/comunicados", label: "Comunicados", icon: "announcements" },
      { href: "/admin/mantenimiento", label: "Mantenimiento", icon: "maintenance" },
      { href: "/servicios", label: "Directorio de servicios", icon: "servicios" },
      { href: "/reservas", label: "Reservas", icon: "reservas" },
      { href: "/admin/documentos", label: "Documentos", icon: "documentos" },
    ],
  },
  {
    titulo: "Contabilidad",
    items: [
      { href: "/finanzas", label: "Gastos e ingresos", icon: "finanzas" },
      { href: "/admin/libro", label: "Libro contable", icon: "finanzas" },
      { href: "/admin/fondo-reserva", label: "Fondos", icon: "finanzas" },
      { href: "/admin/budget", label: "Presupuesto", icon: "finanzas" },
      { href: "/admin/grupos", label: "Grupos de prorrateo", icon: "units" },
    ],
  },
  {
    titulo: "Junta y control",
    // Se usa de vez en cuando: plegado, el menú completo cabe en una pantalla.
    plegable: true,
    items: [
      { href: "/decisiones", label: "Decisiones", icon: "votaciones" },
      { href: "/admin/junta", label: "Tareas de la Junta", icon: "votaciones" },
      { href: "/admin/censo", label: "Censo documental", icon: "contactos" },
      { href: "/admin/equipo", label: "Equipo y funciones", icon: "contactos" },
      { href: "/admin/historial", label: "Historial", icon: "documentos" },
    ],
  },
  { titulo: null, items: [{ href: "/admin/settings", label: "Configuración", icon: "settings" }] },
];
const VISTA_DEL_VECINO = [
  { href: "/pagos", label: "Pagos", icon: "payments" },
  { href: "/mantenimiento", label: "Reportar avería", icon: "maintenance" },
  { href: "/visitantes", label: "Visitantes", icon: "qr" },
  { href: "/conserje", label: "Conserje", icon: "conserje" },
  { href: "/servicios", label: "Servicios", icon: "servicios" },
  { href: "/documentos", label: "Documentos del vecino", icon: "documentos" },
];

const iconMap: Record<string, React.ReactNode> = {
  documentos: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
    </svg>
  ),
  contactos: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
    </svg>
  ),
  servicios: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
    </svg>
  ),
  conserje: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
    </svg>
  ),
  home: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955a1.126 1.126 0 011.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
    </svg>
  ),
  payments: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />
    </svg>
  ),
  maintenance: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17l-5.384 3.174A1 1 0 014.5 17.447V6.553a1 1 0 011.536-.897l5.384 3.174m0 0l5.384-3.174A1 1 0 0118.34 6.553v10.894a1 1 0 01-1.536.897l-5.384-3.174m0 0V8.25m0 6.92V8.25m0 0L6.75 4.5m4.67 3.75L16.09 4.5" />
    </svg>
  ),
  announcements: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 110-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 01-1.44-4.282m3.102.069a18.03 18.03 0 01-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 018.835 2.535M10.34 6.66a23.847 23.847 0 008.835-2.535m0 0A23.74 23.74 0 0018.795 3m.38 1.125a23.91 23.91 0 011.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 001.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 010 3.46" />
    </svg>
  ),
  votaciones: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  reservas: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
    </svg>
  ),
  finanzas: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
    </svg>
  ),
  qr: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
    </svg>
  ),
  admin: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
    </svg>
  ),
  units: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
    </svg>
  ),
  settings: (
    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.241-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 010-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.28z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
};

export function Sidebar({
  isAdmin = false,
  condominio,
  pendientes = {},
}: {
  isAdmin?: boolean;
  /** Cuántas cosas esperan a esta persona en cada sección (ruta del menú a cantidad). */
  pendientes?: Record<string, number>;
  condominio?: {
    nombre: string;
    ciudad: string | null;
    logoUrl: string | null;
    logoOscuroUrl?: string | null;
  } | null;
}) {
  const actual = usePathname();
  // El ítem se marca apenas se toca: la ruta cambia recién cuando llega la
  // página, y mientras tanto parecía que el clic no había hecho nada.
  const [destino, setDestino] = useState<string | null>(null);
  useEffect(() => setDestino(null), [actual]);
  const pathname = destino ?? actual;

  return (
    <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:overflow-y-auto bg-sidebar text-sidebar-foreground [scrollbar-width:thin]">
      {/* Manda el condominio: su logo (o sus iniciales) y su nombre. */}
      <div className={`flex flex-col items-center gap-3 px-4 text-center ${isAdmin ? "pt-4 pb-3" : "pt-7 pb-6"}`}>
        {condominio?.logoOscuroUrl || condominio?.logoUrl ? (
          <>
            {condominio.logoOscuroUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- logo del condominio, subido por la administración
              <img src={condominio.logoOscuroUrl} alt={condominio.nombre} className={`h-auto ${isAdmin ? "w-[168px]" : "w-[228px]"}`} />
            ) : (
              <span className="rounded-2xl bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- logo del condominio */}
                <img src={condominio.logoUrl!} alt={condominio.nombre} className="h-auto w-[176px]" />
              </span>
            )}
            {condominio.ciudad && !isAdmin && (
              <p className="font-meta text-sidebar-foreground/45">{condominio.ciudad.toUpperCase()}</p>
            )}
          </>
        ) : condominio ? (
          <>
            <CondoMarca nombre={condominio.nombre} logoUrl={condominio.logoUrl} tam={72} tono="oscuro" />
            <div>
              <p className="font-display text-[18px] font-semibold leading-tight tracking-[-0.02em] text-sidebar-foreground">
                {condominio.nombre}
              </p>
              {condominio.ciudad && (
                <p className="mt-1 font-meta text-sidebar-foreground/45">{condominio.ciudad.toUpperCase()}</p>
              )}
            </div>
          </>
        ) : (
          <AtryumLogo variant="stacked" tone="color" className="w-40 h-auto" priority />
        )}
      </div>

      {isAdmin ? (
        <nav aria-label="Secciones" className="flex-1 px-3 pb-2">
          {GRUPOS_ADMIN.map((g, gi) => {
            const enlaces = (
              <div className="space-y-px">
                {g.items.map((item) => {
                  const isActive = estaActivo(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setDestino(item.href)}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-center gap-3 rounded-lg px-3 py-[5px] text-[13.5px] font-medium transition-colors ${
                          isActive
                            ? "bg-sidebar-primary text-sidebar-primary-foreground"
                            : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        }`}
                    >
                      {iconMap[item.icon]}
                      {item.label}
                      <Burbuja n={pendientes[item.href]} activo={isActive} className="ml-auto" />
                    </Link>
                  );
                })}
              </div>
            );
            if (g.plegable) {
              return (
                <details key={gi} className="group/junta mt-3" open={g.items.some((i) => estaActivo(pathname, i.href))}>
                  <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-sidebar-foreground/40 hover:text-sidebar-foreground/70 [&::-webkit-details-marker]:hidden">
                    {g.titulo}
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 transition-transform group-open/junta:rotate-90">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </summary>
                  <div className="mt-1">{enlaces}</div>
                </details>
              );
            }
            return (
              <div key={gi} className={gi === 0 ? "" : "mt-3"}>
                {g.titulo && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-sidebar-foreground/40">{g.titulo}</p>}
                {enlaces}
              </div>
            );
          })}
          <details className="group mt-3" open={VISTA_DEL_VECINO.some((i) => estaActivo(pathname, i.href))}>
            <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-sidebar-foreground/40 hover:text-sidebar-foreground/70 [&::-webkit-details-marker]:hidden">
              Lo que ve el vecino
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 transition-transform group-open:rotate-90">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </summary>
            <div className="mt-1 space-y-px">
              {VISTA_DEL_VECINO.map((item) => {
                const isActive = estaActivo(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDestino(item.href)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 py-[5px] text-[13.5px] font-medium transition-colors ${
                          isActive
                            ? "bg-sidebar-primary text-sidebar-primary-foreground"
                            : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        }`}
                  >
                    {iconMap[item.icon]}
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </details>
        </nav>
      ) : (
        <nav aria-label="Secciones" className="flex-1 space-y-0.5 px-3 pb-6">
          {navItems.map((item) => {
            if (item.enConstruccion) {
              return (
                <div
                  key={item.href}
                  aria-disabled="true"
                  title="Próximamente disponible"
                  className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium text-sidebar-foreground/40 select-none"
                >
                  {iconMap[item.icon]}
                  <span className="truncate">{item.label}</span>
                  <span className="ml-auto shrink-0 rounded-full border border-sidebar-foreground/20 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-sidebar-foreground/55">
                    Pronto
                  </span>
                </div>
              );
            }
            const isActive = estaActivo(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setDestino(item.href)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors ${
                  isActive
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              >
                {iconMap[item.icon]}
                {item.label}
                <Burbuja n={pendientes[item.href]} activo={isActive} className="ml-auto" />
              </Link>
            );
          })}
  
        </nav>
      )}

      {/* Atryum firma abajo, en segundo plano. */}
      <div className={`flex items-center gap-2 px-6 opacity-60 ${isAdmin ? "pb-3" : "pb-6"}`}>
        <span className="font-meta text-sidebar-foreground/60">CON</span>
        <AtryumLogo variant="horizontal" tone="white" className="text-[14px]" />
      </div>
    </aside>
  );
}

/** La burbuja de pendientes de una sección. Sin pendientes no pinta nada. */
function Burbuja({ n, activo = false, className = "" }: { n?: number; activo?: boolean; className?: string }) {
  if (!n) return null;
  return (
    <span
      aria-label={`${n} pendiente${n === 1 ? "" : "s"}`}
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums ${
        activo ? "bg-marine-deep text-frost" : "bg-ember text-marine-deep"
      } ${className}`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

/**
 * "/admin" solo se marca en el panel mismo: con startsWith quedaba encendido
 * junto a "Unidades" o "Saldos a favor", dos ítems activos a la vez.
 */
function estaActivo(pathname: string | null, href: string) {
  if (!pathname) return false;
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(href + "/");
}
