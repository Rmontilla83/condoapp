import { NextResponse } from "next/server";
import { getCurrentProfile, getCurrentRate } from "@/lib/queries";
import { isAdminRole } from "@/lib/permissions";
import { correosActivos, emailHabilitado, enviarLote } from "@/lib/email/send";
import { bienvenidaPropietario, cuotaEmitida } from "@/lib/email/templates";
import { nombreDeOrg } from "@/lib/email/recipients";

/**
 * GET /api/admin/prueba-correo
 *
 * Envía correos de prueba (bienvenida + muestra de Cuota y Marina Diciembre 2026)
 * ÚNICAMENTE al correo del administrador/super_admin autenticado. No crea recibos
 * ni toca la base de datos.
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

  const orgId = profile.organization_id;
  const condominio = orgId ? await nombreDeOrg(orgId) : "Costa de Plata";
  const rateData = orgId ? await getCurrentRate(orgId) : { rate: 0 };
  const tasa = Number(rateData?.rate) || 0;

  // Montos de muestra calculados para Torre C · PB-8 (alícuota 0,91074 % + Marina)
  const montoCuota = 189.64;
  const montoMarina = 10.81;
  const bsCuota = tasa > 0 ? `Bs ${(Math.round(montoCuota * tasa * 100) / 100).toFixed(2)}` : null;
  const bsMarina = tasa > 0 ? `Bs ${(Math.round(montoMarina * tasa * 100) / 100).toFixed(2)}` : null;

  const bienvenida = bienvenidaPropietario({
    condominio,
    nombre: profile.full_name ?? "Rafael",
    correo: profile.email,
    unidades: "Apto Torre C · PB-8",
  });

  const cuota = cuotaEmitida({
    condominio,
    concepto: "Cuota Diciembre 2026 (prueba)",
    monto: `USD ${montoCuota.toFixed(2)}`,
    vencimiento: "31 de diciembre",
    equivalenteBs: bsCuota,
  });

  const marina = cuotaEmitida({
    condominio,
    concepto: "Marina Diciembre 2026 (prueba)",
    monto: `USD ${montoMarina.toFixed(2)}`,
    vencimiento: "31 de diciembre",
    equivalenteBs: bsMarina,
  });

  const resultado = await enviarLote(
    [
      { para: profile.email, asunto: bienvenida.asunto, html: bienvenida.html },
      { para: profile.email, asunto: cuota.asunto, html: cuota.html },
      { para: profile.email, asunto: marina.asunto, html: marina.html },
    ],
    "prueba_correo_admin",
  );

  return NextResponse.json({
    ok: resultado.enviados > 0 && !resultado.error,
    para: profile.email,
    correos_activos: correosActivos(),
    email_habilitado: emailHabilitado(),
    tasa_bcv: tasa || null,
    ...resultado,
  });
}
