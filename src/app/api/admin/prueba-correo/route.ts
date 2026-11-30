import { NextResponse } from "next/server";
import { getCurrentProfile, getCurrentRate } from "@/lib/queries";
import { isAdminRole } from "@/lib/permissions";
import { correosActivos, emailHabilitado, enviarLote } from "@/lib/email/send";
import {
  bienvenidaPropietario,
  cuotaEmitida,
  formatoBsCorreo,
  formatoMonedaCorreo,
} from "@/lib/email/templates";
import { marcaDeOrg } from "@/lib/email/recipients";

/**
 * GET /api/admin/prueba-correo
 *
 * Envía correos de prueba (bienvenida + 1 solo recibo unificado de Diciembre 2026
 * con cuota + Marina) ÚNICAMENTE al correo del administrador/super_admin
 * autenticado. No crea recibos ni toca la base de datos.
 */
export async function GET() {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: "No autenticado. Inicia sesión en portal.atryum.net primero." }, { status: 401 });
  }
  if (!isAdminRole(profile)) {
    return NextResponse.json({ error: "Solo para administración." }, { status: 403 });
  }
  if (!profile.email) {
    return NextResponse.json({ error: "Tu perfil no tiene correo configurado." }, { status: 400 });
  }

  const orgId = profile.organization_id ?? "29c3644c-eef8-40dd-aa6c-d26ead566d4f";
  const marca = await marcaDeOrg(orgId);
  const rateData = await getCurrentRate(orgId);
  const tasa = Number(rateData?.rate) || 0;

  // Monto unificado para Torre C · PB-8 (alícuota 0,91074 % + Marina 0,051932 % = 0,962672 % de $20.822,49)
  const montoUnificado = 200.45;
  const bsUnificado = tasa > 0 ? formatoBsCorreo(Math.round(montoUnificado * tasa * 100) / 100) : null;

  const bienvenida = bienvenidaPropietario({
    condominio: marca.nombre,
    logoUrl: marca.logoUrl,
    nombre: profile.full_name ?? "Rafael",
    correo: profile.email,
    unidades: "Apto Torre C · PB-8",
  });

  const cuota = cuotaEmitida({
    condominio: marca.nombre,
    logoUrl: marca.logoUrl,
    concepto: "Cuota Diciembre 2026 (prueba)",
    monto: formatoMonedaCorreo(montoUnificado, "USD"),
    vencimiento: "31 de diciembre",
    equivalenteBs: bsUnificado,
  });

  const resultado = await enviarLote(
    [
      { para: profile.email, asunto: bienvenida.asunto, html: bienvenida.html },
      { para: profile.email, asunto: cuota.asunto, html: cuota.html },
    ],
    "prueba_correo_admin",
  );

  return NextResponse.json({
    ok: resultado.enviados > 0 && !resultado.error,
    para: profile.email,
    correos_activos: correosActivos(),
    email_habilitado: emailHabilitado(),
    tasa_bcv: tasa || null,
    monto_unificado: formatoMonedaCorreo(montoUnificado, "USD"),
    equivalente_bs: bsUnificado,
    ...resultado,
  });
}
