import type { Equipment, PrismaClient } from '@prisma/client';
import type { Tx } from '@/server/db';

const MAX_INVENTORY_NUMBER = 50;

/**
 * Sprzęt po ręcznie wpisanym numerze inwentarzowym. Wielkość liter nie ma
 * znaczenia, ale wynik musi być jednoznaczny: numery są w bazie unikalne
 * z rozróżnieniem wielkości liter, więc „IT/1” i „it/1” mogą istnieć obok
 * siebie. Dokładne dopasowanie wygrywa; przy kilku przybliżonych funkcja
 * zwraca `null`, zamiast wskazać przypadkowy egzemplarz.
 */
export async function findEquipmentByInventoryNumber(db: Tx | PrismaClient, text: string): Promise<Equipment | null> {
  const typed = text.trim();
  if (typed.length === 0 || typed.length > MAX_INVENTORY_NUMBER) return null;
  const matches = await db.equipment.findMany({
    where: { inventoryNumber: { equals: typed, mode: 'insensitive' } },
    take: 2,
  });
  const exact = matches.find((e) => e.inventoryNumber === typed);
  if (exact) return exact;
  if (matches.length === 2) {
    // W puli dwóch pierwszych mogło zabraknąć dokładnego: sprawdzamy go wprost.
    return db.equipment.findUnique({ where: { inventoryNumber: typed } });
  }
  return matches[0] ?? null;
}
