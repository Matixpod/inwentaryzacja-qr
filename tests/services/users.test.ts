import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/auth/actor';
import { setIdentityProvider } from '@/server/auth/identity';
import { prisma } from '@/server/db';
import {
  changeRole,
  deactivateUser,
  inviteUser,
  listUsers,
  reactivateUser,
  updateUser,
} from '@/server/services/users';
import { resetDb } from '@/tests/helpers/db';
import { FakeIdentityProvider } from '@/tests/helpers/fake-identity';
import { actorOf, makeDepartment, makeEquipment, makeUser } from '@/tests/helpers/factories';

let admin: Actor;
let fake: FakeIdentityProvider;
let departmentId: string;

beforeEach(async () => {
  await resetDb();
  fake = new FakeIdentityProvider();
  setIdentityProvider(fake);
  admin = actorOf(await makeUser({ role: 'ADMIN' }));
  departmentId = (await makeDepartment({ name: 'Księgowość' })).id;
});

const anna = () => ({
  email: 'anna@firma.pl', firstName: 'Anna', lastName: 'Kowalska', departmentId, role: 'USER' as const,
});
const code = (c: string) => ({ code: c });

describe('inviteUser', () => {
  it('zaprasza: tworzy User z auth0Id i woła inviteUser', async () => {
    const user = await inviteUser(admin, anna());
    expect(fake.calls).toEqual([
      ['inviteUser', { email: 'anna@firma.pl', firstName: 'Anna', lastName: 'Kowalska', role: 'USER' }],
    ]);
    expect(user).toMatchObject({
      email: 'anna@firma.pl', auth0Id: 'auth0|fake-1', role: 'USER', isActive: true, departmentId,
    });
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'USER_INVITED' } });
    expect(ev).toMatchObject({ actorId: admin.id, entityType: 'USER', entityId: user.id });
    expect(ev.after).toMatchObject({ email: 'anna@firma.pl', role: 'USER' });
  });

  it('normalizuje e-mail i przycina imię oraz nazwisko', async () => {
    const user = await inviteUser(admin, { ...anna(), email: '  Anna@Firma.PL ', firstName: ' Anna ', lastName: ' Kowalska ' });
    expect(user).toMatchObject({ email: 'anna@firma.pl', firstName: 'Anna', lastName: 'Kowalska' });
  });

  it('duplikat e-maila (inna wielkość liter) → CONFLICT, bez wywołania Auth0', async () => {
    await inviteUser(admin, anna());
    fake.calls = [];
    await expect(inviteUser(admin, { ...anna(), email: 'ANNA@firma.pl' })).rejects.toMatchObject(code('CONFLICT'));
    expect(fake.calls).toEqual([]);
  });

  it('rola AUDITOR niedozwolona w zaproszeniu → VALIDATION', async () => {
    await expect(inviteUser(admin, { ...anna(), role: 'AUDITOR' })).rejects.toMatchObject(code('VALIDATION'));
  });

  it('niepoprawny e-mail, puste imię lub nieistniejący dział → błąd przed Auth0', async () => {
    await expect(inviteUser(admin, { ...anna(), email: 'anna-bez-malpy' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(inviteUser(admin, { ...anna(), firstName: '  ' })).rejects.toMatchObject(code('VALIDATION'));
    await expect(inviteUser(admin, { ...anna(), departmentId: 'brak' })).rejects.toMatchObject(code('NOT_FOUND'));
    expect(fake.calls).toEqual([]);
  });

  it('tylko Admin zaprasza', async () => {
    const tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
    await expect(inviteUser(tech, anna())).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('błąd IdentityProvider wycofuje zmianę w bazie', async () => {
    fake.failWith = new Error('Auth0 niedostępne');
    await expect(inviteUser(admin, anna())).rejects.toMatchObject(code('EXTERNAL'));
    expect(await prisma.user.count({ where: { email: 'anna@firma.pl' } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { type: 'USER_INVITED' } })).toBe(0);
  });
});

describe('updateUser', () => {
  it('zmienia dane i zapisuje tylko zmienione pola', async () => {
    const user = await inviteUser(admin, anna());
    const it2 = await makeDepartment({ name: 'IT' });
    const updated = await updateUser(admin, user.id, { firstName: 'Anna', lastName: 'Nowak', departmentId: it2.id });
    expect(updated).toMatchObject({ lastName: 'Nowak', departmentId: it2.id });
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'ADMIN_CHANGE', entityType: 'USER' } });
    expect(ev.before).toEqual({ lastName: 'Kowalska', departmentId });
    expect(ev.after).toEqual({ lastName: 'Nowak', departmentId: it2.id });
  });
});

describe('changeRole', () => {
  it('zmienia rolę w bazie i w Auth0, zapisuje ROLE_CHANGED', async () => {
    const user = await inviteUser(admin, anna());
    fake.calls = [];
    await changeRole(admin, user.id, 'TECHNICIAN');
    expect(fake.calls).toEqual([['setRole', 'auth0|fake-1', 'TECHNICIAN']]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe('TECHNICIAN');
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { type: 'ROLE_CHANGED' } });
    expect(ev.before).toEqual({ role: 'USER' });
    expect(ev.after).toEqual({ role: 'TECHNICIAN' });
  });

  it('Admin nie zmienia własnej roli', async () => {
    await expect(changeRole(admin, admin.id, 'USER')).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('rola Inwentaryzacja nie jest dostępna przez zmianę roli (w obie strony)', async () => {
    const user = await inviteUser(admin, anna());
    const auditor = await makeUser({ role: 'AUDITOR' });
    await expect(changeRole(admin, user.id, 'AUDITOR')).rejects.toMatchObject(code('VALIDATION'));
    await expect(changeRole(admin, auditor.id, 'USER')).rejects.toMatchObject(code('VALIDATION'));
  });

  it('błąd Auth0 wycofuje zmianę roli', async () => {
    const user = await inviteUser(admin, anna());
    fake.failWith = new Error('Auth0 niedostępne');
    await expect(changeRole(admin, user.id, 'TECHNICIAN')).rejects.toMatchObject(code('EXTERNAL'));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe('USER');
  });
});

describe('deactivateUser / reactivateUser', () => {
  it('nie dezaktywuje osoby, która ma sprzęt', async () => {
    const user = await inviteUser(admin, anna());
    await makeEquipment({ holderId: user.id, status: 'ASSIGNED' });
    fake.calls = [];
    await expect(deactivateUser(admin, user.id)).rejects.toMatchObject(code('IN_USE'));
    expect(fake.calls).toEqual([]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isActive).toBe(true);
  });

  it('dezaktywacja blokuje w Auth0 i zapisuje historię', async () => {
    const user = await inviteUser(admin, anna());
    fake.calls = [];
    const result = await deactivateUser(admin, user.id);
    expect(result.blockedInAuth0).toBe(true);
    expect(fake.calls).toEqual([['block', 'auth0|fake-1']]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isActive).toBe(false);
    expect(await prisma.auditEvent.count({ where: { type: 'USER_DEACTIVATED', entityId: user.id } })).toBe(1);
  });

  it('Admin nie dezaktywuje siebie', async () => {
    await expect(deactivateUser(admin, admin.id)).rejects.toMatchObject(code('FORBIDDEN'));
  });

  it('reaktywacja odblokowuje w Auth0', async () => {
    const user = await inviteUser(admin, anna());
    await deactivateUser(admin, user.id);
    fake.calls = [];
    await reactivateUser(admin, user.id);
    expect(fake.calls).toEqual([['unblock', 'auth0|fake-1']]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isActive).toBe(true);
    expect(await prisma.auditEvent.count({ where: { type: 'USER_REACTIVATED' } })).toBe(1);
  });

  it('reaktywacja aktywnego konta → VALIDATION', async () => {
    const user = await inviteUser(admin, anna());
    await expect(reactivateUser(admin, user.id)).rejects.toMatchObject(code('VALIDATION'));
  });

  it('awaria Auth0 nie cofa odebrania dostępu: konto jest nieaktywne, wynik zgłasza brak blokady', async () => {
    const user = await inviteUser(admin, anna());
    fake.failWith = new Error('Auth0 niedostępne');
    const result = await deactivateUser(admin, user.id);
    expect(result.blockedInAuth0).toBe(false);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isActive).toBe(false);
    expect(await prisma.auditEvent.count({ where: { type: 'USER_DEACTIVATED', entityId: user.id } })).toBe(1);
  });

  it('ponowna dezaktywacja ponawia blokadę w Auth0 bez drugiego wpisu w historii', async () => {
    const user = await inviteUser(admin, anna());
    fake.failWith = new Error('Auth0 niedostępne');
    await deactivateUser(admin, user.id);
    fake.failWith = null;
    fake.calls = [];
    const result = await deactivateUser(admin, user.id);
    expect(result.blockedInAuth0).toBe(true);
    expect(fake.calls).toEqual([['block', 'auth0|fake-1']]);
    expect(await prisma.auditEvent.count({ where: { type: 'USER_DEACTIVATED', entityId: user.id } })).toBe(1);
  });

  it('awaria Auth0 przy reaktywacji wycofuje przywrócenie dostępu', async () => {
    const user = await inviteUser(admin, anna());
    await deactivateUser(admin, user.id);
    fake.failWith = new Error('Auth0 niedostępne');
    await expect(reactivateUser(admin, user.id)).rejects.toMatchObject(code('EXTERNAL'));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isActive).toBe(false);
  });

  it('profil bez konta Auth0 dezaktywuje się bez wywołania Auth0', async () => {
    const user = await makeUser({ auth0Id: null });
    await deactivateUser(admin, user.id);
    expect(fake.calls).toEqual([]);
  });
});

describe('listUsers', () => {
  it('filtruje po roli, dziale i aktywności; podaje liczbę sprzętu', async () => {
    const user = await inviteUser(admin, anna());
    await makeEquipment({ holderId: user.id, status: 'ASSIGNED' });
    const off = await makeUser({ role: 'TECHNICIAN', isActive: false });
    expect((await listUsers(admin, {})).map((u) => u.id).sort()).toEqual([admin.id, user.id, off.id].sort());
    expect(await listUsers(admin, { role: 'USER' })).toEqual([
      expect.objectContaining({ id: user.id, department: 'Księgowość', equipmentCount: 1 }),
    ]);
    expect((await listUsers(admin, { departmentId })).map((u) => u.id)).toEqual([user.id]);
    expect((await listUsers(admin, { active: false })).map((u) => u.id)).toEqual([off.id]);
  });

  it('tylko Admin', async () => {
    const tech = actorOf(await makeUser({ role: 'TECHNICIAN' }));
    await expect(listUsers(tech, {})).rejects.toMatchObject(code('FORBIDDEN'));
  });
});

describe('changeRole: rola bez zmiany (formularz edycji zawsze wysyła rolę)', () => {
  it('ta sama rola osoby z zewnątrz nie jest błędem i niczego nie zapisuje', async () => {
    const { prisma: db } = await import('@/server/db');
    const { makeUser: mk, actorOf: ao } = await import('@/tests/helpers/factories');
    const { changeRole: change } = await import('@/server/services/users');
    const boss = ao(await mk({ role: 'ADMIN' }));
    const auditor = await mk({ role: 'AUDITOR' });
    await expect(change(boss, auditor.id, 'AUDITOR')).resolves.toMatchObject({ id: auditor.id, role: 'AUDITOR' });
    expect(await db.auditEvent.count({ where: { type: 'ROLE_CHANGED' } })).toBe(0);
    await expect(change(boss, auditor.id, 'USER')).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});
