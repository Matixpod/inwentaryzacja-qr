import type { Equipment, InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { assignEquipment, installEquipment } from '@/server/services/equipment-ops';
import {
  equipmentByDepartment, equipmentByPerson, equipmentHistoryRows, getStocktakeItems, sessionRows,
} from '@/server/services/reports';
import { scanInSession } from '@/server/services/scanning';
import { closeSession, createSession } from '@/server/services/sessions';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let admin: Actor;
let tech: Actor;
let anna: User;
let marek: User;
let tomek: User;
let room214: string;
let laptop: Equipment;
let monitor: Equipment;
let chair: Equipment;
let session: InventorySession;

beforeEach(async () => {
  await resetDb();
  setIdentityProvider(new FakeIdentityProvider());
  const accounting = await makeDepartment({ name: 'Księgowość' });
  const developers = await makeDepartment({ name: 'Programiści' });
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN', firstName: 'Tomasz', lastName: 'Technik' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska', departmentId: accounting.id });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak', departmentId: developers.id });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik' });
  const building = await makeBuilding({ name: 'A' });
  room214 = (await makeRoom({ name: '2.14', buildingId: building.id })).id;
  const stationary = (await makeCategory({ name: 'Komputery', mobility: 'STATIONARY' })).id;
  laptop = await makeEquipment({ categoryId: stationary, name: 'Komputer Anny', inventoryNumber: 'IT/0001', value: '5000.00' });
  monitor = await makeEquipment({ categoryId: stationary, name: 'Monitor', inventoryNumber: 'IT/0002', value: '900.50' });
  chair = await makeEquipment({ categoryId: stationary, name: 'Fotel', inventoryNumber: 'IT/0003' });
  const second = await makeEquipment({ categoryId: stationary, name: 'Komputer Marka', inventoryNumber: 'IT/0004', value: '4000.00' });
  await makeEquipment({ categoryId: stationary, name: 'Zlikwidowany', inventoryNumber: 'IT/0009', status: 'DISPOSED' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'ok' });
  await assignEquipment(tech, { equipmentId: second.id, userId: marek.id, roomId: room214, offsite: false, conditionOut: 'ok' });
  await installEquipment(tech, { equipmentId: monitor.id, roomId: room214 });
  await installEquipment(tech, { equipmentId: chair.id, roomId: room214 });
  session = await createSession(tech, { name: 'Pokój 2.14', scope: 'ROOMS', roomIds: [room214], memberIds: [tomek.id] });
});

const code = (c: string) => ({ code: c });

describe('zestawienia sprzętu', () => {
  it('raport per dział liczy sprzęt po posiadaczu', async () => {
    const rows = await equipmentByDepartment(admin);
    expect(rows.map((r) => [r.department, r.inventoryNumber])).toEqual([
      ['Księgowość', 'IT/0001'],
      ['Programiści', 'IT/0004'],
      ['Bez działu', 'IT/0002'],
      ['Bez działu', 'IT/0003'],
    ]);
    expect(rows[0]).toMatchObject({
      department: 'Księgowość', holder: 'Anna Kowalska', name: 'Komputer Anny', category: 'Komputery',
      status: 'Wydany', room: 'A / 2.14',
    });
    expect(String(rows[0].value)).toBe('5000');
    // Zlikwidowany sprzęt nie trafia do zestawienia.
    expect(rows.some((r) => r.inventoryNumber === 'IT/0009')).toBe(false);
  });

  it('raport per osoba: tylko sprzęt z posiadaczem, z filtrem osoby', async () => {
    const all = await equipmentByPerson(tech);
    expect(all.map((r) => [r.holder, r.inventoryNumber])).toEqual([
      ['Kowalska Anna', 'IT/0001'], ['Nowak Marek', 'IT/0004'],
    ]);
    expect(all[0]).toMatchObject({ department: 'Księgowość', protocolNumber: expect.stringMatching(/^P\/\d{4}\/\d{3}$/) });
    expect((await equipmentByPerson(tech, marek.id)).map((r) => r.inventoryNumber)).toEqual(['IT/0004']);
  });

  it('historia urządzenia: wpisy rejestru od najstarszego, z opisem zmiany', async () => {
    const rows = await equipmentHistoryRows(tech, laptop.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event: 'Przypisanie', actor: 'Tomasz Technik' });
    expect(rows[0].at).toBeInstanceOf(Date);
    expect(String(rows[0].change)).toContain('W magazynie → Wydany');
    await expect(equipmentHistoryRows(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });

  it('USER → FORBIDDEN dla zestawień', async () => {
    const user = actorOf(anna);
    await expect(equipmentByDepartment(user)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(equipmentByPerson(user)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(equipmentByPerson(user, anna.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(equipmentHistoryRows(user, laptop.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('pozycje arkusza spisu', () => {
  it('po zamknięciu: każda pozycja listy z wynikiem i znacznikiem ręcznego wpisu', async () => {
    await scanInSession(actorOf(tomek), session.id, { rawText: 'IT/0002', roomId: room214, manual: true });
    await scanInSession(actorOf(tomek), session.id, { rawText: laptop.qrCode, roomId: room214, manual: false });
    await expect(getStocktakeItems(tech, session.id)).rejects.toMatchObject(code('VALIDATION')); // sesja otwarta
    await closeSession(tech, session.id);

    const items = await getStocktakeItems(tech, session.id);
    expect(items).toEqual([
      { inventoryNumber: 'IT/0001', name: 'Komputer Anny', room: 'A / 2.14', outcome: 'MATCH', manual: false },
      { inventoryNumber: 'IT/0002', name: 'Monitor', room: 'A / 2.14', outcome: 'MATCH', manual: true },
      { inventoryNumber: 'IT/0003', name: 'Fotel', room: 'A / 2.14', outcome: 'MISSING', manual: false },
      { inventoryNumber: 'IT/0004', name: 'Komputer Marka', room: 'A / 2.14', outcome: 'MISSING', manual: false },
    ]);

    const rows = await sessionRows(tech, session.id);
    expect(rows[1]).toMatchObject({ inventoryNumber: 'IT/0002', outcome: 'Zgodny (fizycznie)', manual: true });
  });

  it('dostęp: obsługa i zespół sesji; pozostali FORBIDDEN', async () => {
    await closeSession(tech, session.id);
    await expect(getStocktakeItems(actorOf(tomek), session.id)).resolves.toHaveLength(4);
    await expect(getStocktakeItems(actorOf(anna), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(sessionRows(actorOf(anna), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getStocktakeItems(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});
