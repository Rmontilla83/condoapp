"use client";

import { useMemo, useState } from "react";
import { CATEGORIAS_SERVICIO, NOMBRE_CATEGORIA, enlaceWhatsApp } from "@/lib/servicios";
import { LogoProveedor } from "@/components/servicios/categoria-icono";
import { EditarServicioDialog, RetirarServicio, type ProveedorItem } from "./servicio-forms";

export function DirectorioServicios({
  items,
  condominio,
  esAdmin,
  categoriaInicial,
}: {
  items: ProveedorItem[];
  condominio: string;
  esAdmin: boolean;
  categoriaInicial: string | null;
}) {
  const [categoria, setCategoria] = useState<string | null>(categoriaInicial);
  const [busqueda, setBusqueda] = useState("");

  const categoriasConProveedores = useMemo(() => {
    const conteo = new Map<string, number>();
    for (const item of items) {
      conteo.set(item.category, (conteo.get(item.category) ?? 0) + 1);
    }
    return CATEGORIAS_SERVICIO.filter((c) => conteo.has(c.id)).map((c) => ({
      ...c,
      total: conteo.get(c.id) ?? 0,
    }));
  }, [items]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return items.filter((s) => {
      if (categoria && s.category !== categoria) return false;
      if (!q) return true;
      const catNombre = (NOMBRE_CATEGORIA[s.category] ?? "").toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        catNombre.includes(q) ||
        s.notes.toLowerCase().includes(q) ||
        (s.phone ?? "").toLowerCase().includes(q) ||
        (s.recommended_by ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, categoria, busqueda]);

  if (items.length === 0) {
    return (
      <div className="rounded-2xl bg-card border border-border px-6 py-12 text-center">
        <p className="text-[15px] font-medium text-marine-deep">Todavía no hay proveedores en el directorio</p>
        <p className="mt-2 text-[14px] text-mute">
          {esAdmin
            ? "Usa «Agregar proveedor» para cargar técnicos y contratistas recomendados por el condominio."
            : "Si conoces uno bueno, recomiéndaselo a la administración."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Buscador + filtros de categoría */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mute"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
          </svg>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre u oficio (aire, plomero, carpintero…)"
            className="h-11 w-full rounded-xl border border-border bg-card pl-10 pr-4 text-[14px] text-marine-deep placeholder:text-mute focus-visible:outline-2 focus-visible:outline-cyan"
          />
        </div>

        {categoriasConProveedores.length > 1 && (
          <nav aria-label="Categorías" className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoria(null)}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                !categoria
                  ? "bg-marine-deep text-frost"
                  : "border border-border bg-card text-marine-deep/75 hover:bg-frost"
              }`}
            >
              Todos ({items.length})
            </button>
            {categoriasConProveedores.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoria(cat.id)}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  categoria === cat.id
                    ? "bg-marine-deep text-frost"
                    : "border border-border bg-card text-marine-deep/75 hover:bg-frost"
                }`}
              >
                {cat.nombre} ({cat.total})
              </button>
            ))}
          </nav>
        )}
      </div>

      {visibles.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-10 text-center">
          <p className="text-[14px] text-mute">Ningún proveedor coincide con «{busqueda}».</p>
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {visibles.map((s) => {
            const mensajeWa = `Hola, te contacto desde el directorio de servicios de ${condominio} en Atryum.`;
            const wa = enlaceWhatsApp(s.whatsapp || s.phone, mensajeWa);
            const verificado = Boolean(
              s.recommended_by && /verificad|rif|v-\d|j-\d/i.test(s.recommended_by),
            );
            const telefonoVisible = s.phone || s.whatsapp;

            return (
              <li
                key={s.id}
                className="flex flex-col justify-between rounded-2xl bg-card border border-border p-5 transition-colors hover:border-marine/25"
              >
                <div>
                  <div className="flex items-start gap-3.5">
                    <LogoProveedor category={s.category} name={s.name} logoUrl={s.logoUrl} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-cyan-ink">
                          {NOMBRE_CATEGORIA[s.category] ?? "Otros"}
                        </span>
                        {verificado && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                            </svg>
                            Verificado
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 text-[16px] font-semibold leading-snug text-marine-deep">
                        {s.name}
                      </h3>
                      {telefonoVisible && (
                        <p className="mt-0.5 font-mono text-[13px] text-mute">{telefonoVisible}</p>
                      )}
                    </div>
                  </div>

                  {s.notes && (
                    <p className="mt-3 text-[14px] leading-relaxed text-marine-deep/80">{s.notes}</p>
                  )}
                  {s.recommended_by && (
                    <p className="mt-2 text-[12.5px] text-mute">{s.recommended_by}</p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3.5">
                  {wa && (
                    <a
                      href={wa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-[13.5px] font-medium text-white hover:bg-emerald-700"
                    >
                      WhatsApp
                    </a>
                  )}
                  {s.phone && (
                    <a
                      href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}
                      className="rounded-lg border border-border px-3.5 py-2 text-[13.5px] font-medium text-marine-deep hover:bg-frost"
                    >
                      Llamar
                    </a>
                  )}
                  {esAdmin && (
                    <div className="ml-auto flex items-center gap-1.5">
                      <EditarServicioDialog item={s} />
                      <RetirarServicio id={s.id} nombre={s.name} />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
