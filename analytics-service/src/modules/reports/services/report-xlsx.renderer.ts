import { deflateRawSync } from 'node:zlib';

export type CellValue = string | number | null | undefined;
export type RowKind = 'title' | 'subtitle' | 'section' | 'header' | 'data' | 'total' | 'note';

export interface WorksheetRow {
  cells: CellValue[];
  kind?: RowKind;
}

export interface WorksheetSpec {
  name: string;
  rows: WorksheetRow[];
}

export type Tone = 'good' | 'bad' | 'warn' | null;

const STATUS_COLUMN = /trạng thái|tình trạng|phân loại hạn|mức độ đúng hạn|mức ưu tiên/i;

export function isStatusColumn(header: string | undefined): boolean {
  return !!header && STATUS_COLUMN.test(header);
}

export function toneOf(text: string): Tone {
  const t = text.toLowerCase();
  if (/quá hạn|khẩn cấp|trễ > 72h/.test(t)) return 'bad';
  if (/nộp trễ|sắp đến hạn|chờ duyệt|thiếu mốc|^cao$/.test(t)) return 'warn';
  if (/đúng hạn|đã được duyệt|trong hạn/.test(t)) return 'good';
  return null;
}

const S = {
  default: 0,
  title: 1,
  subtitle: 2,
  section: 3,
  header: 4,
  text: 5,
  number: 6,
  textZ: 7,
  numberZ: 8,
  stt: 9,
  sttZ: 10,
  good: 11,
  goodZ: 12,
  bad: 13,
  badZ: 14,
  warn: 15,
  warnZ: 16,
  label: 17,
  percent: 18,
  percentZ: 19,
  note: 20,
  total: 21,
  totalNumber: 22,
  totalPercent: 23,
} as const;

const BORDER = '<left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/>';

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="#,##0.##"/>
    <numFmt numFmtId="165" formatCode="0.##&quot;%&quot;"/>
  </numFmts>
  <fonts count="9">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="16"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>
    <font><i/><sz val="11"/><color rgb="FF475569"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="12"/><color rgb="FF1E3A8A"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF047857"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFB91C1C"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFB45309"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF3F76FF"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>${BORDER}</border>
    <border><left/><right/><top/><bottom style="medium"><color rgb="FF3F76FF"/></bottom><diagonal/></border>
    <border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="medium"><color rgb="FF64748B"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="24">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="7" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="7" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="8" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="8" fillId="6" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="8" fillId="6" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8" fillId="6" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

export function toExcelColName(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipArchive(entries: Array<{ path: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const compressed = deflateRawSync(entry.data);
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, end]);
}

function safeSheetName(name: string, idx: number): string {
  return name.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || `Sheet${idx + 1}`;
}

const LONG_TEXT_HEADER = /tên công việc|yêu cầu|ghi chú|giải thích|quy tắc|giá trị|nội dung/i;

function estimateLines(text: string, widthChars: number, bold = false): number {
  const capacity = Math.max(4, Math.floor(widthChars * (bold ? 0.95 : 1.05)) - 1);
  return text.split(/\n/).reduce((total, paragraph) => {
    let lines = 1;
    let used = 0;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const len = word.length;
      if (used === 0) {
        lines += Math.floor(Math.max(0, len - 1) / capacity);
        used = len % capacity || capacity;
      } else if (used + 1 + len <= capacity) {
        used += 1 + len;
      } else {
        lines += 1 + Math.floor(Math.max(0, len - 1) / capacity);
        used = len % capacity || capacity;
      }
    }
    return total + lines;
  }, 0);
}

const LINE_HEIGHT = 15;

interface SheetLayout {
  colCount: number;
  widths: number[];
  headerRowIdx: number[];
}

function layoutSheet(sheet: WorksheetSpec): SheetLayout {
  const colCount = Math.max(1, ...sheet.rows.filter((r) => r.kind === 'header' || r.kind === 'data' || r.kind === 'total').map((r) => r.cells.length));
  const widths = new Array<number>(colCount).fill(10);
  const headerRowIdx: number[] = [];
  let headers: string[] = [];
  sheet.rows.forEach((row, idx) => {
    if (row.kind === 'header') {
      headerRowIdx.push(idx);
      headers = row.cells.map((c) => String(c ?? ''));
    }
    if (row.kind !== 'header' && row.kind !== 'data' && row.kind !== 'total') return;
    row.cells.forEach((cell, c) => {
      if (cell === null || cell === undefined) return;
      const text = String(cell);
      const longest = Math.max(...text.split(/\n/).map((s) => s.length));
      const isHeader = row.kind === 'header';
      const cap = LONG_TEXT_HEADER.test(headers[c] ?? '') ? 40 : 24;
      const want = isHeader ? Math.min(22, Math.ceil(longest * 0.6) + 4) : longest + 3;
      widths[c] = Math.min(cap, Math.max(widths[c]!, want));
    });
  });
  headers.forEach((h, c) => {
    if (h === 'STT') widths[c] = 6;
  });
  return { colCount, widths, headerRowIdx };
}

export function buildStyledXlsx(sheets: WorksheetSpec[], docTitle: string): Buffer {
  const entries: Array<{ path: string; data: Buffer }> = [];
  const definedNames: string[] = [];

  sheets.forEach((sheet, sIdx) => {
    const { colCount, widths, headerRowIdx } = layoutSheet(sheet);
    const lastCol = toExcelColName(colCount - 1);
    const merges: string[] = [];
    let headers: string[] = [];
    let zebra = 0;
    let labelCol = -1;

    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const r = rIdx + 1;
        const kind = row.kind ?? (row.cells.length ? 'data' : undefined);
        if (!row.cells.length || !kind) return `<row r="${r}" ht="8" customHeight="1"/>`;

        if (kind === 'title' || kind === 'subtitle' || kind === 'section' || kind === 'note') {
          const style = kind === 'title' ? S.title : kind === 'subtitle' ? S.subtitle : kind === 'section' ? S.section : S.note;
          const mergedWidth = widths.reduce((acc, w) => acc + w, 0);
          const textLines = estimateLines(String(row.cells[0] ?? ''), mergedWidth, kind === 'section');
          const height =
            kind === 'title'
              ? Math.max(30, estimateLines(String(row.cells[0] ?? ''), mergedWidth * 0.68, true) * 22 + 8)
              : kind === 'section'
                ? 22
                : Math.min(409, Math.max(kind === 'note' ? 20 : 18, textLines * LINE_HEIGHT + 4));
          if (colCount > 1) merges.push(`A${r}:${lastCol}${r}`);
          const filler = kind === 'section'
            ? Array.from({ length: colCount - 1 }, (_, i) => `<c r="${toExcelColName(i + 1)}${r}" s="${style}"/>`).join('')
            : '';
          return `<row r="${r}" ht="${height}" customHeight="1"><c r="A${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(row.cells[0] ?? ''))}</t></is></c>${filler}</row>`;
        }

        if (kind === 'header') {
          headers = row.cells.map((c) => String(c ?? ''));
          zebra = 0;
          labelCol = headers.indexOf('Trường thông tin');
          const cells = headers
            .map((h, c) => `<c r="${toExcelColName(c)}${r}" s="${S.header}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(h)}</t></is></c>`)
            .join('');
          const headerLines = Math.max(2, ...headers.map((h, c) => estimateLines(h, widths[c] ?? 10, true)));
          return `<row r="${r}" ht="${Math.min(409, headerLines * LINE_HEIGHT + 4)}" customHeight="1">${cells}</row>`;
        }

        const isTotal = kind === 'total';
        const z = !isTotal && zebra++ % 2 === 1;
        const cells = Array.from({ length: Math.max(row.cells.length, headers.length) }, (_, c) => {
          const ref = `${toExcelColName(c)}${r}`;
          const cell = row.cells[c];
          const header = headers[c] ?? '';
          if (isTotal) {
            if (typeof cell === 'number') return `<c r="${ref}" s="${/%/.test(header) ? S.totalPercent : S.totalNumber}"><v>${cell}</v></c>`;
            return `<c r="${ref}" s="${S.total}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(cell ?? ''))}</t></is></c>`;
          }
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            if (header === 'STT') return `<c r="${ref}" s="${z ? S.sttZ : S.stt}"><v>${cell}</v></c>`;
            const pct = /%/.test(header) || row.cells.some((v) => typeof v === 'string' && /\(%\)/.test(v));
            const style = pct ? (z ? S.percentZ : S.percent) : z ? S.numberZ : S.number;
            return `<c r="${ref}" s="${style}"><v>${cell}</v></c>`;
          }
          const text = cell === null || cell === undefined ? '' : String(cell);
          let style: number = z ? S.textZ : S.text;
          if (c === labelCol) style = S.label;
          else if (isStatusColumn(header)) {
            const tone = toneOf(text);
            if (tone === 'good') style = z ? S.goodZ : S.good;
            if (tone === 'bad') style = z ? S.badZ : S.bad;
            if (tone === 'warn') style = z ? S.warnZ : S.warn;
          }
          return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
        }).join('');
        const dataLines = Math.max(
          1,
          ...row.cells.map((cell, c) => (cell === null || cell === undefined || typeof cell === 'number' ? 1 : estimateLines(String(cell), widths[c] ?? 10, c === labelCol))),
        );
        return `<row r="${r}" ht="${Math.min(409, Math.max(20, dataLines * LINE_HEIGHT + 5))}" customHeight="1">${cells}</row>`;
      })
      .join('');

    const singleTable = headerRowIdx.length === 1;
    const freezeRow = singleTable ? headerRowIdx[0]! + 1 : 0;
    const pane = freezeRow
      ? `<pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${freezeRow + 1}" sqref="A${freezeRow + 1}"/>`
      : '';
    if (singleTable) {
      const safe = safeSheetName(sheet.name, sIdx).replace(/'/g, "''");
      definedNames.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${sIdx}">'${escapeXml(safe)}'!$${freezeRow}:$${freezeRow}</definedName>`);
    }
    const landscape = colCount > 4;
    const colsXml = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const footer = `&amp;L&amp;8${escapeXml(docTitle.slice(0, 80))}&amp;R&amp;8Trang &amp;P/&amp;N`;
    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:${lastCol}${Math.max(1, sheet.rows.length)}"/>
  <sheetViews><sheetView workbookViewId="0" showGridLines="0"${sIdx === 0 ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  ${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
  <printOptions horizontalCentered="1"/>
  <pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
  <pageSetup paperSize="9" orientation="${landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
  <headerFooter><oddFooter>${footer}</oddFooter></headerFooter>
</worksheet>`;
    entries.push({ path: `xl/worksheets/sheet${sIdx + 1}.xml`, data: Buffer.from(sheetXml, 'utf8') });
  });

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}
</Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(docTitle)}</dc:title><dc:creator>GROUPWORK Analytics</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
</cp:coreProperties>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView activeTab="0"/></bookViews>
  <sheets>${sheets.map((s, i) => `<sheet name="${escapeXml(safeSheetName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
  ${definedNames.length ? `<definedNames>${definedNames.join('')}</definedNames>` : ''}
</workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZipArchive([
    { path: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { path: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { path: 'docProps/core.xml', data: Buffer.from(core, 'utf8') },
    { path: 'xl/workbook.xml', data: Buffer.from(workbook, 'utf8') },
    { path: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRels, 'utf8') },
    { path: 'xl/styles.xml', data: Buffer.from(STYLES_XML, 'utf8') },
    ...entries,
  ]);
}
