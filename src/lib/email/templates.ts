/**
 * Plantillas de correo.
 *
 * HTML con estilos en línea y tabla de una columna: es lo único que renderiza
 * igual en Gmail, Outlook y el cliente del iPhone. Sin imágenes externas —
 * muchos clientes las bloquean por defecto y el correo llegaría descabezado.
 *
 * Paleta Atryum V3: marine #1E4D8F, marine-deep #0F2E5A, cyan #2FB4E6,
 * ember #E8732C. Para texto sobre fondo claro se usan las variantes oscuras
 * (#0E6480 / #B4530F), por el mismo motivo de contraste que en la app.
 */

import { monto as fmtMonto } from "@/lib/format";

/** 200.45, "USD" → "$200,45 USD" · 1234.5, "EUR" → "EUR 1.234,50" */
export function formatoMonedaCorreo(cantidad: number | string | null | undefined, moneda = "USD"): string {
  const m = (moneda || "USD").toUpperCase();
  const num = fmtMonto(cantidad);
  return m === "USD" ? `$${num} USD` : `${m} ${num}`;
}

/** 186126.93 → "Bs. 186.126,93" */
export function formatoBsCorreo(cantidad: number | string | null | undefined): string {
  return `Bs. ${fmtMonto(cantidad)}`;
}

function portalUrl(): string {
  return (
    process.env.NEXT_PUBLIC_PORTAL_URL ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    "https://portal.atryum.net"
  );
}

function escapar(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface LayoutParams {
  condominio: string;
  /** Logo del condominio (preferiblemente versión blanca para fondo marino). */
  logoUrl?: string | null;
  /** Etiqueta pequeña arriba del título. */
  eyebrow: string;
  titulo: string;
  /** Párrafos del cuerpo. Se escapan. */
  parrafos: string[];
  /** Bloque destacado opcional (monto, motivo del rechazo, etc.). */
  destacado?: { etiqueta: string; valor: string; subvalor?: string | null; tono?: "neutro" | "alerta" };
  cta?: { texto: string; href: string };
  /** Cierre en letra chica. */
  pie?: string;
}

export function layout({
  condominio,
  logoUrl,
  eyebrow,
  titulo,
  parrafos,
  destacado,
  cta,
  pie,
}: LayoutParams): string {
  const esAlerta = destacado?.tono === "alerta";
  const colorDestacado = esAlerta ? "#B4530F" : "#0F2E5A";
  const acentoDestacado = esAlerta ? "#E8732C" : "#1E4D8F";
  const bordeDestacado = esAlerta ? "#F5CBB0" : "#DCE6F2";
  const fondoDestacado = esAlerta ? "#FDF4EE" : "#F4F8FC";
  const fondoPill = esAlerta ? "#FDF1E8" : "#E8F6FC";
  const colorPill = esAlerta ? "#B4530F" : "#0E6480";

  return `<!doctype html>
<html lang="es">
<body style="margin:0;padding:0;background:#EEF3F9;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF3F9;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #D6E0EC;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(15,46,90,0.06);">

        <!-- Franja superior de marca -->
        <tr><td style="height:4px;background:#2FB4E6;font-size:0;line-height:0;">&nbsp;</td></tr>

        <!-- Encabezado marino -->
        <tr><td style="background:#0F2E5A;padding:22px 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td valign="middle">
                ${
                  logoUrl
                    ? `<img src="${escapar(logoUrl)}" alt="${escapar(condominio)}" height="44" style="display:block;max-height:44px;max-width:210px;width:auto;border:0;color:#FFFFFF;font:600 16px/1.2 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;" />`
                    : `<p style="margin:0;font:700 13px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:.22em;color:#FFFFFF;">ATRYUM</p>
                <p style="margin:6px 0 0;font:500 15px/1.35 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#C7DDF5;">${escapar(condominio)}</p>`
                }
              </td>
              <td align="right" valign="middle">
                ${
                  logoUrl
                    ? `<p style="margin:0;font:700 11px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:.22em;color:#9FC2E8;">ATRYUM</p>
                <p style="margin:5px 0 0;font:400 12px/1.2 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#C7DDF5;">${escapar(condominio)}</p>`
                    : `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#2FB4E6;"></span>`
                }
              </td>
            </tr>
          </table>
        </td></tr>

        <!-- Insignia y título -->
        <tr><td style="padding:26px 28px 0;">
          <span style="display:inline-block;background:${fondoPill};color:${colorPill};padding:5px 12px;border-radius:999px;font:700 11px/1.2 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;">${escapar(eyebrow)}</span>
          <h1 style="margin:14px 0 0;font:700 24px/1.25 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:-.02em;color:#0F2E5A;">${escapar(titulo)}</h1>
        </td></tr>

        <!-- Cuerpo -->
        <tr><td style="padding:14px 28px 0;">
          ${parrafos
            .map(
              (p) =>
                `<p style="margin:0 0 12px;font:400 15px/1.65 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#334763;">${escapar(p)}</p>`,
            )
            .join("")}
        </td></tr>

        <!-- Tarjeta destacada (monto / dato clave) -->
        ${
          destacado
            ? `<tr><td style="padding:8px 28px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${fondoDestacado};border:1px solid ${bordeDestacado};border-left:4px solid ${acentoDestacado};border-radius:12px;">
            <tr><td style="padding:18px 20px;">
              <p style="margin:0;font:700 11px/1.4 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#5A6D87;">${escapar(destacado.etiqueta)}</p>
              <p style="margin:8px 0 0;font:700 26px/1.2 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:-.02em;color:${colorDestacado};">${escapar(destacado.valor)}</p>
              ${
                destacado.subvalor
                  ? `<p style="margin:8px 0 0;padding-top:8px;border-top:1px solid ${bordeDestacado};font:500 14px/1.4 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#4A5D78;">${escapar(destacado.subvalor)}</p>`
                  : ""
              }
            </td></tr>
          </table>
        </td></tr>`
            : ""
        }

        <!-- Botón principal -->
        ${
          cta
            ? `<tr><td style="padding:24px 28px 28px;">
          <a href="${escapar(cta.href)}" style="display:inline-block;background:#1E4D8F;color:#FFFFFF;text-decoration:none;padding:14px 26px;border-radius:10px;font:600 15px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;letter-spacing:.01em;">${escapar(cta.texto)} &rarr;</a>
        </td></tr>`
            : `<tr><td style="height:24px;font-size:0;line-height:0;">&nbsp;</td></tr>`
        }

        <!-- Pie -->
        <tr><td style="background:#F7FAFD;border-top:1px solid #E5ECF5;padding:20px 28px 22px;">
          ${
            pie
              ? `<p style="margin:0 0 10px;font:400 13px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#5A6D87;">${escapar(pie)}</p>`
              : ""
          }
          <p style="margin:0;font:400 12px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#6E8099;">
            Enviado por <strong style="color:#1E4D8F;">Atryum</strong> para la administración de ${escapar(condominio)} &middot; <a href="${escapar(portalUrl())}" style="color:#17738F;text-decoration:none;">portal.atryum.net</a>
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/* ═══════════════════════════════════════════════════════════════════
   Los cuatro eventos
   ═══════════════════════════════════════════════════════════════════ */

export function pagoAprobado(p: {
  condominio: string;
  logoUrl?: string | null;
  concepto: string;
  monto: string;
  unidad: string;
  /** Ruta relativa dentro del portal (por defecto /pagos). */
  enlace?: string;
}) {
  const ruta = p.enlace && p.enlace.startsWith("/") ? p.enlace : "/pagos";
  return {
    asunto: `${p.condominio} · Tu pago de ${p.concepto} fue aprobado`,
    html: layout({
      condominio: p.condominio,
      logoUrl: p.logoUrl,
      eyebrow: "Pago aprobado",
      titulo: "Listo, tu pago quedó registrado",
      parrafos: [
        `La administración confirmó el pago de ${p.concepto} correspondiente a ${p.unidad}.`,
        "Ya puedes ver y descargar tu comprobante de pago desde la app.",
      ],
      destacado: { etiqueta: "Monto confirmado", valor: p.monto },
      cta: {
        texto: p.enlace ? "Ver comprobante de pago" : "Ver mis pagos",
        href: `${portalUrl()}${ruta}`,
      },
    }),
  };
}

export function pagoRechazado(p: {
  condominio: string;
  logoUrl?: string | null;
  concepto: string;
  monto: string;
  motivo: string;
}) {
  return {
    asunto: `${p.condominio} · Tu comprobante de ${p.concepto} necesita una corrección`,
    html: layout({
      condominio: p.condominio,
      logoUrl: p.logoUrl,
      eyebrow: "Comprobante rechazado",
      titulo: "Necesitamos que revises algo de tu pago",
      parrafos: [
        `La administración revisó el comprobante que subiste para ${p.concepto} y no pudo darlo por confirmado todavía.`,
        "No es nada grave: la cuota vuelve a quedar pendiente y puedes volver a registrarla desde la app corrigiendo lo que aparece abajo.",
      ],
      destacado: { etiqueta: "Qué hay que corregir", valor: p.motivo, tono: "alerta" },
      cta: { texto: "Volver a registrar el pago", href: `${portalUrl()}/pagos` },
      pie: `Monto del comprobante: ${p.monto}. Si crees que hay un error, habla con la administración de ${p.condominio}.`,
    }),
  };
}

export function comunicadoUrgente(p: {
  condominio: string;
  logoUrl?: string | null;
  titulo: string;
  contenido: string;
  adjuntosPdf?: number;
  prioridad?: "normal" | "important" | "urgent";
}) {
  const resumen =
    p.contenido.length > 400 ? `${p.contenido.slice(0, 400).trimEnd()}…` : p.contenido;
  const parrafos = [resumen];
  if (p.adjuntosPdf && p.adjuntosPdf > 0) {
    parrafos.push(
      p.adjuntosPdf === 1
        ? "Este comunicado incluye 1 archivo PDF adjunto disponible para ver o descargar desde el portal."
        : `Este comunicado incluye ${p.adjuntosPdf} archivos PDF adjuntos disponibles para ver o descargar desde el portal.`
    );
  }
  const nivel = p.prioridad ?? "urgent";
  const prefijo = nivel === "urgent" ? "Urgente" : nivel === "important" ? "Importante" : "Comunicado";
  const eyebrow =
    nivel === "urgent"
      ? "Comunicado urgente"
      : nivel === "important"
        ? "Comunicado importante"
        : "Nuevo comunicado";
  return {
    asunto: `${p.condominio} · ${prefijo}: ${p.titulo}`,
    html: layout({
      condominio: p.condominio,
      logoUrl: p.logoUrl,
      eyebrow,
      titulo: p.titulo,
      parrafos,
      cta: { texto: "Ver comunicado en el portal", href: `${portalUrl()}/comunicados` },
      pie: "Recibes este aviso porque la administración de tu condominio publicó un comunicado.",
    }),
  };
}

export function mantenimientoActualizado(p: {
  condominio: string;
  logoUrl?: string | null;
  titulo: string;
  estado: string;
  /** Lo que escribió el administrador al cambiar el estado, si escribió algo. */
  nota?: string | null;
}) {
  const descartado = p.estado.toLowerCase().startsWith("cancel");
  return {
    asunto: descartado
      ? `${p.condominio} · Tu reporte "${p.titulo}" fue descartado`
      : `${p.condominio} · Tu reporte "${p.titulo}" pasó a ${p.estado.toLowerCase()}`,
    html: layout({
      condominio: p.condominio,
      logoUrl: p.logoUrl,
      eyebrow: "Mantenimiento",
      titulo: descartado ? "Tu reporte fue descartado" : "Tu reporte avanzó",
      parrafos: [
        `El reporte que hiciste ("${p.titulo}") cambió de estado.`,
        ...(p.nota ? [`Nota de la administración: "${p.nota}"`] : []),
        "Puedes ver el detalle y el historial completo desde la app.",
      ],
      destacado: { etiqueta: "Nuevo estado", valor: p.estado },
      cta: { texto: "Ver el reporte", href: `${portalUrl()}/mantenimiento` },
    }),
  };
}

export function cuotaEmitida(p: {
  condominio: string;
  logoUrl?: string | null;
  concepto: string;
  monto: string;
  vencimiento: string;
  /** Equivalente en bolívares a la tasa del día, si el condominio la maneja. */
  equivalenteBs?: string | null;
  enlace?: string;
}) {
  const ruta = p.enlace && p.enlace.startsWith("/") ? p.enlace : "/pagos";
  return {
    // El condominio, monto y vencimiento van en el ASUNTO: mucha gente decide
    // si abre un correo por el asunto, y esos son los datos que importan.
    asunto: `${p.condominio} · ${p.concepto} · ${p.monto} · vence ${p.vencimiento}`,
    html: layout({
      condominio: p.condominio,
      logoUrl: p.logoUrl,
      eyebrow: "Nueva cuota",
      titulo: p.concepto,
      parrafos: [
        `${p.condominio} emitió una nueva cuota para tu unidad.`,
        "En la app tienes los datos bancarios y el monto exacto para transferir, y ahí mismo registras el pago.",
      ],
      destacado: {
        etiqueta: `Monto a pagar · vence el ${p.vencimiento}`,
        valor: p.monto,
        subvalor: p.equivalenteBs ? `Equivalente BCV: ${p.equivalenteBs}` : null,
      },
      cta: { texto: p.enlace ? "Ver recibo completo" : "Ver y pagar", href: `${portalUrl()}${ruta}` },
    }),
  };
}

export function bienvenidaPropietario(p: {
  condominio: string;
  logoUrl?: string | null;
  nombre: string | null;
  correo: string;
  unidades: string;
}) {
  return {
    asunto: `${p.condominio} ya está en Atryum: tu acceso`,
    html: layout({
      condominio: p.condominio,
      logoUrl: p.logoUrl,
      eyebrow: "Bienvenida",
      titulo: `${p.nombre ? `Hola ${p.nombre.split(" ")[0]}, ` : ""}tu condominio ya está en Atryum`,
      parrafos: [
        `La administración de ${p.condominio} empezó a usar Atryum. Desde ahí ves lo que debes, consultas el detalle de gastos de tu recibo, reportas tus pagos con el comprobante, reservas áreas comunes y reportas averías.`,
        "Para entrar no necesitas contraseña: escribe tu correo y te llega un código de 6 dígitos.",
      ],
      destacado: { etiqueta: `Tu correo de acceso · ${p.unidades}`, valor: p.correo },
      cta: { texto: "Entrar a Atryum", href: `${portalUrl()}/login` },
      pie: "Si este correo no es tuyo o la unidad no es la tuya, avísale a la administración.",
    }),
  };
}
