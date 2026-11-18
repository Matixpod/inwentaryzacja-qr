import { randomInt } from 'node:crypto';
import type { Tx } from '@/server/db';

// Kod w adresie /s/<kod> na naklejce QR. Alfabet bez znaków, które łatwo
// pomylić przy ręcznym przepisywaniu: 0 i O, 1, I oraz L.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 7;

const MAX_ATTEMPTS = 5;

function randomCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Losuje kod wolny jednocześnie wśród sprzętu i pomieszczeń. Kod jest losowy,
 * więc nie zdradza liczby ani kolejności obiektów. Drugą linią obrony przed
 * kolizją jest wyzwalacz w bazie (migracja `integrity`).
 *
 * `draw` pozwala testom podstawić własne losowanie.
 */
export async function generateCode(tx: Tx, draw: () => string = randomCode): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const code = draw();
    const [equipment, room] = await Promise.all([
      tx.equipment.findUnique({ where: { qrCode: code }, select: { id: true } }),
      tx.room.findUnique({ where: { qrCode: code }, select: { id: true } }),
    ]);
    if (!equipment && !room) return code;
  }
  throw new Error(`Nie udało się wylosować wolnego kodu QR w ${MAX_ATTEMPTS} próbach`);
}

/**
 * Wiele wolnych kodów naraz (import): jedno zapytanie na rundę zamiast dwóch
 * na każdy kod. Kody są różne między sobą i wolne wśród sprzętu i pomieszczeń.
 */
export async function generateCodes(tx: Tx, count: number, draw: () => string = randomCode): Promise<string[]> {
  const free: string[] = [];
  for (let round = 0; round < MAX_ATTEMPTS && free.length < count; round += 1) {
    const candidates = new Set<string>();
    for (let i = free.length; i < count; i += 1) {
      const code = draw();
      if (!free.includes(code)) candidates.add(code);
    }
    const list = [...candidates];
    const [equipment, rooms] = await Promise.all([
      tx.equipment.findMany({ where: { qrCode: { in: list } }, select: { qrCode: true } }),
      tx.room.findMany({ where: { qrCode: { in: list } }, select: { qrCode: true } }),
    ]);
    const taken = new Set([...equipment, ...rooms].map((x) => x.qrCode));
    free.push(...list.filter((code) => !taken.has(code)));
  }
  if (free.length < count) {
    throw new Error(`Nie udało się wylosować ${count} wolnych kodów QR w ${MAX_ATTEMPTS} rundach`);
  }
  return free.slice(0, count);
}

const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
/** Dłuższy tekst na pewno nie jest naszym kodem ani adresem; nie warto go analizować. */
const MAX_SCAN_LENGTH = 300;

/**
 * Kod w postaci kanonicznej albo `null`. Tylko przycięcie i wielkie litery:
 * podobnych znaków (0/O, 1/I) nie podmieniamy, bo alfabet ich nie zawiera,
 * a zgadywanie mogłoby wskazać inny obiekt.
 */
export function normalizeCode(s: string): string | null {
  const code = s.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

/**
 * Wyciąga kod z tekstu ze skanera: pełny adres `…/s/<kod>` (dowolny host,
 * bo domena wdrożenia może się zmienić) albo sam kod. Wszystko inne
 * (Wi-Fi, obce adresy, przypadkowe kody kreskowe) daje `null`.
 */
export function parseScannedText(text: string): string | null {
  if (text.length > MAX_SCAN_LENGTH) return null;
  const trimmed = text.trim();
  const bare = normalizeCode(trimmed);
  if (bare) return bare;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const match = /^\/s\/([^/]+)\/?$/.exec(url.pathname);
  return match ? normalizeCode(match[1]) : null;
}

/** Adres zapisywany w kodzie QR. Nie zawiera żadnych danych obiektu. */
export function qrUrl(code: string): string {
  const base = (process.env.APP_BASE_URL ?? '').replace(/\/+$/, '');
  return `${base}/s/${code}`;
}
