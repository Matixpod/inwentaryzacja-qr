import type { Equipment, InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { assignEquipment } from '@/server/services/equipment-ops';
import { getMyTasks } from '@/server/services/my-equipment';
import {
  confirmRemotely, getRemoteTask, grantRemoteException, listRemoteCandidates,
} from '@/server/services/remote';
import { getSessionProgress } from '@/server/services/session-progress';
import { closeSession, createSession } from '@/server/services/sessions';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeCategory, makeDepartment, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let admin: Actor;
let tech: Actor;
let marek: User; // Programiści, laptop poza siedzibą
let ewa: User; // Programiści, laptop w biurze
let tomek: User; // zespół spisowy
let laptop: Equipment; // Marka, poza siedzibą, nr seryjny ABC-7KQ2
let noSerial: Equipment; // Marka, poza siedzibą, bez numeru seryjnego
let inOffice: Equipment; // Ewy, w biurze
let session: InventorySession;

const code = (c: string) => ({ code: c });

beforeEach(async () => {
  await resetDb();
  setIdentityProvider(new FakeIdentityProvider());
  const developers = await makeDepartment({ name: 'Programiści' });
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  marek = await makeUser({ firstName: 'Marek', lastName: 'Nowak', departmentId: developers.id });
  ewa = await makeUser({ firstName: 'Ewa', lastName: 'Lis', departmentId: developers.id });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik' });
  const office = (await makeRoom({ name: '3.01' })).id;
  const mobile = (await makeCategory({ mobility: 'MOBILE' })).id;
  laptop = await makeEquipment({ categoryId: mobile, name: 'Laptop Marka', serialNumber: 'ABC-7KQ2' });
  noSerial = await makeEquipment({ categoryId: mobile, name: 'Telefon Marka' });
  inOffice = await makeEquipment({ categoryId: mobile, name: 'Laptop Ewy', serialNumber: 'XYZ-1111' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: marek.id, offsite: true, conditionOut: 'ok' });
  await assignEquipment(tech, { equipmentId: noSerial.id, userId: marek.id, offsite: true, conditionOut: 'ok' });
  await assignEquipment(tech, { equipmentId: inOffice.id, userId: ewa.id, roomId: office, offsite: false, conditionOut: 'ok' });
  session = await createSession(tech, { name: 'Programiści', scope: 'DEPARTMENT', departmentId: developers.id, memberIds: [tomek.id] });
});

const grant = (equipmentId = laptop.id, actor = admin) =>
  grantRemoteException(actor, { sessionId: session.id, equipmentId, reason: 'praca zdalna z innego miasta' });
const confirm = (actor: Actor, serialSuffix: string, rawText = laptop.qrCode) =>
  confirmRemotely(actor, { sessionId: session.id, rawText, serialSuffix });
const item = (equipmentId = laptop.id) =>
  prisma.expectedItem.findUniqueOrThrow({ where: { sessionId_equipmentId: { sessionId: session.id, equipmentId } } });

describe('grantRemoteException', () => {
  it('Admin zezwala: zapis zgody, uzasadnienia i wpis w historii sprzętu', async () => {
    await grant();
    expect(await item()).toMatchObject({ remoteGrantedById: admin.id, remoteReason: 'praca zdalna z innego miasta', remoteFailedAttempts: 0 });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'REMOTE_EXCEPTION_GRANTED' } });
    expect(event).toMatchObject({
      entityType: 'EQUIPMENT', entityId: laptop.id, actorId: admin.id,
      context: { sessionId: session.id, reason: 'praca zdalna z innego miasta' },
    });
    // Posiadacz dostaje zadanie w „Mój sprzęt”.
    expect(await getMyTasks(actorOf(marek))).toMatchObject([
      { kind: 'CONFIRM_RECEIPT' }, { kind: 'CONFIRM_RECEIPT' },
      { kind: 'REMOTE_CONFIRM', sessionId: session.id, equipmentId: laptop.id },
    ]);
  });

  it('Technik nie przyznaje wyjątku zdalnego', async () => {
    await expect(grant(laptop.id, tech)).rejects.toMatchObject(code('FORBIDDEN'));
    expect((await item()).remoteGrantedById).toBeNull();
  });

  it('wyjątek dla sprzętu bez numeru seryjnego → VALIDATION', async () => {
    await expect(grant(noSerial.id)).rejects.toMatchObject(code('VALIDATION'));
  });

  it('tylko sprzęt poza siedzibą, raz, w otwartej sesji działu', async () => {
    await expect(grant(inOffice.id)).rejects.toMatchObject(code('VALIDATION')); // sprzęt w biurze: przynosi się go do skanu
    await grant();
    await expect(grant()).rejects.toMatchObject(code('VALIDATION')); // już przyznany
    await expect(grantRemoteException(admin, { sessionId: session.id, equipmentId: 'nie-ma' })).rejects.toMatchObject(code('NOT_FOUND'));
    await closeSession(tech, session.id);
    await expect(grant(noSerial.id)).rejects.toMatchObject(code('VALIDATION'));
  });

  it('lista kandydatów pokazuje, komu można zezwolić', async () => {
    await grant();
    const list = await listRemoteCandidates(admin, session.id);
    expect(list).toEqual([
      { equipmentId: laptop.id, name: 'Laptop Marka', inventoryNumber: laptop.inventoryNumber, holder: 'Marek Nowak', hasSerial: true, granted: true, confirmed: false },
      { equipmentId: noSerial.id, name: 'Telefon Marka', inventoryNumber: noSerial.inventoryNumber, holder: 'Marek Nowak', hasSerial: false, granted: false, confirmed: false },
    ]);
    await expect(listRemoteCandidates(tech, session.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('confirmRemotely', () => {
  beforeEach(async () => {
    await grant();
  });

  it('potwierdzenie „7kq-2” dla numeru „ABC-7KQ2” → MATCH_REMOTE', async () => {
    const feedback = await confirm(actorOf(marek), '7kq-2');
    expect(feedback).toMatchObject({ result: 'MATCH_REMOTE', equipment: { id: laptop.id, name: 'Laptop Marka' } });
    const scan = await prisma.scan.findUniqueOrThrow({ where: { id: feedback.scanId } });
    expect(scan).toMatchObject({ sessionId: session.id, equipmentId: laptop.id, scannedById: marek.id, result: 'MATCH_REMOTE', roomId: null });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { type: 'REMOTE_CONFIRMED' } }))
      .toMatchObject({ entityType: 'EQUIPMENT', entityId: laptop.id, actorId: marek.id, context: { sessionId: session.id } });

    // Postęp i zadania: pozycja zaliczona, zadanie znika, zamknięcie nadaje wynik „zdalnie”.
    const progress = await getSessionProgress(tech, session.id);
    expect(progress.remote).toEqual([{ equipmentId: laptop.id, name: 'Laptop Marka', holder: 'Marek Nowak', confirmed: true }]);
    expect((await getMyTasks(actorOf(marek))).some((t) => t.kind === 'REMOTE_CONFIRM')).toBe(false);
    await closeSession(tech, session.id);
    expect((await item()).outcome).toBe('MATCH_REMOTE');
  });

  it('adres z naklejki działa jak kod; spacje w końcówce nie przeszkadzają', async () => {
    const feedback = await confirm(actorOf(marek), ' 7K Q2 ', `https://ewidencja.example/s/${laptop.qrCode}`);
    expect(feedback.result).toBe('MATCH_REMOTE');
  });

  it('zła końcówka: licznik prób rośnie, wpis w historii, pozycja niepotwierdzona', async () => {
    await expect(confirm(actorOf(marek), '0000')).rejects.toMatchObject({
      code: 'VALIDATION', message: expect.stringContaining('Pozostało prób: 4'),
    });
    expect(await item()).toMatchObject({ remoteFailedAttempts: 1, remoteGrantedById: admin.id });
    expect(await prisma.auditEvent.count({ where: { type: 'REMOTE_CONFIRM_FAILED', entityId: laptop.id } })).toBe(1);
    expect(await prisma.scan.count()).toBe(0);
    // Za krótka końcówka też jest błędną próbą: nie da się zgadywać po jednym znaku.
    await expect(confirm(actorOf(marek), '2')).rejects.toMatchObject(code('VALIDATION'));
    expect((await item()).remoteFailedAttempts).toBe(2);
    // Poprawna próba nadal działa.
    expect((await confirm(actorOf(marek), '7KQ2')).result).toBe('MATCH_REMOTE');
  });

  it('5 błędnych prób cofa wyjątek; 6. próba → FORBIDDEN', async () => {
    for (let i = 0; i < 4; i += 1) await expect(confirm(actorOf(marek), '0000')).rejects.toMatchObject(code('VALIDATION'));
    await expect(confirm(actorOf(marek), '0000')).rejects.toMatchObject({
      code: 'VALIDATION', message: expect.stringContaining('przynieś sprzęt'),
    });
    expect(await item()).toMatchObject({ remoteFailedAttempts: 5, remoteGrantedById: null });
    await expect(confirm(actorOf(marek), '7KQ2')).rejects.toMatchObject(code('FORBIDDEN'));
    expect(await prisma.scan.count()).toBe(0);
    expect((await getMyTasks(actorOf(marek))).some((t) => t.kind === 'REMOTE_CONFIRM')).toBe(false);
  });

  it('osoba inna niż posiadacz → FORBIDDEN', async () => {
    await expect(confirm(actorOf(ewa), '7KQ2')).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(confirm(tech, '7KQ2')).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(confirm(actorOf(tomek), '7KQ2')).rejects.toMatchObject(code('FORBIDDEN'));
    expect((await item()).remoteFailedAttempts).toBe(0);
  });

  it('zgoda dotyczy posiadacza z listy sesji: zmiana posiadacza jej nie przenosi', async () => {
    // Lista sesji pamięta Marka; gdyby sprzęt trafił do Ewy, zgoda Marka nie działa dla niej.
    await prisma.equipment.update({ where: { id: laptop.id }, data: { holderId: ewa.id } });
    await expect(confirm(actorOf(ewa), '7KQ2')).rejects.toMatchObject(code('FORBIDDEN'));
    expect(await prisma.scan.count()).toBe(0);
  });

  it('bez zgody, zły kod, drugi raz, po zamknięciu sesji', async () => {
    // Sprzęt Ewy nie ma zgody.
    await expect(confirmRemotely(actorOf(ewa), { sessionId: session.id, rawText: inOffice.qrCode, serialSuffix: '1111' }))
      .rejects.toMatchObject(code('FORBIDDEN'));
    // Zeskanowany inny kod niż sprzętu ze zgodą.
    await expect(confirm(actorOf(marek), '7KQ2', 'WIFI:S:dom;;')).rejects.toMatchObject(code('VALIDATION'));
    await confirm(actorOf(marek), '7KQ2');
    await expect(confirm(actorOf(marek), '7KQ2')).rejects.toMatchObject(code('VALIDATION'));
    await closeSession(tech, session.id);
    await expect(confirm(actorOf(marek), '7KQ2')).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('getRemoteTask', () => {
  it('posiadacz ze zgodą widzi zadanie; pozostali NOT_FOUND', async () => {
    await expect(getRemoteTask(actorOf(marek), session.id, laptop.id)).rejects.toMatchObject(code('NOT_FOUND'));
    await grant();
    expect(await getRemoteTask(actorOf(marek), session.id, laptop.id)).toEqual({
      sessionId: session.id, sessionName: 'Programiści', equipmentId: laptop.id,
      equipmentName: 'Laptop Marka', inventoryNumber: laptop.inventoryNumber, attemptsLeft: 5, confirmed: false,
    });
    await expect(getRemoteTask(actorOf(ewa), session.id, laptop.id)).rejects.toMatchObject(code('NOT_FOUND'));
    await confirm(actorOf(marek), '7KQ2');
    expect((await getRemoteTask(actorOf(marek), session.id, laptop.id)).confirmed).toBe(true);
  });
});
