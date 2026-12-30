/**
 * Generador OOXML (.xlsx) puro en TypeScript, sin dependencias externas.
 * Funciona tanto en el navegador como en Node.js.
 *
 * Usa ZIP sin compresión (STORE) y tipos explícitos:
 * - Celdas de texto con `t="inlineStr"` y formato `@` (`numFmtId="49"`), para
 *   que Excel nunca convierta apartamentos como `1-1` o `5-5` en fechas ni
 *   encabezados como `+90` en números.
 * - Celdas numéricas con `numFmtId="4"` (`#,##0.00`), listas para filtrar y sumar.
 * - Fila de totales opcional con fórmulas `SUBTOTAL(9, ...)` y `<autoFilter>`
 *   que excluye dicha fila.
 */

export interface ColumnaExcel {
  encabezado: string;
  tipo: "texto" | "numero";
  anchoMin?: number;
  sumar?: boolean;
}

export interface ParamsGenerarXlsx {
  hoja: string;
  columnas: ColumnaExcel[];
  filas: (string | number | null | undefined)[][];
  filaTotal?: { etiquetas: Record<number, string> };
}

const r2 = (n: number) => {
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? 0 : v;
};

const CONTROL_XML_INVALIDOS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function escaparXml(valor: string): string {
  return valor
    .replace(CONTROL_XML_INVALIDOS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizarNombreHoja(nombre: string): string {
  const limpio = nombre
    .replace(CONTROL_XML_INVALIDOS, "")
    .replace(/[:\\/?*\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31)
    .trim();
  return limpio || "Datos";
}

function colRef(indice: number): string {
  let n = indice;
  let ref = "";
  while (n >= 0) {
    ref = String.fromCharCode((n % 26) + 65) + ref;
    n = Math.floor(n / 26) - 1;
  }
  return ref;
}

function celdaTexto(ref: string, valor: string, estilo: number): string {
  const limpio = valor.replace(CONTROL_XML_INVALIDOS, "");
  const preservar = /^\s|\s$/.test(limpio) ? ' xml:space="preserve"' : "";
  return `<c r="${ref}" t="inlineStr" s="${estilo}"><is><t${preservar}>${escaparXml(limpio)}</t></is></c>`;
}

function celdaNumero(ref: string, valor: number | null | undefined, estilo: number): string {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    return `<c r="${ref}" s="${estilo}"/>`;
  }
  return `<c r="${ref}" s="${estilo}"><v>${r2(valor)}</v></c>`;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font>
      <sz val="11"/>
      <color rgb="FF111827"/>
      <name val="Calibri"/>
    </font>
    <font>
      <b/>
      <sz val="11"/>
      <color rgb="FF0F2E5A"/>
      <name val="Calibri"/>
    </font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEAF1F6"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF4F7FA"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left/><right/><top/>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/>
      <top style="thin"><color rgb="FF0F2E5A"/></top>
      <bottom style="double"><color rgb="FF0F2E5A"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="49" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="4" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;

function construirWorkbookXml(hoja: string): string {
  const nombre = sanitizarNombreHoja(hoja);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escaparXml(nombre)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;
}

function longitudVisible(valor: string | number | null | undefined, esNumero: boolean): number {
  if (valor === null || valor === undefined) return 0;
  if (typeof valor === "number" && Number.isFinite(valor)) {
    const abs = Math.abs(r2(valor)).toFixed(2);
    const miles = Math.floor(Math.max(abs.length - 4, 0) / 3);
    return abs.length + miles + (valor < 0 ? 1 : 0);
  }
  const s = String(valor);
  return esNumero ? s.length + 1 : s.length;
}

function construirSheetXml({ columnas, filas, filaTotal }: ParamsGenerarXlsx): string {
  const totalColumnas = Math.max(columnas.length, 1);
  const ultimaCol = colRef(totalColumnas - 1);
  const dataEndRow = 1 + filas.length;
  const totalRow = filaTotal ? dataEndRow + 1 : dataEndRow;
  const anchos = columnas.map((c) => Math.max(c.anchoMin ?? 10, c.encabezado.length + 3));

  const filasXml: string[] = [];

  // Fila 1: encabezados.
  const celdasEnc = columnas.map((col, idx) =>
    celdaTexto(`${colRef(idx)}1`, col.encabezado, col.tipo === "numero" ? 2 : 1),
  );
  filasXml.push(`<row r="1" ht="22" customHeight="1">${celdasEnc.join("")}</row>`);

  // Filas de datos.
  const sumas = columnas.map(() => 0);
  filas.forEach((fila, rowIdx) => {
    const r = rowIdx + 2;
    const celdas = columnas.map((col, colIdx) => {
      const val = fila[colIdx];
      const ref = `${colRef(colIdx)}${r}`;
      if (col.tipo === "numero") {
        const n = typeof val === "number" && Number.isFinite(val) ? r2(val) : null;
        if (n !== null) {
          sumas[colIdx] = r2(sumas[colIdx] + n);
        }
        const largo = longitudVisible(n, true) + 3;
        if (largo > anchos[colIdx]) anchos[colIdx] = largo;
        return celdaNumero(ref, n, 3);
      }
      const texto = val === null || val === undefined ? "" : String(val);
      const largo = longitudVisible(texto, false) + 3;
      if (largo > anchos[colIdx]) anchos[colIdx] = largo;
      return celdaTexto(ref, texto, 0);
    });
    filasXml.push(`<row r="${r}">${celdas.join("")}</row>`);
  });

  // Fila de totales (excluida del autoFilter para que SUBTOTAL(9, ...) recalcule al filtrar).
  if (filaTotal) {
    const celdasTotal = columnas.map((col, colIdx) => {
      const letra = colRef(colIdx);
      const ref = `${letra}${totalRow}`;
      if (col.sumar) {
        const suma = filas.length > 0 ? r2(sumas[colIdx]) : 0;
        const largo = longitudVisible(suma, true) + 4;
        if (largo > anchos[colIdx]) anchos[colIdx] = largo;
        if (filas.length > 0) {
          return `<c r="${ref}" s="5"><f>SUBTOTAL(9,${letra}2:${letra}${dataEndRow})</f><v>${suma}</v></c>`;
        }
        return `<c r="${ref}" s="5"><v>0</v></c>`;
      }
      const etiqueta = filaTotal.etiquetas[colIdx];
      if (etiqueta !== undefined) {
        const largo = longitudVisible(etiqueta, false) + 3;
        if (largo > anchos[colIdx]) anchos[colIdx] = largo;
        return celdaTexto(ref, etiqueta, 4);
      }
      return `<c r="${ref}" s="4"/>`;
    });
    filasXml.push(`<row r="${totalRow}" ht="20" customHeight="1">${celdasTotal.join("")}</row>`);
  }

  const colsXml = columnas
    .map((_, idx) => {
      const ancho = Math.min(Math.max(anchos[idx], 10), 42);
      return `<col min="${idx + 1}" max="${idx + 1}" width="${ancho.toFixed(2)}" customWidth="1"/>`;
    })
    .join("");

  const autoFilterXml =
    filas.length > 0 ? `<autoFilter ref="A1:${ultimaCol}${dataEndRow}"/>` : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:${ultimaCol}${totalRow}"/>
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>${filasXml.join("")}</sheetData>
  ${autoFilterXml}
</worksheet>`;
}

// ─── Empaquetado ZIP sin compresión (STORE) + CRC32 IEEE 802.3 ──────────────

const TABLA_CRC32 = (() => {
  const tabla = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tabla[i] = c >>> 0;
  }
  return tabla;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = TABLA_CRC32[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const DOS_FECHA = 0x5b9e; // 2025-12-30
const DOS_HORA = 0x0000;

function escribirZip(archivos: { ruta: string; contenido: string }[]): Uint8Array {
  const encoder = new TextEncoder();
  const locales: Uint8Array[] = [];
  const centrales: Uint8Array[] = [];
  let offset = 0;

  for (const archivo of archivos) {
    const nombre = encoder.encode(archivo.ruta);
    const datos = encoder.encode(archivo.contenido);
    const crc = crc32(datos);

    const local = new Uint8Array(30 + nombre.length + datos.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Compression method: STORE
    lv.setUint16(10, DOS_HORA, true);
    lv.setUint16(12, DOS_FECHA, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, datos.length, true);
    lv.setUint32(22, datos.length, true);
    lv.setUint16(26, nombre.length, true);
    lv.setUint16(28, 0, true); // Extra length
    local.set(nombre, 30);
    local.set(datos, 30 + nombre.length);
    locales.push(local);

    const central = new Uint8Array(46 + nombre.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory header signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Compression method: STORE
    cv.setUint16(12, DOS_HORA, true);
    cv.setUint16(14, DOS_FECHA, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, datos.length, true);
    cv.setUint32(24, datos.length, true);
    cv.setUint16(28, nombre.length, true);
    cv.setUint16(30, 0, true); // Extra length
    cv.setUint16(32, 0, true); // Comment length
    cv.setUint16(34, 0, true); // Disk number start
    cv.setUint16(36, 0, true); // Internal file attributes
    cv.setUint32(38, 0, true); // External file attributes
    cv.setUint32(42, offset, true); // Relative offset of local header
    central.set(nombre, 46);
    centrales.push(central);

    offset += local.length;
  }

  const tamanoCentral = centrales.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true); // Disk number
  ev.setUint16(6, 0, true); // Disk with central dir
  ev.setUint16(8, archivos.length, true);
  ev.setUint16(10, archivos.length, true);
  ev.setUint32(12, tamanoCentral, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true); // Comment length

  const total = offset + tamanoCentral + eocd.length;
  const salida = new Uint8Array(total);
  let pos = 0;
  for (const parte of locales) {
    salida.set(parte, pos);
    pos += parte.length;
  }
  for (const parte of centrales) {
    salida.set(parte, pos);
    pos += parte.length;
  }
  salida.set(eocd, pos);
  return salida;
}

export function generarXlsx(params: ParamsGenerarXlsx): Uint8Array {
  return escribirZip([
    { ruta: "[Content_Types].xml", contenido: CONTENT_TYPES_XML },
    { ruta: "_rels/.rels", contenido: ROOT_RELS_XML },
    { ruta: "xl/workbook.xml", contenido: construirWorkbookXml(params.hoja) },
    { ruta: "xl/_rels/workbook.xml.rels", contenido: WORKBOOK_RELS_XML },
    { ruta: "xl/styles.xml", contenido: STYLES_XML },
    { ruta: "xl/worksheets/sheet1.xml", contenido: construirSheetXml(params) },
  ]);
}

export function descargarXlsx(nombreArchivo: string, bytes: Uint8Array): void {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo.endsWith(".xlsx") ? nombreArchivo : `${nombreArchivo}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
