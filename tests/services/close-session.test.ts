import type { Equipment, InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { assignEquipment, installEquipment, moveEquipment } from '@/server/services/equipment-ops';
import { scanInSession, undoScan } from '@/server/services/scanning';
import { closeSession, createSession } from '@/server/services/sessions';
import { resetDb } from '@/tests/helpers/db';
import {
  actorOf, makeBuilding, makeCategory, makeEquipment, makeRoom, makeUser,
} from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let identity: FakeIdentityProvider;
let tech: Actor;
let anna: User;
let tomek: User;
let room214: string;
let room215: string;
let laptop: Equipment; // Anny, 2.14, nieobowiązkowy
let monitor: Equipment; // 2.14
let chair: Equipment; // 2.14
let printer: Equipment; // 2.15
let session: InventorySession;

beforeEach(async () => {
  await resetDb();
  identity = new FakeIdentityProvider();
  setIdentityProvider(identity);
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska' });
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Nowak' });
  const building = await makeBuilding({ name: 'A' });
  room214 = (await makeRoom({ name: '2.14', buildingId: building.id })).id;
  room215 = (await makeRoom({ name: '2.15', buildingId: building.id })).id;
  laptop = await makeEquipment({ categoryId: (await makeCategory({ mobility: 'MOBILE' })).id, name: 'Laptop Anny' });
  monitor = await makeEquipment({ name: 'Monitor' });
  chair = await makeEquipment({ name: 'Fotel' });
  printer = await makeEquipment({ name: 'Drukarka' });
  await assignEquipment(tech, { equipmentId: laptop.id, userId: anna.id, roomId: room214, offsite: false, conditionOut: 'ok' });
  for (const [e, roomId] of [[monitor, room214], [chair, room214], [printer, room215]] as const) {
    await installEquipment(tech, { equipmentId: e.id, roomId });
  }
  session = await createSession(tech, {
    name: 'Piętro 2', scope: 'ROOMS', roomIds: [room214, room215], memberIds: [tomek.id],
  });
});

const code = (c: string) => ({ code: c });
const scan = (e: Equipment, roomId = room214) =>
  scanInSession(actorOf(tomek), session.id, { rawText: e.qrCode, roomId, manual: false });
const outcomes = async () =>
  Object.fromEntries(
    (await prisma.expectedItem.findMany({ where: { sessionId: session.id }, include: { equipment: true } }))
      .map((i) => [i.equipment.name, i.outcome]),
  );

describe('closeSession', () => {
  it('zamknięcie: niezeskanowany obowiązkowy → MISSING, nieobowiązkowy → OPTIONAL_NOT_SCANNED', async () => {
    await scan(monitor); // MATCH
    await scan(printer, room214); // OTHER_ROOM
    const result = await closeSession(tech, session.id);
    expect(result.session).toMatchObject({ status: 'CLOSED' });
    expect(result.session.closedAt).toBeInstanceOf(Date);
    expect(await outcomes()).toEqual({
      Monitor: 'MATCH', Drukarka: 'OTHER_ROOM', Fotel: 'MISSING', 'Laptop Anny': 'OPTIONAL_NOT_SCANNED',
    });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'SESSION_CLOSED' } });
    expect(event).toMatchObject({
      entityType: 'SESSION', entityId: session.id, actorId: tech.id,
      after: { MATCH: 1, OTHER_ROOM: 1, MISSING: 1, OPTIONAL_NOT_SCANNED: 1 },
    });
  });

  it('cofnięty skan nie zalicza pozycji; zeskanowany nieobowiązkowy jest zgodny', async () => {
    const undone = await scan(monitor);
    await undoScan(actorOf(tomek), undone.scanId);
    await scan(laptop);
    await closeSession(tech, session.id);
    expect(await outcomes()).toMatchObject({ Monitor: 'MISSING', 'Laptop Anny': 'MATCH' });
  });

  it('zamknięcie zdejmuje blokadę ruchów', async () => {
    await expect(moveEquipment(tech, { equipmentId: monitor.id, roomId: room215 }))
      .rejects.toMatchObject(code('LOCKED_BY_SESSION'));
    await closeSession(tech, session.id);
    await expect(moveEquipment(tech, { equipmentId: monitor.id, roomId: room215 })).resolves.toBeUndefined();
  });

  it('po zamknięciu skan → FORBIDDEN', async () => {
    await closeSession(tech, session.id);
    await expect(scan(monitor)).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('zamknięcie dezaktywuje audytora bez innych otwartych sesji, a audytora z drugą sesją nie', async () => {
    const solo = await makeUser({ role: 'AUDITOR', firstName: 'Jan', lastName: 'Zewnętrzny' });
    const busy = await makeUser({ role: 'AUDITOR', firstName: 'Ewa', lastName: 'Zajęta' });
    const other = await makeEquipment({ name: 'Inny', roomId: (await makeRoom({ name: '9.99' })).id, status: 'IN_USE' });
    const second = await createSession(tech, { name: 'Druga', scope: 'ROOMS', roomIds: [other.roomId], memberIds: [busy.id] });
    await prisma.sessionMember.createMany({
      data: [{ sessionId: session.id, userId: solo.id }, { sessionId: session.id, userId: busy.id }],
    });

    const result = await closeSession(tech, session.id);
    expect(result.deactivated).toEqual([solo.id]);
    expect(result.blockFailed).toEqual([]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: solo.id } })).isActive).toBe(false);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: busy.id } })).isActive).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: tomek.id } })).isActive).toBe(true); // pracownik
    expect(identity.calls).toEqual([['block', solo.auth0Id]]);
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { type: 'USER_DEACTIVATED' } }))
      .toMatchObject({ entityType: 'USER', entityId: solo.id, actorId: tech.id, context: { sessionId: session.id } });

    // Po zamknięciu drugiej sesji także druga osoba traci dostęp.
    expect((await closeSession(tech, second.id)).deactivated).toEqual([busy.id]);
  });

  it('awaria Auth0 nie cofa zamknięcia ani odebrania dostępu', async () => {
    const solo = await makeUser({ role: 'AUDITOR' });
    await prisma.sessionMember.create({ data: { sessionId: session.id, userId: solo.id } });
    identity.failWith = new Error('Auth0 niedostępne');

    const result = await closeSession(tech, session.id);
    expect(result.session.status).toBe('CLOSED');
    expect(result.deactivated).toEqual([solo.id]);
    expect(result.blockFailed).toEqual([solo.id]);
    // Autoryzacja czyta bazę: konto nieaktywne lokalnie nie ma dostępu mimo braku blokady w Auth0.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: solo.id } })).isActive).toBe(false);
  });

  it('drugie zamknięcie → VALIDATION; USER → FORBIDDEN; brak sesji → NOT_FOUND', async () => {
    await expect(closeSession(actorOf(tomek), session.id)).rejects.toMatchObject(code('FORBIDDEN'));
    await closeSession(tech, session.id);
    await expect(closeSession(tech, session.id)).rejects.toMatchObject(code('VALIDATION'));
    await expect(closeSession(tech, 'nie-ma')).rejects.toMatchObject(code('NOT_FOUND'));
    expect(await prisma.auditEvent.count({ where: { type: 'SESSION_CLOSED' } })).toBe(1);
  });
});

describe('closeSession: osoby z zewnątrz przy działaniach równoległych', () => {
  it('dwie sesje z tą samą osobą zamykane jednocześnie: osoba traci dostęp', async () => {
    const auditor = await makeUser({ role: 'AUDITOR' });
    const other = await makeEquipment({ name: 'Inny', roomId: (await makeRoom({ name: '8.88' })).id, status: 'IN_USE' });
    const second = await createSession(tech, { name: 'Druga', scope: 'ROOMS', roomIds: [other.roomId], memberIds: [auditor.id] });
    await prisma.sessionMember.create({ data: { sessionId: session.id, userId: auditor.id } });
    for (let round = 0; round < 1; round += 1) {
      await Promise.all([closeSession(tech, session.id), closeSession(tech, second.id)]);
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: auditor.id } })).isActive).toBe(false);
  });

  it('dodanie osoby i zamknięcie sesji naraz: nikt nie zostaje aktywny w zamkniętej sesji', async () => {
    const { addExternalMember } = await import('@/server/services/external');
    const { addMember } = await import('@/server/services/sessions');
    const auditor = await makeUser({ role: 'AUDITOR', isActive: false, email: 'wraca@spis.example' });
    const results = await Promise.allSettled([
      addExternalMember(tech, session.id, { firstName: 'A', lastName: 'B', email: 'wraca@spis.example' }),
      closeSession(tech, session.id),
    ]);
    expect(results[1].status).toBe('fulfilled');
    const after = await prisma.user.findUniqueOrThrow({ where: { id: auditor.id } });
    // Albo dodanie zdążyło i zamknięcie odebrało dostęp, albo dodanie odbiło się od zamkniętej sesji.
    expect(after.isActive).toBe(false);
    // Podwójne kliknięcie „Dodaj” to konflikt, nie awaria.
    const again = await createSession(tech, { name: 'Trzecia', scope: 'ROOMS', roomIds: [room215], memberIds: [tomek.id] });
    const twice = await Promise.allSettled([addMember(tech, again.id, anna.id), addMember(tech, again.id, anna.id)]);
    expect(twice.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(twice.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
  });
});
