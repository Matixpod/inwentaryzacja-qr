'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import { createEquipment, updateEquipment } from '@/server/services/equipment';

const formSchema = z.object({
  inventoryNumber: z.string(),
  serialNumber: z.string(),
  name: z.string(),
  categoryId: z.string().min(1),
  purchaseDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
  value: z.string(),
  roomId: z.string().optional(),
});

function parse(values: unknown) {
  const parsed = formSchema.safeParse(values);
  if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
  const v = parsed.data;
  return {
    inventoryNumber: v.inventoryNumber,
    serialNumber: v.serialNumber,
    name: v.name,
    categoryId: v.categoryId,
    // Pole daty daje „RRRR-MM-DD”; zapisujemy północ UTC (kolumna typu data).
    purchaseDate: v.purchaseDate ? new Date(`${v.purchaseDate}T00:00:00.000Z`) : undefined,
    value: v.value,
    roomId: v.roomId || undefined,
  };
}

export async function createEquipmentAction(
  values: Record<string, string>,
): Promise<Result<{ id: string }>> {
  const result = await runAction(async (actor) => {
    const equipment = await createEquipment(actor, parse(values));
    return { id: equipment.id };
  });
  if (result.ok) revalidatePath('/sprzet');
  return result;
}

export async function updateEquipmentAction(
  id: string,
  values: Record<string, string>,
): Promise<Result<{ id: string }>> {
  const result = await runAction(async (actor) => {
    const { roomId: _roomId, purchaseDate, ...data } = parse(values);
    void _roomId; // pomieszczenie zmienia operacja przeniesienia, nie edycja danych
    // Puste pole daty w edycji oznacza „bez zmian” tylko wtedy, gdy data nie była ustawiona;
    // usuwanie daty zakupu nie jest przewidziane.
    const equipment = await updateEquipment(actor, id, purchaseDate ? { ...data, purchaseDate } : data);
    return { id: equipment.id };
  });
  if (result.ok) revalidatePath('/sprzet', 'layout');
  return result;
}
