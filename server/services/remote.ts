import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { COUNTED_RESULTS } from '@/server/domain/scan-classify';
import { parseScannedText } from '@/server/qr/codes';
import type { ScanFeedback } from './scanning';
import { lockEquipment } from './session-lock';

// Sprzęt poza siedzibą w sesji działu (projekt systemu, §9.5). Domyślnie
// posiadacz przynosi sprzęt do biura. Wyjątkowo Admin zezwala na potwierdzenie
// zdalne: posiadacz skanuje kod na sprzęcie i wpisuje cztery ostatnie znaki
// numeru seryjnego z tabliczki, czego nie da się zrobić bez sprzętu w ręku.

const MAX_ATTEMPTS = 5;
const SUFFIX_LENGTH = 4;
const FORBIDDEN = 'Brak uprawnień do tej operacji';
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

/** Numer seryjny do porównania: bez spacji i myślników, wielkimi literami. */
const normalizeSerial = (text: string) => text.replace(/[\s-]/g, '').toUpperCase();

async function isCounted(db: Tx | typeof prisma, sessionId: string, equipmentId: string): Promise<boolean> {
  const scan = await db.scan.findFirst({
    where: { sessionId, equipmentId, undone: false, result: { in: COUNTED_RESULTS } },
    select: { id: true },
  });
  return scan !== null;
}

export async function grantRemoteException(
  actor: Actor,
  input: { sessionId: string; equipmentId: string; reason?: string },
): Promise<void> {
  requireRole(actor, 'ADMIN');
  const reason = (typeof input.reason === 'string' ? input.reason : '').trim();
  if (reason.length > 300) throw new DomainError('VALIDATION', 'Uzasadnienie: najwyżej 300 znaków');

  await prisma.$transaction(async (tx) => {
    const item = await tx.expectedItem.findUnique({
      where: { sessionId_equipmentId: { sessionId: input.sessionId, equipmentId: input.equipmentId } },
      include: { session: true, expectedRoom: true, equipment: true },
    });
    if (!item) throw new DomainError('NOT_FOUND', 'Tego sprzętu nie ma na liście sesji');
    if (item.session.status !== 'OPEN') throw new DomainError('VALIDATION', 'Sesja jest już zamknięta');
    if (item.session.scope !== 'DEPARTMENT') {
      throw new DomainError('VALIDATION', 'Potwierdzenie zdalne dotyczy tylko sesji o zakresie „dział”');
    }
    if (item.expectedRoom.kind !== 'OFFSITE') {
      throw new DomainError('VALIDATION', 'Zdalnie można potwierdzić tylko sprzęt wydany do pracy poza siedzibą');
    }
    if (!item.holderId) throw new DomainError('VALIDATION', 'Sprzęt nie ma posiadacza, który mógłby go potwierdzić');
    // Bez numeru seryjnego nie ma czego porównać: taki sprzęt trzeba przynieść.
    if (!item.equipment.serialNumber) {
      throw new DomainError('VALIDATION', 'Sprzęt bez numeru seryjnego nie może być potwierdzony zdalnie');
    }
    if (item.remoteGrantedById) throw new DomainError('VALIDATION', 'Zgoda na potwierdzenie zdalne jest już przyznana');
    if (await isCounted(tx, input.sessionId, input.equipmentId)) {
      throw new DomainError('VALIDATION', 'Ten sprzęt jest już zeskanowany w tej sesji');
    }
    await tx.expectedItem.update({
      where: { id: item.id },
      data: { remoteGrantedById: actor.id, remoteReason: reason || null, remoteFailedAttempts: 0 },
    });
    await recordEvent(tx, {
      actorId: actor.id, type: 'REMOTE_EXCEPTION_GRANTED', entityType: 'EQUIPMENT', entityId: input.equipmentId,
      context: { sessionId: input.sessionId, ...(reason ? { reason } : {}) },
    });
  });
}

export type RemoteCandidate = {
  equipmentId: string;
  name: string;
  inventoryNumber: string;
  holder: string;
  hasSerial: boolean;
  granted: boolean;
  confirmed: boolean;
};

/** Sprzęt poza siedzibą z listy sesji: komu Admin może zezwolić na potwierdzenie zdalne. */
export async function listRemoteCandidates(actor: Actor, sessionId: string): Promise<RemoteCandidate[]> {
  requireRole(actor, 'ADMIN');
  const [items, counted] = await Promise.all([
    prisma.expectedItem.findMany({
      where: { sessionId, expectedRoom: { kind: 'OFFSITE' } },
      include: { equipment: true, holder: true },
    }),
    prisma.scan.findMany({
      where: { sessionId, undone: false, result: { in: COUNTED_RESULTS }, equipmentId: { not: null } },
      select: { equipmentId: true },
    }),
  ]);
  const done = new Set(counted.map((s) => s.equipmentId));
  return items
    .map((i) => ({
      equipmentId: i.equipmentId,
      name: i.equipment.name,
      inventoryNumber: i.equipment.inventoryNumber,
      holder: i.holder ? fullName(i.holder) : '—',
      hasSerial: Boolean(i.equipment.serialNumber),
      granted: i.remoteGrantedById !== null,
      confirmed: done.has(i.equipmentId),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl') || a.inventoryNumber.localeCompare(b.inventoryNumber));
}

export type RemoteTask = {
  sessionId: string;
  sessionName: string;
  equipmentId: string;
  equipmentName: string;
  inventoryNumber: string;
  attemptsLeft: number;
  confirmed: boolean;
};

/** Zadanie „Potwierdź posiadanie” dla posiadacza; każdy inny widzi brak strony. */
export async function getRemoteTask(actor: Actor, sessionId: string, equipmentId: string): Promise<RemoteTask> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const item = await prisma.expectedItem.findFirst({
    where: {
      sessionId, equipmentId, holderId: actor.id, remoteGrantedById: { not: null },
      session: { status: 'OPEN' }, equipment: { holderId: actor.id },
    },
    include: { session: { select: { name: true } }, equipment: { select: { name: true, inventoryNumber: true } } },
  });
  if (!item) throw new DomainError('NOT_FOUND', 'Nie znaleziono zadania potwierdzenia');
  return {
    sessionId,
    sessionName: item.session.name,
    equipmentId,
    equipmentName: item.equipment.name,
    inventoryNumber: item.equipment.inventoryNumber,
    attemptsLeft: Math.max(0, MAX_ATTEMPTS - item.remoteFailedAttempts),
    confirmed: await isCounted(prisma, sessionId, equipmentId),
  };
}

type Attempt = { ok: true; feedback: ScanFeedback } | { ok: false; left: number };

export async function confirmRemotely(
  actor: Actor,
  input: { sessionId: string; rawText: string; serialSuffix: string },
): Promise<ScanFeedback> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER');
  const rawText = typeof input.rawText === 'string' ? input.rawText : '';
  const code = parseScannedText(rawText);
  const found = code ? await prisma.equipment.findUnique({ where: { qrCode: code }, select: { id: true, holderId: true } }) : null;
  if (!found) throw new DomainError('VALIDATION', 'To nie jest kod QR sprzętu. Zeskanuj naklejkę na urządzeniu.');
  // Potwierdza wyłącznie posiadacz: nie zespół spisowy i nie Technik.
  if (found.holderId !== actor.id) throw new DomainError('FORBIDDEN', FORBIDDEN);

  const attempt = await prisma.$transaction(async (tx): Promise<Attempt> => {
    // Sesja otwarta do końca transakcji: zamknięcie czeka na trwające potwierdzenie.
    const open = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "InventorySession" WHERE id = ${input.sessionId} AND status = 'OPEN' FOR SHARE`;
    if (open.length === 0) throw new DomainError('FORBIDDEN', FORBIDDEN);
    const equipment = await lockEquipment(tx, found.id);
    if (equipment.holderId !== actor.id) throw new DomainError('FORBIDDEN', FORBIDDEN);

    const item = await tx.expectedItem.findUnique({
      where: { sessionId_equipmentId: { sessionId: input.sessionId, equipmentId: equipment.id } },
    });
    // Bez zgody Admina (albo po jej cofnięciu) potwierdzenie zdalne nie istnieje.
    // Zgoda dotyczy osoby zapisanej na liście sesji: nowy posiadacz jej nie dziedziczy.
    if (!item || !item.remoteGrantedById || item.holderId !== actor.id) throw new DomainError('FORBIDDEN', FORBIDDEN);
    if (await isCounted(tx, input.sessionId, equipment.id)) {
      throw new DomainError('VALIDATION', 'Ten sprzęt jest już potwierdzony w tej sesji');
    }

    const serial = normalizeSerial(equipment.serialNumber ?? '');
    const typed = normalizeSerial(typeof input.serialSuffix === 'string' ? input.serialSuffix : '');
    const matches = serial.length >= SUFFIX_LENGTH && typed.length === SUFFIX_LENGTH && serial.endsWith(typed);
    const context = { sessionId: input.sessionId };

    if (!matches) {
      const attempts = item.remoteFailedAttempts + 1;
      const revoked = attempts >= MAX_ATTEMPTS;
      await tx.expectedItem.update({
        where: { id: item.id },
        data: { remoteFailedAttempts: attempts, ...(revoked ? { remoteGrantedById: null } : {}) },
      });
      await recordEvent(tx, {
        actorId: actor.id, type: 'REMOTE_CONFIRM_FAILED', entityType: 'EQUIPMENT', entityId: equipment.id,
        after: { attempts, revoked }, context,
      });
      return { ok: false, left: MAX_ATTEMPTS - attempts };
    }

    const scan = await tx.scan.create({
      data: {
        sessionId: input.sessionId, equipmentId: equipment.id, rawCode: rawText.trim().slice(0, 300),
        roomId: null, scannedById: actor.id, result: 'MATCH_REMOTE', manual: false,
      },
    });
    await recordEvent(tx, {
      actorId: actor.id, type: 'REMOTE_CONFIRMED', entityType: 'EQUIPMENT', entityId: equipment.id,
      after: { scanId: scan.id, result: 'MATCH_REMOTE' }, context,
    });
    return {
      ok: true,
      feedback: {
        scanId: scan.id,
        result: 'MATCH_REMOTE',
        message: 'Potwierdzono zdalnie',
        equipment: { id: equipment.id, name: equipment.name, inventoryNumber: equipment.inventoryNumber },
      },
    };
  });

  // Nieudana próba musi zostać zapisana, dlatego błąd zgłaszamy dopiero po zatwierdzeniu transakcji.
  if (!attempt.ok) {
    throw new DomainError(
      'VALIDATION',
      attempt.left > 0
        ? `Końcówka numeru seryjnego się nie zgadza. Pozostało prób: ${attempt.left}`
        : 'Wyczerpano próby potwierdzenia zdalnego: przynieś sprzęt do biura, żeby zespół go zeskanował.',
    );
  }
  return attempt.feedback;
}
