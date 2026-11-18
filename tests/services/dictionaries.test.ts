import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import {
  createBuilding,
  createCategory,
  createDepartment,
  createRoom,
  deleteBuilding,
  deleteCategory,
  deleteDepartment,
  deleteRoom,
  getSystemRoom,
  listDictionaries,
  updateBuilding,
  updateCategory,
  updateDepartment,
  updateRoom,
} from '@/server/services/dictionaries';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeEquipment, makeUser } from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
});

const code = (c: string) => ({ code: c });

describe('uprawnienia', () => {
  it('TECHNICIAN nie może tworzyć pomieszczeń ani innych słowników', async () => {
    const building = await createBuilding(admin, { name: 'A' });
    await expect(createRoom(tech, { name: '1.01', buildingId: building.id })).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(createBuilding(tech, { name: 'B' })).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(createDepartment(tech, { name: 'IT' })).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(createCategory(tech, { name: 'Laptopy', mobility: 'MOBILE' })).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(updateBuilding(tech, building.id, { name: 'C' })).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(deleteBuilding(tech, building.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(listDictionaries(tech)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('budynki i pomieszczenia', () => {
  it('nowe pomieszczenie dostaje kod QR i wpis ADMIN_CHANGE', async () => {
    const building = await createBuilding(admin, { name: 'Budynek A' });
    const room = await createRoom(admin, { name: ' 2.14 ', buildingId: building.id });
    expect(room).toMatchObject({ name: '2.14', kind: 'STANDARD', buildingId: building.id });
    expect(room.qrCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}$/);
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { entityType: 'ROOM' } });
    expect(ev).toMatchObject({ type: 'ADMIN_CHANGE', actorId: admin.id, entityId: room.id, before: null });
    expect(ev.after).toMatchObject({ name: '2.14', buildingId: building.id });
  });

  it('ta sama nazwa pomieszczenia: w jednym budynku CONFLICT, w innym dozwolona', async () => {
    const a = await createBuilding(admin, { name: 'A' });
    const b = await createBuilding(admin, { name: 'B' });
    await createRoom(admin, { name: '1.01', buildingId: a.id });
    await expect(createRoom(admin, { name: '1.01', buildingId: a.id })).rejects.toMatchObject(code('CONFLICT'));
    await expect(createRoom(admin, { name: '1.01', buildingId: b.id })).resolves.toMatchObject({ name: '1.01' });
  });

  it('pusta nazwa → VALIDATION; nieistniejący budynek → NOT_FOUND', async () => {
    await expect(createBuilding(admin, { name: '   ' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(createRoom(admin, { name: '1.01', buildingId: 'brak' })).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('duplikat nazwy budynku → CONFLICT', async () => {
    await createBuilding(admin, { name: 'A' });
    await expect(createBuilding(admin, { name: 'A' })).rejects.toMatchObject(code('CONFLICT'));
  });

  it('nie usuwa budynku z pomieszczeniami; pusty usuwa', async () => {
    const a = await createBuilding(admin, { name: 'A' });
    const room = await createRoom(admin, { name: '1.01', buildingId: a.id });
    await expect(deleteBuilding(admin, a.id)).rejects.toMatchObject(code('IN_USE'));
    await deleteRoom(admin, room.id);
    await deleteBuilding(admin, a.id);
    expect(await prisma.building.count()).toBe(0);
  });

  it('nie usuwa pomieszczenia ze sprzętem', async () => {
    const a = await createBuilding(admin, { name: 'A' });
    const room = await createRoom(admin, { name: '1.01', buildingId: a.id });
    await makeEquipment({ roomId: room.id });
    await expect(deleteRoom(admin, room.id)).rejects.toMatchObject(code('IN_USE'));
    expect(await prisma.room.count({ where: { id: room.id } })).toBe(1);
  });

  it('nie usuwa pomieszczenia, które występuje w sesji inwentaryzacyjnej', async () => {
    const a = await createBuilding(admin, { name: 'A' });
    const room = await createRoom(admin, { name: '1.01', buildingId: a.id });
    await prisma.inventorySession.create({
      data: { name: 'S', scope: 'ROOMS', createdById: admin.id, rooms: { create: { roomId: room.id } } },
    });
    await expect(deleteRoom(admin, room.id)).rejects.toMatchObject(code('IN_USE'));
  });

  it('nie usuwa ani nie edytuje pomieszczenia systemowego (Magazyn)', async () => {
    const magazyn = await prisma.$transaction((tx) => getSystemRoom(tx, 'WAREHOUSE'));
    const a = await createBuilding(admin, { name: 'A' });
    await expect(deleteRoom(admin, magazyn.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(updateRoom(admin, magazyn.id, { name: 'Skład', buildingId: a.id })).rejects.toMatchObject(code('FORBIDDEN'));
    expect((await prisma.room.findUniqueOrThrow({ where: { id: magazyn.id } })).name).toBe('Magazyn');
  });

  it('edycja pomieszczenia nie zmienia kodu QR', async () => {
    const a = await createBuilding(admin, { name: 'A' });
    const b = await createBuilding(admin, { name: 'B' });
    const room = await createRoom(admin, { name: '1.01', buildingId: a.id });
    const updated = await updateRoom(admin, room.id, { name: '1.02', buildingId: b.id });
    expect(updated).toMatchObject({ name: '1.02', buildingId: b.id, qrCode: room.qrCode });
  });

  it('getSystemRoom zwraca Magazyn, Serwis IT i Poza siedzibą', async () => {
    const names = await prisma.$transaction(async (tx) => [
      (await getSystemRoom(tx, 'WAREHOUSE')).name,
      (await getSystemRoom(tx, 'SERVICE')).name,
      (await getSystemRoom(tx, 'OFFSITE')).name,
    ]);
    expect(names).toEqual(['Magazyn', 'Serwis IT', 'Poza siedzibą']);
  });
});

describe('działy i kategorie', () => {
  it('nie usuwa działu z użytkownikami ani kategorii ze sprzętem', async () => {
    const dept = await createDepartment(admin, { name: 'Księgowość' });
    await makeUser({ departmentId: dept.id });
    await expect(deleteDepartment(admin, dept.id)).rejects.toMatchObject(code('IN_USE'));

    const cat = await createCategory(admin, { name: 'Laptopy', mobility: 'MOBILE' });
    await makeEquipment({ categoryId: cat.id });
    await expect(deleteCategory(admin, cat.id)).rejects.toMatchObject(code('IN_USE'));
  });

  it('usuwa nieużywany dział i kategorię, zapisując stan sprzed usunięcia', async () => {
    const dept = await createDepartment(admin, { name: 'Księgowość' });
    const cat = await createCategory(admin, { name: 'Laptopy', mobility: 'MOBILE' });
    await deleteDepartment(admin, dept.id);
    await deleteCategory(admin, cat.id);
    expect(await prisma.department.count()).toBe(0);
    expect(await prisma.category.count()).toBe(0);
    const ev = await prisma.auditEvent.findFirstOrThrow({
      where: { entityType: 'CATEGORY', entityId: cat.id },
      orderBy: { id: 'desc' },
    });
    expect(ev.before).toMatchObject({ name: 'Laptopy', mobility: 'MOBILE' });
    expect(ev.after).toBeNull();
  });

  it('edycja zapisuje ADMIN_CHANGE z before i after', async () => {
    const cat = await createCategory(admin, { name: 'Monitory', mobility: 'MOBILE' });
    await updateCategory(admin, cat.id, { name: 'Monitory', mobility: 'STATIONARY' });
    const ev = await prisma.auditEvent.findFirstOrThrow({
      where: { entityType: 'CATEGORY' },
      orderBy: { id: 'desc' },
    });
    expect(ev).toMatchObject({ type: 'ADMIN_CHANGE', actorId: admin.id, entityId: cat.id });
    expect(ev.before).toMatchObject({ mobility: 'MOBILE' });
    expect(ev.after).toMatchObject({ mobility: 'STATIONARY' });
  });

  it('duplikat nazwy działu lub kategorii → CONFLICT, także przy edycji', async () => {
    await createDepartment(admin, { name: 'IT' });
    const other = await createDepartment(admin, { name: 'Kadry' });
    await expect(createDepartment(admin, { name: 'IT' })).rejects.toMatchObject(code('CONFLICT'));
    await expect(updateDepartment(admin, other.id, { name: 'IT' })).rejects.toMatchObject(code('CONFLICT'));
  });

  it('edycja lub usunięcie nieistniejącego wpisu → NOT_FOUND', async () => {
    await expect(updateDepartment(admin, 'brak', { name: 'X' })).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(deleteCategory(admin, 'brak')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});

describe('listDictionaries', () => {
  it('zwraca słowniki z licznikami użycia', async () => {
    const a = await createBuilding(admin, { name: 'A' });
    const room = await createRoom(admin, { name: '1.01', buildingId: a.id });
    await makeEquipment({ roomId: room.id });
    const d = await listDictionaries(admin);
    expect(d.buildings).toEqual([expect.objectContaining({ name: 'A', roomCount: 1 })]);
    expect(d.rooms.find((r) => r.id === room.id)).toMatchObject({ building: 'A', equipmentCount: 1, kind: 'STANDARD' });
    expect(d.rooms.filter((r) => r.kind !== 'STANDARD')).toHaveLength(3);
  });
});
