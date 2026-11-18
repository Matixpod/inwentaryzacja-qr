import { beforeEach, describe, expect, it } from 'vitest';
import { actorFromSession } from '@/server/auth/actor';
import { prisma } from '@/server/db';
import { resetDb } from '@/tests/helpers/db';
import { makeDepartment, makeUser } from '@/tests/helpers/factories';

beforeEach(resetDb);

describe('actorFromSession', () => {
  it('brak sesji → UNAUTHENTICATED', async () => {
    await expect(actorFromSession(null)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('znane konto → Actor z rolą i działem z bazy', async () => {
    const department = await makeDepartment();
    const u = await makeUser({ auth0Id: 'auth0|9', role: 'TECHNICIAN', departmentId: department.id });
    await expect(actorFromSession({ sub: 'auth0|9', email: u.email, emailVerified: false })).resolves.toEqual({
      id: u.id,
      role: 'TECHNICIAN',
      isActive: true,
      departmentId: department.id,
    });
  });

  it('pierwsze logowanie łączy konto po e-mailu', async () => {
    const u = await makeUser({ email: 'anna@firma.pl', auth0Id: null });
    const a = await actorFromSession({ sub: 'auth0|1', email: 'anna@firma.pl', emailVerified: true });
    expect(a.id).toBe(u.id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).auth0Id).toBe('auth0|1');
  });

  it('łączy po e-mailu bez względu na wielkość liter i spacje', async () => {
    const u = await makeUser({ email: 'anna@firma.pl', auth0Id: null });
    const a = await actorFromSession({ sub: 'auth0|1', email: '  Anna@Firma.PL ', emailVerified: true });
    expect(a.id).toBe(u.id);
  });

  it('nie łączy konta z niepotwierdzonym adresem e-mail', async () => {
    const u = await makeUser({ email: 'anna@firma.pl', auth0Id: null });
    await expect(
      actorFromSession({ sub: 'auth0|1', email: 'anna@firma.pl', emailVerified: false }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).auth0Id).toBeNull();
  });

  it('nie łączy konta spoza bazy użytkowników Auth0 (np. logowanie społecznościowe)', async () => {
    const u = await makeUser({ email: 'anna@firma.pl', auth0Id: null });
    await expect(
      actorFromSession({ sub: 'google-oauth2|123', email: 'anna@firma.pl', emailVerified: true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).auth0Id).toBeNull();
  });

  it('nie łączy po e-mailu konta, które ma już inne auth0Id', async () => {
    await makeUser({ email: 'anna@firma.pl', auth0Id: 'auth0|stare' });
    await expect(
      actorFromSession({ sub: 'auth0|nowe', email: 'anna@firma.pl', emailVerified: true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await prisma.user.count({ where: { auth0Id: 'auth0|nowe' } })).toBe(0);
  });

  it('konto Auth0 bez profilu w bazie → FORBIDDEN, profil nie powstaje', async () => {
    await expect(
      actorFromSession({ sub: 'auth0|obcy', email: 'obcy@inna.pl', emailVerified: true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await prisma.user.count()).toBe(0);
  });

  it('dezaktywowany użytkownik → FORBIDDEN od razu', async () => {
    const u = await makeUser({ auth0Id: 'auth0|2', isActive: false });
    await expect(actorFromSession({ sub: 'auth0|2', email: u.email, emailVerified: true })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('dezaktywowane konto nie zostaje połączone przy pierwszym logowaniu', async () => {
    const u = await makeUser({ email: 'byly@firma.pl', auth0Id: null, isActive: false });
    await expect(
      actorFromSession({ sub: 'auth0|3', email: 'byly@firma.pl', emailVerified: true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).auth0Id).toBeNull();
  });

  it('rola zmieniona w bazie działa w następnym wywołaniu', async () => {
    const u = await makeUser({ auth0Id: 'auth0|4', role: 'USER' });
    const session = { sub: 'auth0|4', email: u.email, emailVerified: true };
    expect((await actorFromSession(session)).role).toBe('USER');
    await prisma.user.update({ where: { id: u.id }, data: { role: 'TECHNICIAN' } });
    expect((await actorFromSession(session)).role).toBe('TECHNICIAN');
  });
});
