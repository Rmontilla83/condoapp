import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, getOrganization } from "@/lib/queries";
import { isAdminRole } from "@/lib/permissions";
import { NOMBRE_CATEGORIA, categoriaRealDe, limpiarNotasServicio } from "@/lib/servicios";
import { signStorageRefs } from "@/lib/storage";
import { AgregarServicio, type ProveedorItem } from "./servicio-forms";
import { DirectorioServicios } from "./directorio-servicios";

export default async function ServiciosPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return null;
  const { c } = await searchParams;
  const esAdmin = isAdminRole(profile);

  const supabase = await createClient();
  const adminDb = createAdminClient();
  const [{ data }, org, { data: archivosLogo }] = await Promise.all([
    supabase
      .from("service_providers")
      .select("id, category, name, phone, whatsapp, notes, recommended_by")
      .eq("organization_id", profile.organization_id)
      .eq("active", true)
      .order("name"),
    getOrganization(profile.organization_id),
    adminDb.storage
      .from("announcement-photos")
      .list(`servicios/${profile.organization_id}`, { limit: 200 })
      .catch(() => ({ data: [] as { name: string }[] })),
  ]);

  const servicios = data ?? [];
  const idsConLogo = new Set((archivosLogo ?? []).map((f) => f.name));
  const refsLogo = servicios.map((s) =>
    idsConLogo.has(s.id as string)
      ? `announcement-photos/servicios/${profile.organization_id}/${s.id}`
      : null,
  );
  const logosFirmados = await signStorageRefs(refsLogo);

  const items: ProveedorItem[] = servicios.map((s, idx) => ({
    id: s.id as string,
    category: categoriaRealDe(s.category as string, s.notes as string | null),
    name: s.name as string,
    phone: (s.phone as string | null) ?? null,
    whatsapp: (s.whatsapp as string | null) ?? null,
    notes: limpiarNotasServicio(s.notes as string | null),
    recommended_by: (s.recommended_by as string | null) ?? null,
    logoUrl: logosFirmados[idx] ?? null,
  }));

  const filtroInicial = c && NOMBRE_CATEGORIA[c] ? c : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="font-meta-loose text-cyan-ink">DIRECTORIO DE SERVICIOS</span>
          <h1 className="mt-4 font-display text-[clamp(1.75rem,3.5vw,2.5rem)] leading-[1.1] tracking-[-0.03em] text-marine-deep">
            Contratistas y técnicos de confianza
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] text-mute">
            Proveedores recomendados por la administración y la comunidad. Escríbeles directo por
            WhatsApp o llámalos. El condominio no contrata ni garantiza trabajos particulares:
            acuerda precio y plazo directamente con cada proveedor.
          </p>
        </div>
        {esAdmin && <AgregarServicio />}
      </div>

      <DirectorioServicios
        items={items}
        condominio={(org?.name as string) || "el condominio"}
        esAdmin={esAdmin}
        categoriaInicial={filtroInicial}
      />
    </div>
  );
}
