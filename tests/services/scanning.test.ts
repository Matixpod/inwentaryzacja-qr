import type { Equipment, InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { assignEquipment, installEquipment } from '@/server/services/equipment-ops';
import {
  getScanContext, resolveSessionRoom, scanInSession, undoScan,
} from '@/server/services/scanning';
import { createSession } from '@/server/services/sessions';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';

let tech: Actor;
let anna: User; // posiadaczka laptopa, członek zespołu
let tomek: User; // członek zespołu
let marek: User; // spoza zespołu
let developers: string;
let room214: { id: string; qrCode: string };
let room215: { id: string; qrCode: string };
let room300: { id: string; qrCode: string }; // poza sesją
let laptop: Equipment; // MOBILE, Anna, 2.14 (nieobowiązkowy)
let monitor: Equipment; // 2.14
let printer: Equipment; // 2.15
let outsider: Equipment; // 3.00: nie na liście
let session: InventorySession;

beforeEach(async () => {
  await resetDb();
  developers = (await makeDepartment({ name: 'Programiści' })).id;
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Nowak' });
  marek = await makeUser({ firstName: 'Marek', lastName: 'Wójcik', departmentId: developers });
  const building = await makeBuilding({ name: 'A' });
  room214 = await makeRoom({ name: '2.14', buildingId: building.id });
  room215 = await makeRoom({ name: '2.15', buildingId: building.id });
  room300 = await makeRoom({ name: '3.00', buildingId: building.id });
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;
  laptop = await makeEquipment({ categoryId: mobile, name: 'Laptop Anny' });
  monitor = await makeEquipment({ name: 'Monitor' });
  printer = await makeEquipment({ name: 'Drukarka' });
  outsider = await makeEquipment({ name: 'Projektor z 3.00' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: room214.id, offsite: false, conditionOut: 'ok' });
  await installEquipment(tech, { equipmentId: monitor.id, roomId: room214.id });
  await installEquipment(tech, { equipmentId: printer.id, roomId: room215.id });
  await installEquipment(tech, { equipmentId: outsider.id, roomId: room300.id });
  session = await createSession(tech, {
    name: 'Piętro 2', scope: 'ROOMS', roomIds: [room214.id, room215.id], memberIds: [anna.id, tomek.id],
  });
});

const code = (c: string) => ({ code: c });
const asTomek = () => actorOf(tomek);
const asAnna = () => actorOf(anna);
const scan = (actor: Actor, e: Equipment, roomId: string | null = room214.id) =>
  scanInSession(actor, session.id, { rawText: e.qrCode, roomId, manual: false });
const scans = () => prisma.scan.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: 'asc' } });

describe('scanInSession', () => {
  it('zgodny: sprzęt z listy w swoim pokoju; zapisuje skan i zdarzenie', async () => {
    const feedback = await scan(asTomek(), monitor);
    expect(feedback).toMatchObject({
      result: 'MATCH',
      message: 'Zgodny',
      equipment: { id: monitor.id, name: 'Monitor', inventoryNumber: monitor.inventoryNumber },
    });
    expect(await scans()).toMatchObject([
      { id: feedback.scanId, equipmentId: monitor.id, roomId: room214.id, scannedById: tomek.id, result: 'MATCH', manual: false, undone: false },
    ]);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'SESSION_SCAN' } });
    expect(event).toMatchObject({
      entityType: 'SESSION', entityId: session.id, actorId: tomek.id,
      after: { scanId: feedback.scanId, result: 'MATCH', equipmentId: monitor.id },
    });
  });

  it('adres z naklejki działa tak samo jak sam kod', async () => {
    const feedback = await scanInSession(asTomek(), session.id, {
      rawText: `https://ewidencja.example/s/${monitor.qrCode}`, roomId: room214.id, manual: false,
    });
    expect(feedback.result).toBe('MATCH');
  });

  it('w innym pomieszczeniu: komunikat mówi, gdzie zapisany i gdzie znaleziony', async () => {
    const feedback = await scan(asTomek(), printer, room214.id);
    expect(feedback).toMatchObject({ result: 'OTHER_ROOM', message: 'Zapisany w 2.15, znaleziony w 2.14' });
  });

  it('nadwyżka: sprzęt spoza listy oczekiwanej', async () => {
    const feedback = await scan(asTomek(), outsider);
    expect(feedback).toMatchObject({ result: 'SURPLUS', equipment: { name: 'Projektor z 3.00' } });
    expect(feedback.message).toContain('Nadwyżka');
  });

  it('posiadacz nie potwierdza własnego sprzętu; inna osoba z zespołu tak', async () => {
    const own = await scan(asAnna(), laptop);
    expect(own).toMatchObject({ result: 'NOT_ALLOWED', message: 'Nie możesz potwierdzić własnego sprzętu' });
    expect((await scan(asTomek(), laptop)).result).toBe('MATCH');
  });

  it('już zeskanowany: podaje, kto, kiedy i gdzie', async () => {
    await scan(asTomek(), monitor);
    const again = await scan(asAnna(), monitor);
    expect(again.result).toBe('ALREADY_SCANNED');
    expect(again.message).toMatch(/^Zeskanowany już przez Tomasz N\. o \d{2}:\d{2} w 2\.14$/);
    expect(again.previous).toMatchObject({ by: 'Tomasz N.', roomName: '2.14' });
  });

  it('podejrzany: ten sam kod zeskanowany wcześniej w innym pokoju', async () => {
    await scan(asTomek(), monitor, room214.id);
    const elsewhere = await scan(asAnna(), monitor, room215.id);
    expect(elsewhere.result).toBe('SUSPICIOUS');
    expect(elsewhere.message).toContain('2.14');
  });

  it('nie-członek → FORBIDDEN; sesja zamknięta → FORBIDDEN', async () => {
    await expect(scan(actorOf(marek), monitor)).rejects.toMatchObject(code('FORBIDDEN'));
    // Rola nie zastępuje członkostwa w zespole.
    await expect(scan(tech, monitor)).rejects.toMatchObject(code('FORBIDDEN'));
    await prisma.inventorySession.update({ where: { id: session.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await expect(scan(asTomek(), monitor)).rejects.toMatchObject(code('FORBIDDEN'));
    expect(await scans()).toEqual([]);
  });

  it('kod Wi-Fi zapisuje UNKNOWN_CODE i nie rzuca', async () => {
    const wifi = 'WIFI:S:Biuro;T:WPA;P:haslo;;';
    const feedback = await scanInSession(asTomek(), session.id, { rawText: wifi, roomId: room214.id, manual: false });
    expect(feedback).toMatchObject({ result: 'UNKNOWN_CODE', message: 'Nieznany kod' });
    expect(feedback.equipment).toBeUndefined();
    expect(await scans()).toMatchObject([{ result: 'UNKNOWN_CODE', equipmentId: null, rawCode: wifi }]);
  });

  it('poprawny, ale nieistniejący kod → UNKNOWN_CODE; bardzo długi tekst jest przycinany', async () => {
    expect((await scanInSession(asTomek(), session.id, { rawText: 'ZZZZZZZ', roomId: room214.id, manual: false })).result)
      .toBe('UNKNOWN_CODE');
    await scanInSession(asTomek(), session.id, { rawText: 'x'.repeat(5000), roomId: room214.id, manual: false });
    const saved = await scans();
    expect(saved[1].rawCode.length).toBeLessThanOrEqual(300);
  });

  it('ręczny numer inwentarzowy zapisuje manual = true', async () => {
    const feedback = await scanInSession(asTomek(), session.id, {
      rawText: `  ${monitor.inventoryNumber.toLowerCase()} `, roomId: room214.id, manual: true,
    });
    expect(feedback.result).toBe('MATCH');
    expect(await scans()).toMatchObject([{ equipmentId: monitor.id, manual: true }]);
  });

  it('numer inwentarzowy z kamery (nie ręcznie) nie jest dopasowywany', async () => {
    const feedback = await scanInSession(asTomek(), session.id, {
      rawText: monitor.inventoryNumber, roomId: room214.id, manual: false,
    });
    expect(feedback.result).toBe('UNKNOWN_CODE');
  });

  it('dwa równoległe skany tej samej rzeczy: jeden MATCH, drugi ALREADY_SCANNED', async () => {
    const [a, b] = await Promise.all([scan(asAnna(), monitor), scan(asTomek(), monitor)]);
    expect([a.result, b.result].sort()).toEqual(['ALREADY_SCANNED', 'MATCH']);
  });

  it('ROOMS: pokój spoza sesji → VALIDATION; brak pokoju → VALIDATION', async () => {
    await expect(scan(asTomek(), monitor, room300.id)).rejects.toMatchObject(code('VALIDATION'));
    await expect(scan(asTomek(), monitor, null)).rejects.toMatchObject(code('VALIDATION'));
    expect(await scans()).toEqual([]);
  });

  it('numery różniące się tylko wielkością liter: dokładny wygrywa, niejednoznaczny nie zgaduje', async () => {
    const upper = await makeEquipment({ name: 'Wielkie', inventoryNumber: 'AMB/0001', roomId: room214.id, status: 'IN_USE' });
    await makeEquipment({ name: 'Małe', inventoryNumber: 'amb/0001', roomId: room214.id, status: 'IN_USE' });
    const manualScan = (rawText: string) =>
      scanInSession(asTomek(), session.id, { rawText, roomId: room214.id, manual: true });
    expect((await manualScan('AMB/0001')).equipment?.id).toBe(upper.id);
    // „Amb/0001” pasuje do dwóch egzemplarzy: system nie wybiera za człowieka.
    const ambiguous = await manualScan('Amb/0001');
    expect(ambiguous.result).toBe('UNKNOWN_CODE');
    expect(ambiguous.equipment).toBeUndefined();
  });

  it('DEPARTMENT: „Poza siedzibą” i nieistniejący pokój nie mogą być miejscem skanu', async () => {
    const dept = await createSession(tech, {
      name: 'Dział', scope: 'DEPARTMENT', departmentId: developers, memberIds: [tomek.id],
    }).catch(() => null);
    // Dział bez sprzętu nie da sesji: zakładamy ją dopiero ze sprzętem Marka.
    expect(dept).toBeNull();
    const marekLaptop = await makeEquipment({ name: 'Laptop Marka', categoryId: laptop.categoryId });
    await assignEquipment(tech, { equipmentId: marekLaptop.id, userId: marek.id, offsite: true, conditionOut: 'ok' });
    const s = await createSession(tech, { name: 'Dział', scope: 'DEPARTMENT', departmentId: developers, memberIds: [tomek.id] });
    const at = (roomId: string) => scanInSession(asTomek(), s.id, { rawText: marekLaptop.qrCode, roomId, manual: false });
    await expect(at('room_offsite')).rejects.toMatchObject(code('VALIDATION'));
    await expect(at('nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
    expect(await prisma.scan.count({ where: { sessionId: s.id } })).toBe(0);
    expect((await at(room300.id)).result).toBe('MATCH');
  });

  it('DEPARTMENT: skan bez pokoju jest zgodny', async () => {
    const marekLaptop = await makeEquipment({ name: 'Laptop Marka', categoryId: laptop.categoryId });
    await assignEquipment(tech, { equipmentId: marekLaptop.id, userId: marek.id, offsite: true, conditionOut: 'ok' });
    const dept = await createSession(tech, {
      name: 'Programiści', scope: 'DEPARTMENT', departmentId: developers, memberIds: [tomek.id],
    });
    const feedback = await scanInSession(asTomek(), dept.id, { rawText: marekLaptop.qrCode, roomId: null, manual: false });
    expect(feedback.result).toBe('MATCH');
  });
});

describe('undoScan', () => {
  it('cofnięty skan nie liczy się — kolejny skan jest MATCH', async () => {
    const first = await scan(asTomek(), monitor);
    await undoScan(asTomek(), first.scanId);
    expect((await scans())[0].undone).toBe(true);
    expect(await prisma.auditEvent.count({ where: { type: 'SCAN_UNDONE', entityId: session.id } })).toBe(1);
    expect((await scan(asAnna(), monitor)).result).toBe('MATCH');
  });

  it('cofa autor albo Technik/Admin; inny członek zespołu nie', async () => {
    const first = await scan(asTomek(), monitor);
    await expect(undoScan(asAnna(), first.scanId)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(undoScan(tech, first.scanId)).resolves.toBeUndefined();
  });

  it('drugi raz → VALIDATION; po zamknięciu sesji → VALIDATION; nieistniejący → NOT_FOUND', async () => {
    const first = await scan(asTomek(), monitor);
    const second = await scan(asTomek(), printer, room215.id);
    await undoScan(asTomek(), first.scanId);
    await expect(undoScan(asTomek(), first.scanId)).rejects.toMatchObject(code('VALIDATION'));
    await prisma.inventorySession.update({ where: { id: session.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await expect(undoScan(asTomek(), second.scanId)).rejects.toMatchObject(code('VALIDATION'));
    await expect(undoScan(asTomek(), 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
  });
});

describe('resolveSessionRoom (bieżący pokój)', () => {
  it('kod pomieszczenia z sesji ustawia bieżący pokój', async () => {
    expect(await resolveSessionRoom(asTomek(), session.id, room215.qrCode)).toEqual({ id: room215.id, name: 'A / 2.15' });
    expect(await resolveSessionRoom(asTomek(), session.id, `https://x.example/s/${room214.qrCode}`))
      .toMatchObject({ id: room214.id });
  });

  it('kod sprzętu albo śmieci → null (to nie jest pomieszczenie)', async () => {
    expect(await resolveSessionRoom(asTomek(), session.id, monitor.qrCode)).toBeNull();
    expect(await resolveSessionRoom(asTomek(), session.id, 'WIFI:S:x;;')).toBeNull();
  });

  it('ROOMS: pokój spoza sesji → VALIDATION; nie-członek → FORBIDDEN', async () => {
    await expect(resolveSessionRoom(asTomek(), session.id, room300.qrCode)).rejects.toMatchObject(code('VALIDATION'));
    await expect(resolveSessionRoom(asTomek(), session.id, 'PZASEDZ')).rejects.toMatchObject(code('VALIDATION'));
    await expect(resolveSessionRoom(actorOf(marek), session.id, room214.qrCode)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getScanContext', () => {
  it('członek dostaje nazwę sesji, zakres i pokoje; osoba spoza zespołu → FORBIDDEN', async () => {
    const context = await getScanContext(asTomek(), session.id);
    expect(context).toMatchObject({ id: session.id, name: 'Piętro 2', scope: 'ROOMS', staff: false });
    expect(context.rooms.map((r) => r.name)).toEqual(['A / 2.14', 'A / 2.15']);
    await expect(getScanContext(actorOf(marek), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});
