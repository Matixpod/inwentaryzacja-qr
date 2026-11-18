import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import type { Label } from '@/server/pdf/labels';
import type { ProtocolData } from '@/server/pdf/protocol';

// Dane do dokumentów PDF. Uprawnienia są tutaj, nie w trasach: trasa tylko
// ustala aktora, woła serwis i rysuje dokument z tego, co serwis zwrócił.

/** 20 arkuszy po 24 etykiety: więcej naraz to raczej pomyłka niż potrzeba. */
const MAX_LABELS = 480;
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

export async function getLabels(
  actor: Actor,
  input: { equipmentIds: string[]; roomIds: string[] },
): Promise<Label[]> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const equipmentIds = [...new Set(input.equipmentIds)];
  const roomIds = [...new Set(input.roomIds)];
  const count = equipmentIds.length + roomIds.length;
  if (count === 0) throw new DomainError('VALIDATION', 'Wybierz sprzęt lub pomieszczenie do wydruku naklejek');
  if (count > MAX_LABELS) throw new DomainError('VALIDATION', `Najwyżej ${MAX_LABELS} naklejek w jednym wydruku`);

  const [equipment, rooms] = await Promise.all([
    prisma.equipment.findMany({
      where: { id: { in: equipmentIds } },
      select: { inventoryNumber: true, qrCode: true },
      orderBy: { inventoryNumber: 'asc' },
    }),
    prisma.room.findMany({
      where: { id: { in: roomIds } },
      include: { building: true },
      orderBy: [{ building: { name: 'asc' } }, { name: 'asc' }],
    }),
  ]);
  if (equipment.length !== equipmentIds.length) throw new DomainError('NOT_FOUND', 'Nie znaleziono sprzętu');
  if (rooms.length !== roomIds.length) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
  if (rooms.some((r) => r.kind === 'OFFSITE')) {
    throw new DomainError('VALIDATION', '„Poza siedzibą” to lokalizacja bez naklejki');
  }

  const company = process.env.COMPANY_NAME ?? '';
  return [
    ...equipment.map((e) => ({ code: e.qrCode, title: e.inventoryNumber, subtitle: company })),
    ...rooms.map((r) => ({ code: r.qrCode, title: r.name, subtitle: r.building?.name ?? '' })),
  ];
}

/**
 * Protokół przekazania (OUT) albo zwrotu (IN) dla przypisania.
 * Dostęp: Technik, Admin oraz osoba, której przypisanie dotyczy.
 */
export async function getProtocolData(actor: Actor, assignmentId: string, kind: 'OUT' | 'IN'): Promise<ProtocolData> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const a = await prisma.assignment.findFirst({
    // Cudzy protokół wygląda dla Użytkownika tak samo jak nieistniejący.
    where: { id: assignmentId, ...(staff ? {} : { userId: actor.id }) },
    include: {
      equipment: { select: { id: true, name: true, inventoryNumber: true, serialNumber: true } },
      user: { include: { department: true } },
      issuedBy: true,
    },
  });
  if (!a) throw new DomainError('NOT_FOUND', 'Nie znaleziono protokołu');
  const equipment = {
    name: a.equipment.name, inventoryNumber: a.equipment.inventoryNumber, serialNumber: a.equipment.serialNumber,
  };

  if (kind === 'OUT') {
    return {
      number: a.protocolNumber,
      kind,
      date: a.startedAt,
      issuer: fullName(a.issuedBy),
      receiver: { name: fullName(a.user), department: a.user.department?.name ?? null },
      equipment,
      condition: a.conditionOut,
    };
  }

  // Protokół zwrotu istnieje tylko po zwrocie (przekazanie innej osobie ma własny protokół wydania).
  if (!a.returnProtocolNumber || !a.endedAt) throw new DomainError('NOT_FOUND', 'Nie znaleziono protokołu');
  // Kto przyjął zwrot, wiadomo z rejestru zdarzeń: przypisanie tego nie przechowuje.
  const event = await prisma.auditEvent.findFirst({
    where: {
      type: 'RETURN', entityType: 'EQUIPMENT', entityId: a.equipment.id,
      context: { path: ['assignmentId'], equals: a.id },
    },
    include: { actor: true },
  });
  return {
    number: a.returnProtocolNumber,
    kind,
    date: a.endedAt,
    issuer: fullName(a.user),
    receiver: { name: event?.actor ? fullName(event.actor) : '—', department: null },
    equipment,
    condition: a.conditionIn ?? '',
  };
}
