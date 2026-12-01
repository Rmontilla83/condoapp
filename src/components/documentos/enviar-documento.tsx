"use client";

import { useState, useTransition } from "react";
import { enviarComprobantePorCorreo, enviarReciboPorCorreo } from "./enviar-acciones";

function telefonoParaWa(telefono?: string | null): string {
  if (!telefono) return "";
  const digitos = telefono.replace(/\D/g, "");
  if (digitos.length === 11 && digitos.startsWith("0")) return `58${digitos.slice(1)}`;
  if (digitos.length === 10 && digitos.startsWith("4")) return `58${digitos}`;
  return digitos;
}

export function EnviarDocumento({
  tipo,
  id,
  telefono,
  mensajeWa,
}: {
  tipo: "recibo" | "comprobante";
  id: string;
  telefono?: string | null;
  mensajeWa: string;
}) {
  const [pending, start] = useTransition();
  const [estado, setEstado] = useState<{ ok?: string; error?: string } | null>(null);

  const numWa = telefonoParaWa(telefono);
  const waHref = `https://wa.me/${numWa}?text=${encodeURIComponent(mensajeWa)}`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setEstado(null);
          start(async () => {
            const res =
              tipo === "recibo"
                ? await enviarReciboPorCorreo(id)
                : await enviarComprobantePorCorreo(id);
            if ("error" in res) setEstado({ error: res.error });
            else setEstado({ ok: `Enviado (${res.enviados})` });
          });
        }}
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-white px-3.5 text-[13px] font-medium text-marine-deep hover:bg-frost transition-colors disabled:opacity-60"
      >
        <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
        </svg>
        {pending ? "Enviando…" : estado?.ok ? estado.ok : "Enviar por correo"}
      </button>

      <a
        href={waHref}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-[13px] font-medium text-emerald-800 hover:bg-emerald-100 transition-colors"
      >
        <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
        </svg>
        WhatsApp
      </a>

      {estado?.error && (
        <span className="text-[12px] text-destructive">{estado.error}</span>
      )}
    </div>
  );
}
