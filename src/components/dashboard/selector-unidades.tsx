import Link from "next/link";
import { usd } from "@/lib/format";

export interface UnidadOpcion {
  id: string;
  etiqueta: string;
  saldo?: number;
}

/**
 * Barra selectora para propietarios (o inquilinos) con más de una unidad.
 * No se muestra si la persona solo tiene una unidad.
 */
export function SelectorUnidades({
  unidades,
  actual,
  basePath,
}: {
  unidades: UnidadOpcion[];
  actual: string | null;
  basePath: "/dashboard" | "/pagos";
}) {
  if (unidades.length <= 1) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" role="navigation" aria-label="Cambiar de unidad">
      <Link
        href={basePath}
        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
          !actual
            ? "bg-marine-deep text-frost"
            : "border border-border bg-card text-marine-deep/80 hover:bg-frost"
        }`}
      >
        Todas ({unidades.length})
      </Link>
      {unidades.map((u) => {
        const activa = actual === u.id;
        return (
          <Link
            key={u.id}
            href={`${basePath}?unidad=${u.id}`}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
              activa
                ? "bg-marine-deep text-frost"
                : "border border-border bg-card text-marine-deep/80 hover:bg-frost"
            }`}
          >
            <span>{u.etiqueta}</span>
            {u.saldo !== undefined && (
              <span className={`text-[11.5px] tabular-nums ${activa ? "text-frost/80" : u.saldo > 0 ? "text-ember-ink" : "text-cyan-ink"}`}>
                {u.saldo > 0 ? usd(u.saldo) : "Al día"}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
