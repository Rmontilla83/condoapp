import Link from "next/link";
import { getCurrentProfile } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { ReserveDialog } from "./reserve-dialog";
import { deudaQueImpideReservar } from "@/lib/reservas/deuda";
import { sujetoDeudaUnidades } from "@/lib/reservas/politicas";
import { usd } from "@/lib/format";
import { CancelButton } from "./cancel-button";
import {
  DEFAULT_TIME_ZONE,
  formatDateInZone,
  formatTimeInZone,
  todayInTimeZone,
} from "@/lib/utils";

// Iconos geométricos por tipo de área (sustituye emojis del brand original)
function AreaIcon({ name, className }: { name: string; className?: string }) {
  const normalized = name.toLowerCase();
  const common = `h-5 w-5 ${className ?? ""}`;

  if (normalized.includes("piscina")) {
    return (
      <svg className={common} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15a4.5 4.5 0 004.5 4.5 4.5 4.5 0 014.5 4.5M2.25 15a4.5 4.5 0 014.5-4.5 4.5 4.5 0 004.5-4.5M2.25 15h19.5M21.75 15a4.5 4.5 0 00-4.5 4.5 4.5 4.5 0 01-4.5 4.5M21.75 15a4.5 4.5 0 01-4.5-4.5 4.5 4.5 0 00-4.5-4.5" />
      </svg>
    );
  }
  if (normalized.includes("gym") || normalized.includes("gimnasio")) {
    return (
      <svg className={common} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l-3 3 3 3M18 9l3 3-3 3M9 6h6M9 18h6M12 3v18" />
      </svg>
    );
  }
  if (normalized.includes("bbq") || normalized.includes("parrill") || normalized.includes("asado")) {
    return (
      <svg className={common} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.048 8.287 8.287 0 009 9.6a8.983 8.983 0 013.361-6.867 8.21 8.21 0 003 2.48z" />
      </svg>
    );
  }
  if (normalized.includes("playa") || normalized.includes("muelle") || normalized.includes("marina")) {
    return (
      <svg className={common} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1.5M5.636 5.636l1.06 1.06M3 12h1.5m14.304-5.304l1.06-1.06M19.5 12H21M8.25 12a3.75 3.75 0 017.5 0M2.25 16.5c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1M2.25 20.25c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1" />
      </svg>
    );
  }
  if (normalized.includes("caney") || normalized.includes("kiosko") || normalized.includes("quiosco") || normalized.includes("churuata")) {
    return (
      <svg className={common} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 11.25L12 3.75l9.75 7.5M4.5 10.5v.75M19.5 10.5v.75M6 11.25V21m12-9.75V21M3 21h18M9 16.5h6" />
      </svg>
    );
  }
  // Default — salón / coworking / cancha
  return (
    <svg className={common} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m3-3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
    </svg>
  );
}

export default async function ReservasPage() {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return null;

  const supabase = await createClient();

  const [orgRes, areasRes, reservationsRes, deuda] = await Promise.all([
    supabase
      .from("organizations")
      .select("timezone")
      .eq("id", profile.organization_id)
      .maybeSingle(),
    supabase
      .from("common_areas")
      .select(
        "id, name, description, capacity, rules, max_reservations_per_week, max_duration_hours, min_advance_hours, max_advance_days, cooldown_days, policy_group",
      )
      .eq("organization_id", profile.organization_id)
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("reservations")
      .select("*, common_areas(name, is_active), profiles:reserved_by(full_name)")
      .eq("status", "confirmed")
      .gte("end_time", new Date().toISOString())
      .order("start_time", { ascending: true }),
    deudaQueImpideReservar(profile),
  ]);

  // Sin zona explícita, el servidor formateaba en UTC y el navegador en la hora
  // del visitante: la misma reserva se leía distinta antes y después de hidratar.
  const zona = orgRes.data?.timezone || DEFAULT_TIME_ZONE;
  // Primer día reservable en la hora del condominio, no en la del navegador.
  const hoy = todayInTimeZone(zona);
  const manana = new Date(`${hoy}T12:00:00Z`);
  manana.setUTCDate(manana.getUTCDate() + 1);
  const primerDiaReservable = manana.toISOString().slice(0, 10);

  const areas = areasRes.data ?? [];
  // Los próximos 7 días en la hora del condominio, para la tira de disponibilidad.
  const semana = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${hoy}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return {
      iso: d.toISOString().slice(0, 10),
      corto: d.toLocaleDateString("es-VE", { weekday: "short", timeZone: "UTC" }).replace(".", "").toUpperCase(),
      numero: d.getUTCDate(),
    };
  });
  const reservations = reservationsRes.data ?? [];

  const myReservations = reservations.filter((r) => r.reserved_by === profile.id);
  const otherReservations = reservations.filter((r) => r.reserved_by !== profile.id);

  function formatTime(iso: string) {
    return formatTimeInZone(iso, zona);
  }
  function formatDate(iso: string) {
    return formatDateInZone(iso, zona).toUpperCase();
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="font-meta-loose text-cyan-ink">ÁREAS COMUNES</span>
          <h1 className="mt-4 font-display text-[clamp(1.75rem,3.5vw,2.5rem)] leading-[1.1] tracking-[-0.03em] text-marine-deep">
            Reservas
          </h1>
        </div>
        {areas.length > 0 && (
          <ReserveDialog
            areas={areas}
            hoy={hoy}
            manana={primerDiaReservable}
            deuda={deuda}
            primerNombre={(profile.full_name ?? "").trim().split(/\s+/)[0] ?? ""}
          />
        )}
      </div>

      {deuda !== null && (() => {
        const { sujeto, verbo } = sujetoDeudaUnidades(deuda.unidades);
        return (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[14px] leading-relaxed text-amber-900">
            Para reservar necesitas estar solvente con el condominio (
            <strong>{sujeto}</strong> {verbo}{" "}
            <strong>{deuda.cuotas === 1 ? "1 cuota vencida" : `${deuda.cuotas} cuotas vencidas`}</strong> por{" "}
            <strong>{usd(deuda.monto)}</strong>). Si ya pagaste, repórtalo en{" "}
            <Link href="/pagos" className="font-medium underline">
              Pagos
            </Link>{" "}
            y las reservas se habilitan de inmediato.
          </p>
        );
      })()}

      {/* Sin áreas cargadas, esta pantalla era un título y nada debajo, con un
          botón que abría un formulario sin opciones. Un vacío que no explica
          nada deja al propietario pensando que la app está rota. */}
      {areas.length === 0 ? (
        <div className="rounded-2xl bg-card border border-border p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-cloud">
            <svg className="h-6 w-6 text-mute" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 21v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21m0 0h4.5V3.545M12.75 21h7.5V10.75M2.25 21h1.5m18 0h-18M2.25 9l4.5-1.636M18.75 3l-1.5.545m0 6.205l3 1m1.5.5l-1.5-.5M6.75 7.364V3h-3v18m3-13.636l10.5-3.819" />
            </svg>
          </span>
          <p className="mt-4 text-[15px] font-medium text-marine-deep">
            Tu condominio todavía no tiene áreas comunes reservables
          </p>
          <p className="mt-2 text-[14px] text-mute max-w-sm mx-auto">
            Pídele al administrador que agregue el salón de fiestas, la piscina o
            la cancha desde su panel, y acá vas a poder reservarlos.
          </p>
        </div>
      ) : (
      <div>
        <p className="font-meta text-mute mb-3">DISPONIBILIDAD · PRÓXIMOS 7 DÍAS</p>
        {/* Antes eran tarjetas con nombre y capacidad: para saber si el caney
            estaba libre el sábado había que abrir el formulario y probar. */}
        <div className="space-y-3">
          {areas.map((area) => (
            <div key={area.id} className="rounded-2xl bg-card border border-border p-4 md:p-5">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-marine-deep text-frost shrink-0">
                  <AreaIcon name={area.name} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium text-marine-deep">{area.name}</p>
                  <p className="font-meta text-mute">
                    {[
                      area.capacity ? `HASTA ${area.capacity} PERSONAS` : null,
                      area.max_duration_hours ? `MÁX. ${area.max_duration_hours} H` : null,
                      area.min_advance_hours ? `${area.min_advance_hours} H DE ANTICIPACIÓN` : null,
                      area.cooldown_days ? `ESPERA ${area.cooldown_days} DÍAS` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {area.rules && <p className="mt-1 text-[13px] text-mute line-clamp-2">{area.rules}</p>}
                </div>
              </div>
              <ul className="mt-3 grid grid-cols-7 gap-1" aria-label={`Ocupación de ${area.name} en los próximos 7 días`}>
                {semana.map((dia) => {
                  const ocupadas = reservations.filter(
                    (r) =>
                      r.common_area_id === area.id &&
                      new Intl.DateTimeFormat("en-CA", { timeZone: zona }).format(new Date(r.start_time)) === dia.iso,
                  ).length;
                  return (
                    <li
                      key={dia.iso}
                      className={`rounded-lg px-1 py-1.5 text-center ${
                        ocupadas ? "bg-ember/10 text-ember-ink" : "bg-cyan/10 text-cyan-ink"
                      }`}
                      title={ocupadas ? `${ocupadas} reserva${ocupadas !== 1 ? "s" : ""}` : "Libre"}
                    >
                      <span className="block font-meta">{dia.corto}</span>
                      <span className="block text-[14px] font-semibold tabular-nums">{dia.numero}</span>
                      <span className="block text-[10px] leading-tight">{ocupadas ? `${ocupadas} res.` : "libre"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
      )}

      {/* My reservations */}
      <div className="rounded-2xl bg-card border border-border p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <p className="font-meta text-mute">MIS RESERVAS</p>
            <p className="mt-2 text-[15px] font-medium text-marine-deep">Tus próximas reservas</p>
          </div>
        </div>

        {myReservations.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-mute">No tienes reservas activas.</p>
        ) : (
          <ul className="space-y-0" role="list">
            {myReservations.map((r) => {
              const areaRow = Array.isArray(r.common_areas) ? r.common_areas[0] : r.common_areas;
              const areaName = areaRow?.name;
              // El admin puede retirar un área con reservas futuras en pie. Sin
              // esto el residente se presentaba a un salón que ya no se reserva
              // y nadie se lo había dicho.
              const areaRetirada = areaRow ? areaRow.is_active === false : false;
              return (
                <li
                  key={r.id}
                  className="flex items-center justify-between py-3.5 border-b border-border last:border-0 gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cloud text-marine-deep shrink-0">
                      <AreaIcon name={areaName ?? ""} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-marine-deep truncate">{areaName}</p>
                      <p className="mt-0.5 font-meta text-mute">
                        {formatDate(r.start_time)} · {formatTime(r.start_time)} – {formatTime(r.end_time)}
                      </p>
                      {areaRetirada && (
                        <p className="mt-1 font-meta text-ember-ink">
                          ÁREA NO DISPONIBLE · CONSULTA CON LA ADMINISTRACIÓN
                        </p>
                      )}
                      {r.notes && (
                        <p className="mt-0.5 text-[12.5px] text-mute truncate">{r.notes}</p>
                      )}
                    </div>
                  </div>
                  <CancelButton id={r.id} />
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Other reservations */}
      {otherReservations.length > 0 && (
        <div className="rounded-2xl bg-card border border-border p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <p className="font-meta text-mute">PRÓXIMAS RESERVAS</p>
              <p className="mt-2 text-[15px] font-medium text-marine-deep">De otros residentes</p>
            </div>
          </div>
          <ul className="space-y-0" role="list">
            {otherReservations.map((r) => {
              const areaName = Array.isArray(r.common_areas)
                ? r.common_areas[0]?.name
                : r.common_areas?.name;
              const personName = Array.isArray(r.profiles)
                ? r.profiles[0]?.full_name
                : r.profiles?.full_name;
              return (
                <li
                  key={r.id}
                  className="flex items-center justify-between py-3.5 border-b border-border last:border-0 gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cloud/60 text-mute shrink-0">
                      <AreaIcon name={areaName ?? ""} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-marine-deep truncate">{areaName}</p>
                      <p className="mt-0.5 font-meta text-mute">
                        {formatDate(r.start_time)} · {formatTime(r.start_time)} – {formatTime(r.end_time)}
                      </p>
                    </div>
                  </div>
                  <span className="font-meta text-mute shrink-0">
                    {(personName ?? "Residente").toUpperCase()}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
