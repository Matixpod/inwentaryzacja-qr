import type { ExpectedOutcome } from '@prisma/client';
import { formatDateTime } from '@/lib/format';
import { OUTCOME_LABELS, RESOLUTION_ACTION_LABELS, SCAN_RESULT_LABELS } from '@/server/domain/labels';
import type { DiscrepancyLine, DiscrepancyReport } from '@/server/services/discrepancies';
import { A4, MM, createDocument, toBuffer } from './document';

// Dokumenty zamkniętej sesji (projekt systemu, §9.7 p. 4): arkusz spisu
// z natury z miejscami na podpisy zespołu oraz raport różnic.

export type StocktakeItem = {
  inventoryNumber: string;
  name: string;
  room: string;
  outcome: ExpectedOutcome;
  manual: boolean;
};

export type StocktakeModel = {
  title: string;
  summary: string;
  columns: string[];
  rows: string[][];
  /** Po jednym miejscu na podpis dla każdej osoby z zespołu spisowego. */
  signatures: string[];
};

const MARGIN = 15 * MM;
const CONTENT = A4.width - 2 * MARGIN;
const BOTTOM = A4.height - MARGIN;
const GREY = '#6f6f6f';
const LINE = '#cccccc';

const KIND_LABELS: Record<DiscrepancyLine['kind'], string> = {
  MISSING: OUTCOME_LABELS.MISSING,
  OTHER_ROOM: SCAN_RESULT_LABELS.OTHER_ROOM,
  SURPLUS: SCAN_RESULT_LABELS.SURPLUS,
  SUSPICIOUS: SCAN_RESULT_LABELS.SUSPICIOUS,
  UNKNOWN_CODE: SCAN_RESULT_LABELS.UNKNOWN_CODE,
};

function sessionSummary(r: DiscrepancyReport): string {
  const s = r.session;
  return [
    `Sesja: ${s.name}`,
    `Zakres: ${s.scope === 'ROOMS' ? 'pomieszczenia' : 'dział'}`,
    `Otwarta: ${formatDateTime(s.openedAt)}${s.closedAt ? `, zamknięta: ${formatDateTime(s.closedAt)}` : ''}`,
    `Zespół spisowy: ${s.members.join(', ') || '—'}`,
  ].join('\n');
}

/** Treść arkusza spisu niezależna od rysowania: łatwa do sprawdzenia w teście. */
export function buildStocktakeModel(r: DiscrepancyReport, items: StocktakeItem[]): StocktakeModel {
  return {
    title: 'Arkusz spisu z natury',
    summary: sessionSummary(r),
    columns: ['Lp.', 'Nr inwentarzowy', 'Nazwa', 'Pomieszczenie', 'Wynik'],
    rows: items.map((item, i) => [
      String(i + 1),
      item.inventoryNumber,
      item.name,
      item.room,
      `${OUTCOME_LABELS[item.outcome]}${item.manual ? ' (wpisano ręcznie)' : ''}`,
    ]),
    signatures: r.session.members,
  };
}

type Doc = PDFKit.PDFDocument;

function heading(doc: Doc, title: string, summary: string): number {
  const company = process.env.COMPANY_NAME ?? '';
  let y = MARGIN;
  if (company) {
    doc.font('Noto').fontSize(8).fillColor(GREY).text(company, MARGIN, y, { width: CONTENT });
    y += 14;
  }
  doc.font('Noto-Bold').fontSize(16).fillColor('#000000').text(title, MARGIN, y, { width: CONTENT });
  y = doc.y + 6;
  doc.font('Noto').fontSize(9).fillColor('#000000').text(summary, MARGIN, y, { width: CONTENT, lineGap: 2 });
  return doc.y + 12;
}

/** Tabela z łamaniem stron; nagłówek powtarza się na każdej stronie. Zwraca pozycję pod tabelą. */
function table(doc: Doc, columns: string[], widths: number[], rows: string[][], startY: number): number {
  const PAD = 3;
  const starts = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
  let y = startY;

  const header = () => {
    doc.font('Noto-Bold').fontSize(8).fillColor('#000000');
    columns.forEach((text, i) => doc.text(text, starts[i] + PAD, y + PAD, { width: widths[i] - 2 * PAD }));
    y += 16;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT, y).strokeColor('#000000').lineWidth(0.7).stroke();
  };
  header();

  for (const row of rows) {
    doc.font('Noto').fontSize(8);
    const height = Math.max(...row.map((text, i) => doc.heightOfString(text, { width: widths[i] - 2 * PAD }))) + 2 * PAD;
    if (y + height > BOTTOM) {
      doc.addPage();
      y = MARGIN;
      header();
      doc.font('Noto').fontSize(8);
    }
    doc.fillColor('#000000');
    row.forEach((text, i) => doc.text(text, starts[i] + PAD, y + PAD, { width: widths[i] - 2 * PAD }));
    y += height;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT, y).strokeColor(LINE).lineWidth(0.4).stroke();
  }
  return y;
}

/** Miejsca na podpisy w dwóch kolumnach; blok nie jest dzielony między strony. */
function signatures(doc: Doc, names: string[], startY: number): void {
  if (names.length === 0) return;
  const ROW = 22 * MM;
  const half = (CONTENT - 10 * MM) / 2;
  const needed = 24 + Math.ceil(names.length / 2) * ROW;
  let y = startY + 20;
  if (y + needed > BOTTOM) {
    doc.addPage();
    y = MARGIN;
  }
  doc.font('Noto-Bold').fontSize(9).fillColor('#000000').text('Podpisy zespołu spisowego', MARGIN, y, { width: CONTENT });
  y += 24;
  names.forEach((name, i) => {
    const x = MARGIN + (i % 2) * (half + 10 * MM);
    const lineY = y + Math.floor(i / 2) * ROW + ROW - 16;
    doc.moveTo(x, lineY).lineTo(x + half, lineY).strokeColor('#000000').lineWidth(0.7).stroke();
    doc.font('Noto').fontSize(8).fillColor(GREY).text(name, x, lineY + 4, { width: half, height: 12, ellipsis: true });
  });
}

export async function renderStocktakeSheet(r: DiscrepancyReport, items: StocktakeItem[]): Promise<Buffer> {
  const model = buildStocktakeModel(r, items);
  const doc = createDocument({ title: `${model.title}: ${r.session.name}`, margin: MARGIN });
  const c = r.counts;
  const summary = `${model.summary}\nPozycji: ${items.length} · zgodne: ${c.MATCH + c.MATCH_REMOTE} · w innym pomieszczeniu: ${c.OTHER_ROOM} · braki: ${c.MISSING} · nieobowiązkowe niezeskanowane: ${c.OPTIONAL_NOT_SCANNED}`;
  const y = heading(doc, model.title, summary);
  const widths = [0.06, 0.2, 0.3, 0.2, 0.24].map((share) => share * CONTENT);
  const end = table(doc, model.columns, widths, model.rows, y);
  signatures(doc, model.signatures, end);
  return toBuffer(doc);
}

export async function renderDiscrepancyReport(r: DiscrepancyReport): Promise<Buffer> {
  const doc = createDocument({ title: `Raport różnic: ${r.session.name}`, margin: MARGIN });
  const c = r.counts;
  const summary = `${sessionSummary(r)}\nBraki: ${c.MISSING} · w innym pomieszczeniu: ${c.OTHER_ROOM} · nadwyżki: ${c.SURPLUS} · nieznane kody: ${c.UNKNOWN_CODE} · podejrzane: ${c.SUSPICIOUS}`;
  let y = heading(doc, 'Raport różnic', summary);

  if (r.lines.length === 0) {
    doc.font('Noto').fontSize(10).fillColor('#000000').text('Spis zgodny z ewidencją: brak różnic.', MARGIN, y, { width: CONTENT });
  } else {
    const rows = r.lines.map((line, i) => [
      String(i + 1),
      KIND_LABELS[line.kind],
      [
        line.label,
        line.changedByTicket ? `Zmieniony w trakcie sesji przez zgłoszenie ${line.changedByTicket}.` : '',
        line.manual ? 'Numer wpisano ręcznie.' : '',
      ].filter(Boolean).join(' '),
      line.resolution
        ? `${RESOLUTION_ACTION_LABELS[line.resolution.action]}${line.resolution.note ? `: ${line.resolution.note}` : ''} (${line.resolution.by}, ${formatDateTime(line.resolution.at)})`
        : 'nierozstrzygnięte',
    ]);
    const widths = [0.06, 0.18, 0.44, 0.32].map((share) => share * CONTENT);
    y = table(doc, ['Lp.', 'Rodzaj', 'Pozycja', 'Akcja korygująca'], widths, rows, y);
  }

  if (r.reprintLabels.length > 0) {
    doc.font('Noto').fontSize(9).fillColor('#000000').text(
      `Naklejki do ponownego druku (sprzęt wpisany ręcznie): ${r.reprintLabels.join(', ')}`,
      MARGIN, Math.min(y + 16, BOTTOM - 30), { width: CONTENT },
    );
  }
  return toBuffer(doc);
}
