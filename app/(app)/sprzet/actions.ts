'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { runAction, type Result } from '@/server/actions';
import { DomainError } from '@/server/domain/errors';
import { createEquipment, updateEquipment } from '@/server/services/equipment';
import * as ops from '@/server/services/equipment-ops';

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

// ------------------------------------------------------- operacje na karcie

const opSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.enum(['ASSIGN', 'TRANSFER']),
    userId: z.string().min(1),
    roomId: z.string(),
    offsite: z.enum(['true', 'false']),
    condition: z.string(),
  }),
  z.object({ op: z.literal('RETURN'), roomId: z.string(), condition: z.string() }),
  z.object({ op: z.enum(['MOVE', 'INSTALL']), roomId: z.string().min(1) }),
  z.object({ op: z.literal('UNINSTALL'), roomId: z.string() }),
  z.object({ op: z.enum(['RETIRE', 'UNRETIRE', 'DISPOSE']) }),
]);

/** Jedna akcja dla wszystkich operacji z karty sprzętu; reguły sprawdza serwis. */
export async function equipmentOperationAction(
  equipmentId: string,
  values: Record<string, string>,
): Promise<Result<{ protocolNumber: string | null }>> {
  const result = await runAction(async (actor) => {
    const parsed = opSchema.safeParse(values);
    if (!parsed.success) throw new DomainError('VALIDATION', 'Niepoprawne dane formularza');
    const v = parsed.data;
    switch (v.op) {
      case 'ASSIGN':
      case 'TRANSFER': {
        const input = {
          equipmentId,
          userId: v.userId,
          roomId: v.roomId || undefined,
          offsite: v.offsite === 'true',
          conditionOut: v.condition,
        };
        const assignment =
          v.op === 'ASSIGN' ? await ops.assignEquipment(actor, input) : await ops.transferEquipment(actor, input);
        return { protocolNumber: assignment.protocolNumber };
      }
      case 'RETURN': {
        const assignment = await ops.returnEquipment(actor, {
          equipmentId, conditionIn: v.condition, roomId: v.roomId || undefined,
        });
        return { protocolNumber: assignment.returnProtocolNumber };
      }
      case 'MOVE':
        await ops.moveEquipment(actor, { equipmentId, roomId: v.roomId });
        break;
      case 'INSTALL':
        await ops.installEquipment(actor, { equipmentId, roomId: v.roomId });
        break;
      case 'UNINSTALL':
        await ops.uninstallEquipment(actor, { equipmentId, roomId: v.roomId || undefined });
        break;
      case 'RETIRE':
        await ops.retireEquipment(actor, equipmentId);
        break;
      case 'UNRETIRE':
        await ops.unretireEquipment(actor, equipmentId);
        break;
      case 'DISPOSE':
        await ops.disposeEquipment(actor, equipmentId);
        break;
    }
    return { protocolNumber: null };
  });
  if (result.ok) revalidatePath('/sprzet', 'layout');
  return result;
}
