import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import {
  createEquipment,
  getEquipmentCard,
  listEquipment,
  updateEquipment,
} from '@/server/services/equipment';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeCategory, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let categoryId: string;

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  categoryId = (await makeCategory({ name: 'Laptopy', mobility: 'MOBILE' })).id;
});

const dell = () => ({ inventoryNumber: 'IT/2026/0153', name: 'Dell Latitude 7440', categoryId });
const code = (c: string) => ({ code: c });

describe('createEquipment', () => {
  it('nowy sprzęt: IN_STOCK, Magazyn, kod QR, wpis CREATE', async () => {
    const e = await createEquipment(admin, dell());
    expect(e).toMatchObject({ status: 'IN_STOCK', roomId: 'room_warehouse', holderId: null, serialNumber: null });
    expect(e.qrCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}$/);
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { entityType: 'EQUIPMENT' } });
    expect(ev).toMatchObject({ type: 'CREATE', actorId: admin.id, entityId: e.id, before: null });
    expect(ev.after).toMatchObject({ inventoryNumber: 'IT/2026/0153', status: 'IN_STOCK', roomId: 'room_warehouse' });
  });

  it('zapisuje wskazane pomieszczenie, datę zakupu i wartość', async () => {
    const room = await makeRoom();
    const e = await createEquipment(admin, {
      ...dell(), serialNumber: ' ABC-7KQ2 ', roomId: room.id,
      purchaseDate: new Date('2026-03-01'), value: '4 800,50',
    });
    expect(e).toMatchObject({ roomId: room.id, serialNumber: 'ABC-7KQ2' });
    expect(e.value?.toString()).toBe('4800.5');
    expect(e.purchaseDate?.toISOString().slice(0, 10)).toBe('2026-03-01');
  });

  it('przycina numer inwentarzowy i nazwę', async () => {
    const e = await createEquipment(admin, { ...dell(), inventoryNumber: '  IT/2026/0153 ', name: ' Dell  ' });
    expect(e).toMatchObject({ inventoryNumber: 'IT/2026/0153', name: 'Dell' });
  });

  it('duplikat numeru inwentarzowego → CONFLICT', async () => {
    await createEquipment(admin, dell());
    await expect(createEquipment(admin, { ...dell(), name: 'Inny' })).rejects.toMatchObject(code('CONFLICT'));
  });

  it('duplikat numeru seryjnego → CONFLICT', async () => {
    await createEquipment(admin, { ...dell(), serialNumber: 'SN1' });
    await expect(
      createEquipment(admin, { ...dell(), inventoryNumber: 'IT/2026/0154', serialNumber: 'SN1' }),
    ).rejects.toMatchObject(code('CONFLICT'));
  });

  it('pusty numer seryjny zapisuje się jako null (dwa takie rekordy są dozwolone)', async () => {
    const a = await createEquipment(admin, { ...dell(), serialNumber: '   ' });
    const b = await createEquipment(admin, { ...dell(), inventoryNumber: 'IT/2026/0154', serialNumber: '' });
    expect([a.serialNumber, b.serialNumber]).toEqual([null, null]);
  });

  it('TECHNICIAN edytuje, ale nie tworzy', async () => {
    await expect(createEquipment(tech, dell())).rejects.toMatchObject(code('FORBIDDEN'));
    const e = await createEquipment(admin, dell());
    await expect(updateEquipment(tech, e.id, { name: 'Dell Latitude 7450' })).resolves.toMatchObject({
      name: 'Dell Latitude 7450',
    });
  });

  it('walidacja: puste pola, zła wartość, nieistniejąca kategoria lub pomieszczenie', async () => {
    await expect(createEquipment(admin, { ...dell(), inventoryNumber: ' ' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(createEquipment(admin, { ...dell(), name: '' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(createEquipment(admin, { ...dell(), value: 'dużo' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(createEquipment(admin, { ...dell(), value: '-5' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(createEquipment(admin, { ...dell(), categoryId: 'brak' })).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(createEquipment(admin, { ...dell(), roomId: 'brak' })).rejects.toMatchObject(code('NOT_FOUND'));
    expect(await prisma.equipment.count()).toBe(0);
  });

  it('nowego sprzętu nie można utworzyć w lokalizacji „Poza siedzibą”', async () => {
    await expect(createEquipment(admin, { ...dell(), roomId: 'room_offsite' })).rejects.toMatchObject(code('VALIDATION'));
  });
});

describe('updateEquipment', () => {
  it('edycja zapisuje tylko zmienione pola w before/after', async () => {
    const e = await createEquipment(admin, { ...dell(), value: '4800' });
    await updateEquipment(admin, e.id, { name: 'Dell Latitude 7450', value: '4900', inventoryNumber: 'IT/2026/0153' });
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'EDIT' } });
    expect(ev.before).toEqual({ name: 'Dell Latitude 7440', value: '4800' });
    expect(ev.after).toEqual({ name: 'Dell Latitude 7450', value: '4900' });
  });

  it('edycja bez zmian nie tworzy wpisu', async () => {
    const e = await createEquipment(admin, dell());
    await updateEquipment(admin, e.id, { name: 'Dell Latitude 7440' });
    expect(await prisma.auditEvent.count({ where: { type: 'EDIT' } })).toBe(0);
  });

  it('nie zmienia statusu, pomieszczenia ani posiadacza, nawet gdy przyjdą w danych', async () => {
    const e = await createEquipment(admin, dell());
    const room = await makeRoom();
    const sneaky = { name: 'X', status: 'DISPOSED', roomId: room.id, holderId: admin.id } as never;
    const updated = await updateEquipment(admin, e.id, sneaky);
    expect(updated).toMatchObject({ name: 'X', status: 'IN_STOCK', roomId: 'room_warehouse', holderId: null });
  });

  it('zlikwidowanego sprzętu nie można edytować', async () => {
    const e = await makeEquipment({ status: 'DISPOSED' });
    await expect(updateEquipment(admin, e.id, { name: 'X' })).rejects.toMatchObject(code('INVALID_TRANSITION'));
  });

  it('duplikat numeru przy edycji → CONFLICT; USER → FORBIDDEN; brak → NOT_FOUND', async () => {
    const a = await createEquipment(admin, dell());
    await createEquipment(admin, { ...dell(), inventoryNumber: 'IT/2026/0154' });
    await expect(updateEquipment(admin, a.id, { inventoryNumber: 'IT/2026/0154' })).rejects.toMatchObject(code('CONFLICT'));
    const user = actorOf(await makeUser());
    await expect(updateEquipment(user, a.id, { name: 'X' })).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(updateEquipment(admin, 'brak', { name: 'X' })).rejects.toMatchObject(code('NOT_FOUND'));
  });
});

describe('listEquipment', () => {
  it('szukanie nie rozróżnia wielkości polskich liter (niezależnie od ustawień bazy)', async () => {
    const item = await makeEquipment({ name: 'Żółta Ładowarka', serialNumber: 'ŁÓDŹ-7' });
    await makeEquipment({ name: 'Inny sprzęt' });
    for (const q of ['żółta', 'ŻÓŁTA', 'ładowarka', 'łódź-7']) {
      expect((await listEquipment(tech, { q })).items.map((i) => i.id)).toEqual([item.id]);
    }
  });

  it('lista domyślnie pomija DISPOSED; filtr działu działa po posiadaczu', async () => {
    const ksiegowosc = await makeDepartment({ name: 'Księgowość' });
    const anna = await makeUser({ departmentId: ksiegowosc.id });
    const laptop = await makeEquipment({ name: 'Laptop Anny', holderId: anna.id, status: 'ASSIGNED' });
    const wolny = await makeEquipment({ name: 'Wolny monitor' });
    const zlikwidowany = await makeEquipment({ name: 'Stary PC', status: 'DISPOSED' });

    const all = await listEquipment(tech, {});
    expect(all.total).toBe(2);
    expect(all.items.map((i) => i.id).sort()).toEqual([laptop.id, wolny.id].sort());

    const dept = await listEquipment(tech, { departmentId: ksiegowosc.id });
    expect(dept.items).toEqual([
      expect.objectContaining({ id: laptop.id, holder: `${anna.firstName} ${anna.lastName}`, department: 'Księgowość' }),
    ]);

    const withDisposed = await listEquipment(tech, { includeDisposed: true });
    expect(withDisposed.items.map((i) => i.id)).toContain(zlikwidowany.id);
    const onlyDisposed = await listEquipment(tech, { status: ['DISPOSED'] });
    expect(onlyDisposed.items.map((i) => i.id)).toEqual([zlikwidowany.id]);
  });

  it('filtruje po tekście (nazwa, numer inwentarzowy, numer seryjny), kategorii, pomieszczeniu i posiadaczu', async () => {
    const room = await makeRoom({ name: '2.14' });
    const anna = await makeUser();
    const a = await makeEquipment({ name: 'Dell Latitude', inventoryNumber: 'IT/1', serialNumber: 'ABC-7KQ2', categoryId, roomId: room.id });
    const b = await makeEquipment({ name: 'Monitor LG', inventoryNumber: 'IT/2', holderId: anna.id, status: 'ASSIGNED' });

    const ids = async (f: Parameters<typeof listEquipment>[1]) => (await listEquipment(admin, f)).items.map((i) => i.id);
    expect(await ids({ q: 'latitu' })).toEqual([a.id]);
    expect(await ids({ q: 'it/2' })).toEqual([b.id]);
    expect(await ids({ q: '7kq2' })).toEqual([a.id]);
    expect(await ids({ q: '  ' })).toHaveLength(2);
    expect(await ids({ categoryId })).toEqual([a.id]);
    expect(await ids({ roomId: room.id })).toEqual([a.id]);
    expect(await ids({ holderId: anna.id })).toEqual([b.id]);
    expect(await ids({ status: ['ASSIGNED'] })).toEqual([b.id]);
  });

  it('stronicuje po 50 i sortuje po numerze inwentarzowym', async () => {
    for (let i = 1; i <= 52; i += 1) {
      await makeEquipment({ inventoryNumber: `IT/${String(i).padStart(3, '0')}`, categoryId });
    }
    const first = await listEquipment(admin, {});
    const second = await listEquipment(admin, { page: 2 });
    expect(first.total).toBe(52);
    expect(first.items).toHaveLength(50);
    expect(first.items[0].inventoryNumber).toBe('IT/001');
    expect(second.items.map((i) => i.inventoryNumber)).toEqual(['IT/051', 'IT/052']);
  });

  it('USER i AUDITOR nie mają dostępu do listy', async () => {
    await expect(listEquipment(actorOf(await makeUser()), {})).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(listEquipment(actorOf(await makeUser({ role: 'AUDITOR' })), {})).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getEquipmentCard', () => {
  it('zwraca dane, pomieszczenie z budynkiem, posiadacza, przypisania, zgłoszenie i oś czasu', async () => {
    const room = await makeRoom({ name: '2.14' });
    const anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
    const e = await createEquipment(admin, { ...dell(), value: '4800.50' });
    await prisma.equipment.update({ where: { id: e.id }, data: { status: 'ASSIGNED', holderId: anna.id, roomId: room.id } });
    await prisma.assignment.create({
      data: { equipmentId: e.id, userId: anna.id, conditionOut: 'sprawny', offsite: false, protocolNumber: 'P/2026/001', issuedById: tech.id },
    });
    await prisma.ticket.create({
      data: { number: 'Z/2026/001', equipmentId: e.id, type: 'FAILURE', description: 'Nie włącza się', reporterId: anna.id },
    });

    const card = await getEquipmentCard(tech, e.id);
    expect(card).toMatchObject({
      id: e.id, inventoryNumber: 'IT/2026/0153', status: 'ASSIGNED', value: '4800.5',
      category: { name: 'Laptopy', mobility: 'MOBILE' },
      room: { id: room.id, name: '2.14', kind: 'STANDARD' },
      holder: { id: anna.id, name: 'Anna Kowalska' },
      openTicket: { number: 'Z/2026/001', type: 'FAILURE', stage: 'NEW' },
    });
    expect(card.room.building).toEqual(expect.any(String));
    expect(card.assignments).toEqual([
      expect.objectContaining({ protocolNumber: 'P/2026/001', user: 'Anna Kowalska', endedAt: null, confirmation: 'PENDING' }),
    ]);
    expect(card.timeline.map((t) => t.type)).toEqual(['CREATE']);
    expect(card.timeline[0]).toMatchObject({ label: 'Utworzenie', actor: expect.any(String) });
  });

  it('oś czasu: najnowsze zdarzenia na górze', async () => {
    const e = await createEquipment(admin, dell());
    await updateEquipment(admin, e.id, { name: 'Nowa nazwa' });
    const card = await getEquipmentCard(admin, e.id);
    expect(card.timeline.map((t) => t.type)).toEqual(['EDIT', 'CREATE']);
  });

  it('USER → FORBIDDEN; brak sprzętu → NOT_FOUND', async () => {
    const e = await createEquipment(admin, dell());
    await expect(getEquipmentCard(actorOf(await makeUser()), e.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getEquipmentCard(admin, 'brak')).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('wartość to Decimal w bazie (bez błędów zaokrągleń)', async () => {
    const e = await createEquipment(admin, { ...dell(), value: '0.10' });
    const row = await prisma.equipment.findUniqueOrThrow({ where: { id: e.id } });
    expect(row.value).toBeInstanceOf(Prisma.Decimal);
    expect(row.value?.plus('0.20').toString()).toBe('0.3');
  });
});

describe('getEquipmentFormOptions', () => {
  it('Technik dostaje opcje filtrów; lista osób bez audytorów i kont nieaktywnych', async () => {
    const { getEquipmentFormOptions } = await import('@/server/services/equipment');
    const room = await makeRoom({ name: '2.14' });
    const dept = await makeDepartment({ name: 'Księgowość' });
    const anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska', departmentId: dept.id });
    await makeUser({ role: 'AUDITOR' });
    await makeUser({ isActive: false });

    const o = await getEquipmentFormOptions(tech);
    expect(o.categories).toEqual([expect.objectContaining({ id: categoryId, label: 'Laptopy' })]);
    expect(o.rooms.find((r) => r.id === room.id)?.label).toMatch(/2\.14/);
    expect(o.rooms.map((r) => r.id)).toContain('room_warehouse');
    expect(o.departments).toEqual([{ id: dept.id, label: 'Księgowość' }]);
    expect(o.people.map((p) => p.id).sort()).toEqual([admin.id, tech.id, anna.id].sort());
    expect(o.people.find((p) => p.id === anna.id)?.label).toBe('Kowalska Anna');
  });

  it('USER → FORBIDDEN', async () => {
    const { getEquipmentFormOptions } = await import('@/server/services/equipment');
    await expect(getEquipmentFormOptions(actorOf(await makeUser()))).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getEquipmentCard: akcje kontekstowe', () => {
  it('podaje akcje dozwolone dla roli i statusu oraz adres kodu QR', async () => {
    const e = await createEquipment(admin, dell());
    const forTech = await getEquipmentCard(tech, e.id);
    expect(forTech.actions).toEqual(expect.arrayContaining(['ASSIGN', 'INSTALL', 'MOVE', 'RETIRE']));
    expect(forTech.actions).not.toContain('DISPOSE');
    expect(forTech.lockedBy).toBeNull();
    expect(forTech.qrUrl).toBe(`https://app.example.pl/s/${e.qrCode}`);
  });

  it('sprzęt w otwartej sesji: nazwa sesji i tylko zgłoszenia', async () => {
    const e = await createEquipment(admin, dell());
    await prisma.inventorySession.create({
      data: {
        name: 'Magazyn, listopad', scope: 'ROOMS', createdById: tech.id,
        expected: { create: { equipmentId: e.id, expectedRoomId: e.roomId, optional: false } },
      },
    });
    const card = await getEquipmentCard(tech, e.id);
    expect(card.lockedBy).toBe('Magazyn, listopad');
    expect([...card.actions].sort()).toEqual(['REPORT_FAILURE', 'REPORT_LOSS']);
  });
});
