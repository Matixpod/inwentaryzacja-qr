import path from 'node:path';
import PDFDocument from 'pdfkit';

// Wspólna podstawa dokumentów PDF. Czcionka Noto Sans jest dołączona do
// repozytorium: wbudowane czcionki PDFKit nie mają polskich znaków.

const FONT_DIR = path.join(process.cwd(), 'assets', 'fonts');
const REGULAR = path.join(FONT_DIR, 'NotoSans-Regular.ttf');
const BOLD = path.join(FONT_DIR, 'NotoSans-Bold.ttf');

/** Milimetry na punkty typograficzne (jednostka PDF). */
export const MM = 72 / 25.4;
export const A4 = { width: 210 * MM, height: 297 * MM };

export type PdfOptions = { title: string; margin?: number };

/** Dokument A4 z czcionkami `Noto` i `Noto-Bold`; `Noto` jest ustawiona od początku. */
export function createDocument(options: PdfOptions): PDFKit.PDFDocument {
  const doc = new PDFDocument({
    size: 'A4',
    margin: options.margin ?? 0,
    // Czcionka podana od razu: PDFKit nie dołącza wtedy domyślnej Helvetiki.
    font: REGULAR,
    info: { Title: options.title, Creator: 'Ewidencja sprzętu' },
  });
  doc.registerFont('Noto', REGULAR);
  doc.registerFont('Noto-Bold', BOLD);
  doc.font('Noto');
  return doc;
}

/** Kończy dokument i zwraca go jako bufor. */
export function toBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/** Nagłówki odpowiedzi z dokumentem PDF: bez pamięci podręcznej, nazwa pliku ASCII. */
export function pdfHeaders(fileName: string): Record<string, string> {
  return {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, '-')}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
}
