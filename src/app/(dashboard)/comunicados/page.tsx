import { getCurrentProfile, getEffectiveRole, getAnnouncements } from "@/lib/queries";
import { signStorageRefRows, signStorageRefs } from "@/lib/storage";
import { correosActivos } from "@/lib/email/send";
import { NewAnnouncementDialog } from "./new-announcement-dialog";
import { GaleriaFotos } from "./galeria-fotos";
import { BotonEnviarAviso } from "./boton-enviar-aviso";

const priorityConfig = {
  normal: { label: "INFO", dot: "bg-cyan", tag: "bg-cyan/10 text-cyan-ink" },
  important: { label: "IMPORTANTE", dot: "bg-ember", tag: "bg-ember/15 text-ember-ink" },
  urgent: { label: "URGENTE", dot: "bg-destructive", tag: "bg-destructive/10 text-destructive" },
};

function esRefPdf(ref: string): boolean {
  return ref.startsWith("condo-documents/") || ref.toLowerCase().endsWith(".pdf");
}

function nombreVisiblePdf(ref: string): string {
  const ultimo = ref.split("/").pop() ?? "Documento.pdf";
  const sinUuid = ultimo.includes("__") ? ultimo.split("__").slice(1).join("__") : ultimo;
  return decodeURIComponent(sinUuid).replace(/_/g, " ");
}

export default async function ComunicadosPage() {
  const profile = await getCurrentProfile();
  if (!profile?.organization_id) return null;

  const announcements = await getAnnouncements(profile.organization_id);
  const refsPorComunicado = announcements.map((a) => (a.photo_urls as string[] | null) ?? []);
  const refsFotos = refsPorComunicado.map((refs) => refs.filter((r) => !esRefPdf(r)));
  const refsPdfs = refsPorComunicado.map((refs) => refs.filter((r) => esRefPdf(r)));

  // Los buckets son privados: las que no se puedan firmar se descartan.
  const refsPdfsPlanas = refsPdfs.flat();
  const [fotos, pdfUrlsPlanas] = await Promise.all([
    signStorageRefRows(refsFotos),
    signStorageRefs(refsPdfsPlanas),
  ]);

  let cursorPdf = 0;
  const pdfsPorComunicado = refsPdfs.map((lista) => {
    const salida: { url: string; nombre: string }[] = [];
    for (const ref of lista) {
      const url = pdfUrlsPlanas[cursorPdf++];
      if (url) salida.push({ url, nombre: nombreVisiblePdf(ref) });
    }
    return salida;
  });

  const esAdmin =
    getEffectiveRole(profile) === "admin" || getEffectiveRole(profile) === "super_admin";
  const correos = correosActivos();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="font-meta-loose text-cyan-ink">COMUNICADOS</span>
          <h1 className="mt-4 font-display text-[clamp(1.75rem,3.5vw,2.5rem)] leading-[1.1] tracking-[-0.03em] text-marine-deep">
            Comunicados
          </h1>
        </div>
        {esAdmin && <NewAnnouncementDialog correos={correos} />}
      </div>

      {announcements.length === 0 ? (
        <div className="rounded-2xl bg-card border border-border py-16 text-center">
          <p className="text-[14px] text-mute">No hay comunicados aún.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {announcements.map((announcement, indice) => {
            const config =
              priorityConfig[announcement.priority as keyof typeof priorityConfig] ??
              priorityConfig.normal;
            const authorName = announcement.profiles?.full_name ?? "Administración";
            const pdfsDelComunicado = pdfsPorComunicado[indice];
            return (
              <article
                id={announcement.id}
                key={announcement.id}
                className="scroll-mt-24 rounded-2xl bg-card border border-border p-5 md:p-6"
              >
                <div className="flex items-start gap-4">
                  <span className={`mt-2 h-2 w-2 rounded-full shrink-0 ${config.dot}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5 mb-2">
                      <h3 className="font-display text-[18px] leading-tight tracking-[-0.02em] text-marine-deep">
                        {announcement.title}
                      </h3>
                      <span className={`font-meta px-2 py-0.5 rounded-md ${config.tag}`}>
                        {config.label}
                      </span>
                    </div>
                    <p className="text-[14.5px] text-marine-deep/80 leading-relaxed whitespace-pre-line">
                      {announcement.content}
                    </p>
                    {fotos[indice].length > 0 && <GaleriaFotos fotos={fotos[indice]} titulo={announcement.title} />}
                    {pdfsDelComunicado.length > 0 && (
                      <ul className="mt-4 space-y-2">
                        {pdfsDelComunicado.map((pdf) => (
                          <li key={pdf.url}>
                            <a
                              href={pdf.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-frost/60 px-3.5 py-2.5 transition-colors hover:border-cyan/50 hover:bg-cyan/5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className="shrink-0 rounded-md bg-destructive/10 px-2 py-1 font-mono text-[11px] font-bold text-destructive">
                                  PDF
                                </span>
                                <span className="line-clamp-2 text-[14px] font-medium leading-snug text-marine-deep group-hover:text-cyan-ink break-words">
                                  {pdf.nombre}
                                </span>
                              </div>
                              <span className="shrink-0 text-[13px] font-semibold text-cyan-ink">
                                Abrir PDF →
                              </span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 font-meta text-mute">
                        <span>{authorName.toUpperCase()}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {new Date(announcement.published_at)
                            .toLocaleDateString("es", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                            .toUpperCase()}
                        </span>
                      </div>
                      {esAdmin && correos && <BotonEnviarAviso announcementId={announcement.id} />}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
