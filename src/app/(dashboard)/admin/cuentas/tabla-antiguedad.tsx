"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { usd } from "@/lib/format";
import { coincide } from "@/lib/buscar";
import { descargarXlsx, generarXlsx, type ColumnaExcel } from "@/lib/excel";
import { fechaCortaLatina, type ColumnaPeriodo, type UltimoPago } from "@/lib/contabilidad/periodos";
import { Paginacion, POR_PAGINA } from "@/components/paginacion";
import { tabla, Vacio } from "@/components/contabilidad/ui";
import { EtiquetaVerificacion } from "@/components/contabilidad/aviso-verificacion";

type Tramo = "corriente" | "d30" | "d60" | "d90" | "d90mas";
interface Fila {
  unitId: string;
  etiqueta: string;
  torre: string;
  propietario: string;
  tramos: Record<Tramo, number>;
  periodos: Record<string, number>;
  total: number;
  vencido: number;
  diasMayor: number;
  saldoAFavor: number;
  porAprobar: number;
  porAprobarCantidad: number;
  ultimoPago: UltimoPago | null;
  convenio: { alDia: boolean; atraso: number } | null;
  /** Datos de la unidad que siguen en verificación, o null si no hay ninguno. */
  verificacion?: string | null;
}

const COLUMNAS_DIAS: { clave: Tramo; texto: string; excel: string }[] = [
  { clave: "corriente", texto: "Por vencer", excel: "Por vencer" },
  { clave: "d30", texto: "1–30", excel: "1–30 días" },
  { clave: "d60", texto: "31–60", excel: "31–60 días" },
  { clave: "d90", texto: "61–90", excel: "61–90 días" },
  { clave: "d90mas", texto: "+90", excel: "+90 días" },
];

const monto = (n: number) => (n > 0 ? usd(n) : <span className="text-mute/50">—</span>);

export function TablaAntiguedad({
  filas,
  columnasPeriodo,
  fecha,
}: {
  filas: Fila[];
  columnasPeriodo: ColumnaPeriodo[];
  fecha: string;
}) {
  const [vista, setVista] = useState<"mes" | "dias">("mes");
  const [torre, setTorre] = useState("");
  const [soloDeuda, setSoloDeuda] = useState(true);
  const [busca, setBusca] = useState("");
  const [orden, setOrden] = useState<"unidad" | "deuda">("unidad");
  const [pagina, setPagina] = useState(1);

  const torres = useMemo(
    () => [...new Set(filas.map((f) => f.torre).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")),
    [filas],
  );
  const visibles = useMemo(() => {
    const v = filas.filter(
      (f) =>
        (!torre || f.torre === torre) &&
        (!soloDeuda || f.total > 0) &&
        coincide(`${f.etiqueta} ${f.propietario}`, busca),
    );
    return orden === "deuda" ? [...v].sort((a, b) => b.vencido - a.vencido || b.total - a.total) : v;
  }, [filas, torre, soloDeuda, busca, orden]);
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA));
  const actual = Math.min(pagina, paginas);
  const enPagina = visibles.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA);

  const sumaTramo = (k: Tramo) => visibles.reduce((s, f) => s + f.tramos[k], 0);
  const sumaPeriodo = (k: string) => visibles.reduce((s, f) => s + (f.periodos[k] ?? 0), 0);
  const total = visibles.reduce((s, f) => s + f.total, 0);

  function exportar() {
    const columnasDetalle: ColumnaExcel[] =
      vista === "mes"
        ? columnasPeriodo.map((c) => ({ encabezado: c.texto, tipo: "numero", sumar: true, anchoMin: 13 }))
        : COLUMNAS_DIAS.map((c) => ({ encabezado: c.excel, tipo: "numero", sumar: true, anchoMin: 12 }));

    const columnas: ColumnaExcel[] = [
      { encabezado: "Torre", tipo: "texto", anchoMin: 11 },
      { encabezado: "Apartamento", tipo: "texto", anchoMin: 13 },
      { encabezado: "Propietario", tipo: "texto", anchoMin: 22 },
      ...columnasDetalle,
      { encabezado: "Total deuda", tipo: "numero", sumar: true, anchoMin: 13 },
      { encabezado: "Por aprobar", tipo: "numero", sumar: true, anchoMin: 13 },
      { encabezado: "Saldo a favor", tipo: "numero", sumar: true, anchoMin: 13 },
      { encabezado: "Último pago (fecha)", tipo: "texto", anchoMin: 18 },
      { encabezado: "Último pago ($)", tipo: "numero", sumar: false, anchoMin: 15 },
      { encabezado: "Convenio", tipo: "texto", anchoMin: 12 },
    ];

    const filasExcel = visibles.map((f) => {
      const apto = f.torre && f.etiqueta.startsWith(`${f.torre} · `) ? f.etiqueta.slice(f.torre.length + 3) : f.etiqueta;
      const detalle =
        vista === "mes"
          ? columnasPeriodo.map((c) => f.periodos[c.clave] ?? 0)
          : COLUMNAS_DIAS.map((c) => f.tramos[c.clave]);
      return [
        f.torre,
        apto,
        f.propietario,
        ...detalle,
        f.total,
        f.porAprobar,
        f.saldoAFavor,
        f.ultimoPago ? fechaCortaLatina(f.ultimoPago.fecha) : "",
        f.ultimoPago ? f.ultimoPago.monto : null,
        f.convenio ? (f.convenio.alDia ? "Al día" : "Atrasado") : "",
      ];
    });

    const bytes = generarXlsx({
      hoja: vista === "mes" ? "Cuentas por mes" : "Cuentas por días",
      columnas,
      filas: filasExcel,
      filaTotal: {
        etiquetas: {
          0: "TOTAL",
          1: `${visibles.length} unidad${visibles.length !== 1 ? "es" : ""}`,
        },
      },
    });

    const sufijoVista = vista === "mes" ? "por-mes" : "por-dias";
    const sufijoTorre = torre ? `-${torre.toLowerCase().replace(/\s+/g, "-")}` : "";
    const sufijoSaldo = soloDeuda ? "" : "-todas";
    descargarXlsx(`cuentas-por-cobrar-${sufijoVista}${sufijoTorre}${sufijoSaldo}-${fecha}.xlsx`, bytes);
  }

  return (
    <section className="space-y-3">
      <div className="sticky top-0 z-20 -mx-2 flex flex-wrap items-center gap-2 bg-background/95 px-2 py-2 backdrop-blur" data-print-hide>
        <div className="flex rounded-full border border-border p-0.5 text-[13px]" role="group" aria-label="Vista">
          <button
            type="button"
            onClick={() => setVista("mes")}
            aria-pressed={vista === "mes"}
            className={`rounded-full px-3 py-1 font-medium ${vista === "mes" ? "bg-marine-deep text-frost" : "text-marine-deep"}`}
          >
            Por mes
          </button>
          <button
            type="button"
            onClick={() => setVista("dias")}
            aria-pressed={vista === "dias"}
            className={`rounded-full px-3 py-1 font-medium ${vista === "dias" ? "bg-marine-deep text-frost" : "text-marine-deep"}`}
          >
            Por días
          </button>
        </div>
        <input
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          placeholder="Buscar unidad o propietario"
          className="h-9 min-w-[14rem] flex-1 rounded-lg border border-border bg-background px-3 text-[14px]"
          aria-label="Buscar"
        />
        <select value={torre} onChange={(e) => { setTorre(e.target.value); setPagina(1); }} className="h-9 rounded-lg border border-border bg-background px-2 text-[13px]" aria-label="Torre">
          <option value="">Todas las torres</option>
          {torres.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={orden} onChange={(e) => { setOrden(e.target.value as "unidad" | "deuda"); setPagina(1); }} className="h-9 rounded-lg border border-border bg-background px-2 text-[13px]" aria-label="Orden">
          <option value="unidad">Por unidad (Torre A → C, PB → PH)</option>
          <option value="deuda">Mayor atraso primero</option>
        </select>
        <label className="flex items-center gap-2 text-[13px] text-marine-deep">
          <input type="checkbox" checked={soloDeuda} onChange={(e) => { setSoloDeuda(e.target.checked); setPagina(1); }} className="h-4 w-4" />
          Solo con saldo
        </label>
        <button type="button" onClick={exportar} className="ml-auto h-9 rounded-lg border border-border px-3 text-[13px] font-medium text-marine-deep hover:bg-frost">
          Exportar a Excel
        </button>
      </div>

      {visibles.length === 0 ? (
        <Vacio>{soloDeuda ? "Ninguna unidad tiene saldo pendiente." : "No hay unidades con ese filtro."}</Vacio>
      ) : (
        <div className={tabla.contenedor}>
          <table className={tabla.tabla}>
            <thead className={tabla.thead}>
              <tr>
                <th className={tabla.th}>Unidad</th>
                {vista === "mes"
                  ? columnasPeriodo.map((c) => (
                      <th key={c.clave} className={`${tabla.thNum} whitespace-nowrap`}>
                        {c.texto}
                      </th>
                    ))
                  : COLUMNAS_DIAS.map((c) => (
                      <th key={c.clave} className={`${tabla.thNum} whitespace-nowrap`}>
                        {c.texto}
                      </th>
                    ))}
                <th className={`${tabla.thNum} whitespace-nowrap`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {enPagina.map((f) => (
                <tr key={f.unitId} className="hover:bg-frost/50">
                  <td className={tabla.td}>
                    <Link href={`/admin/cuentas/${f.unitId}`} className="font-medium text-marine-deep hover:underline">
                      {f.etiqueta}
                    </Link>
                    <span className="block max-w-[16rem] truncate text-[12px] text-mute">{f.propietario || "Sin propietario"}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {f.verificacion && <EtiquetaVerificacion detalle={f.verificacion} />}
                      {f.porAprobar > 0 && (
                        <span
                          title={`${f.porAprobarCantidad} comprobante${f.porAprobarCantidad !== 1 ? "s" : ""} pendiente${f.porAprobarCantidad !== 1 ? "s" : ""} de aprobación`}
                          className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-800"
                        >
                          Por aprobar {usd(f.porAprobar)}
                        </span>
                      )}
                      {f.convenio && (
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${f.convenio.alDia ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
                          {f.convenio.alDia ? "Convenio al día" : `Convenio atrasado ${usd(f.convenio.atraso)}`}
                        </span>
                      )}
                      {f.saldoAFavor > 0 && <span className="rounded-full bg-cyan/10 px-2 py-0.5 text-[10.5px] font-medium text-cyan-ink">A favor {usd(f.saldoAFavor)}</span>}
                    </span>
                    {f.ultimoPago && (
                      <span className="mt-0.5 block text-[11px] text-mute">
                        Últ. pago {fechaCortaLatina(f.ultimoPago.fecha)} · {usd(f.ultimoPago.monto)}
                      </span>
                    )}
                  </td>
                  {vista === "mes"
                    ? columnasPeriodo.map((c) => {
                        const val = f.periodos[c.clave] ?? 0;
                        return (
                          <td
                            key={c.clave}
                            className={`${tabla.tdNum} whitespace-nowrap ${c.vencida && val > 0 ? "text-destructive" : ""}`}
                          >
                            {monto(val)}
                          </td>
                        );
                      })
                    : COLUMNAS_DIAS.map((c, i) => (
                        <td
                          key={c.clave}
                          className={`${tabla.tdNum} whitespace-nowrap ${i >= 3 && f.tramos[c.clave] > 0 ? "text-destructive" : ""}`}
                        >
                          {monto(f.tramos[c.clave])}
                        </td>
                      ))}
                  <td className={`${tabla.tdNum} whitespace-nowrap font-semibold text-marine-deep`}>{monto(f.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={tabla.pie}>
                <td className="px-3 py-2.5">
                  {visibles.length} unidad{visibles.length !== 1 ? "es" : ""}
                </td>
                {vista === "mes"
                  ? columnasPeriodo.map((c) => (
                      <td key={c.clave} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                        {usd(sumaPeriodo(c.clave))}
                      </td>
                    ))
                  : COLUMNAS_DIAS.map((c) => (
                      <td key={c.clave} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                        {usd(sumaTramo(c.clave))}
                      </td>
                    ))}
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{usd(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <Paginacion pagina={actual} total={visibles.length} alCambiar={setPagina} />
    </section>
  );
}
