import { z } from "zod";
import { consultasDelConserje, type ConserjeContexto } from "./consultas";
import type { PropuestaAveria } from "./averia";

export type { ConserjeContexto } from "./consultas";

export interface DefinicionHerramienta {
  type: "function";
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface HerramientasConserje {
  declaraciones: DefinicionHerramienta[];
  ejecutar: (nombre: string, args: Record<string, unknown>) => Promise<string>;
}

const CATEGORIAS_SERVICIO = [
  "aire_acondicionado",
  "plomeria",
  "electricidad",
  "albanileria",
  "pintura",
  "cerrajeria",
  "fumigacion",
  "jardineria",
  "piscina",
  "limpieza",
  "mudanzas",
  "tecnologia",
  "linea_blanca",
  "herreria",
  "vidrieria",
  "otro",
] as const;

const CATEGORIAS_AVERIA = [
  "plumbing",
  "electrical",
  "structural",
  "elevator",
  "security",
  "cleaning",
  "access",
  "hvac",
  "common_area",
  "other",
] as const;

const schemaDisponibilidad = z.object({
  area: z.string().min(1).max(80),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const schemaDirectorio = z.object({
  categoria: z.enum(CATEGORIAS_SERVICIO).optional(),
});

const schemaAveria = z.object({
  titulo: z.string().min(3).max(80),
  descripcion: z.string().min(3).max(1000),
  categoria: z.enum(CATEGORIAS_AVERIA),
  lugar: z.enum(["unidad", "area_comun"]),
});

/**
 * Las consultas del conserje envueltas como herramientas para Gemini
 * (Interactions API). La lógica y el filtro de privacidad viven en
 * consultas.ts, compartidos con el modo demo.
 */
export function herramientasDelConserje(
  ctx: ConserjeContexto,
  opciones: { alProponerAveria?: (p: PropuestaAveria) => void } = {},
): HerramientasConserje {
  const q = consultasDelConserje(ctx);
  const sinParams = { type: "object" as const, properties: {} };

  const declaraciones: DefinicionHerramienta[] = [
    {
      type: "function",
      name: "mi_estado_de_cuenta",
      description:
        "Cuotas pendientes o vencidas de las unidades de quien pregunta, total a pagar en USD y en bolívares a la tasa BCV de hoy, saldo a favor disponible, y comprobantes que reportó y siguen en revisión. Para '¿cuánto debo?', '¿cuándo vence?', '¿ya me aprobaron el pago?', '¿tengo saldo a favor?'.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "historial_de_pagos",
      description:
        "Los últimos pagos aprobados o rechazados de sus unidades, con método, referencia y fecha. Para '¿cuándo pagué la última vez?', '¿por qué me rechazaron?'.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "mi_unidad",
      description:
        "Datos de sus unidades: torre, piso, tipo, alícuota (porcentaje de condominio) y si es propietario o inquilino. Para '¿cuál es mi alícuota?', '¿por qué pago esto?'.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "como_pagar",
      description:
        "Cuentas bancarias activas del condominio (transferencia, pago móvil, Zelle) y cómo se reporta un pago en la app.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "areas_comunes",
      description:
        "Áreas comunes reservables con capacidad, reglas y políticas de reserva. Úsala antes de consultar disponibilidad para conocer el nombre exacto.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "disponibilidad_area",
      description:
        "Horarios ya reservados de un área común en una fecha (sin decir quién reservó); el resto del día está libre, sujeto a las políticas del área. Si hay varias áreas hermanas (como Parrillera 1 y Parrillera 2) y consultas por el nombre compartido (ej. 'Parrillera'), devuelve la disponibilidad de todas.",
      parameters: {
        type: "object",
        properties: {
          area: { type: "string", description: "Nombre del área, tal como lo devuelve areas_comunes" },
          fecha: { type: "string", description: "AAAA-MM-DD, hora local del condominio" },
        },
        required: ["area", "fecha"],
      },
    },
    {
      type: "function",
      name: "informacion_del_condominio",
      description:
        "Nombre, dirección, número de unidades, teléfono, correo y horario de la administración, cómo se calcula la cuota, recargo por mora y las notas permanentes de la junta (normas, horarios, avisos).",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "comunicados_recientes",
      description: "Los últimos comunicados de la administración dirigidos a esta persona.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "directorio_de_servicios",
      description:
        "Técnicos y proveedores recomendados por el condominio: aires acondicionados, plomería, electricidad, albañilería, pintura, cerrajería, fumigación, línea blanca, internet y cámaras, herrería, vidrios, limpieza, jardinería, piscinas, mudanzas. Para 'se me dañó el aire', 'necesito un plomero', '¿conoces un cerrajero?'. Si el daño es en un área común (ascensor, bomba, pasillo), además sugiere reportarlo en Mantenimiento.",
      parameters: {
        type: "object",
        properties: {
          categoria: {
            type: "string",
            enum: [...CATEGORIAS_SERVICIO],
            description: "Categoría; omítela para ver todo el directorio",
          },
        },
      },
    },
    {
      type: "function",
      name: "mis_paquetes",
      description:
        "Paquetes que están esperando en la garita para las unidades de esta persona. Para '¿llegó mi paquete?', '¿tengo algo en la garita?'.",
      parameters: sinParams,
    },
    {
      type: "function",
      name: "proponer_reporte_de_averia",
      description:
        "Prepara un reporte de avería de un ÁREA COMÚN para que la persona lo revise y lo envíe. NO lo envía: ella ve un formulario ya llenado debajo de tu respuesta y confirma. Úsala cuando cuente un daño de áreas comunes: ascensor parado, luz del pasillo, portón dañado, fuga en el estacionamiento. Lo de dentro de su apartamento no se reporta: recomienda técnicos con el directorio de servicios.",
      parameters: {
        type: "object",
        properties: {
          titulo: { type: "string", description: "Título corto: 'Fuga en el pasillo', 'Ascensor de la Torre B parado'" },
          descripcion: { type: "string", description: "Qué pasa, con las palabras de la persona" },
          categoria: { type: "string", enum: [...CATEGORIAS_AVERIA] },
          lugar: {
            type: "string",
            enum: ["unidad", "area_comun"],
            description: "unidad = dentro de su apartamento; area_comun = pasillo, ascensor, piscina, etc.",
          },
        },
        required: ["titulo", "descripcion", "categoria", "lugar"],
      },
    },
    {
      type: "function",
      name: "mis_solicitudes_de_mantenimiento",
      description: "Las solicitudes de mantenimiento que reportó esta persona y en qué estado están.",
      parameters: sinParams,
    },
  ];

  const ejecutar = async (nombre: string, rawArgs: Record<string, unknown>): Promise<string> => {
    const json = (x: unknown) => JSON.stringify(x);
    switch (nombre) {
      case "mi_estado_de_cuenta":
        return json(await q.estadoDeCuenta());
      case "historial_de_pagos":
        return json(await q.historialDePagos());
      case "mi_unidad":
        return json(await q.miUnidad());
      case "como_pagar":
        return json(await q.comoPagar());
      case "areas_comunes":
        return json(await q.areasComunes());
      case "disponibilidad_area": {
        const parsed = schemaDisponibilidad.safeParse(rawArgs);
        if (!parsed.success) return json({ error: "Indica el nombre del área y la fecha en formato AAAA-MM-DD." });
        return json(await q.disponibilidad(parsed.data.area, parsed.data.fecha));
      }
      case "informacion_del_condominio":
        return json(await q.condominio());
      case "comunicados_recientes":
        return json(await q.comunicados());
      case "directorio_de_servicios": {
        const parsed = schemaDirectorio.safeParse(rawArgs);
        return json(await q.directorioDeServicios(parsed.success ? (parsed.data.categoria ?? null) : null));
      }
      case "mis_paquetes":
        return json(await q.misPaquetes());
      case "proponer_reporte_de_averia": {
        const parsed = schemaAveria.safeParse(rawArgs);
        if (!parsed.success) return json({ error: "Faltan datos del reporte de avería." });
        // Regla del condominio, no sugerencia al modelo: lo del apartamento no genera formulario.
        if (parsed.data.lugar === "unidad") {
          return "No se reporta: lo de dentro del apartamento lo resuelve cada propietario. Consulta el directorio de servicios y recomiéndale técnicos.";
        }
        opciones.alProponerAveria?.({ tipo: "reportar_averia", ...parsed.data });
        return "Listo: la persona ve el formulario para confirmar el reporte.";
      }
      case "mis_solicitudes_de_mantenimiento":
        return json(await q.misSolicitudes());
      default:
        return json({ error: `Herramienta desconocida: ${nombre}` });
    }
  };

  return { declaraciones, ejecutar };
}
