"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const residentMainItems = [
  {
    href: "/dashboard",
    label: "Inicio",
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955a1.126 1.126 0 011.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
      </svg>
    ),
  },
  {
    href: "/pagos",
    label: "Pagos",
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />
      </svg>
    ),
  },
  {
    href: "/comunicados",
    label: "Avisos",
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 110-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 01-1.44-4.282m3.102.069a18.03 18.03 0 01-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 018.835 2.535M10.34 6.66a23.847 23.847 0 008.835-2.535m0 0A23.74 23.74 0 0018.795 3m.38 1.125a23.91 23.91 0 011.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 001.014-5.395" />
      </svg>
    ),
  },
];

const mainItems = [
  {
    href: "/dashboard",
    label: "Inicio",
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955a1.126 1.126 0 011.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
      </svg>
    ),
  },
  {
    href: "/pagos",
    label: "Pagos",
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />
      </svg>
    ),
  },
  {
    href: "/visitantes",
    label: "QR",
    enConstruccion: true,
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
      </svg>
    ),
  },
  {
    href: "/mantenimiento",
    label: "Mantenimiento",
    icon: (
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17l-5.384 3.174A1 1 0 014.5 17.447V6.553a1 1 0 011.536-.897l5.384 3.174m0 0l5.384-3.174A1 1 0 0118.34 6.553v10.894a1 1 0 01-1.536.897l-5.384-3.174" />
      </svg>
    ),
  },
];

const moreItemsBase = [
  { href: "/conserje", label: "Atri", adminOnly: false },
  { href: "/mantenimiento", label: "Averías", adminOnly: false },
  { href: "/documentos", label: "Documentos", adminOnly: false },
  { href: "/comunicados", label: "Comunicados", adminOnly: false },
  { href: "/mi-unidad", label: "Mi unidad", adminOnly: false },
  { href: "/reservas", label: "Reservas", adminOnly: false },
  { href: "/decisiones", label: "Decisiones", adminOnly: false },
  { href: "/servicios", label: "Servicios", adminOnly: false },
  { href: "/finanzas", label: "Finanzas", adminOnly: true },
  // En el celular, el menú "Más" era la ÚNICA navegación: sin estas entradas,
  // Unidades, Saldos a favor y Configuración no se podían abrir desde el teléfono.
  { href: "/admin", label: "Panel admin", adminOnly: true },
  { href: "/admin/units", label: "Unidades", adminOnly: true },
  { href: "/admin/contactos", label: "Contactos", adminOnly: true },
  { href: "/admin/cuentas", label: "Cuentas", adminOnly: true },
  { href: "/admin/libro", label: "Libro contable", adminOnly: true },
  { href: "/admin/fondo-reserva", label: "Fondos", adminOnly: true },
  { href: "/admin/saldos", label: "Saldos a favor", adminOnly: true },
  { href: "/admin/grupos", label: "Grupos", adminOnly: true },
  { href: "/admin/budget", label: "Presupuesto", adminOnly: true },
  { href: "/admin/documentos", label: "Gestión docs.", adminOnly: true },
  { href: "/admin/censo", label: "Censo", adminOnly: true },
  { href: "/admin/junta", label: "Tareas Junta", adminOnly: true },
  { href: "/admin/equipo", label: "Equipo", adminOnly: true },
  { href: "/admin/historial", label: "Historial", adminOnly: true },
  { href: "/admin/settings", label: "Configuración", adminOnly: true },
  { href: "/perfil", label: "Perfil", adminOnly: false },
];

export function BottomNav({ isAdmin = false, pendientes = {} }: { isAdmin?: boolean; pendientes?: Record<string, number> }) {
  const actual = usePathname();
  const [showMore, setShowMore] = useState(false);
  // Se marca al tocar, sin esperar a que llegue la página.
  const [destino, setDestino] = useState<string | null>(null);
  useEffect(() => setDestino(null), [actual]);
  const pathname = destino ?? actual;

  const barItems = isAdmin ? mainItems : residentMainItems;
  const enLaBarra = new Set(barItems.map((i) => i.href));
  const moreItems = moreItemsBase
    .filter((item) => !item.adminOnly || isAdmin)
    .filter((item) => !enLaBarra.has(item.href));
  // Lo que espera dentro de «Más»: sin contar lo que ya tiene burbuja en la barra.
  const pendientesEnMas = moreItems.reduce((s, i) => s + (enLaBarra.has(i.href) ? 0 : (pendientes[i.href] ?? 0)), 0);

  const isMoreActive = moreItems.some(
    (item) => estaActivo(pathname, item.href)
  );

  return (
    <>
      {/* More menu overlay */}
      {showMore && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setShowMore(false)}>
          <div className="absolute inset-0 bg-marine-deep/30" />
          <div className="absolute bottom-20 right-3 left-3 bg-card rounded-2xl border border-border shadow-2xl p-2 animate-in fade-in slide-in-from-bottom-4 duration-200">
            <div className="grid grid-cols-3 gap-1">
              {moreItems.map((item) => {
                const isActive = estaActivo(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => {
                      setShowMore(false);
                      setDestino(item.href);
                    }}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-3 text-[12px] font-medium transition-colors ${
                      isActive ? "bg-marine-deep text-frost" : "text-marine-deep/70 hover:bg-cloud/50"
                    }`}
                  >
                    {item.label}
                    <Burbuja n={pendientes[item.href]} />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Bottom bar — Ink background */}
      {/* pb con safe-area: en iPhone la franja del gesto de inicio se comía la
          fila de etiquetas y "Mantenimiento" quedaba a medias. */}
      <nav
        data-print-hide
        aria-label="Navegación principal"
        className="fixed bottom-0 left-0 right-0 z-50 bg-sidebar text-sidebar-foreground md:hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-center justify-around py-2">
          {barItems.map((item) => {
            if ("enConstruccion" in item && item.enConstruccion && !isAdmin) {
              return (
                <div
                  key={item.href}
                  aria-disabled="true"
                  title="En construcción"
                  className="relative flex cursor-not-allowed flex-col items-center gap-1 px-2 py-1.5 text-[10px] font-medium whitespace-nowrap text-sidebar-foreground/35 select-none"
                >
                  {item.icon}
                  <span>{item.label} · Pronto</span>
                </div>
              );
            }
            const isActive = estaActivo(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setDestino(item.href)}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex flex-col items-center gap-1 px-2 py-1.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                  isActive ? "text-ember" : "text-sidebar-foreground/60"
                }`}
              >
                {item.icon}
                {item.label}
                <Burbuja n={pendientes[item.href]} className="absolute -top-0.5 left-1/2 ml-1.5" />
              </Link>
            );
          })}
          <button
            onClick={() => setShowMore(!showMore)}
            aria-expanded={showMore}
            aria-haspopup="menu"
            aria-label="Más secciones"
            className={`relative flex flex-col items-center gap-1 px-3 py-1.5 text-[10px] font-medium transition-colors ${
              isMoreActive || showMore ? "text-ember" : "text-sidebar-foreground/60"
            }`}
          >
            <Burbuja n={pendientesEnMas} className="absolute -top-0.5 left-1/2 ml-1.5" />
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
            Más
          </button>
        </div>
      </nav>
    </>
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
