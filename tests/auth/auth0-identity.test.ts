import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth0IdentityProvider, type ManagementApi } from '@/server/auth/auth0-identity';

// Zaproszenie to trzy kroki w Auth0: konto, rola, e-mail. Gdy drugi lub trzeci
// zawiedzie, konto nie może zostać: inaczej adresu nie da się zaprosić ponownie.
function fakeClient(over: { assignFails?: boolean } = {}) {
  const calls: string[] = [];
  const client: ManagementApi = {
    users: {
      create: async () => { calls.push('create'); return { user_id: 'auth0|nowy' }; },
      update: async () => { calls.push('update'); },
      delete: async (id: string) => { calls.push(`delete:${id}`); },
      roles: {
        assign: async () => { calls.push('assign'); if (over.assignFails) throw new Error('zła rola'); },
        delete: async () => { calls.push('roles.delete'); },
      },
    },
  };
  return { client, calls };
}

const person = { email: 'jan@firma.test', firstName: 'Jan', lastName: 'Nowak', role: 'USER' as const };

beforeEach(() => {
  Object.assign(process.env, {
    AUTH0_DOMAIN: 'tenant.example', AUTH0_CLIENT_ID: 'app', AUTH0_MGMT_CLIENT_ID: 'm2m', AUTH0_MGMT_CLIENT_SECRET: 'x',
    AUTH0_ROLE_ID_USER: 'rol_user',
  });
  vi.restoreAllMocks();
});

describe('Auth0IdentityProvider.inviteUser', () => {
  it('sukces: konto, rola, e-mail; nic nie jest usuwane', async () => {
    const { client, calls } = fakeClient();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(new Auth0IdentityProvider(client).inviteUser(person)).resolves.toEqual({ auth0Id: 'auth0|nowy' });
    expect(calls).toEqual(['create', 'assign']);
  });

  it('błąd nadania roli usuwa założone konto i zgłasza błąd', async () => {
    const { client, calls } = fakeClient({ assignFails: true });
    await expect(new Auth0IdentityProvider(client).inviteUser(person)).rejects.toThrow('zła rola');
    expect(calls).toEqual(['create', 'assign', 'delete:auth0|nowy']);
  });

  it('błąd wysyłki e-maila też usuwa konto', async () => {
    const { client, calls } = fakeClient();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 429 }));
    await expect(new Auth0IdentityProvider(client).inviteUser(person)).rejects.toThrow(/zaproszenia/);
    expect(calls).toEqual(['create', 'assign', 'delete:auth0|nowy']);
  });
});
