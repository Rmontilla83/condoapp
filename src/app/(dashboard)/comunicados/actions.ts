"use server";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/queries";
import { puede } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { enviarEmail } from "@/lib/email/send";
import { comunicadoUrgente } from "@/lib/email/templates";
import { emailsDeOrg, nombreDeOrg } from "@/lib/email/recipients";

const BUCKET_FOTOS = "announcement-photos";
const BUCKET_DOCS = "condo-documents";
const MAX_FOTOS = 6;
const MAX_PDFS = 3;
/** El navegador las deja en 600 KB; este tope es para quien se salte el formulario. */
const MAX_BYTES_FOTO = 1024 * 1024;
/** Tope por PDF: 10 MB (acorde al bodySizeLimit de 15 MB en next.config.ts). */
const MAX_BYTES_PDF = 10 * 1024 * 1024;

function sanitizarNombrePdf(original: string): string {
  const sinExt = original.replace(/\.pdf$/i, "");
  const limpio = sinExt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 72);
  return `${limpio || "documento"}.pdf`;
}

export async function createAnnouncement(formData: FormData) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return { error: "No tienes organización" };
  if (!puede(profile, "comunicar")) {
    return { error: "Solo administradores pueden crear comunicados" };
  }

  const title = (formData.get("title") as string)?.trim();
  const content = (formData.get("content") as string)?.trim();
  const priority = (formData.get("priority") as string) || "normal";

  if (!title || !content) return { error: "Título y contenido son requeridos" };

  const fotos = (formData.getAll("photos") as File[]).filter((f) => f && f.size > 0);
  if (fotos.length > MAX_FOTOS) return { error: `Puedes adjuntar hasta ${MAX_FOTOS} fotos` };
  if (fotos.some((f) => f.size > MAX_BYTES_FOTO || f.type !== "image/jpeg")) {
    return { error: "Una de las fotos no se pudo procesar. Quítala y vuelve a agregarla." };
  }

  const pdfs = (formData.getAll("pdfs") as File[]).filter((f) => f && f.size > 0);
  if (pdfs.length > MAX_PDFS) return { error: `Puedes adjuntar hasta ${MAX_PDFS} archivos PDF` };
  const pdfBuffers: { buffer: Buffer; nombreSeguro: string }[] = [];
  for (const pdf of pdfs) {
    if (pdf.size > MAX_BYTES_PDF) {
      return { error: `El archivo «${pdf.name}» supera el límite de 10 MB.` };
    }
    const esPdfPorTipoONombre =
      pdf.type === "application/pdf" || pdf.name.toLowerCase().endsWith(".pdf");
    if (!esPdfPorTipoONombre) {
      return { error: `El archivo «${pdf.name}» no es un PDF válido.` };
    }
    const buffer = Buffer.from(await pdf.arrayBuffer());
    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return { error: `El archivo «${pdf.name}» no tiene un formato PDF válido.` };
    }
    pdfBuffers.push({ buffer, nombreSeguro: sanitizarNombrePdf(pdf.name) });
  }

  // Admin client bypasses RLS — el rol ya lo validamos arriba con puede().
  // RLS de announcements mira auth.user_role() que resulta stale con view_as.
  const supabase = createAdminClient();

  // Primero los archivos: un comunicado se publica al instante y no se puede editar,
  // así que nunca debe salir a medias.
  const rutasFotos: string[] = [];
  const rutasPdfs: string[] = [];
  const descartarAdjuntos = async () => {
    if (rutasFotos.length) await supabase.storage.from(BUCKET_FOTOS).remove(rutasFotos);
    if (rutasPdfs.length) await supabase.storage.from(BUCKET_DOCS).remove(rutasPdfs);
  };

  for (const foto of fotos) {
    const ruta = `${profile.organization_id}/${randomUUID()}.jpg`;
    const { error: errorFoto } = await supabase.storage
      .from(BUCKET_FOTOS)
      .upload(ruta, foto, { contentType: "image/jpeg" });
    if (errorFoto) {
      console.error("[comunicados] no se pudo subir una foto:", errorFoto.message);
      await descartarAdjuntos();
      return { error: "No se pudieron subir las fotos y el comunicado no se publicó. Inténtalo de nuevo." };
    }
    rutasFotos.push(ruta);
  }

  for (const { buffer, nombreSeguro } of pdfBuffers) {
    const ruta = `comunicados/${profile.organization_id}/${randomUUID()}__${nombreSeguro}`;
    const { error: errorPdf } = await supabase.storage
      .from(BUCKET_DOCS)
      .upload(ruta, buffer, { contentType: "application/pdf" });
    if (errorPdf) {
      console.error("[comunicados] no se pudo subir un PDF:", errorPdf.message);
      await descartarAdjuntos();
      return { error: "No se pudieron subir los archivos PDF y el comunicado no se publicó. Inténtalo de nuevo." };
    }
    rutasPdfs.push(ruta);
  }

  const adjuntosRefs = [
    ...rutasFotos.map((r) => `${BUCKET_FOTOS}/${r}`),
    ...rutasPdfs.map((r) => `${BUCKET_DOCS}/${r}`),
  ];

  const { data: creado, error } = await supabase
    .from("announcements")
    .insert({
      organization_id: profile.organization_id,
      author_id: profile.id,
      title,
      content,
      priority,
      target_audience: "all",
      photo_urls: adjuntosRefs,
    })
    .select("id")
    .single();

  if (error || !creado) {
    await descartarAdjuntos();
    return { error: error?.message ?? "No se pudo guardar el comunicado" };
  }

  // Notificación en la campana para todos los usuarios de la organización.
  await notificarCampanaComunicado(
    supabase,
    profile.organization_id,
    creado.id,
    title,
    content,
    rutasPdfs.length,
  );

  const enviarPorCorreo =
    formData.has("send_email")
      ? formData.get("send_email") === "1"
      : priority === "urgent" || priority === "important";

  if (enviarPorCorreo) {
    try {
      const [para, condominio] = await Promise.all([
        emailsDeOrg(profile.organization_id),
        nombreDeOrg(profile.organization_id),
      ]);
      const plantilla = comunicadoUrgente({
        condominio,
        titulo: title,
        contenido: content,
        adjuntosPdf: rutasPdfs.length,
        prioridad: (priority === "urgent" || priority === "important" ? priority : "normal"),
      });
      await enviarEmail({
        para,
        asunto: plantilla.asunto,
        html: plantilla.html,
        evento: "comunicado_urgente",
      });
    } catch (e) {
      console.error("[email] comunicado falló:", e instanceof Error ? e.message : e);
    }
  }

  revalidatePath("/comunicados");
  revalidatePath("/dashboard");
  return { success: true };
}

async function notificarCampanaComunicado(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
  announcementId: string,
  title: string,
  content: string,
  adjuntosPdf: number,
) {
  try {
    const { data: perfiles } = await supabase
      .from("profiles")
      .select("id")
      .eq("organization_id", organizationId);
    if (!perfiles?.length) return;
    const resumen = content.length > 110 ? `${content.slice(0, 110).trimEnd()}…` : content;
    const sufijoPdf = adjuntosPdf > 0 ? ` (${adjuntosPdf} PDF adjunto${adjuntosPdf > 1 ? "s" : ""})` : "";
    const filas = perfiles.map((p) => ({
      organization_id: organizationId,
      profile_id: p.id,
      kind: "comunicado",
      title: `Comunicado: ${title}`,
      body: `${resumen}${sufijoPdf}`,
      link: `/comunicados#${announcementId}`,
      dedupe_key: `comunicado:${announcementId}`,
    }));
    await supabase
      .from("notifications")
      .upsert(filas, { onConflict: "profile_id,dedupe_key", ignoreDuplicates: true });
  } catch (e) {
    console.error("[comunicados] error creando notificaciones en campana:", e instanceof Error ? e.message : e);
  }
}

export async function enviarAvisoComunicado(announcementId: string) {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return { error: "No tienes organización" };
  if (!puede(profile, "comunicar")) {
    return { error: "Solo administradores pueden enviar avisos de comunicados" };
  }

  const supabase = createAdminClient();
  const { data: ann } = await supabase
    .from("announcements")
    .select("id, organization_id, title, content, priority, photo_urls")
    .eq("id", announcementId)
    .eq("organization_id", profile.organization_id)
    .maybeSingle();

  if (!ann) return { error: "Comunicado no encontrado" };

  const pdfsCount = ((ann.photo_urls as string[] | null) ?? []).filter(
    (r) => r.startsWith("condo-documents/") || r.toLowerCase().endsWith(".pdf"),
  ).length;

  await notificarCampanaComunicado(
    supabase,
    profile.organization_id,
    ann.id,
    ann.title,
    ann.content,
    pdfsCount,
  );

  const [para, condominio] = await Promise.all([
    emailsDeOrg(profile.organization_id),
    nombreDeOrg(profile.organization_id),
  ]);
  if (para.length === 0) return { error: "No hay correos registrados para enviar" };

  const plantilla = comunicadoUrgente({
    condominio,
    titulo: ann.title,
    contenido: ann.content,
    adjuntosPdf: pdfsCount,
    prioridad: ann.priority === "urgent" || ann.priority === "important" ? ann.priority : "normal",
  });
  const res = await enviarEmail({
    para,
    asunto: plantilla.asunto,
    html: plantilla.html,
    evento: "comunicado_urgente",
  });
  if (res.error) return { error: res.error };
  if (res.enviados === 0) return { error: "Los correos están desactivados o no hubo destinatarios válidos." };
  return { success: true, enviados: res.enviados };
}
