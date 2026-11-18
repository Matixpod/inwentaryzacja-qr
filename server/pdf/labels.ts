import QRCode from 'qrcode';
import { qrUrl } from '@/server/qr/codes';
import { MM, createDocument, toBuffer } from './document';

// Arkusz naklejek A4: 3 kolumny × 8 wierszy, etykieta 70 × 37 mm, bez
// marginesu górnego (projekt systemu, §10.4). Układ odpowiada popularnym
// arkuszom samoprzylepnym 24 etykiet.

export type Label = {
  /** Kod z adresu /s/<kod>; drukowany też tekstem do ręcznego wpisania. */
  code: string;
  /** Sprzęt: numer inwentarzowy. Pomieszczenie: jego nazwa. */
  title: string;
  /** Sprzęt: nazwa firmy. Pomieszczenie: budynek. */
  subtitle: string;
};

const COLUMNS = 3;
const ROWS = 8;
const WIDTH = 70 * MM;
const HEIGHT = 37 * MM;
export const LABELS_PER_SHEET = COLUMNS * ROWS;

const PADDING = 4 * MM;
const QR_SIZE = 27 * MM;
const GAP = 3 * MM;

/** Położenie etykiety o danym numerze na swoim arkuszu. */
export function labelPosition(index: number): { x: number; y: number; width: number; height: number } {
  const onSheet = index % LABELS_PER_SHEET;
  return {
    x: (onSheet % COLUMNS) * WIDTH,
    y: Math.floor(onSheet / COLUMNS) * HEIGHT,
    width: WIDTH,
    height: HEIGHT,
  };
}

export async function renderLabelSheet(labels: Label[]): Promise<Buffer> {
  if (labels.length === 0) throw new Error('Brak etykiet do wydrukowania');
  const doc = createDocument({ title: `Naklejki QR (${labels.length})` });

  for (const [index, label] of labels.entries()) {
    if (index > 0 && index % LABELS_PER_SHEET === 0) doc.addPage();
    const { x, y } = labelPosition(index);
    // Kod zawiera wyłącznie adres: żadnych danych sprzętu (§10.1).
    const qr = await QRCode.toBuffer(qrUrl(label.code), { errorCorrectionLevel: 'M', margin: 0, width: 300 });
    doc.image(qr, x + PADDING, y + (HEIGHT - QR_SIZE) / 2, { width: QR_SIZE, height: QR_SIZE });

    const textX = x + PADDING + QR_SIZE + GAP;
    const textWidth = WIDTH - PADDING - QR_SIZE - GAP - PADDING;
    const top = y + (HEIGHT - QR_SIZE) / 2;
    doc.font('Noto-Bold').fontSize(9).fillColor('#000000')
      .text(label.title, textX, top, { width: textWidth, height: 24, ellipsis: true, lineGap: -1 });
    if (label.subtitle) {
      doc.font('Noto').fontSize(6.5)
        .text(label.subtitle, textX, top + 27, { width: textWidth, height: 18, ellipsis: true });
    }
    // Kod tekstem: pozwala wpisać go ręcznie, gdy naklejka jest porysowana.
    doc.font('Noto').fontSize(7)
      .text(label.code, textX, y + (HEIGHT + QR_SIZE) / 2 - 9, { width: textWidth, lineBreak: false, characterSpacing: 0.6 });
  }
  return toBuffer(doc);
}
