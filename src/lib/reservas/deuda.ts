import { conveniosActivos } from "@/lib/contabilidad/cobranza";
import { ESTADOS_ABIERTOS, estaAbierta, pendienteDe } from "@/lib/cuotas";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayInTimeZone, DEFAULT_TIME_ZONE } from "@/lib/utils";
import { getEffectiveRole } from "@/lib/queries";
import { usd } from "@/lib/format";
import { sujetoDeudaUnidades } from "@/lib/reservas/politicas";
import type { Profile } from "@/types/database";

export interface DeudaReserva {
  cuotas: number;
  monto: number;
  unidades: string[];
}

/**
 * Cuotas VENCIDAS de las unidades del vecino en este condominio: lo que le
 * impide reservar áreas comunes (pedido de Rafael, 2026-09-29).
 *
 * - Solo cuenta lo vencido: la cuota del mes que todavía no vence no bloquea.
 * - Una cuota con el pago ya reportado (en revisión) no cuenta: el vecino hizo
 *   su parte y no se le castiga por lo que tarda la administración.
 * - La administración no tiene este límite.
 *
 * Devuelve null si puede reservar.
 */
export async function deudaQueImpideReservar(
  profile: Profile & { view_as?: string | null },
): Promise<DeudaReserva | null> {
  if (!profile.organization_id) return null;
  const rol = getEffectiveRole(profile);
  if (rol === "admin" || rol === "super_admin") return null;

  const db = createAdminClient();
  const [{ data: miembros }, { data: org }] = await Promise.all([
    db
      .from("unit_members")
      .select("unit_id, units!inner(organization_id, block, unit_number)")
      .eq("profile_id", profile.id)
      .eq("active", true)
      .eq("units.organization_id", profile.organization_id),
    db.from("organizations").select("timezone").eq("id", profile.organization_id).maybeSingle(),
  ]);
  const etiquetaPorUnidad = new Map<string, string>();
  for (const m of miembros ?? []) {
    const id = m.unit_id as string;
    const u = (Array.isArray(m.units) ? m.units[0] : m.units) as {
      block: string | null;
      unit_number: string;
    } | null;
    if (u) {
      etiquetaPorUnidad.set(id, u.block ? `${u.block} · ${u.unit_number}` : u.unit_number);
    }
  }
  const unidades = [...etiquetaPorUnidad.keys()];
  if (unidades.length === 0) return null;

  const hoy = todayInTimeZone((org?.timezone as string) || DEFAULT_TIME_ZONE);
  const { data: cuotas } = await db
    .from("invoices")
    .select("id, unit_id, amount, paid_amount, transactions(status)")
    .in("unit_id", unidades)
    .in("status", [...ESTADOS_ABIERTOS])
    .lt("due_date", hoy);

  const vencidas = (cuotas ?? []).filter(
    (c) =>
      pendienteDe(c) > 0 &&
      !((c.transactions ?? []) as { status: string }[]).some((t) => t.status === "pending"),
  );
  if (vencidas.length === 0) return null;
  // Con un convenio de pago al día, solo se eximen las cuotas de esa unidad.
  const convenios = await conveniosActivos(db, profile.organization_id, hoy);
  const bloqueantes = vencidas.filter((c) => !convenios.get(c.unit_id as string)?.alDia);
  if (bloqueantes.length === 0) return null;
  const unidadesBloqueantes = [
    ...new Set(
      bloqueantes
        .map((c) => etiquetaPorUnidad.get(c.unit_id as string))
        .filter((e): e is string => Boolean(e)),
    ),
  ].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  return {
    cuotas: bloqueantes.length,
    monto: Math.round(bloqueantes.reduce((s, c) => s + pendienteDe(c), 0) * 100) / 100,
    unidades: unidadesBloqueantes,
  };
}

/** El mensaje, en un tono amable: se lee justo cuando el vecino quería reservar. */
export function mensajeDeudaReserva(d: DeudaReserva): string {
  const { sujeto, verbo } = sujetoDeudaUnidades(d.unidades);
  const cuotas = d.cuotas === 1 ? "una cuota vencida" : `${d.cuotas} cuotas vencidas`;
  return (
    `Por ahora no podemos confirmar reservas: ${sujeto} ${verbo} ${cuotas} por ${usd(d.monto)}. ` +
    "Apenas te pongas al día vas a poder reservar sin problema. Si ya pagaste, repórtalo en Pagos: " +
    "mientras la administración lo revisa, las reservas quedan habilitadas."
  );
}
