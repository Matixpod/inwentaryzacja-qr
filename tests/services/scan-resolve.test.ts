import type { Equipment, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { allowedActions } from '@/server/domain/equipment-actions';
import { getRoomContents, resolveCode } from '@/server/services/scan-resolve';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeEquipment, makeRoom, makeUser } from '@/tests/helpers/factories';

let admin: Actor;
let tech: Actor;
let anna: User;
let auditor: Actor;
let laptop: Equipment; // wydany Annie
let monitor: Equipment; // w magazynie
let roomCode: string;
let roomId: string;

beforeEach(async () => {
  await resetDb();
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser();
  auditor = actorOf(await makeUser({ role: 'AUDITOR' }));
  const room = await makeRoom({ name: '2.14' });
  roomId = room.id;
  roomCode = room.qrCode;
  laptop = await makeEquipment({
    name: 'Dell Latitude', inventoryNumber: 'IT/2026/0153', serialNumber: 'SN-TAJNY',
    status: 'ASSIGNED', holderId: anna.id, roomId,
  });
  monitor = await makeEquipment({ name: 'Monitor LG', inventoryNumber: 'IT/2026/0200' });
});

describe('resolveCode: numer inwentarzowy różniący się wielkością liter', () => {
  it('dokładny numer wygrywa, niejednoznaczny daje unknown', async () => {
    await resetDb();
    const tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
    const upper = await makeEquipment({ inventoryNumber: 'AMB/0001' });
    const lower = await makeEquipment({ inventoryNumber: 'amb/0001' });
    expect(await resolveCode(tech, 'AMB/0001')).toEqual({ kind: 'equipment', id: upper.id });
    expect(await resolveCode(tech, 'amb/0001')).toEqual({ kind: 'equipment', id: lower.id });
    expect(await resolveCode(tech, 'Amb/0001')).toEqual({ kind: 'unknown' });
  });
});

describe('resolveCode', () => {
  it('Technik: kod sprzętu, pełny adres z kodu QR i kod pomieszczenia', async () => {
    expect(await resolveCode(tech, laptop.qrCode)).toEqual({ kind: 'equipment', id: laptop.id });
    expect(await resolveCode(tech, `https://app.example.pl/s/${laptop.qrCode.toLowerCase()}`)).toEqual({
      kind: 'equipment', id: laptop.id,
    });
    expect(await resolveCode(tech, roomCode)).toEqual({ kind: 'room', id: roomId });
  });

  it('kod zlikwidowanego sprzętu otwiera kartę (Admin)', async () => {
    const old = await makeEquipment({ status: 'DISPOSED' });
    expect(await resolveCode(admin, old.qrCode)).toEqual({ kind: 'equipment', id: old.id });
  });

  it('numer inwentarzowy wpisany ręcznie znajduje sprzęt (bez względu na wielkość liter i spacje)', async () => {
    expect(await resolveCode(tech, '  it/2026/0153 ')).toEqual({ kind: 'equipment', id: laptop.id });
  });

  it('USER: własny sprzęt → equipment', async () => {
    expect(await resolveCode(actorOf(anna), laptop.qrCode)).toEqual({ kind: 'equipment', id: laptop.id });
    expect(await resolveCode(actorOf(anna), 'IT/2026/0153')).toEqual({ kind: 'equipment', id: laptop.id });
  });

  it('USER i cudzy sprzęt → foreign z nazwą i numerem, bez innych pól', async () => {
    const result = await resolveCode(actorOf(anna), monitor.qrCode);
    expect(result).toEqual({ kind: 'foreign', name: 'Monitor LG', inventoryNumber: 'IT/2026/0200' });
    expect(Object.keys(result).sort()).toEqual(['inventoryNumber', 'kind', 'name']);
  });

  it('USER: kod pomieszczenia → unknown', async () => {
    expect(await resolveCode(actorOf(anna), roomCode)).toEqual({ kind: 'unknown' });
  });

  it('AUDITOR poza sesją zawsze dostaje unknown', async () => {
    expect(await resolveCode(auditor, laptop.qrCode)).toEqual({ kind: 'unknown' });
    expect(await resolveCode(auditor, roomCode)).toEqual({ kind: 'unknown' });
    expect(await resolveCode(auditor, 'IT/2026/0153')).toEqual({ kind: 'unknown' });
  });

  it.each([
    'WIFI:S:Biuro;T:WPA;P:haslo;;',
    'https://inna-strona.pl/produkt/123',
    'AAAAAAA',
    '',
    '   ',
    "'; DROP TABLE \"Equipment\"; --",
    'x'.repeat(5000),
  ])('nieznany tekst %j → unknown, bez wyjątku', async (raw) => {
    expect(await resolveCode(tech, raw)).toEqual({ kind: 'unknown' });
  });

  it('nieaktywny aktor → FORBIDDEN', async () => {
    await expect(resolveCode({ ...tech, isActive: false }, laptop.qrCode)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('allowedActions', () => {
  const base = { holderId: null, hasOpenTicket: false, locked: false };
  const sorted = (a: string[]) => [...a].sort();

  it('ASSIGNED dla Technika → TRANSFER, RETURN, MOVE, REPORT_*, PRINT_LABEL', () => {
    expect(sorted(allowedActions(tech, { ...base, status: 'ASSIGNED', holderId: anna.id }))).toEqual(
      sorted(['TRANSFER', 'RETURN', 'MOVE', 'REPORT_FAILURE', 'REPORT_LOSS', 'PRINT_LABEL']),
    );
  });

  it('IN_STOCK: Technik przypisuje, instaluje, przenosi i wycofuje', () => {
    expect(sorted(allowedActions(tech, { ...base, status: 'IN_STOCK' }))).toEqual(
      sorted(['ASSIGN', 'INSTALL', 'MOVE', 'RETIRE', 'REPORT_FAILURE', 'REPORT_LOSS', 'PRINT_LABEL']),
    );
  });

  it('TO_DISPOSE: likwidacja i cofnięcie tylko u Admina', () => {
    expect(sorted(allowedActions(tech, { ...base, status: 'TO_DISPOSE' }))).toEqual(sorted(['MOVE', 'PRINT_LABEL']));
    expect(sorted(allowedActions(admin, { ...base, status: 'TO_DISPOSE' }))).toEqual(
      sorted(['MOVE', 'UNRETIRE', 'DISPOSE', 'PRINT_LABEL']),
    );
  });

  it('otwarte zgłoszenie ukrywa kolejne zgłoszenia i likwidację', () => {
    const lost = allowedActions(admin, { ...base, status: 'LOST', hasOpenTicket: true });
    expect(lost).not.toContain('DISPOSE');
    const assigned = allowedActions(tech, { ...base, status: 'ASSIGNED', holderId: anna.id, hasOpenTicket: true });
    expect(assigned).not.toContain('REPORT_FAILURE');
    expect(assigned).not.toContain('REPORT_LOSS');
    expect(assigned).toContain('RETURN');
  });

  it('zablokowany sesją → tylko REPORT_FAILURE, REPORT_LOSS', () => {
    expect(sorted(allowedActions(tech, { ...base, status: 'ASSIGNED', holderId: anna.id, locked: true }))).toEqual(
      ['REPORT_FAILURE', 'REPORT_LOSS'],
    );
  });

  it('DISPOSED: żadnych akcji', () => {
    expect(allowedActions(admin, { ...base, status: 'DISPOSED' })).toEqual([]);
  });

  it('USER: posiadacz zgłasza awarię i zaginięcie; cudzy sprzęt i audytor — nic', () => {
    const own = { ...base, status: 'ASSIGNED' as const, holderId: anna.id };
    expect(sorted(allowedActions(actorOf(anna), own))).toEqual(['REPORT_FAILURE', 'REPORT_LOSS']);
    expect(allowedActions(actorOf(anna), { ...own, hasOpenTicket: true })).toEqual([]);
    expect(allowedActions(actorOf(anna), { ...base, status: 'IN_STOCK' })).toEqual([]);
    expect(allowedActions(auditor, own)).toEqual([]);
  });
});

describe('getRoomContents', () => {
  it('zwraca pomieszczenie z budynkiem i sprzęt bez zlikwidowanego', async () => {
    await makeEquipment({ roomId, status: 'DISPOSED' });
    const contents = await getRoomContents(tech, roomId);
    expect(contents.room).toMatchObject({ id: roomId, name: '2.14', building: expect.any(String), kind: 'STANDARD' });
    expect(contents.room.qrCode).toBe(roomCode);
    expect(contents.items.map((i) => i.id)).toEqual([laptop.id]);
  });

  it('USER i AUDITOR → FORBIDDEN; brak → NOT_FOUND', async () => {
    await expect(getRoomContents(actorOf(anna), roomId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(getRoomContents(auditor, roomId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(getRoomContents(tech, 'brak')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('integracja z bazą', () => {
  it('kod QR pomieszczenia i sprzętu nie mogą się pokrywać, więc wynik jest jednoznaczny', async () => {
    const all = [
      ...(await prisma.equipment.findMany({ select: { qrCode: true } })),
      ...(await prisma.room.findMany({ select: { qrCode: true } })),
    ].map((x) => x.qrCode);
    expect(new Set(all).size).toBe(all.length);
  });
});
