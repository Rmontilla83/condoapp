"use client";

import { useState, useTransition } from "react";
import { enviarAvisoComunicado } from "./actions";

export function BotonEnviarAviso({ announcementId }: { announcementId: string }) {
  const [pending, startTransition] = useTransition();
  const [estado, setEstado] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  function enviar() {
    setEstado(null);
    startTransition(async () => {
      const res = await enviarAvisoComunicado(announcementId);
      if (res.error) {
        setEstado({ tipo: "error", texto: res.error });
      } else {
        setEstado({
          tipo: "ok",
          texto: `Aviso enviado a ${res.enviados ?? 0} correos`,
        });
      }
    });
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={enviar}
        disabled={pending || estado?.tipo === "ok"}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-frost/60 px-2.5 py-1 text-[12px] font-medium text-marine-deep transition-colors hover:border-cyan/50 hover:bg-cyan/5 disabled:opacity-60"
      >
        {pending
          ? "Enviando aviso…"
          : estado?.tipo === "ok"
            ? estado.texto
            : "Enviar aviso por correo"}
      </button>
      {estado?.tipo === "error" && (
        <span className="text-[12px] text-destructive">{estado.texto}</span>
      )}
    </div>
  );
}
