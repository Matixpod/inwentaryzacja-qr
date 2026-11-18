import type { Building, Category, Department, Mobility, Room, RoomKind } from '@prisma/client';
import { recordEvent } from '@/server/audit/record';
import type { Actor } from '@/server/auth/actor';
import { requireRole } from '@/server/auth/guards';
import { prisma, type Tx } from '@/server/db';
import { DomainError } from '@/server/domain/errors';
import { generateCode } from '@/server/qr/codes';
import { withDbErrors } from './db-errors';

// Słowniki: budynki, pomieszczenia, działy, kategorie (projekt systemu, §15.1).
// Wszystkie operacje tylko dla Admina; każda zmiana zapisuje ADMIN_CHANGE.

function cleanName(name: string): string {
  const value = name.trim();
  if (!value) throw new DomainError('VALIDATION', 'Nazwa jest wymagana');
  if (value.length > 100) throw new DomainError('VALIDATION', 'Nazwa może mieć najwyżej 100 znaków');
  return value;
}

function notFound(what: string): DomainError {
  return new DomainError('NOT_FOUND', `Nie znaleziono: ${what}`);
}

// ------------------------------------------------------------- budynki

export async function createBuilding(actor: Actor, input: { name: string }): Promise<Building> {
  requireRole(actor, 'ADMIN');
  const name = cleanName(input.name);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const building = await tx.building.create({ data: { name } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'BUILDING', entityId: building.id,
          after: { name },
        });
        return building;
      }),
    { conflict: 'Budynek o tej nazwie już istnieje' },
  );
}

export async function updateBuilding(actor: Actor, id: string, input: { name: string }): Promise<Building> {
  requireRole(actor, 'ADMIN');
  const name = cleanName(input.name);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.building.findUnique({ where: { id } });
        if (!before) throw notFound('budynek');
        const building = await tx.building.update({ where: { id }, data: { name } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'BUILDING', entityId: id,
          before: { name: before.name }, after: { name },
        });
        return building;
      }),
    { conflict: 'Budynek o tej nazwie już istnieje' },
  );
}

export async function deleteBuilding(actor: Actor, id: string): Promise<void> {
  requireRole(actor, 'ADMIN');
  await withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.building.findUnique({ where: { id }, include: { _count: { select: { rooms: true } } } });
        if (!before) throw notFound('budynek');
        if (before._count.rooms > 0) {
          throw new DomainError('IN_USE', 'Nie można usunąć budynku, który ma pomieszczenia');
        }
        await tx.building.delete({ where: { id } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'BUILDING', entityId: id,
          before: { name: before.name },
        });
      }),
    { inUse: 'Nie można usunąć budynku, który ma pomieszczenia' },
  );
}

// -------------------------------------------------------- pomieszczenia

const roomState = (r: Room) => ({ name: r.name, buildingId: r.buildingId, kind: r.kind });

export async function createRoom(actor: Actor, input: { name: string; buildingId: string }): Promise<Room> {
  requireRole(actor, 'ADMIN');
  const name = cleanName(input.name);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const building = await tx.building.findUnique({ where: { id: input.buildingId } });
        if (!building) throw notFound('budynek');
        const room = await tx.room.create({
          data: { name, buildingId: building.id, qrCode: await generateCode(tx) },
        });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'ROOM', entityId: room.id,
          after: roomState(room),
        });
        return room;
      }),
    { conflict: 'W tym budynku jest już pomieszczenie o tej nazwie' },
  );
}

export async function updateRoom(
  actor: Actor,
  id: string,
  input: { name: string; buildingId: string },
): Promise<Room> {
  requireRole(actor, 'ADMIN');
  const name = cleanName(input.name);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.room.findUnique({ where: { id } });
        if (!before) throw notFound('pomieszczenie');
        if (before.kind !== 'STANDARD') {
          throw new DomainError('FORBIDDEN', 'Pomieszczeń systemowych nie można zmieniać');
        }
        const building = await tx.building.findUnique({ where: { id: input.buildingId } });
        if (!building) throw notFound('budynek');
        // Kod QR celowo nie jest zmieniany: naklejka zostaje ważna.
        const room = await tx.room.update({ where: { id }, data: { name, buildingId: building.id } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'ROOM', entityId: id,
          before: roomState(before), after: roomState(room),
        });
        return room;
      }),
    { conflict: 'W tym budynku jest już pomieszczenie o tej nazwie' },
  );
}

export async function deleteRoom(actor: Actor, id: string): Promise<void> {
  requireRole(actor, 'ADMIN');
  const inUse = 'Nie można usunąć pomieszczenia, w którym jest sprzęt lub które występuje w historii';
  await withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.room.findUnique({
          where: { id },
          include: {
            _count: {
              select: { equipment: true, sessionRooms: true, expectedItems: true, scans: true, ticketsPrev: true },
            },
          },
        });
        if (!before) throw notFound('pomieszczenie');
        if (before.kind !== 'STANDARD') {
          throw new DomainError('FORBIDDEN', 'Pomieszczeń systemowych nie można usuwać');
        }
        if (before._count.equipment > 0) {
          throw new DomainError('IN_USE', 'Nie można usunąć pomieszczenia, w którym jest sprzęt');
        }
        if (Object.values(before._count).some((n) => n > 0)) throw new DomainError('IN_USE', inUse);
        await tx.room.delete({ where: { id } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'ROOM', entityId: id,
          before: roomState(before),
        });
      }),
    { inUse },
  );
}

/** Pomieszczenie systemowe: Magazyn, Serwis IT albo Poza siedzibą. */
export async function getSystemRoom(tx: Tx, kind: Exclude<RoomKind, 'STANDARD'>): Promise<Room> {
  const room = await tx.room.findFirst({ where: { kind } });
  if (!room) throw new Error(`Brak pomieszczenia systemowego ${kind} (niekompletna migracja?)`);
  return room;
}

// ---------------------------------------------------------------- działy

export async function createDepartment(actor: Actor, input: { name: string }): Promise<Department> {
  requireRole(actor, 'ADMIN');
  const name = cleanName(input.name);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const department = await tx.department.create({ data: { name } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'DEPARTMENT', entityId: department.id,
          after: { name },
        });
        return department;
      }),
    { conflict: 'Dział o tej nazwie już istnieje' },
  );
}

export async function updateDepartment(actor: Actor, id: string, input: { name: string }): Promise<Department> {
  requireRole(actor, 'ADMIN');
  const name = cleanName(input.name);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.department.findUnique({ where: { id } });
        if (!before) throw notFound('dział');
        const department = await tx.department.update({ where: { id }, data: { name } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'DEPARTMENT', entityId: id,
          before: { name: before.name }, after: { name },
        });
        return department;
      }),
    { conflict: 'Dział o tej nazwie już istnieje' },
  );
}

export async function deleteDepartment(actor: Actor, id: string): Promise<void> {
  requireRole(actor, 'ADMIN');
  const inUse = 'Nie można usunąć działu, który ma użytkowników lub występuje w sesjach';
  await withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.department.findUnique({
          where: { id },
          include: { _count: { select: { users: true, sessions: true } } },
        });
        if (!before) throw notFound('dział');
        if (before._count.users > 0) {
          throw new DomainError('IN_USE', 'Nie można usunąć działu, który ma użytkowników');
        }
        if (before._count.sessions > 0) throw new DomainError('IN_USE', inUse);
        await tx.department.delete({ where: { id } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'DEPARTMENT', entityId: id,
          before: { name: before.name },
        });
      }),
    { inUse },
  );
}

// ------------------------------------------------------------- kategorie

type CategoryInput = { name: string; mobility: Mobility };

function cleanCategory(input: CategoryInput): CategoryInput {
  if (input.mobility !== 'MOBILE' && input.mobility !== 'STATIONARY') {
    throw new DomainError('VALIDATION', 'Wybierz: mobilny albo stacjonarny');
  }
  return { name: cleanName(input.name), mobility: input.mobility };
}

export async function createCategory(actor: Actor, input: CategoryInput): Promise<Category> {
  requireRole(actor, 'ADMIN');
  const data = cleanCategory(input);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const category = await tx.category.create({ data });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'CATEGORY', entityId: category.id,
          after: data,
        });
        return category;
      }),
    { conflict: 'Kategoria o tej nazwie już istnieje' },
  );
}

export async function updateCategory(actor: Actor, id: string, input: CategoryInput): Promise<Category> {
  requireRole(actor, 'ADMIN');
  const data = cleanCategory(input);
  return withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.category.findUnique({ where: { id } });
        if (!before) throw notFound('kategoria');
        const category = await tx.category.update({ where: { id }, data });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'CATEGORY', entityId: id,
          before: { name: before.name, mobility: before.mobility }, after: data,
        });
        return category;
      }),
    { conflict: 'Kategoria o tej nazwie już istnieje' },
  );
}

export async function deleteCategory(actor: Actor, id: string): Promise<void> {
  requireRole(actor, 'ADMIN');
  const inUse = 'Nie można usunąć kategorii, która ma sprzęt';
  await withDbErrors(
    () =>
      prisma.$transaction(async (tx) => {
        const before = await tx.category.findUnique({
          where: { id },
          include: { _count: { select: { equipment: true } } },
        });
        if (!before) throw notFound('kategoria');
        if (before._count.equipment > 0) throw new DomainError('IN_USE', inUse);
        await tx.category.delete({ where: { id } });
        await recordEvent(tx, {
          actorId: actor.id, type: 'ADMIN_CHANGE', entityType: 'CATEGORY', entityId: id,
          before: { name: before.name, mobility: before.mobility },
        });
      }),
    { inUse },
  );
}

// ----------------------------------------------------------------- odczyt

export type Dictionaries = {
  buildings: { id: string; name: string; roomCount: number }[];
  rooms: {
    id: string; name: string; kind: RoomKind; buildingId: string | null; building: string | null;
    qrCode: string; equipmentCount: number;
  }[];
  departments: { id: string; name: string; userCount: number }[];
  categories: { id: string; name: string; mobility: Mobility; equipmentCount: number }[];
};

/** Wszystkie słowniki z licznikami użycia, dla stron administracyjnych. */
export async function listDictionaries(actor: Actor): Promise<Dictionaries> {
  requireRole(actor, 'ADMIN');
  const [buildings, rooms, departments, categories] = await Promise.all([
    prisma.building.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { rooms: true } } } }),
    prisma.room.findMany({
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
      include: { building: true, _count: { select: { equipment: true } } },
    }),
    prisma.department.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { users: true } } } }),
    prisma.category.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { equipment: true } } } }),
  ]);
  return {
    buildings: buildings.map((b) => ({ id: b.id, name: b.name, roomCount: b._count.rooms })),
    rooms: rooms.map((r) => ({
      id: r.id, name: r.name, kind: r.kind, buildingId: r.buildingId,
      building: r.building?.name ?? null, qrCode: r.qrCode, equipmentCount: r._count.equipment,
    })),
    departments: departments.map((d) => ({ id: d.id, name: d.name, userCount: d._count.users })),
    categories: categories.map((c) => ({
      id: c.id, name: c.name, mobility: c.mobility, equipmentCount: c._count.equipment,
    })),
  };
}
