import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { searchGlobal } from '@/server/services/search';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let latitudeId: string;
let annaId: string;
let roomId: string;

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN', firstName: 'Adam', lastName: 'Adminowski' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN', firstName: 'Tomasz', lastName: 'Technik' }));
  const accounting = await makeDepartment({ name: 'Księgowość' });
  annaId = (await makeUser({ firstName: 'Anna', lastName: 'Kowalska', email: 'anna.kowalska@firma.test', departmentId: accounting.id })).id;
  await makeUser({ firstName: 'Jan', lastName: 'Kowalczyk', isActive: false });
  const building = await makeBuilding({ name: 'Biurowiec Główny' });
  roomId = (await makeRoom({ name: 'Sala konferencyjna 1.02', buildingId: building.id })).id;
  await makeRoom({ name: '2.14', buildingId: building.id });
  latitudeId = (await makeEquipment({ name: 'Dell Latitude 7440', inventoryNumber: 'IT/2026/0153', serialNumber: 'ABC-7KQ2' })).id;
  await makeEquipment({ name: 'Dell Latitude 5450', inventoryNumber: 'IT/2026/0154' });
  await makeEquipment({ name: 'Monitor Dell U2723', inventoryNumber: 'IT/2026/0200' });
  await makeEquipment({ name: 'Drukarka HP 100%', inventoryNumber: 'IT/2026/0300', status: 'DISPOSED' });
});

const names = async (q: string) => (await searchGlobal(tech, q)).equipment.map((h) => h.label);

describe('searchGlobal: sprzęt', () => {
  it('„dell 7” znajduje „Dell Latitude 7440”', async () => {
    const found = await names('dell 7');
    expect(found).toContain('Dell Latitude 7440');
    // Każde słowo musi pasować: „Dell Latitude 5450” nie ma siódemki w nazwie ani numerach… ale ma ją monitor U2723.
    expect(found).not.toContain('Dell Latitude 5450');
  });

  it('literówka „latitdue” znajduje Latitude (pg_trgm)', async () => {
    expect(await names('latitdue')).toEqual(expect.arrayContaining(['Dell Latitude 7440', 'Dell Latitude 5450']));
    expect(await names('latitdue')).not.toContain('Monitor Dell U2723');
  });

  it('szuka po numerze inwentarzowym i seryjnym, bez względu na wielkość liter', async () => {
    const byNumber = await searchGlobal(tech, 'it/2026/0153');
    expect(byNumber.equipment).toEqual([
      { id: latitudeId, label: 'Dell Latitude 7440', sublabel: 'IT/2026/0153 · W magazynie', href: `/sprzet/${latitudeId}` },
    ]);
    expect(await names('abc-7kq2')).toEqual(['Dell Latitude 7440']);
    expect(await names('0153')).toEqual(['Dell Latitude 7440']);
  });

  it('polskie znaki: wielkość liter nie ma znaczenia', async () => {
    await makeEquipment({ name: 'Żółta Ładowarka Łódź' });
    expect(await names('żółta')).toEqual(['Żółta Ładowarka Łódź']);
    expect(await names('ŁADOWARKA łódź')).toEqual(['Żółta Ładowarka Łódź']);
  });

  it('znaki specjalne wzorca są traktowane dosłownie', async () => {
    expect(await names('100%')).toEqual(['Drukarka HP 100%']);
    // Sam znak % nie dopasowuje wszystkiego.
    expect(await names('%%')).toEqual([]);
    expect(await names('__')).toEqual([]);
    expect(await names("'; DROP TABLE \"Equipment\"; --")).toEqual([]);
  });

  it('najwyżej 10 wyników w grupie; krótsze zapytanie niż 2 znaki → nic', async () => {
    for (let i = 0; i < 12; i += 1) await makeEquipment({ name: `Kabel HDMI ${i}` });
    expect(await names('kabel')).toHaveLength(10);
    expect(await searchGlobal(tech, ' d ')).toEqual({ equipment: [], users: [], rooms: [] });
    expect(await searchGlobal(tech, '')).toEqual({ equipment: [], users: [], rooms: [] });
  });
});

describe('searchGlobal: osoby i pomieszczenia', () => {
  it('osoby po nazwisku, imieniu i adresie; nieaktywne oznaczone', async () => {
    const result = await searchGlobal(admin, 'kowal');
    expect(result.users.map((u) => u.label).sort()).toEqual(['Jan Kowalczyk', 'Anna Kowalska'].sort());
    expect(result.users.find((u) => u.id === annaId)).toEqual({
      id: annaId, label: 'Anna Kowalska', sublabel: 'Użytkownik · Księgowość', href: `/sprzet?osoba=${annaId}`,
    });
    expect(result.users.find((u) => u.label === 'Jan Kowalczyk')?.sublabel).toContain('nieaktywne');
    expect((await searchGlobal(admin, 'anna.kowalska@')).users.map((u) => u.id)).toEqual([annaId]);
    expect((await searchGlobal(admin, 'kowalsak')).users.map((u) => u.label)).toContain('Anna Kowalska');
  });

  it('pomieszczenia po nazwie i budynku', async () => {
    const result = await searchGlobal(tech, 'konferencyjna');
    expect(result.rooms).toEqual([
      { id: roomId, label: 'Sala konferencyjna 1.02', sublabel: 'Biurowiec Główny', href: `/pomieszczenia/${roomId}` },
    ]);
    expect((await searchGlobal(tech, 'główny 2.14')).rooms.map((r) => r.label)).toEqual(['2.14']);
    expect((await searchGlobal(tech, 'magazyn')).rooms.map((r) => r.label)).toEqual(['Magazyn']);
  });
});

describe('searchGlobal: uprawnienia', () => {
  it('USER i AUDITOR → FORBIDDEN', async () => {
    const user = actorOf(await makeUser());
    const auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
    await expect(searchGlobal(user, 'dell')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(searchGlobal(auditor, 'dell')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
