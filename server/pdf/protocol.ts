import { formatDate } from '@/lib/format';
import { A4, MM, createDocument, toBuffer } from './document';

// Protokół przekazania (wydanie) i zwrotu sprzętu (projekt systemu, §8.2 p. 2):
// numer, data, strony, sprzęt z numerami, stan, miejsca na podpisy.

export type ProtocolData = {
  number: string;
  /** OUT: wydanie pracownikowi; IN: zwrot od pracownika. */
  kind: 'OUT' | 'IN';
  date: Date;
  /** Osoba przekazująca sprzęt. */
  issuer: string;
  /** Osoba odbierająca sprzęt. */
  receiver: { name: string; department: string | null };
  equipment: { name: string; inventoryNumber: string; serialNumber: string | null };
  condition: string;
};

const MARGIN = 20 * MM;
const CONTENT = A4.width - 2 * MARGIN;
const GREY = '#6f6f6f';
const LINE = '#bbbbbb';

export function protocolFileName(number: string): string {
  return `protokol-${number.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`;
}

export async function renderProtocol(d: ProtocolData): Promise<Buffer> {
  const doc = createDocument({ title: `Protokół ${d.number}`, margin: MARGIN });
  const company = process.env.COMPANY_NAME ?? '';
  const label = (text: string, x: number, y: number, width: number) =>
    doc.font('Noto').fontSize(8).fillColor(GREY).text(text.toUpperCase(), x, y, { width, characterSpacing: 0.4 });
  const value = (text: string, x: number, y: number, width: number, options: PDFKit.Mixins.TextOptions = {}) =>
    doc.font('Noto').fontSize(11).fillColor('#000000').text(text, x, y, { width, ...options });

  if (company) doc.font('Noto').fontSize(9).fillColor(GREY).text(company, MARGIN, MARGIN, { width: CONTENT });
  doc.font('Noto-Bold').fontSize(18).fillColor('#000000')
    .text(d.kind === 'OUT' ? 'Protokół przekazania sprzętu' : 'Protokół zwrotu sprzętu', MARGIN, MARGIN + 28, { width: CONTENT });
  doc.font('Noto').fontSize(11).text(`Nr ${d.number}   ·   ${formatDate(d.date)}`, MARGIN, MARGIN + 56, { width: CONTENT });

  const half = (CONTENT - 10 * MM) / 2;
  const right = MARGIN + half + 10 * MM;
  let y = MARGIN + 100;
  label('Przekazujący', MARGIN, y, half);
  label('Odbierający', right, y, half);
  value(d.issuer, MARGIN, y + 14, half, { height: 30, ellipsis: true });
  value(d.receiver.name, right, y + 14, half, { height: 30, ellipsis: true });
  if (d.receiver.department) {
    doc.font('Noto').fontSize(9).fillColor(GREY).text(d.receiver.department, right, y + 32, { width: half, height: 14, ellipsis: true });
  }

  y += 84;
  doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT, y).strokeColor(LINE).lineWidth(0.5).stroke();
  y += 14;
  const columns = [CONTENT * 0.46, CONTENT * 0.27, CONTENT * 0.27];
  const starts = [MARGIN, MARGIN + columns[0], MARGIN + columns[0] + columns[1]];
  ['Sprzęt', 'Nr inwentarzowy', 'Nr seryjny'].forEach((text, i) => label(text, starts[i], y, columns[i] - 8));
  [d.equipment.name, d.equipment.inventoryNumber, d.equipment.serialNumber ?? '—'].forEach((text, i) =>
    value(text, starts[i], y + 14, columns[i] - 8, { height: 46, ellipsis: true }),
  );

  y += 78;
  label(d.kind === 'OUT' ? 'Stan przy wydaniu' : 'Stan przy zwrocie', MARGIN, y, CONTENT);
  // Ograniczona wysokość: nawet najdłuższy opis nie wypchnie podpisów na drugą stronę.
  value(d.condition, MARGIN, y + 14, CONTENT, { height: 150, ellipsis: true });

  y += 186;
  doc.font('Noto').fontSize(9).fillColor(GREY).text(
    d.kind === 'OUT'
      ? 'Odbierający potwierdza odbiór sprzętu w opisanym stanie i przyjmuje za niego odpowiedzialność.'
      : 'Odbierający potwierdza przyjęcie zwracanego sprzętu w opisanym stanie.',
    MARGIN, y, { width: CONTENT },
  );

  // Miejsca na podpisy obu stron, przy dolnym marginesie.
  const signY = A4.height - MARGIN - 60;
  for (const [text, x] of [['Podpis przekazującego', MARGIN], ['Podpis odbierającego', right]] as const) {
    doc.moveTo(x, signY).lineTo(x + half, signY).strokeColor('#000000').lineWidth(0.7).stroke();
    doc.font('Noto').fontSize(8).fillColor(GREY).text(text, x, signY + 6, { width: half });
  }
  return toBuffer(doc);
}
