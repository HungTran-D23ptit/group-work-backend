import { jsPDF } from 'jspdf';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isStatusColumn, toneOf } from './report-xlsx.renderer';

const FONT_DIR = join(__dirname, '../../../assets/fonts');
let fontCache: { regular: string; bold: string } | null = null;
function fonts() {
  if (!fontCache) {
    fontCache = {
      regular: readFileSync(join(FONT_DIR, 'NotoSans-Regular.ttf')).toString('base64'),
      bold: readFileSync(join(FONT_DIR, 'NotoSans-Bold.ttf')).toString('base64'),
    };
  }
  return fontCache;
}

export const PALETTE = {
  primary: '#3f76ff',
  navy: '#1e3a8a',
  text: '#0f172a',
  muted: '#64748b',
  subtle: '#94a3b8',
  border: '#cbd5e1',
  line: '#e2e8f0',
  zebra: '#f8fafc',
  soft: '#eef2ff',
  green: '#10b981',
  amber: '#f59e0b',
  red: '#ef4444',
  orange: '#f97316',
  slate: '#94a3b8',
  violet: '#8b5cf6',
};

const TONE_COLOR = { good: '#047857', bad: '#b91c1c', warn: '#b45309' } as const;

export interface ChartItem {
  label: string;
  value: number;
  color: string;
}

export interface TableColumn {
  header: string;
  weight: number;
  align?: 'left' | 'right' | 'center';
}

export interface TableRow {
  cells: (string | number | null | undefined)[];
  detail?: string;
}

const PAGE_H = 842;
const PAGE_W = 595;
const M = 40;
const CONTENT_W = PAGE_W - M * 2;
const BOTTOM = PAGE_H - 54;
const TOTAL_PAGES = '{tp}';

export class PdfReport {
  readonly doc: jsPDF;
  y = M;
  private figureNo = 0;
  private tableNo = 0;
  private sectionNo = 0;

  constructor(private readonly footerTitle: string) {
    this.doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const f = fonts();
    this.doc.addFileToVFS('NotoSans-Regular.ttf', f.regular);
    this.doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
    this.doc.addFileToVFS('NotoSans-Bold.ttf', f.bold);
    this.doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold');
    this.doc.setFont('NotoSans', 'normal');
    this.doc.setLineHeightFactor(1.3);
    this.drawFooter();
  }

  private drawFooter() {
    const page = this.doc.getNumberOfPages();
    this.doc.setDrawColor(PALETTE.line);
    this.doc.setLineWidth(0.6);
    this.doc.line(M, PAGE_H - 36, PAGE_W - M, PAGE_H - 36);
    this.font(7.5, false, PALETTE.muted);
    this.doc.text(this.split(this.footerTitle, CONTENT_W - 80)[0] ?? '', M, PAGE_H - 24);
    this.doc.text(`Trang ${page}/${TOTAL_PAGES}`, PAGE_W - M, PAGE_H - 24, { align: 'right' });
  }

  private newPage() {
    this.doc.addPage();
    this.y = M;
    this.drawFooter();
  }

  private font(size: number, bold = false, color: string = PALETTE.text) {
    this.doc.setFont('NotoSans', bold ? 'bold' : 'normal');
    this.doc.setFontSize(size);
    this.doc.setTextColor(color);
  }

  private split(text: string, width: number): string[] {
    return this.doc.splitTextToSize(text.normalize('NFC'), width) as string[];
  }

  ensure(height: number) {
    if (this.y + height > BOTTOM) this.newPage();
  }

  space(h: number) {
    this.y += h;
  }

  cover(kicker: string, title: string, subtitleLines: string[]) {
    const d = this.doc;
    d.setFillColor(PALETTE.primary);
    d.rect(0, 0, PAGE_W, 6, 'F');
    this.y = M + 4;
    this.font(9, true, PALETTE.primary);
    d.text(kicker.toUpperCase(), M, this.y);
    this.y += 20;
    this.font(18, true);
    for (const line of this.split(title, CONTENT_W)) {
      d.text(line, M, this.y);
      this.y += 23;
    }
    this.font(10, false, PALETTE.muted);
    for (const s of subtitleLines) {
      for (const line of this.split(s, CONTENT_W)) {
        d.text(line, M, this.y);
        this.y += 14;
      }
    }
    this.y += 4;
    d.setDrawColor(PALETTE.line);
    d.setLineWidth(0.8);
    d.line(M, this.y, PAGE_W - M, this.y);
    this.y += 16;
  }

  section(title: string) {
    this.ensure(120);
    this.sectionNo += 1;
    this.y += 6;
    this.font(12.5, true, PALETTE.navy);
    this.doc.text(`${this.sectionNo}. ${title}`, M, this.y);
    this.y += 6;
    this.doc.setDrawColor(PALETTE.primary);
    this.doc.setLineWidth(1.2);
    this.doc.line(M, this.y, M + 36, this.y);
    this.y += 14;
  }

  paragraph(text: string, opts: { size?: number; color?: string; box?: boolean } = {}) {
    const size = opts.size ?? 9.5;
    const lh = size * 1.45;
    const pad = opts.box ? 10 : 0;
    this.font(size, false, opts.color ?? PALETTE.text);
    const lines = this.split(text, CONTENT_W - pad * 2);
    if (opts.box) {
      const fullH = lines.length * lh + pad * 2;
      if (fullH <= BOTTOM - M && this.y + fullH > BOTTOM) this.newPage();
      let i = 0;
      while (i < lines.length) {
        this.ensure(lh + pad * 2);
        const room = Math.max(1, Math.floor((BOTTOM - this.y - pad * 2) / lh));
        const chunk = lines.slice(i, i + room);
        const h = chunk.length * lh + pad * 2 - (lh - size);
        this.doc.setFillColor(PALETTE.zebra);
        this.doc.setDrawColor(PALETTE.line);
        this.doc.roundedRect(M, this.y, CONTENT_W, h, 4, 4, 'FD');
        this.font(size, false, opts.color ?? PALETTE.text);
        chunk.forEach((line, k) => this.doc.text(line, M + pad, this.y + pad + size + k * lh - 2));
        this.y += h + 6;
        i += chunk.length;
      }
      return;
    }
    this.font(size, false, opts.color ?? PALETTE.text);
    for (const line of lines) {
      this.ensure(lh);
      this.doc.text(line, M, this.y);
      this.y += lh;
    }
    this.y += 2;
  }

  infoGrid(pairs: [string, string][]) {
    const colW = CONTENT_W / 2;
    const labelW = 108;
    for (let i = 0; i < pairs.length; i += 2) {
      const row = pairs.slice(i, i + 2);
      const heights = row.map(([, v]) => {
        this.font(9);
        return Math.max(1, this.split(v, colW - labelW - 12).length) * 12.5 + 10;
      });
      const h = Math.max(...heights);
      this.ensure(h);
      row.forEach(([label, value], k) => {
        const x = M + k * colW;
        this.doc.setFillColor(k % 2 ? '#ffffff' : '#ffffff');
        this.doc.setDrawColor(PALETTE.line);
        this.doc.setLineWidth(0.6);
        this.doc.rect(x, this.y, colW, h);
        this.doc.setFillColor(PALETTE.zebra);
        this.doc.rect(x, this.y, labelW, h, 'F');
        this.doc.line(x + labelW, this.y, x + labelW, this.y + h);
        this.font(8.5, true, PALETTE.muted);
        this.split(label, labelW - 12).forEach((l, n) => this.doc.text(l, x + 6, this.y + 14 + n * 11));
        this.font(9, false, PALETTE.text);
        this.split(value, colW - labelW - 12).forEach((l, n) => this.doc.text(l, x + labelW + 6, this.y + 14 + n * 12.5));
      });
      this.y += h;
    }
    this.y += 12;
  }

  kpis(cards: { label: string; value: string; hint?: string; color?: string }[]) {
    const gap = 8;
    const w = (CONTENT_W - gap * (cards.length - 1)) / cards.length;
    const h = 62;
    this.ensure(h + 10);
    cards.forEach((c, i) => {
      const x = M + i * (w + gap);
      this.doc.setFillColor('#ffffff');
      this.doc.setDrawColor(PALETTE.line);
      this.doc.setLineWidth(0.8);
      this.doc.roundedRect(x, this.y, w, h, 4, 4, 'FD');
      this.doc.setFillColor(c.color ?? PALETTE.primary);
      this.doc.rect(x, this.y + 8, 2.5, h - 16, 'F');
      this.font(7.5, false, PALETTE.muted);
      this.split(c.label, w - 16).slice(0, 2).forEach((l, n) => this.doc.text(l, x + 10, this.y + 15 + n * 9.5));
      this.font(17, true, PALETTE.text);
      this.doc.text(c.value, x + 10, this.y + 42);
      if (c.hint) {
        this.font(7, false, PALETTE.subtle);
        this.doc.text(this.split(c.hint, w - 16)[0] ?? '', x + 10, this.y + 54);
      }
    });
    this.y += h + 14;
  }

  private caption(text: string, kind: 'Hình' | 'Bảng') {
    const n = kind === 'Hình' ? ++this.figureNo : ++this.tableNo;
    this.font(8.5, false, PALETTE.muted);
    const label = `${kind} ${n}. ${text}`;
    this.split(label, CONTENT_W).forEach((l) => {
      this.doc.text(l, PAGE_W / 2, this.y, { align: 'center' });
      this.y += 11;
    });
    this.y += 8;
  }

  private chartTitle(title: string) {
    this.font(10, true);
    this.doc.text(title, M, this.y);
    this.y += 12;
  }

  barChart(title: string, caption: string, items: ChartItem[], opts: { unit?: string; max?: number } = {}) {
    const labelW = 150;
    const rowH = 20;
    const chartW = CONTENT_W - labelW - 40;
    const h = items.length * rowH + 40;
    this.ensure(h + 40);
    this.chartTitle(title);
    const top = this.y + 4;
    const rawMax = Math.max(opts.max ?? 0, ...items.map((i) => i.value), 1);
    const step = niceStep(rawMax);
    const max = Math.ceil(rawMax / step) * step;
    const x0 = M + labelW;
    this.doc.setLineWidth(0.5);
    for (let v = 0; v <= max + 1e-9; v += step) {
      const x = x0 + (v / max) * chartW;
      this.doc.setDrawColor(PALETTE.line);
      this.doc.line(x, top, x, top + items.length * rowH);
      this.font(7, false, PALETTE.subtle);
      this.doc.text(formatNumber(v), x, top + items.length * rowH + 10, { align: 'center' });
    }
    items.forEach((item, i) => {
      const y = top + i * rowH;
      this.font(8.5, false, PALETTE.text);
      const label = this.split(item.label, labelW - 10)[0] ?? '';
      this.doc.text(label, x0 - 8, y + rowH / 2 + 3, { align: 'right' });
      const w = (item.value / max) * chartW;
      this.doc.setFillColor(item.color);
      if (w > 0) this.doc.roundedRect(x0, y + 4, Math.max(w, 1.5), rowH - 8, 1.5, 1.5, 'F');
      this.font(8, true, PALETTE.text);
      this.doc.text(`${formatNumber(item.value)}${opts.unit ?? ''}`, x0 + w + 5, y + rowH / 2 + 3);
    });
    this.doc.setDrawColor(PALETTE.border);
    this.doc.line(x0, top, x0, top + items.length * rowH);
    this.y = top + items.length * rowH + 22;
    this.caption(caption, 'Hình');
  }

  stackedBar(title: string, caption: string, items: ChartItem[]) {
    const total = items.reduce((s, i) => s + i.value, 0);
    this.ensure(110);
    this.chartTitle(title);
    const top = this.y + 4;
    const h = 22;
    let x = M;
    this.doc.setFillColor(PALETTE.line);
    this.doc.roundedRect(M, top, CONTENT_W, h, 3, 3, 'F');
    items.forEach((item) => {
      if (!total || item.value <= 0) return;
      const w = (item.value / total) * CONTENT_W;
      this.doc.setFillColor(item.color);
      this.doc.rect(x, top, w, h, 'F');
      if (w > 26) {
        this.font(8, true, '#ffffff');
        this.doc.text(`${Math.round((item.value / total) * 100)}%`, x + w / 2, top + h / 2 + 3, { align: 'center' });
      }
      x += w;
    });
    let ly = top + h + 16;
    let lx = M;
    items.forEach((item) => {
      const pct = total ? Math.round((item.value / total) * 1000) / 10 : 0;
      const text = `${item.label}: ${formatNumber(item.value)} (${pct}%)`;
      this.font(8.5, false, PALETTE.text);
      const w = this.doc.getTextWidth(text) + 22;
      if (lx + w > PAGE_W - M) {
        lx = M;
        ly += 14;
      }
      this.doc.setFillColor(item.color);
      this.doc.roundedRect(lx, ly - 7, 8, 8, 1.5, 1.5, 'F');
      this.doc.text(text, lx + 12, ly);
      lx += w;
    });
    this.y = ly + 18;
    this.caption(caption, 'Hình');
  }

  groupedStacked(title: string, caption: string, series: { label: string; color: string }[], rows: { label: string; values: number[] }[]) {
    const labelW = 150;
    const rowH = 22;
    const chartW = CONTENT_W - labelW - 40;
    this.ensure(rows.length * rowH + 80);
    this.chartTitle(title);
    const top = this.y + 4;
    const max = Math.max(1, ...rows.map((r) => r.values.reduce((s, v) => s + v, 0)));
    const step = niceStep(max);
    const axisMax = Math.ceil(max / step) * step;
    const x0 = M + labelW;
    this.doc.setLineWidth(0.5);
    for (let v = 0; v <= axisMax + 1e-9; v += step) {
      const x = x0 + (v / axisMax) * chartW;
      this.doc.setDrawColor(PALETTE.line);
      this.doc.line(x, top, x, top + rows.length * rowH);
      this.font(7, false, PALETTE.subtle);
      this.doc.text(formatNumber(v), x, top + rows.length * rowH + 10, { align: 'center' });
    }
    rows.forEach((row, i) => {
      const y = top + i * rowH;
      this.font(8.5, false, PALETTE.text);
      this.doc.text(this.split(row.label, labelW - 10)[0] ?? '', x0 - 8, y + rowH / 2 + 3, { align: 'right' });
      let x = x0;
      row.values.forEach((v, k) => {
        if (v <= 0) return;
        const w = (v / axisMax) * chartW;
        this.doc.setFillColor(series[k]!.color);
        this.doc.rect(x, y + 4, w, rowH - 8, 'F');
        if (w > 12) {
          this.font(7.5, true, '#ffffff');
          this.doc.text(String(v), x + w / 2, y + rowH / 2 + 3, { align: 'center' });
        }
        x += w;
      });
      this.font(8, true, PALETTE.text);
      this.doc.text(String(row.values.reduce((s, v) => s + v, 0)), x + 5, y + rowH / 2 + 3);
    });
    let ly = top + rows.length * rowH + 26;
    let lx = M;
    series.forEach((s) => {
      this.font(8.5, false, PALETTE.text);
      const w = this.doc.getTextWidth(s.label) + 24;
      if (lx + w > PAGE_W - M) {
        lx = M;
        ly += 14;
      }
      this.doc.setFillColor(s.color);
      this.doc.roundedRect(lx, ly - 7, 8, 8, 1.5, 1.5, 'F');
      this.doc.text(s.label, lx + 12, ly);
      lx += w;
    });
    this.y = ly + 18;
    this.caption(caption, 'Hình');
  }

  table(caption: string, columns: TableColumn[], rows: TableRow[]) {
    const totalWeight = columns.reduce((s, c) => s + c.weight, 0);
    const widths = columns.map((c) => (c.weight / totalWeight) * CONTENT_W);
    const pad = 4;
    const fs = 8;
    const lh = 10.5;

    const headerHeight = () => {
      this.font(fs, true);
      return Math.max(...columns.map((c, i) => this.split(c.header, widths[i]! - pad * 2).length)) * lh + pad * 2;
    };
    const drawHeader = () => {
      const h = headerHeight();
      let x = M;
      this.doc.setFillColor(PALETTE.primary);
      this.doc.rect(M, this.y, CONTENT_W, h, 'F');
      columns.forEach((c, i) => {
        this.font(fs, true, '#ffffff');
        this.split(c.header, widths[i]! - pad * 2).forEach((l, n) =>
          this.doc.text(l, x + widths[i]! / 2, this.y + pad + fs + n * lh - 1, { align: 'center' }),
        );
        x += widths[i]!;
      });
      this.y += h;
    };

    this.ensure(headerHeight() + 40);
    drawHeader();
    rows.forEach((row, rIdx) => {
      this.font(fs);
      const cellLines = row.cells.map((cell, i) => this.split(cell === null || cell === undefined || cell === '' ? '—' : String(cell), widths[i]! - pad * 2));
      const mainH = Math.max(...cellLines.map((l) => l.length)) * lh + pad * 2;
      this.font(7.5);
      const detailLines = row.detail ? this.split(row.detail, CONTENT_W - pad * 2 - 14) : [];
      const detailH = detailLines.length ? detailLines.length * 10 + pad * 2 : 0;
      if (this.y + mainH + detailH > BOTTOM) {
        this.newPage();
        drawHeader();
      }
      if (rIdx % 2 === 1) {
        this.doc.setFillColor(PALETTE.zebra);
        this.doc.rect(M, this.y, CONTENT_W, mainH + detailH, 'F');
      }
      let x = M;
      row.cells.forEach((cell, i) => {
        const col = columns[i]!;
        const text = cell === null || cell === undefined || cell === '' ? '—' : String(cell);
        const tone = isStatusColumn(col.header) ? toneOf(text) : null;
        this.font(fs, !!tone, tone ? TONE_COLOR[tone] : PALETTE.text);
        const align = col.align ?? (typeof cell === 'number' ? 'right' : 'left');
        const tx = align === 'right' ? x + widths[i]! - pad : align === 'center' ? x + widths[i]! / 2 : x + pad;
        cellLines[i]!.forEach((l, n) => this.doc.text(l, tx, this.y + pad + fs + n * lh - 1, { align }));
        x += widths[i]!;
      });
      this.doc.setDrawColor(PALETTE.border);
      this.doc.setLineWidth(0.5);
      x = M;
      widths.forEach((w) => {
        this.doc.rect(x, this.y, w, mainH);
        x += w;
      });
      this.y += mainH;
      if (detailLines.length) {
        this.doc.rect(M, this.y, CONTENT_W, detailH);
        this.font(7.5, false, PALETTE.muted);
        detailLines.forEach((l, n) => this.doc.text(l, M + pad + 14, this.y + pad + 7.5 + n * 10 - 1));
        this.y += detailH;
      }
    });
    if (!rows.length) {
      this.doc.setDrawColor(PALETTE.border);
      this.doc.rect(M, this.y, CONTENT_W, 24);
      this.font(8.5, false, PALETTE.muted);
      this.doc.text('Không có dữ liệu', PAGE_W / 2, this.y + 15, { align: 'center' });
      this.y += 24;
    }
    this.y += 8;
    this.caption(caption, 'Bảng');
  }

  signature(dateText: string, roleLabel: string, nameLabel: string) {
    this.ensure(90);
    this.y += 10;
    const x = PAGE_W - M - 190;
    this.font(9, false, PALETTE.muted);
    this.doc.text(dateText, x + 95, this.y, { align: 'center' });
    this.y += 16;
    this.font(10, true);
    this.doc.text(roleLabel, x + 95, this.y, { align: 'center' });
    this.y += 46;
    this.font(9.5, false, PALETTE.text);
    this.doc.text(nameLabel, x + 95, this.y, { align: 'center' });
    this.y += 12;
  }

  finish(): Buffer {
    this.doc.putTotalPages(TOTAL_PAGES);
    return Buffer.from(this.doc.output('arraybuffer'));
  }
}

function niceStep(max: number): number {
  const rough = max / 5;
  const pow = 10 ** Math.floor(Math.log10(Math.max(rough, 1e-9)));
  const n = rough / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return Math.max(step * pow, max <= 5 ? 1 : 0);
}

export function formatNumber(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}
