import type { Equipment } from '@prisma/client';
import type { Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';

/**
 * Blokuje wiersz sprzętu do końca transakcji (SELECT … FOR UPDATE).
 * Równoległa operacja na tym samym egzemplarzu czeka, a potem widzi już
 * zmieniony stan, więc maszyna stanów odrzuca ją jako niedozwolone przejście.
 */
export async function lockEquipment(tx: Tx, id: string): Promise<Equipment> {
  await tx.$queryRaw`SELECT id FROM "Equipment" WHERE id = ${id} FOR UPDATE`;
  const equipment = await tx.equipment.findUnique({ where: { id } });
  if (!equipment) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');
  return equipment;
}

/**
 * Blokada ruchów (§9.2): sprzętu z listy oczekiwanej otwartej sesji
 * inwentaryzacyjnej nie wolno przypisywać, przenosić ani wycofywać.
 */
export async function assertNotLocked(tx: Tx, equipmentId: string): Promise<void> {
  const item = await tx.expectedItem.findFirst({
    where: { equipmentId, session: { status: 'OPEN' } },
    select: { session: { select: { name: true } } },
  });
  if (item) {
    throw new DomainError(
      'LOCKED_BY_SESSION',
      `Sprzęt jest objęty otwartą inwentaryzacją „${item.session.name}”. Operacja będzie możliwa po jej zamknięciu.`,
    );
  }
}
