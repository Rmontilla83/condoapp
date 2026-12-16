"use client";

import { useState, useTransition } from "react";
import { CATEGORIAS_SERVICIO } from "@/lib/servicios";
import { agregarServicio, editarServicio, retirarServicio } from "./actions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const campo =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-cyan";

export interface ProveedorItem {
  id: string;
  category: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  notes: string;
  recommended_by: string | null;
  logoUrl: string | null;
}

export function AgregarServicio() {
  const [abierto, setAbierto] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  return (
    <Dialog open={abierto} onOpenChange={(v) => { setAbierto(v); if (!v) setError(""); }}>
      <DialogTrigger
        render={
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-xl bg-marine-deep px-4 py-2.5 text-[14px] font-semibold text-frost shadow-xs transition-colors hover:bg-marine-deep/90"
          />
        }
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
        Agregar proveedor
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Agregar al directorio</DialogTitle>
          <DialogDescription>
            Si subes el logo del proveedor se mostrará en su tarjeta; si no, Atryum genera un ícono según su categoría.
          </DialogDescription>
        </DialogHeader>
        <form
          action={(fd) =>
            start(async () => {
              setError("");
              const r = await agregarServicio(fd);
              if ("error" in r) setError(r.error);
              else window.location.reload();
            })
          }
          className="grid gap-3 sm:grid-cols-2 pt-1"
        >
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">Categoría</span>
            <select name="category" required defaultValue="" className={campo}>
              <option value="" disabled>
                Elige una
              </option>
              {CATEGORIAS_SERVICIO.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">Nombre / Empresa</span>
            <input name="name" required maxLength={80} placeholder="Frío Oriente, José Rodríguez…" className={campo} />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">Teléfono</span>
            <input name="phone" inputMode="tel" maxLength={40} placeholder="0414-000-0000" className={campo} />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">WhatsApp (si es distinto)</span>
            <input name="whatsapp" inputMode="tel" maxLength={40} placeholder="Opcional" className={campo} />
          </label>
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="font-semibold">Especialidad / Descripción</span>
            <input
              name="notes"
              maxLength={280}
              placeholder="Ej.: Mantenimiento e instalación de splits, responde el mismo día"
              className={campo}
            />
          </label>
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="font-semibold">Verificación / Recomendado por</span>
            <input
              name="recommended_by"
              maxLength={80}
              placeholder="Ej.: Verificado por la Junta · RIF J-000000000"
              className={campo}
            />
          </label>
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="font-semibold">Logo o imagen (opcional, JPG/PNG/WebP · máx. 2 MB)</span>
            <input name="logo" type="file" accept="image/jpeg,image/png,image/webp" className={campo} />
          </label>
          {error && <p className="sm:col-span-2 text-sm text-destructive">{error}</p>}
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-marine-deep"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-marine-deep px-4 py-2 text-sm font-medium text-frost disabled:opacity-50"
            >
              {pending ? "Guardando…" : "Agregar al directorio"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditarServicioDialog({ item }: { item: ProveedorItem }) {
  const [abierto, setAbierto] = useState(false);
  const [pending, start] = useTransition();
  const [quitarLogo, setQuitarLogo] = useState(false);
  const [error, setError] = useState("");

  return (
    <Dialog
      open={abierto}
      onOpenChange={(v) => {
        setAbierto(v);
        if (!v) {
          setError("");
          setQuitarLogo(false);
        }
      }}
    >
      <DialogTrigger
        render={
          <button
            type="button"
            className="rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-marine-deep hover:bg-frost"
          />
        }
      >
        Editar
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar proveedor</DialogTitle>
          <DialogDescription>
            Actualiza datos, teléfono, verificación o sube el logo de «{item.name}».
          </DialogDescription>
        </DialogHeader>
        <form
          action={(fd) =>
            start(async () => {
              setError("");
              if (quitarLogo) fd.set("quitar_logo", "1");
              const r = await editarServicio(item.id, fd);
              if ("error" in r) setError(r.error);
              else window.location.reload();
            })
          }
          className="grid gap-3 sm:grid-cols-2 pt-1"
        >
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">Categoría</span>
            <select name="category" required defaultValue={item.category} className={campo}>
              {CATEGORIAS_SERVICIO.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">Nombre / Empresa</span>
            <input name="name" required maxLength={80} defaultValue={item.name} className={campo} />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">Teléfono</span>
            <input name="phone" inputMode="tel" maxLength={40} defaultValue={item.phone ?? ""} className={campo} />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-semibold">WhatsApp</span>
            <input name="whatsapp" inputMode="tel" maxLength={40} defaultValue={item.whatsapp ?? ""} className={campo} />
          </label>
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="font-semibold">Especialidad / Descripción</span>
            <input name="notes" maxLength={280} defaultValue={item.notes} className={campo} />
          </label>
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="font-semibold">Verificación / Recomendado por</span>
            <input name="recommended_by" maxLength={80} defaultValue={item.recommended_by ?? ""} className={campo} />
          </label>
          <div className="space-y-2 text-sm sm:col-span-2">
            <label className="block space-y-1.5">
              <span className="font-semibold">
                {item.logoUrl ? "Cambiar logo (JPG/PNG/WebP · máx. 2 MB)" : "Subir logo (opcional, máx. 2 MB)"}
              </span>
              <input name="logo" type="file" accept="image/jpeg,image/png,image/webp" className={campo} />
            </label>
            {item.logoUrl && (
              <label className="flex items-center gap-2 text-xs text-mute cursor-pointer">
                <input
                  type="checkbox"
                  checked={quitarLogo}
                  onChange={(e) => setQuitarLogo(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                Quitar logo actual y usar el ícono genérico de la categoría
              </label>
            )}
          </div>
          {error && <p className="sm:col-span-2 text-sm text-destructive">{error}</p>}
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-marine-deep"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-marine-deep px-4 py-2 text-sm font-medium text-frost disabled:opacity-50"
            >
              {pending ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RetirarServicio({ id, nombre }: { id: string; nombre: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!confirm(`¿Quitar a «${nombre}» del directorio?`)) return;
        start(async () => {
          const r = await retirarServicio(id);
          if (!("error" in r)) window.location.reload();
        });
      }}
      className="rounded-lg border border-red-200 px-3 py-2 text-[13px] font-medium text-red-600 hover:bg-red-50"
    >
      {pending ? "Quitando…" : "Quitar"}
    </button>
  );
}
