"use client";

import { Button } from "@/components/ui/button";

export function BotonImprimir({ texto = "Descargar PDF / Imprimir" }: { texto?: string }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" onClick={() => window.print()} className="gap-1.5">
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4 shrink-0"
        >
          <path d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 15.5h12" />
        </svg>
        {texto}
      </Button>
      <span className="text-[11px] text-mute">Elige «Guardar como PDF» en la ventana</span>
    </div>
  );
}
