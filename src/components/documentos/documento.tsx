import Link from "next/link";
import { Volver } from "@/components/volver";
import { BotonImprimir } from "./imprimir";

export interface Membrete {
  nombre: string;
  rif?: string | null;
  direccion?: string | null;
  ciudad?: string | null;
  logoUrl?: string | null;
}

/**
 * Marco de un documento imprimible del condominio (recibo, estado de cuenta,
 * relación de gastos, libro). En pantalla es una hoja sobre el fondo; al
 * imprimir queda solo la hoja. «Imprimir → Guardar como PDF» hace el resto.
 */
export function Documento({
  membrete,
  tipo,
  numero,
  fecha,
  volver,
  acciones,
  sello,
  children,
  pie,
  ancho = "max-w-3xl",
}: {
  membrete: Membrete;
  tipo: string;
  numero?: string;
  fecha: string;
  volver?: { href: string; texto: string };
  acciones?: React.ReactNode;
  sello?: { texto: string; tono: "bien" | "anulado" | "alerta" } | null;
  children: React.ReactNode;
  pie?: React.ReactNode;
  ancho?: string;
}) {
  const colorSello =
    sello?.tono === "bien"
      ? "border-emerald-600 text-emerald-700"
      : sello?.tono === "anulado"
        ? "border-red-600 text-red-600"
        : "border-amber-600 text-amber-700";
  return (
    <div className={`mx-auto ${ancho}`}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        {volver ? (
          <Volver href={volver.href} texto={`Volver a ${volver.texto}`} historial />
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          {acciones}
          <BotonImprimir />
        </div>
      </div>

      <article className="documento relative rounded-2xl border border-border bg-white p-4 text-marine-deep shadow-[0_20px_55px_-30px_rgb(15_46_90/0.35)] sm:p-7 md:p-10 print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-col gap-4 border-b-2 border-marine-deep pb-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6 print:flex-row print:items-start print:justify-between print:gap-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            {membrete.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- logo del condominio en el membrete
              <img src={membrete.logoUrl} alt="" className="h-12 w-auto max-w-[110px] shrink-0 object-contain sm:h-16 sm:max-w-[150px] print:h-16 print:max-w-[150px]" />
            )}
            <div className="min-w-0">
              <p className="font-display text-[17px] sm:text-[19px] font-semibold leading-tight tracking-[-0.02em] break-words">{membrete.nombre}</p>
              {membrete.rif && <p className="text-[12px] text-mute">RIF {membrete.rif}</p>}
              {(membrete.direccion || membrete.ciudad) && (
                <p className="text-[12px] text-mute">{[membrete.direccion, membrete.ciudad].filter(Boolean).join(", ")}</p>
              )}
            </div>
          </div>
          <div className="sm:shrink-0 sm:text-right print:shrink-0 print:text-right">
            <p className="font-meta text-mute">{tipo.toUpperCase()}</p>
            {numero && <p className="mt-1 font-mono text-[16px] sm:text-[17px] font-semibold">{numero}</p>}
            <p className="mt-1 text-[12px] text-mute">{fecha}</p>
          </div>
        </header>

        {sello && (
          <div className="flex justify-end pt-4">
            <span
              className={`rotate-[-6deg] rounded-lg border-[3px] px-4 py-1 font-display text-[20px] font-bold uppercase tracking-[0.12em] opacity-85 ${colorSello}`}
            >
              {sello.texto}
            </span>
          </div>
        )}

        <div className={sello ? "pt-2" : "pt-6"}>{children}</div>

        <footer className="mt-10 flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4 text-[11px] text-mute">
          <div className="max-w-xl">{pie}</div>
          <p>Emitido con Atryum · atryum.net</p>
        </footer>
      </article>
    </div>
  );
}

/** Fila «etiqueta: valor» de los datos del documento. */
export function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="font-meta text-mute">{etiqueta}</dt>
      <dd className="mt-0.5 text-[14px] break-words">{children}</dd>
    </div>
  );
}
