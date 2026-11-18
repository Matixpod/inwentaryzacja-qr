import type { RoomKind } from '@prisma/client';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { parseScannedText } from '@/server/qr/codes';
import { toEquipmentRow, type EquipmentRow } from './equipment';

// Rozpoznanie zeskanowanego albo ręcznie wpisanego tekstu poza sesją
// inwentaryzacyjną (§10.3). Wynik zależy od roli.

export type ResolveResult =
  | { kind: 'equipment'; id: string }
  | { kind: 'room'; id: string }
  /** Sprzęt istnieje, ale nie należy do pytającego: tylko nazwa i numer. */
  | { kind: 'foreign'; name: string; inventoryNumber: string }
  | { kind: 'unknown' };

const UNKNOWN: ResolveResult = { kind: 'unknown' };
const MAX_INVENTORY_NUMBER = 50;

/**
 * Nigdy nie zgłasza błędu z powodu treści skanu: kod Wi-Fi, obcy adres czy
 * przypadkowy tekst dają `unknown`. Skaner czyta wszystko, co zobaczy kamera.
 */
export async function resolveCode(actor: Actor, raw: string): Promise<ResolveResult> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN', 'USER', 'AUDITOR');
  // Rola Inwentaryzacja skanuje wyłącznie w trybie sesji.
  if (actor.role === 'AUDITOR') return UNKNOWN;

  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const code = parseScannedText(raw);
  const typed = raw.trim();

  const equipment =
    (code
      ? await prisma.equipment.findUnique({ where: { qrCode: code } })
      : null) ??
    // Ręczne wpisanie numeru inwentarzowego (np. uszkodzona naklejka).
    (typed.length > 0 && typed.length <= MAX_INVENTORY_NUMBER
      ? await prisma.equipment.findFirst({
          where: { inventoryNumber: { equals: typed, mode: 'insensitive' } },
        })
      : null);

  if (equipment) {
    if (staff || equipment.holderId === actor.id) return { kind: 'equipment', id: equipment.id };
    return { kind: 'foreign', name: equipment.name, inventoryNumber: equipment.inventoryNumber };
  }

  if (code && staff) {
    const room = await prisma.room.findUnique({ where: { qrCode: code }, select: { id: true } });
    if (room) return { kind: 'room', id: room.id };
  }
  return UNKNOWN;
}

export type RoomContents = {
  room: { id: string; name: string; kind: RoomKind; building: string | null; qrCode: string };
  items: EquipmentRow[];
};

/** Zawartość pomieszczenia po zeskanowaniu jego kodu (Technik, Admin). */
export async function getRoomContents(actor: Actor, roomId: string): Promise<RoomContents> {
  requireRole(actor, 'ADMIN', 'TECHNICIAN');
  const room = await prisma.room.findUnique({ where: { id: roomId }, include: { building: true } });
  if (!room) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia');
  const items = await prisma.equipment.findMany({
    where: { roomId, status: { not: 'DISPOSED' } },
    include: { category: true, room: { include: { building: true } }, holder: { include: { department: true } } },
    orderBy: { inventoryNumber: 'asc' },
  });
  return {
    room: {
      id: room.id, name: room.name, kind: room.kind,
      building: room.building?.name ?? null, qrCode: room.qrCode,
    },
    items: items.map(toEquipmentRow),
  };
}
