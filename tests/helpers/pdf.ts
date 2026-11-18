/** Liczba stron dokumentu: obiekty `/Type /Page` (bez węzła `/Pages`). */
export function countPages(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

/** Tekst PDF w nawiasach od pozycji `open` (znak `(`), z obsługą znaków poprzedzonych ukośnikiem. */
function readString(pdf: Buffer, open: number): string {
  const bytes: number[] = [];
  for (let i = open + 1; i < pdf.length; i += 1) {
    const byte = pdf[i];
    if (byte === 0x5c) {
      i += 1;
      bytes.push(pdf[i]);
    } else if (byte === 0x29) {
      break;
    } else {
      bytes.push(byte);
    }
  }
  const raw = Buffer.from(bytes);
  // Tekst spoza ASCII: UTF-16BE ze znacznikiem kolejności bajtów.
  if (raw[0] === 0xfe && raw[1] === 0xff) return new TextDecoder('utf-16be').decode(raw.subarray(2));
  return raw.toString('latin1');
}

/**
 * Tytuł z metadanych dokumentu. PDFKit zapisuje go jako osobny obiekt,
 * do którego słownik informacji odwołuje się numerem (`/Title 12 0 R`).
 */
export function infoTitle(pdf: Buffer): string | null {
  const text = pdf.toString('latin1');
  const direct = text.indexOf('/Title (');
  if (direct >= 0) return readString(pdf, direct + '/Title '.length);
  const reference = /\/Title (\d+) 0 R/.exec(text);
  if (!reference) return null;
  const object = text.indexOf(`\n${reference[1]} 0 obj\n(`);
  if (object < 0) return null;
  return readString(pdf, text.indexOf('(', object));
}
