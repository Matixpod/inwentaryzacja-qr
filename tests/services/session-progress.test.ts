import type { Equipment, InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { assignEquipment, installEquipment } from '@/server/services/equipment-ops';
import { scanInSession, undoScan } from '@/server/services/scanning';
import { getRoomChecklist, getSessionOverview, getSessionProgress } from '@/server/services/session-progress';
import { createSession } from '@/server/services/sessions';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let tech: Actor;
let anna: User;
let tomek: User;
let marek: User; // spoza zespołu
let room214: string;
let room215: string;
let room300: string;
let laptop: Equipment; // Anny, 2.14, nieobowiązkowy
let monitor: Equipment; // 2.14
let chair: Equipment; // 2.14
let printer: Equipment; // 2.15
let outsider: Equipment; // 3.00, poza listą
let session: InventorySession;

beforeEach(async () => {
  await resetDb();
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Nowak' });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Wójcik' });
  const building = await makeBuilding({ name: 'A' });
  room214 = (await makeRoom({ name: '2.14', buildingId: building.id })).id;
  room215 = (await makeRoom({ name: '2.15', buildingId: building.id })).id;
  room300 = (await makeRoom({ name: '3.00', buildingId: building.id })).id;
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;
  laptop = await makeEquipment({ categoryId: mobile, name: 'Laptop Anny' });
  monitor = await makeEquipment({ name: 'Monitor' });
  chair = await makeEquipment({ name: 'Fotel' });
  printer = await makeEquipment({ name: 'Drukarka' });
  outsider = await makeEquipment({ name: 'Projektor z 3.00' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'ok' });
  for (const [e, roomId] of [[monitor, room214], [chair, room214], [printer, room215], [outsider, room300]] as const) {
    await installEquipment(tech, { equipmentId: e.id, roomId });
  }
  session = await createSession(tech, {
    name: 'Piętro 2', scope: 'ROOMS', roomIds: [room214, room215], memberIds: [anna.id, tomek.id],
  });
});

const code = (c: string) => ({ code: c });
const scan = (user: User, rawText: string, roomId = room214) =>
  scanInSession(actorOf(user), session.id, { rawText, roomId, manual: false });

describe('getSessionProgress', () => {
  it('na starcie: nic nie zaliczone, pokoje i zespół z zerami', async () => {
    const p = await getSessionProgress(tech, session.id);
    expect(p).toMatchObject({ total: 4, mandatory: 3, counted: 0, optionalCounted: 0, recent: [], problems: [], remote: [] });
    expect(p.rooms).toEqual([
      { roomId: room214, name: 'A / 2.14', expected: 2, counted: 0 },
      { roomId: room215, name: 'A / 2.15', expected: 1, counted: 0 },
    ]);
    expect(p.members).toEqual([
      { userId: anna.id, name: 'Anna Kowalska', scans: 0 },
      { userId: tomek.id, name: 'Tomasz Nowak', scans: 0 },
    ]);
  });

  it('liczy postęp tylko z zaliczonych, niecofniętych skanów', async () => {
    await scan(tomek, monitor.qrCode); // MATCH
    await scan(anna, monitor.qrCode); // ALREADY_SCANNED: nie liczy się
    await scan(tomek, 'WIFI:S:x;;'); // UNKNOWN_CODE: nie liczy się
    const undone = await scan(tomek, chair.qrCode); // MATCH, potem cofnięty
    await undoScan(actorOf(tomek), undone.scanId);

    const p = await getSessionProgress(tech, session.id);
    expect(p.counted).toBe(1);
    expect(p.rooms.find((r) => r.roomId === room214)).toMatchObject({ expected: 2, counted: 1 });
    expect(p.members.find((m) => m.userId === tomek.id)?.scans).toBe(1);
    expect(p.members.find((m) => m.userId === anna.id)?.scans).toBe(0);
  });

  it('nieobowiązkowe pozycje nie wchodzą do „mandatory”', async () => {
    await scan(tomek, laptop.qrCode); // nieobowiązkowy laptop Anny
    const p = await getSessionProgress(tech, session.id);
    expect(p).toMatchObject({ total: 4, mandatory: 3, counted: 0, optionalCounted: 1 });
    // Pokój liczy tylko pozycje obowiązkowe.
    expect(p.rooms.find((r) => r.roomId === room214)).toMatchObject({ expected: 2, counted: 0 });
  });

  it('sprzęt znaleziony w innym pokoju jest zaliczony w pokoju, w którym był oczekiwany', async () => {
    await scan(tomek, printer.qrCode, room214); // OTHER_ROOM
    const p = await getSessionProgress(tech, session.id);
    expect(p.counted).toBe(1);
    expect(p.rooms.find((r) => r.roomId === room215)).toMatchObject({ expected: 1, counted: 1 });
  });

  it('lista problemów zawiera OTHER_ROOM, SURPLUS, UNKNOWN_CODE, SUSPICIOUS', async () => {
    await scan(tomek, printer.qrCode, room214); // OTHER_ROOM
    await scan(tomek, outsider.qrCode); // SURPLUS
    await scan(tomek, 'WIFI:S:Biuro;;'); // UNKNOWN_CODE
    await scan(tomek, monitor.qrCode, room214); // MATCH
    await scan(anna, monitor.qrCode, room215); // SUSPICIOUS
    const undone = await scan(tomek, 'ZZZZZZZ'); // UNKNOWN_CODE, cofnięty: znika z problemów
    await undoScan(actorOf(tomek), undone.scanId);

    const p = await getSessionProgress(tech, session.id);
    expect(p.problems.map((x) => x.kind).sort()).toEqual(['OTHER_ROOM', 'SURPLUS', 'SUSPICIOUS', 'UNKNOWN_CODE']);
    expect(p.problems.find((x) => x.kind === 'OTHER_ROOM')?.label).toContain('Drukarka');
    expect(p.problems.find((x) => x.kind === 'OTHER_ROOM')?.label).toContain('zapisany w 2.15, znaleziony w 2.14');
    expect(p.problems.find((x) => x.kind === 'UNKNOWN_CODE')?.label).toContain('WIFI:S:Biuro;;');
    expect(p.problems.find((x) => x.kind === 'SURPLUS')?.label).toContain('Projektor z 3.00');
  });

  it('ostatnie skany: najnowsze na górze, najwyżej 20, bez cofniętych', async () => {
    await scan(tomek, monitor.qrCode);
    for (let i = 0; i < 21; i += 1) await scan(tomek, `WIFI:${i}`);
    const p = await getSessionProgress(tech, session.id);
    expect(p.recent).toHaveLength(20);
    expect(p.recent[0]).toMatchObject({ by: 'Tomasz Nowak', result: 'UNKNOWN_CODE', equipmentName: null, roomName: '2.14' });
    expect(p.recent.some((r) => r.equipmentName === 'Monitor')).toBe(false); // wypadł poza 20
  });

  it('potwierdzenia zdalne: przyznane wyjątki ze stanem', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    await prisma.expectedItem.updateMany({
      where: { sessionId: session.id, equipmentId: laptop.id }, data: { remoteGrantedById: admin.id },
    });
    const p = await getSessionProgress(tech, session.id);
    expect(p.remote).toEqual([{ equipmentId: laptop.id, name: 'Laptop Anny', holder: 'Anna Kowalska', confirmed: false }]);
  });

  it('osoba spoza zespołu → FORBIDDEN; członek i obsługa mają dostęp; brak sesji → NOT_FOUND', async () => {
    await expect(getSessionProgress(actorOf(marek), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getRoomChecklist(actorOf(marek), session.id, room214)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getSessionOverview(actorOf(marek), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(getSessionProgress(actorOf(tomek), session.id)).resolves.toMatchObject({ total: 4 });
    await expect(getSessionProgress(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});

describe('getRoomChecklist', () => {
  it('checklista pokoju pokazuje ptaszki także ze skanów innych członków', async () => {
    await scan(tomek, monitor.qrCode);
    const list = await getRoomChecklist(actorOf(anna), session.id, room214);
    expect(list).toEqual([
      { equipmentId: chair.id, name: 'Fotel', inventoryNumber: chair.inventoryNumber, optional: false, counted: false },
      { equipmentId: laptop.id, name: 'Laptop Anny', inventoryNumber: laptop.inventoryNumber, optional: true, counted: false },
      { equipmentId: monitor.id, name: 'Monitor', inventoryNumber: monitor.inventoryNumber, optional: false, counted: true },
    ]);
  });

  it('pokój spoza sesji daje pustą listę; bez pokoju: cała lista sesji', async () => {
    expect(await getRoomChecklist(tech, session.id, room300)).toEqual([]);
    expect((await getRoomChecklist(tech, session.id, null)).map((i) => i.name))
      .toEqual(['Drukarka', 'Fotel', 'Laptop Anny', 'Monitor']);
  });
});

describe('getSessionOverview', () => {
  it('nagłówek sesji: zakres, zespół, stan', async () => {
    const overview = await getSessionOverview(tech, session.id);
    expect(overview).toMatchObject({
      id: session.id, name: 'Piętro 2', scope: 'ROOMS', status: 'OPEN',
      scopeLabel: 'A / 2.14, A / 2.15', createdBy: expect.any(String), staff: true, member: false,
    });
    expect(overview.members.map((m) => m.name)).toEqual(['Anna Kowalska', 'Tomasz Nowak']);
    expect(await getSessionOverview(actorOf(tomek), session.id)).toMatchObject({ staff: false, member: true });
  });
});
