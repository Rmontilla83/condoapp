"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/queries";
import { requireAdmin } from "@/lib/permissions";
import { pendienteDe } from "@/lib/cuotas";
import { CORREOS_APAGADOS, correosActivos, enviarEmail } from "@/lib/email/send";
import { emailsDeUnidad, marcaDeOrg } from "@/lib/email/recipients";
import {
  cuotaEmitida,
  formatoBsCorreo,
  formatoMonedaCorreo,
  pagoAprobado,
} from "@/lib/email/templates";

export async function enviarReciboPorCorreo(
  invoiceId: string,
): Promise<{ error: string } | { ok: true; enviados: number }> {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile, "aprobar_pagos");
  if (guard) return guard;
  if (!correosActivos()) return { error: CORREOS_APAGADOS };

  const db = createAdminClient();
  const { data: inv } = await db
    .from("invoices")
    .select("id, organization_id, unit_id, description, amount, paid_amount, currency, amount_bs, exchange_rate, due_date, status")
    .eq("id", invoiceId)
    .eq("organization_id", profile!.organization_id!)
    .maybeSingle();
  if (!inv) return { error: "Recibo no encontrado." };

  const [marca, para] = await Promise.all([
    marcaDeOrg(inv.organization_id as string),
    emailsDeUnidad(inv.unit_id as string),
  ]);
  if (para.length === 0) return { error: "Esta unidad no tiene un correo real registrado." };

  const pendiente = pendienteDe(inv);
  const montoAMostrar = pendiente > 0 ? pendiente : Number(inv.amount);
  const tasa = Number(inv.exchange_rate ?? 0);
  const bsMonto =
    pendiente > 0 && pendiente !== Number(inv.amount) && tasa > 0
      ? Math.round(pendiente * tasa * 100) / 100
      : Number(inv.amount_bs ?? 0);

  const vencimiento = new Date(`${inv.due_date as string}T12:00:00Z`).toLocaleDateString("es", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

  const plantilla = cuotaEmitida({
    condominio: marca.nombre,
    logoUrl: marca.logoUrl,
    concepto: inv.description as string,
    monto: formatoMonedaCorreo(montoAMostrar, (inv.currency as string) || "USD"),
    vencimiento,
    equivalenteBs: bsMonto > 0 ? formatoBsCorreo(bsMonto) : null,
    enlace: `/recibos/${inv.id as string}`,
  });

  const r = await enviarEmail({
    para,
    asunto: plantilla.asunto,
    html: plantilla.html,
    evento: "recibo_reenviado",
  });
  if (r.enviados === 0) {
    return { error: r.error || "No se pudo enviar (verifica que la unidad tenga un correo entregable)." };
  }
  return { ok: true, enviados: r.enviados };
}

export async function enviarComprobantePorCorreo(
  txId: string,
): Promise<{ error: string } | { ok: true; enviados: number }> {
  const profile = await getCurrentProfile();
  const guard = requireAdmin(profile, "aprobar_pagos");
  if (guard) return guard;
  if (!correosActivos()) return { error: CORREOS_APAGADOS };

  const db = createAdminClient();
  const { data: tx } = await db
    .from("transactions")
    .select("id, amount, currency, payment_group_id, invoices!inner(organization_id, unit_id, description, units(unit_number, block))")
    .eq("id", txId)
    .eq("invoices.organization_id", profile!.organization_id!)
    .maybeSingle();
  if (!tx) return { error: "Comprobante no encontrado." };

  const inv = (Array.isArray(tx.invoices) ? tx.invoices[0] : tx.invoices) as {
    organization_id: string;
    unit_id: string;
    description: string;
    units: { unit_number: string; block: string | null } | { unit_number: string; block: string | null }[] | null;
  };
  const u = Array.isArray(inv.units) ? inv.units[0] : inv.units;
  const etiquetaUnidad = u ? `${u.block ? `${u.block} · ` : ""}${u.unit_number}` : "tu unidad";

  // Si el pago cubrió varias cuotas en un mismo grupo, sumamos el total real.
  let total = Number(tx.amount);
  let concepto = inv.description;
  if (tx.payment_group_id) {
    const { data: grupo } = await db
      .from("transactions")
      .select("amount, invoices(description)")
      .eq("payment_group_id", tx.payment_group_id as string)
      .eq("status", "approved");
    if (grupo && grupo.length > 1) {
      total = Math.round(grupo.reduce((s, x) => s + Number(x.amount), 0) * 100) / 100;
      concepto = `${grupo.length} recibos`;
    }
  }

  const [marca, para] = await Promise.all([
    marcaDeOrg(inv.organization_id),
    emailsDeUnidad(inv.unit_id),
  ]);
  if (para.length === 0) return { error: "Esta unidad no tiene un correo real registrado." };

  const plantilla = pagoAprobado({
    condominio: marca.nombre,
    logoUrl: marca.logoUrl,
    concepto,
    monto: formatoMonedaCorreo(total, (tx.currency as string) || "USD"),
    unidad: etiquetaUnidad,
    enlace: `/pagos/comprobante/${tx.id as string}`,
  });

  const r = await enviarEmail({
    para,
    asunto: plantilla.asunto,
    html: plantilla.html,
    evento: "comprobante_reenviado",
  });
  if (r.enviados === 0) {
    return { error: r.error || "No se pudo enviar (verifica que la unidad tenga un correo entregable)." };
  }
  return { ok: true, enviados: r.enviados };
}
