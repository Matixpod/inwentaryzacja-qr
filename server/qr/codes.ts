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
