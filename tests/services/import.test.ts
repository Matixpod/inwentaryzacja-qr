import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { commitImport, previewImport } from '@/server/services/import';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeBuilding, makeCategory, makeEquipment, makeRoom, makeUser } from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let room214: string;

const HEADER = 'numer_inwentarzowy;numer_seryjny;nazwa;kategoria;data_zakupu;wartosc;budynek;pomieszczenie';
const file = (...lines: string[]) => Buffer.from(`${HEADER}\r\n${lines.join('\r\n')}\r\n`, 'utf8');
const good = file(
  'IT/1;SN1;Laptop Dell;Laptopy;05.11.2026;4 800,50;Biurowiec A;2.14',
  'IT/2;;Monitor;Monitory;;900;;',
  'IT/3;SN3;Żółta drukarka;Monitory;2026-11-05;;;Magazyn',
);
const code = (c: string) => ({ code: c });

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  await makeCategory({ name: 'Laptopy', mobility: 'MOBILE' });
  await makeCategory({ name: 'Monitory' });
  room214 = (await makeRoom({ name: '2.14', buildingId: (await makeBuilding({ name: 'Biurowiec A' })).id })).id;
});

describe('previewImport', () => {
  it('pokazuje poprawne wiersze i błędy, niczego nie zapisuje', async () => {
    const preview = await previewImport(admin, file('IT/1;;Laptop;Laptopy;;;;', 'IT/2;;Tablet;Tablety;;;;'), 'a.csv');
    expect(preview.valid.map((v) => v.line)).toEqual([2]);
    expect(preview.errors).toEqual([{ line: 3, messages: ['Nie ma kategorii „Tablety”'] }]);
    expect(await prisma.equipment.count()).toBe(0);
    expect(await prisma.import.count()).toBe(0);
  });

  it('tylko Admin', async () => {
    await expect(previewImport(tech, good, 'a.csv')).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(commitImport(tech, good, 'a.csv')).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('commitImport', () => {
  it('commit: 3 sztuki IN_STOCK, import nr 1, 3 zdarzenia IMPORT', async () => {
    const result = await commitImport(admin, good, 'sprzet.csv');
    expect(result).toEqual({ importNumber: 1, count: 3 });

    const items = await prisma.equipment.findMany({ orderBy: { inventoryNumber: 'asc' }, include: { import: true } });
    expect(items.map((e) => [e.inventoryNumber, e.status, e.roomId])).toEqual([
      ['IT/1', 'IN_STOCK', room214], ['IT/2', 'IN_STOCK', 'room_warehouse'], ['IT/3', 'IN_STOCK', 'room_warehouse'],
    ]);
    expect(items[0]).toMatchObject({ serialNumber: 'SN1', name: 'Laptop Dell', holderId: null });
    expect(items[0].value?.toString()).toBe('4800.5');
    expect(items[0].purchaseDate).toEqual(new Date('2026-11-05T00:00:00.000Z'));
    expect(items[2].name).toBe('Żółta drukarka');
    expect(items.every((e) => e.import?.number === 1)).toBe(true);
    // Każda sztuka ma własny, poprawny kod QR.
    expect(new Set(items.map((e) => e.qrCode)).size).toBe(3);
    expect(items.every((e) => /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{7}$/.test(e.qrCode))).toBe(true);

    const record = await prisma.import.findFirstOrThrow();
    expect(record).toMatchObject({ number: 1, rowCount: 3, createdById: admin.id });
    const events = await prisma.auditEvent.findMany({ where: { type: 'IMPORT' }, orderBy: { id: 'asc' } });
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({
      entityType: 'EQUIPMENT', entityId: items[0].id, actorId: admin.id,
      after: { inventoryNumber: 'IT/1', status: 'IN_STOCK', roomId: room214 },
      context: { importId: record.id },
    });
  });

  it('commit przy jednym błędzie nie zapisuje niczego', async () => {
    await makeEquipment({ inventoryNumber: 'IT/2' });
    await expect(commitImport(admin, good, 'a.csv')).rejects.toMatchObject(code('VALIDATION'));
    expect(await prisma.equipment.count()).toBe(1);
    expect(await prisma.import.count()).toBe(0);
    expect(await prisma.auditEvent.count({ where: { type: 'IMPORT' } })).toBe(0);
  });

  it('kolejny import dostaje kolejny numer', async () => {
    await commitImport(admin, good, 'a.csv');
    const second = await commitImport(admin, file('IT/9;;Laptop;Laptopy;;;;'), 'b.csv');
    expect(second).toEqual({ importNumber: 2, count: 1 });
  });

  it('duży plik: 500 sztuk w jednej transakcji, wszystkie kody różne', async () => {
    const lines = Array.from({ length: 500 }, (_, i) => `HURT/${String(i).padStart(4, '0')};;Monitor ${i};Monitory;;;;`);
    const result = await commitImport(admin, file(...lines), 'hurt.csv');
    expect(result.count).toBe(500);
    const codes = await prisma.equipment.findMany({ select: { qrCode: true } });
    expect(new Set(codes.map((c) => c.qrCode)).size).toBe(500);
    expect(await prisma.auditEvent.count({ where: { type: 'IMPORT' } })).toBe(500);
  });
});
