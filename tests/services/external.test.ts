import type { InventorySession, User } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import { installEquipment } from '@/server/services/equipment-ops';
import { addExternalMember } from '@/server/services/external';
import { scanInSession } from '@/server/services/scanning';
import { closeSession, createSession } from '@/server/services/sessions';
import { resetDb } from '@/tests/helpers/db';
import { actorOf, makeEquipment, makeRoom, makeUser } from '@/tests/helpers/factories';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';

let identity: FakeIdentityProvider;
let admin: Actor;
let tech: Actor;
let tomek: User;
let room: string;
let session: InventorySession;
let monitorCode: string;

const person = { firstName: 'Jan', lastName: 'Audytor', email: 'Jan.Audytor@Spis.example', company: 'Spis sp. z o.o.' };
const code = (c: string) => ({ code: c });

beforeEach(async () => {
  await resetDb();
  identity = new FakeIdentityProvider();
  setIdentityProvider(identity);
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
  tomek = await makeUser({ firstName: 'Tomasz', lastName: 'Wójcik', email: 'tomasz@firma.test' });
  room = (await makeRoom({ name: '2.14' })).id;
  const monitor = await makeEquipment({ name: 'Monitor' });
  monitorCode = monitor.qrCode;
  await installEquipment(tech, { equipmentId: monitor.id, roomId: room });
  session = await createSession(tech, { name: 'Pokój 2.14', scope: 'ROOMS', roomIds: [room], memberIds: [tomek.id] });
});

const members = async (sessionId = session.id) =>
  (await prisma.sessionMember.findMany({ where: { sessionId } })).map((m) => m.userId);

describe('addExternalMember', () => {
  it('nowa osoba z zewnątrz: AUDITOR, bez działu, inviteUser, członek sesji', async () => {
    const user = await addExternalMember(tech, session.id, person);
    expect(user).toMatchObject({
      email: 'jan.audytor@spis.example', firstName: 'Jan', lastName: 'Audytor', company: 'Spis sp. z o.o.',
      role: 'AUDITOR', departmentId: null, isActive: true, auth0Id: 'auth0|fake-1',
    });
    expect(identity.calls).toEqual([
      ['inviteUser', { email: 'jan.audytor@spis.example', firstName: 'Jan', lastName: 'Audytor', role: 'AUDITOR' }],
    ]);
    expect(await members()).toContain(user.id);
    const events = await prisma.auditEvent.findMany({ where: { type: { in: ['USER_INVITED', 'SESSION_MEMBER_ADDED'] } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => [e.type, e.entityType])).toEqual([['USER_INVITED', 'USER'], ['SESSION_MEMBER_ADDED', 'SESSION']]);
    expect(events[0]).toMatchObject({ entityId: user.id, actorId: tech.id, context: { sessionId: session.id } });

    // Osoba z zewnątrz może od razu skanować w tej sesji.
    const feedback = await scanInSession(actorOf(user), session.id, { rawText: monitorCode, roomId: room, manual: false });
    expect(feedback.result).toBe('MATCH');
  });

  it('ten sam e-mail drugi raz (inna wielkość liter) reaktywuje konto zamiast tworzyć nowe', async () => {
    const first = await addExternalMember(tech, session.id, person);
    await closeSession(tech, session.id); // zamknięcie ostatniej sesji odbiera dostęp
    expect((await prisma.user.findUniqueOrThrow({ where: { id: first.id } })).isActive).toBe(false);

    const monitor2 = await makeEquipment({ name: 'Monitor 2' });
    const room2 = (await makeRoom({ name: '2.15' })).id;
    await installEquipment(tech, { equipmentId: monitor2.id, roomId: room2 });
    const second = await createSession(tech, { name: 'Pokój 2.15', scope: 'ROOMS', roomIds: [room2], memberIds: [tomek.id] });
    identity.calls = [];

    const again = await addExternalMember(admin, second.id, { ...person, email: '  JAN.AUDYTOR@spis.example ' });
    expect(again.id).toBe(first.id);
    expect(again.isActive).toBe(true);
    expect(await prisma.user.count({ where: { role: 'AUDITOR' } })).toBe(1);
    expect(identity.calls).toEqual([['unblock', 'auth0|fake-1']]);
    expect(await members(second.id)).toContain(first.id);
    expect(await prisma.auditEvent.count({ where: { type: 'USER_REACTIVATED', entityId: first.id } })).toBe(1);
  });

  it('aktywna osoba z zewnątrz w drugiej sesji: tylko członkostwo, bez wywołań Auth0', async () => {
    const first = await addExternalMember(tech, session.id, person);
    const monitor2 = await makeEquipment({ name: 'Monitor 2' });
    const room2 = (await makeRoom({ name: '2.15' })).id;
    await installEquipment(tech, { equipmentId: monitor2.id, roomId: room2 });
    const second = await createSession(tech, { name: 'Pokój 2.15', scope: 'ROOMS', roomIds: [room2], memberIds: [tomek.id] });
    identity.calls = [];
    await addExternalMember(tech, second.id, person);
    expect(identity.calls).toEqual([]);
    expect(await members(second.id)).toContain(first.id);
    await expect(addExternalMember(tech, second.id, person)).rejects.toMatchObject(code('CONFLICT'));
  });

  it('adres pracownika: tylko członkostwo, rola i konto bez zmian', async () => {
    const anna = await makeUser({ firstName: 'Anna', lastName: 'Kowalska', email: 'anna@firma.test' });
    const result = await addExternalMember(tech, session.id, { firstName: 'Inne', lastName: 'Dane', email: 'ANNA@firma.test' });
    expect(result).toMatchObject({ id: anna.id, role: 'USER', firstName: 'Anna' });
    expect(identity.calls).toEqual([]);
    expect(await members()).toContain(anna.id);
    // Nieaktywnego pracownika tędy się nie przywraca: to decyzja Admina.
    const inactive = await makeUser({ email: 'byly@firma.test', isActive: false });
    await expect(addExternalMember(tech, session.id, { firstName: 'B', lastName: 'B', email: inactive.email }))
      .rejects.toMatchObject(code('VALIDATION'));
  });

  it('awaria Auth0 przy zaproszeniu wycofuje wszystko', async () => {
    identity.failWith = new Error('Auth0 niedostępne');
    await expect(addExternalMember(tech, session.id, person)).rejects.toMatchObject(code('EXTERNAL'));
    expect(await prisma.user.count({ where: { role: 'AUDITOR' } })).toBe(0);
    expect(await members()).toEqual([tomek.id]);
  });

  it('walidacja i uprawnienia', async () => {
    await expect(addExternalMember(tech, session.id, { ...person, email: 'to-nie-adres' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(addExternalMember(tech, session.id, { ...person, firstName: ' ' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(addExternalMember(actorOf(tomek), session.id, person)).rejects.toMatchObject(code('FORBIDDEN'));
    await expect(addExternalMember(tech, 'nie-ma', person)).rejects.toMatchObject(code('NOT_FOUND'));
    await closeSession(tech, session.id);
    await expect(addExternalMember(tech, session.id, person)).rejects.toMatchObject(code('VALIDATION'));
    expect(identity.calls).toEqual([]);
  });
});
