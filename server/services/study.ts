import type { InventorySession } from '@prisma/client';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { buildStation, SURPLUS_COUNT } from '@/server/domain/study-station';
import { createBuilding, createCategory, createRoom } from './dictionaries';
import { createEquipment } from './equipment';
import { createSession } from './sessions';

// Badanie porównawcze (punkt D1.3.8 pracy): dane jednej osoby i stanowiska z kodami QR
// wyświetlane na ekranie komputera, skanowane telefonem. Strona /badanie nie ma pozycji w menu.

const STAFF = ['ADMIN', 'TECHNICIAN'] as const;
const PREFIX = 'Badanie ';
const CATEGORY = 'Sprzęt badania';
const ROOM_SIZE = { A: 30, B: 30, C: 6 } as const;
const MODELS = [
  'Laptop Dell Latitude 5450', 'Monitor Dell U2723QE', 'Telefon Samsung Galaxy A55', 'Komputer HP ProDesk 400',
  'Drukarka Brother HL-L2350', 'Przełącznik MikroTik hEX S', 'Monitor LG 27UP850', 'Laptop Lenovo ThinkPad T14',
  'Projektor Epson EB-W51', 'Monitor iiyama ProLite XUB2792',
];

/**
 * Zakłada komplet danych jednej osoby: budynek „Badanie <KOD>”, pomieszczenia A i B po 30 pozycji,
 * C z sześcioma pozycjami spoza list oraz otwartą sesję dla A i B. W zespole jest cała aktywna
 * obsługa (Admin, Technik), żeby jedno konto wystarczyło na komputerze i w telefonie.
 * Każdy krok przechodzi przez zwykłe serwisy, więc trafia do rejestru zdarzeń.
 */
export async function createStudy(actor: Actor, rawCode: string): Promise<InventorySession> {
  requireRole(actor, 'ADMIN');
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{2,4}$/.test(code)) {
    throw new DomainError('VALIDATION', 'Kod osoby: od 2 do 4 liter lub cyfr, np. MP');
  }
  const name = `${PREFIX}${code}`;
  if (await prisma.building.findFirst({ where: { name }, select: { id: true } })) {
    throw new DomainError('CONFLICT', `Badanie o kodzie ${code} już istnieje`);
  }

  const category =
    (await prisma.category.findFirst({ where: { name: CATEGORY } })) ??
    (await createCategory(actor, { name: CATEGORY, mobility: 'STATIONARY' }));
  const building = await createBuilding(actor, { name });
  const roomIds: Record<string, string> = {};
  for (const [roomName, count] of Object.entries(ROOM_SIZE)) {
    const room = await createRoom(actor, { name: roomName, buildingId: building.id });
    roomIds[roomName] = room.id;
    for (let i = 1; i <= count; i += 1) {
      const nr = String(i).padStart(2, '0');
      await createEquipment(actor, {
        inventoryNumber: `BAD-${code}/${roomName}/${nr}`,
        name: MODELS[(i - 1) % MODELS.length],
        categoryId: category.id,
        roomId: room.id,
      });
    }
  }
  const staff = await prisma.user.findMany({ where: { isActive: true, role: { in: [...STAFF] } }, select: { id: true } });
  return createSession(actor, {
    name, scope: 'ROOMS', roomIds: [roomIds.A, roomIds.B], memberIds: staff.map((u) => u.id),
  });
}

export type StudySession = { id: string; name: string; rooms: { id: string; name: string }[] };

/** Otwarte sesje badania, alfabetycznie. */
export async function listStudySessions(actor: Actor): Promise<StudySession[]> {
  requireRole(actor, ...STAFF);
  const sessions = await prisma.inventorySession.findMany({
    where: { status: 'OPEN', scope: 'ROOMS', name: { startsWith: PREFIX } },
    select: { id: true, name: true, rooms: { select: { room: { select: { id: true, name: true } } } } },
    orderBy: { name: 'asc' },
  });
  return sessions.map((s) => ({
    id: s.id,
    name: s.name,
    rooms: s.rooms.map((r) => r.room).sort((a, b) => a.name.localeCompare(b.name, 'pl')),
  }));
}

export type StudyItem = { id: string; inventoryNumber: string; name: string; qrCode: string };
export type StudyStation = {
  sessionName: string;
  room: { id: string; name: string; qrCode: string };
  stations: StudyItem[][];
  /** Lista oczekiwana pomieszczenia według numeru: treść arkusza spisu ręcznego. */
  sheet: { inventoryNumber: string; name: string }[];
  /** Klucz różnic dla prowadzącego: numery inwentarzowe. */
  key: { missing: string[]; surplus: string[] };
};

const ITEM = { id: true, inventoryNumber: true, name: true, qrCode: true } as const;

/**
 * Stan faktyczny jednego pomieszczenia sesji: lista oczekiwana bez dwóch pozycji, z trzema
 * pozycjami z tego samego budynku, których nie ma na liście sesji. Każde pomieszczenie sesji
 * dostaje inne trzy nadwyżki.
 */
export async function getStudyStation(actor: Actor, sessionId: string, roomId: string): Promise<StudyStation> {
  requireRole(actor, ...STAFF);
  const session = await prisma.inventorySession.findFirst({
    where: { id: sessionId, status: 'OPEN', scope: 'ROOMS', name: { startsWith: PREFIX } },
    select: {
      id: true,
      name: true,
      rooms: { select: { room: { select: { id: true, name: true, qrCode: true, buildingId: true } } } },
    },
  });
  if (!session) throw new DomainError('NOT_FOUND', 'Nie znaleziono sesji badania');
  const rooms = session.rooms.map((r) => r.room).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const index = rooms.findIndex((r) => r.id === roomId);
  if (index === -1) throw new DomainError('NOT_FOUND', 'Nie znaleziono pomieszczenia w tej sesji');
  const room = rooms[index];

  const [expected, extras] = await Promise.all([
    prisma.equipment.findMany({
      where: { expectedItems: { some: { sessionId, expectedRoomId: roomId } } },
      select: ITEM,
      orderBy: { inventoryNumber: 'asc' },
    }),
    prisma.equipment.findMany({
      where: {
        status: 'IN_STOCK',
        room: { buildingId: room.buildingId },
        expectedItems: { none: { sessionId } },
      },
      select: ITEM,
      orderBy: { inventoryNumber: 'asc' },
    }),
  ]);
  const station = buildStation(
    expected,
    extras.slice(index * SURPLUS_COUNT, (index + 1) * SURPLUS_COUNT),
    `${sessionId}:${roomId}`,
  );
  return {
    sessionName: session.name,
    room: { id: room.id, name: room.name, qrCode: room.qrCode },
    stations: station.stations,
    sheet: expected.map((e) => ({ inventoryNumber: e.inventoryNumber, name: e.name })),
    key: {
      missing: station.missing.map((i) => i.inventoryNumber).sort(),
      surplus: station.surplus.map((i) => i.inventoryNumber),
    },
  };
}
