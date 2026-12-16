"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/queries";
import { requireAdmin } from "@/lib/permissions";
import { CATEGORIAS_SERVICIO, empacarCategoriaYNotas } from "@/lib/servicios";

type Resultado = { error: string } | { success: true };

const CATEGORIAS = new Set<string>(CATEGORIAS_SERVICIO.map((c) => c.id));
const BUCKET_LOGOS = "announcement-photos";
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const TIPOS_IMAGEN = new Set(["image/jpeg", "image/png", "image/webp"]);

async function subirLogoSiHay(
  supabase: ReturnType<typeof createAdminClient>,
  orgId: string,
  providerId: string,
  logo: File | null,
): Promise<string | null> {
  if (!logo || logo.size === 0) return null;
  if (logo.size > MAX_LOGO_BYTES) return "El logo no puede pesar más de 2 MB.";
  if (!TIPOS_IMAGEN.has(logo.type)) return "El logo debe ser JPG, PNG o WebP.";
  const buffer = Buffer.from(await logo.arrayBuffer());
  const { error } = await supabase.storage
    .from(BUCKET_LOGOS)
    .upload(`servicios/${orgId}/${providerId}`, buffer, {
      contentType: logo.type,
      upsert: true,
    });
  if (error) return `No se pudo subir el logo: ${error.message}`;
  return null;
}

export async function agregarServicio(formData: FormData): Promise<Resultado> {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile, "cargar");
  if (guard) return guard;

  const texto = (k: string, max: number) => {
    const v = formData.get(k);
    const t = typeof v === "string" ? v.trim() : "";
    return t ? t.slice(0, max) : null;
  };
  const category = String(formData.get("category") ?? "");
  const name = texto("name", 80);
  const phone = texto("phone", 40);
  const whatsapp = texto("whatsapp", 40);
  const logo = formData.get("logo") as File | null;

  if (!CATEGORIAS.has(category)) return { error: "Elige una categoría" };
  if (!name || name.length < 2) return { error: "Escribe el nombre del proveedor" };
  if (!phone && !whatsapp) return { error: "Hace falta al menos un teléfono o un WhatsApp" };

  if (logo && logo.size > 0) {
    if (logo.size > MAX_LOGO_BYTES) return { error: "El logo no puede pesar más de 2 MB." };
    if (!TIPOS_IMAGEN.has(logo.type)) return { error: "El logo debe ser JPG, PNG o WebP." };
  }

  const { dbCategory, dbNotes } = empacarCategoriaYNotas(category, texto("notes", 280));
  const supabase = createAdminClient();
  const { data: creado, error } = await supabase
    .from("service_providers")
    .insert({
      organization_id: profile!.organization_id!,
      category: dbCategory,
      name,
      phone,
      whatsapp: whatsapp || phone,
      notes: dbNotes,
      recommended_by: texto("recommended_by", 80),
      created_by: profile!.id,
    })
    .select("id")
    .single();
  if (error || !creado) return { error: error?.message ?? "No se pudo agregar" };

  const errLogo = await subirLogoSiHay(supabase, profile!.organization_id!, creado.id as string, logo);
  if (errLogo) return { error: errLogo };

  revalidatePath("/servicios");
  return { success: true };
}

export async function editarServicio(id: string, formData: FormData): Promise<Resultado> {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile, "cargar");
  if (guard) return guard;

  const texto = (k: string, max: number) => {
    const v = formData.get(k);
    const t = typeof v === "string" ? v.trim() : "";
    return t ? t.slice(0, max) : null;
  };
  const category = String(formData.get("category") ?? "");
  const name = texto("name", 80);
  const phone = texto("phone", 40);
  const whatsapp = texto("whatsapp", 40);
  const logo = formData.get("logo") as File | null;
  const quitarLogo = formData.get("quitar_logo") === "1";

  if (!CATEGORIAS.has(category)) return { error: "Elige una categoría" };
  if (!name || name.length < 2) return { error: "Escribe el nombre del proveedor" };
  if (!phone && !whatsapp) return { error: "Hace falta al menos un teléfono o un WhatsApp" };

  const { dbCategory, dbNotes } = empacarCategoriaYNotas(category, texto("notes", 280));
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("service_providers")
    .update({
      category: dbCategory,
      name,
      phone,
      whatsapp: whatsapp || phone,
      notes: dbNotes,
      recommended_by: texto("recommended_by", 80),
    })
    .eq("id", id)
    .eq("organization_id", profile!.organization_id!);
  if (error) return { error: error.message };

  if (quitarLogo) {
    await supabase.storage
      .from(BUCKET_LOGOS)
      .remove([`servicios/${profile!.organization_id!}/${id}`]);
  } else {
    const errLogo = await subirLogoSiHay(supabase, profile!.organization_id!, id, logo);
    if (errLogo) return { error: errLogo };
  }

  revalidatePath("/servicios");
  return { success: true };
}

export async function retirarServicio(id: string): Promise<Resultado> {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile, "cargar");
  if (guard) return guard;

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("service_providers")
    .update({ active: false })
    .eq("id", id)
    .eq("organization_id", profile!.organization_id!);
  if (error) return { error: error.message };
  revalidatePath("/servicios");
  return { success: true };
}
