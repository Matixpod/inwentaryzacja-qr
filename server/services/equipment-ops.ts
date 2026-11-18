import type {
  Assignment, AuditEventType, Equipment, EquipmentStatus, Room,
} from '@prisma/client';
import { recordEvent, type AuditContext } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { resolveTransition, type EquipmentEvent, type Target } from '@/server/domain/status-machine';
import { nextNumber } from '@/server/numbering';
import { getSystemRoom } from './dictionaries';
import { assertNotLocked, lockEquipment } from './session-lock';

// Operacje zmieniające stan sprzętu (projekt systemu, §8.2–8.5a, §8.9).
// Każda ma tę samą kolejność:
//   rola → transakcja → blokada wiersza → blokada sesji → maszyna stanów
//   → reguły operacji → zapis → wpis w rejestrze zdarzeń.

type State = { status: EquipmentStatus; roomId: string; holderId: string | null };

const stateOf = (e: Equipment): State => ({ status: e.status, roomId: e.roomId, holderId: e.holderId });

type OpContext = { tx: Tx; equipment: Equipment; target: Target };

/** Wspólna część wszystkich operacji: uprawnienia, blokady i sprawdzenie przejścia. */
async function runOperation<T>(
  actor: Actor,
  equipmentId: string,
  event: EquipmentEvent,
  body: (ctx: OpContext) => Promise<T>,
): Promise<T> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  return prisma.$transaction(async (tx) => {
    const equipment = await lockEquipment(tx, equipmentId);
    await assertNotLocked(tx, equipmentId);
    const target = resolveTransition(event, equipment.status, actor.role);
    return body({ tx, equipment, target });
  });
}

/** Zapisuje nowy stan i jeden wpis historii ze stanem przed i po. */
async function applyState(
  tx: Tx,
  actor: Actor,
  equipment: Equipment,
  type: AuditEventType,
  next: State,
  context?: AuditContext,
): Promise<void> {
  await tx.equipment.update({ where: { id: equipment.id }, data: next });
  await recordEvent(tx, {
    actorId: actor.id, type, entityType: 'EQUIPMENT', entityId: equipment.id,
    before: stateOf(equipment), after: next, context,
  });
}

function requiredText(value: string, label: string): string {
  const text = value.trim();
  if (!text) throw new DomainError('VALIDATION', `${label}: pole wymagane`);
  if (text.length > 500) throw new DomainError('VALIDATION', `${label}: najwyżej 500 znaków`);
  return text;
}

async function findRoom(tx: Tx, roomId: string): Promise<Room> {
  const room = await tx.room.findUnique({ where: { id: roomId } });
  if (!room) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
  return room;
}

async function isMobile(tx: Tx, equipment: Equipment): Promise<boolean> {
  const category = await tx.category.findUniqueOrThrow({ where: { id: equipment.categoryId } });
  return category.mobility === 'MOBILE';
}

/** Odbiorca sprzętu: aktywny pracownik (osoby z zewnątrz nie mają sprzętu). */
async function findRecipient(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId } });
  if (!user) throw new DomainError('NOT_FOUND', 'Nie znaleziono osoby');
  if (!user.isActive) throw new DomainError('VALIDATION', 'Nie można wydać sprzętu nieaktywnej osobie');
  if (user.role === 'AUDITOR') {
    throw new DomainError('VALIDATION', 'Osobie z zewnątrz (rola Inwentaryzacja) nie wydaje się sprzętu');
  }
  return user;
}

type HandoverInput = {
  equipmentId: string;
  userId: string;
  /** Pominięte: sprzęt zostaje w dotychczasowym pomieszczeniu. */
  roomId?: string;
  /** Wydanie do pracy poza siedzibą: lokalizacja systemowa, tylko sprzęt mobilny. */
  offsite: boolean;
  conditionOut: string;
};

/** Pomieszczenie po wydaniu sprzętu osobie. Adresu domowego nie zapisujemy (§8.2). */
async function handoverRoom(tx: Tx, equipment: Equipment, input: HandoverInput): Promise<string> {
  if (input.offsite) {
    if (!(await isMobile(tx, equipment))) {
      throw new DomainError('VALIDATION', 'Poza siedzibę można wydać tylko sprzęt mobilny');
    }
    return (await getSystemRoom(tx, 'OFFSITE')).id;
  }
  if (!input.roomId) {
    const current = await findRoom(tx, equipment.roomId);
    // Przekazanie sprzętu, który był poza siedzibą, wymaga wskazania nowego miejsca.
    if (current.kind === 'OFFSITE') {
      throw new DomainError('VALIDATION', 'Wskaż pomieszczenie albo zaznacz pracę poza siedzibą');
    }
    return current.id;
  }
  const room = await findRoom(tx, input.roomId);
  if (room.kind === 'OFFSITE') {
    throw new DomainError('VALIDATION', 'Dla pracy poza siedzibą zaznacz opcję „poza siedzibą”');
  }
  return room.id;
}

async function createAssignment(
  tx: Tx,
  actor: Actor,
  input: HandoverInput,
  conditionOut: string,
): Promise<Assignment> {
  return tx.assignment.create({
    data: {
      equipmentId: input.equipmentId,
      userId: input.userId,
      conditionOut,
      offsite: input.offsite,
      protocolNumber: await nextNumber(tx, 'PROTOCOL', new Date().getFullYear()),
      issuedById: actor.id,
    },
  });
}

async function activeAssignment(tx: Tx, equipmentId: string): Promise<Assignment> {
  const assignment = await tx.assignment.findFirst({ where: { equipmentId, endedAt: null } });
  if (!assignment) throw new Error(`Sprzęt ${equipmentId} jest wydany, ale nie ma trwającego przypisania`);
  return assignment;
}

// ------------------------------------------------------------ osoba ↔ sprzęt

/** Przypisanie: sprzęt z magazynu lub w użyciu trafia do osoby; powstaje protokół. */
export async function assignEquipment(actor: Actor, input: HandoverInput): Promise<Assignment> {
  return runOperation(actor, input.equipmentId, 'ASSIGN', async ({ tx, equipment, target }) => {
    const conditionOut = requiredText(input.conditionOut, 'Stan przy wydaniu');
    const recipient = await findRecipient(tx, input.userId);
    const roomId = await handoverRoom(tx, equipment, input);
    const assignment = await createAssignment(tx, actor, input, conditionOut);
    await applyState(
      tx, actor, equipment, 'ASSIGN',
      { status: target as EquipmentStatus, roomId, holderId: recipient.id },
      { assignmentId: assignment.id },
    );
    return assignment;
  });
}

/** Przekazanie: wydany sprzęt zmienia posiadacza bez przechodzenia przez magazyn. */
export async function transferEquipment(actor: Actor, input: HandoverInput): Promise<Assignment> {
  return runOperation(actor, input.equipmentId, 'TRANSFER', async ({ tx, equipment, target }) => {
    const conditionOut = requiredText(input.conditionOut, 'Stan przy przekazaniu');
    if (input.userId === equipment.holderId) {
      throw new DomainError('VALIDATION', 'Ta osoba jest już posiadaczem sprzętu');
    }
    const recipient = await findRecipient(tx, input.userId);
    const roomId = await handoverRoom(tx, equipment, input);

    const previous = await activeAssignment(tx, equipment.id);
    const previousHolder = await tx.user.findUniqueOrThrow({ where: { id: previous.userId } });
    // Stan przy przekazaniu jest zarazem stanem przy zwrocie dla poprzedniej osoby.
    await tx.assignment.update({
      where: { id: previous.id },
      data: { endedAt: new Date(), conditionIn: conditionOut },
    });
    const assignment = await createAssignment(tx, actor, input, conditionOut);
    await applyState(
      tx, actor, equipment, 'TRANSFER',
      { status: target as EquipmentStatus, roomId, holderId: recipient.id },
      {
        assignmentId: assignment.id,
        reason: `${previousHolder.firstName} ${previousHolder.lastName} → ${recipient.firstName} ${recipient.lastName}`,
      },
    );
    return assignment;
  });
}

/** Zwrot: sprzęt wraca do magazynu (lub wskazanego pomieszczenia); powstaje protokół zwrotu. */
export async function returnEquipment(
  actor: Actor,
  input: { equipmentId: string; conditionIn: string; roomId?: string },
): Promise<Assignment> {
  return runOperation(actor, input.equipmentId, 'RETURN', async ({ tx, equipment, target }) => {
    const conditionIn = requiredText(input.conditionIn, 'Stan przy zwrocie');
    const room = input.roomId ? await findRoom(tx, input.roomId) : await getSystemRoom(tx, 'WAREHOUSE');
    if (room.kind === 'OFFSITE') {
      throw new DomainError('VALIDATION', 'Zwracany sprzęt nie może trafić „Poza siedzibę”');
    }
    const current = await activeAssignment(tx, equipment.id);
    const assignment = await tx.assignment.update({
      where: { id: current.id },
      data: {
        endedAt: new Date(),
        conditionIn,
        returnProtocolNumber: await nextNumber(tx, 'PROTOCOL', new Date().getFullYear()),
      },
    });
    await applyState(
      tx, actor, equipment, 'RETURN',
      { status: target as EquipmentStatus, roomId: room.id, holderId: null },
      { assignmentId: assignment.id },
    );
    return assignment;
  });
}

// ------------------------------------------------------------------ miejsce

/** Przeniesienie: zmienia się tylko pomieszczenie. */
export async function moveEquipment(
  actor: Actor,
  input: { equipmentId: string; roomId: string },
): Promise<void> {
  return runOperation(actor, input.equipmentId, 'MOVE', async ({ tx, equipment }) => {
    if (input.roomId === equipment.roomId) {
      throw new DomainError('VALIDATION', 'Sprzęt jest już w tym pomieszczeniu');
    }
    const room = await findRoom(tx, input.roomId);
    if (room.kind === 'OFFSITE' && !(equipment.holderId && (await isMobile(tx, equipment)))) {
      throw new DomainError('VALIDATION', 'Poza siedzibą może być tylko sprzęt mobilny wydany osobie');
    }
    if (equipment.status === 'IN_USE' && (room.kind === 'WAREHOUSE' || room.kind === 'OFFSITE')) {
      throw new DomainError('VALIDATION', 'Sprzęt w użyciu nie może stać w Magazynie: użyj demontażu');
    }
    await applyState(tx, actor, equipment, 'MOVE', { ...stateOf(equipment), roomId: room.id });
  });
}

/** Instalacja sprzętu wspólnego (projektor, drukarka): w użyciu, bez posiadacza. */
export async function installEquipment(
  actor: Actor,
  input: { equipmentId: string; roomId: string },
): Promise<void> {
  return runOperation(actor, input.equipmentId, 'INSTALL', async ({ tx, equipment, target }) => {
    const room = await findRoom(tx, input.roomId);
    if (room.kind === 'WAREHOUSE' || room.kind === 'OFFSITE') {
      throw new DomainError('VALIDATION', 'Sprzęt instaluje się w pomieszczeniu, nie w Magazynie ani poza siedzibą');
    }
    await applyState(tx, actor, equipment, 'INSTALL', {
      status: target as EquipmentStatus, roomId: room.id, holderId: null,
    });
  });
}

/** Demontaż: sprzęt wraca do magazynu (lub wskazanego pomieszczenia) jako wolny. */
export async function uninstallEquipment(
  actor: Actor,
  input: { equipmentId: string; roomId?: string },
): Promise<void> {
  return runOperation(actor, input.equipmentId, 'UNINSTALL', async ({ tx, equipment, target }) => {
    const room = input.roomId ? await findRoom(tx, input.roomId) : await getSystemRoom(tx, 'WAREHOUSE');
    if (room.kind === 'OFFSITE') {
      throw new DomainError('VALIDATION', 'Zdemontowany sprzęt nie może trafić „Poza siedzibę”');
    }
    await applyState(tx, actor, equipment, 'UNINSTALL', {
      status: target as EquipmentStatus, roomId: room.id, holderId: null,
    });
  });
}

// --------------------------------------------------------------- likwidacja

/** Oznaczenie do likwidacji: czeka na decyzję Admina. */
export async function retireEquipment(actor: Actor, equipmentId: string): Promise<void> {
  return runOperation(actor, equipmentId, 'RETIRE', async ({ tx, equipment, target }) => {
    await applyState(tx, actor, equipment, 'RETIRE', {
      ...stateOf(equipment), status: target as EquipmentStatus,
    });
  });
}

/** Cofnięcie decyzji (Admin): sprzęt wraca do Magazynu jako wolny. */
export async function unretireEquipment(actor: Actor, equipmentId: string): Promise<void> {
  return runOperation(actor, equipmentId, 'UNRETIRE', async ({ tx, equipment, target }) => {
    const warehouse = await getSystemRoom(tx, 'WAREHOUSE');
    await applyState(tx, actor, equipment, 'UNRETIRE', {
      status: target as EquipmentStatus, roomId: warehouse.id, holderId: null,
    });
  });
}

/** Likwidacja (Admin): stan końcowy. Sprzęt zostaje w bazie z pełną historią. */
export async function disposeEquipment(actor: Actor, equipmentId: string): Promise<void> {
  return runOperation(actor, equipmentId, 'DISPOSE', async ({ tx, equipment, target }) => {
    const openTicket = await tx.ticket.findFirst({
      where: { equipmentId, stage: { not: 'CLOSED' } },
      select: { number: true },
    });
    if (openTicket) {
      throw new DomainError('VALIDATION', `Najpierw zamknij zgłoszenie ${openTicket.number}`);
    }
    // Zagubiony sprzęt mógł zachować posiadacza: likwidacja kończy przypisanie.
    await tx.assignment.updateMany({
      where: { equipmentId, endedAt: null },
      data: { endedAt: new Date() },
    });
    await applyState(tx, actor, equipment, 'DISPOSE', {
      status: target as EquipmentStatus, roomId: equipment.roomId, holderId: null,
    });
  });
}
