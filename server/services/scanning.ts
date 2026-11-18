import type { Equipment, ScanResult, SessionScope } from '@prisma/client';
import { formatTime } from '@/lib/format';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole, requireSessionMember } from '@/server/auth/guards';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { COUNTED_RESULTS, classifyScan } from '@/server/domain/scan-classify';
import { parseScannedText } from '@/server/qr/codes';
import { findEquipmentByInventoryNumber } from '@/server/qr/lookup';
import { lockEquipment } from './session-lock';

// Skanowanie w sesji inwentaryzacyjnej (projekt systemu, §9.4).
// Skanować może wyłącznie członek zespołu otwartej sesji; rola nie ma znaczenia.

const MAX_RAW = 300;

export type ScanFeedback = {
  scanId: string;
  result: ScanResult;
  message: string;
  equipment?: { id: string; name: string; inventoryNumber: string };
  /** Wcześniejszy zaliczony skan tego samego sprzętu (już zeskanowany, podejrzany). */
  previous?: { by: string; at: Date; roomName: string | null };
};

const roomLabel = (r: { name: string; building: { name: string } | null }) =>
  r.building ? `${r.building.name} / ${r.name}` : r.name;

/** „Tomasz N.”: w komunikacie na ekranie skanowania wystarczy imię i inicjał. */
const shortName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName.charAt(0)}.`;

export type ScanContext = {
  id: string;
  name: string;
  scope: SessionScope;
  /** Pokoje sesji (zakres „pomieszczenia”); dla zakresu „dział” lista jest pusta. */
  rooms: { id: string; name: string }[];
  /** Technik i Admin dostają przy wyniku skrót do zgłoszenia awarii (§9.4 p. 7). */
  staff: boolean;
};

export async function getScanContext(actor: Actor, sessionId: string): Promise<ScanContext> {
  await requireSessionMember(prisma, actor, sessionId);
  const session = await prisma.inventorySession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { rooms: { include: { room: { include: { building: true } } } } },
  });
  return {
    id: session.id,
    name: session.name,
    scope: session.scope,
    rooms: session.rooms
      .map((r) => ({ id: r.roomId, name: roomLabel(r.room) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    staff: actor.role === 'ADMIN' || actor.role === 'TECHNICIAN',
  };
}

/**
 * Skan kodu pomieszczenia w trybie sesji ustawia „bieżący pokój”.
 * Zwraca `null`, gdy tekst nie jest kodem pomieszczenia (wtedy to skan sprzętu).
 */
export async function resolveSessionRoom(
  actor: Actor,
  sessionId: string,
  rawText: string,
): Promise<{ id: string; name: string } | null> {
  await requireSessionMember(prisma, actor, sessionId);
  const code = parseScannedText(typeof rawText === 'string' ? rawText : '');
  if (!code) return null;
  const room = await prisma.room.findUnique({ where: { qrCode: code }, include: { building: true } });
  if (!room) return null;
  if (room.kind === 'OFFSITE') throw new DomainError('VALIDATION', '„Poza siedzibą” nie może być miejscem skanu');
  const session = await prisma.inventorySession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { scope: true, rooms: { where: { roomId: room.id }, select: { roomId: true } } },
  });
  if (session.scope === 'ROOMS' && session.rooms.length === 0) {
    throw new DomainError('VALIDATION', `Pomieszczenie ${roomLabel(room)} nie należy do tej sesji`);
  }
  return { id: room.id, name: roomLabel(room) };
}

/** Sesja musi być otwarta do końca transakcji: zamknięcie czeka na trwające skany. */
async function holdOpenSession(tx: Tx, sessionId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "InventorySession" WHERE id = ${sessionId} AND status = 'OPEN' FOR SHARE`;
  if (rows.length === 0) throw new DomainError('FORBIDDEN', 'Brak uprawnień do tej operacji');
}

async function findEquipment(rawText: string, manual: boolean): Promise<Equipment | null> {
  const code = parseScannedText(rawText);
  if (code) {
    const byCode = await prisma.equipment.findUnique({ where: { qrCode: code } });
    if (byCode) return byCode;
  }
  // Numer inwentarzowy tylko przy ręcznym wpisaniu (uszkodzona naklejka).
  return manual ? findEquipmentByInventoryNumber(prisma, rawText) : null;
}

type Prior = { by: string; at: Date; roomId: string | null; roomName: string | null };

function messageFor(result: ScanResult, names: { expectedRoom?: string; scannedRoom?: string }, prior: Prior | null): string {
  const where = (p: Prior) => (p.roomName ? ` w ${p.roomName}` : '');
  switch (result) {
    case 'MATCH':
    case 'MATCH_REMOTE':
      return 'Zgodny';
    case 'OTHER_ROOM':
      return `Zapisany w ${names.expectedRoom}, znaleziony w ${names.scannedRoom}`;
    case 'SURPLUS':
      return 'Nadwyżka: tego sprzętu nie ma na liście sesji';
    case 'UNKNOWN_CODE':
      return 'Nieznany kod';
    case 'ALREADY_SCANNED':
      return prior ? `Zeskanowany już przez ${prior.by} o ${formatTime(prior.at)}${where(prior)}` : 'Już zeskanowany';
    case 'SUSPICIOUS':
      return prior
        ? `Ten sam kod zeskanowano już${where(prior)} (${prior.by}, ${formatTime(prior.at)}). Sprawdź, czy naklejka nie jest zdublowana.`
        : 'Podejrzany skan';
    case 'NOT_ALLOWED':
      return 'Nie możesz potwierdzić własnego sprzętu';
  }
}

export async function scanInSession(
  actor: Actor,
  sessionId: string,
  input: { rawText: string; roomId: string | null; manual: boolean },
): Promise<ScanFeedback> {
  await requireSessionMember(prisma, actor, sessionId);
  const rawText = typeof input.rawText === 'string' ? input.rawText : '';
  const manual = input.manual === true;

  const session = await prisma.inventorySession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { scope: true, rooms: { select: { roomId: true } } },
  });
  if (session.scope === 'ROOMS') {
    if (!input.roomId) throw new DomainError('VALIDATION', 'Najpierw zeskanuj kod pomieszczenia albo wybierz je z listy');
    if (!session.rooms.some((r) => r.roomId === input.roomId)) {
      throw new DomainError('VALIDATION', 'To pomieszczenie nie należy do tej sesji');
    }
  }
  const scannedRoom = input.roomId
    ? await prisma.room.findUnique({ where: { id: input.roomId }, select: { id: true, name: true, kind: true } })
    : null;
  if (input.roomId && !scannedRoom) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
  // „Poza siedzibą” to lokalizacja wirtualna: fizyczny skan nie może się tam odbyć.
  if (scannedRoom?.kind === 'OFFSITE') {
    throw new DomainError('VALIDATION', '„Poza siedzibą” nie może być miejscem skanu');
  }

  const found = await findEquipment(rawText, manual);

  return prisma.$transaction(async (tx) => {
    await holdOpenSession(tx, sessionId);
    // Blokada wiersza przed odczytem wcześniejszych skanów: z dwóch jednoczesnych
    // skanów tej samej rzeczy drugi zobaczy pierwszy i dostanie „już zeskanowany”.
    const equipment = found ? await lockEquipment(tx, found.id) : null;

    let prior: Prior | null = null;
    let expectedRoomName: string | undefined;
    let expected: { expectedRoomId: string } | null = null;
    if (equipment) {
      const last = await tx.scan.findFirst({
        where: { sessionId, equipmentId: equipment.id, undone: false, result: { in: COUNTED_RESULTS } },
        orderBy: { createdAt: 'desc' },
        include: { scannedBy: true, room: true },
      });
      if (last) prior = { by: shortName(last.scannedBy), at: last.createdAt, roomId: last.roomId, roomName: last.room?.name ?? null };
      const item = await tx.expectedItem.findUnique({
        where: { sessionId_equipmentId: { sessionId, equipmentId: equipment.id } },
        include: { expectedRoom: true },
      });
      if (item) {
        expected = { expectedRoomId: item.expectedRoomId };
        expectedRoomName = item.expectedRoom.name;
      }
    }

    const result = classifyScan({
      equipment: equipment ? { id: equipment.id, holderId: equipment.holderId } : null,
      expected,
      scope: session.scope,
      scannedRoomId: scannedRoom?.id ?? null,
      scannerId: actor.id,
      priorCounted: prior ? { roomId: prior.roomId } : null,
    });

    const scan = await tx.scan.create({
      data: {
        sessionId,
        equipmentId: equipment?.id ?? null,
        rawCode: rawText.trim().slice(0, MAX_RAW),
        roomId: scannedRoom?.id ?? null,
        scannedById: actor.id,
        result,
        manual,
      },
    });
    await recordEvent(tx, {
      actorId: actor.id, type: 'SESSION_SCAN', entityType: 'SESSION', entityId: sessionId,
      after: { scanId: scan.id, result, equipmentId: scan.equipmentId, roomId: scan.roomId, manual },
      context: { sessionId },
    });

    const showPrior = result === 'ALREADY_SCANNED' || result === 'SUSPICIOUS';
    return {
      scanId: scan.id,
      result,
      message: messageFor(result, { expectedRoom: expectedRoomName, scannedRoom: scannedRoom?.name }, prior),
      ...(equipment
        ? { equipment: { id: equipment.id, name: equipment.name, inventoryNumber: equipment.inventoryNumber } }
        : {}),
      ...(showPrior && prior ? { previous: { by: prior.by, at: prior.at, roomName: prior.roomName } } : {}),
    };
  });
}

/** Cofnięcie omyłkowego skanu: autor albo Technik/Admin, do zamknięcia sesji (§9.4 p. 5). */
export async function undoScan(actor: Actor, scanId: string): Promise<void> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');
  await prisma.$transaction(async (tx) => {
    const found = await tx.scan.findUnique({ where: { id: scanId }, include: { session: { select: { status: true } } } });
    if (!found) throw new DomainError('NOT_FOUND', 'Nie znaleziono skanu');
    const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
    if (!staff && found.scannedById !== actor.id) throw new DomainError('FORBIDDEN', 'Brak uprawnień do tej operacji');
    if (found.session.status !== 'OPEN') throw new DomainError('VALIDATION', 'Sesja jest zamknięta: skanów nie można już cofać');
    // Ta sama blokada co przy skanowaniu: cofnięcie i nowy skan nie miną się.
    if (found.equipmentId) await lockEquipment(tx, found.equipmentId);
    const changed = await tx.scan.updateMany({ where: { id: scanId, undone: false }, data: { undone: true } });
    if (changed.count === 0) throw new DomainError('VALIDATION', 'Ten skan został już cofnięty');
    await recordEvent(tx, {
      actorId: actor.id, type: 'SCAN_UNDONE', entityType: 'SESSION', entityId: found.sessionId,
      before: { scanId, result: found.result, equipmentId: found.equipmentId },
      context: { sessionId: found.sessionId },
    });
  });
}
