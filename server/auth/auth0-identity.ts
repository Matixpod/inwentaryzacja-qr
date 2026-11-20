import { randomBytes } from 'node:crypto';
import type { Role } from '@prisma/client';
import { ManagementClient } from 'auth0';
import type { IdentityProvider } from './identity';

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Brak zmiennej środowiskowej ${name}`);
  return value;
}

const ROLE_ENV: Record<Role, string> = {
  ADMIN: 'AUTH0_ROLE_ID_ADMIN',
  TECHNICIAN: 'AUTH0_ROLE_ID_TECHNICIAN',
  AUDITOR: 'AUTH0_ROLE_ID_AUDITOR',
  USER: 'AUTH0_ROLE_ID_USER',
};

/** Część Management API, z której korzystamy; testy podstawiają własną implementację. */
export type ManagementApi = {
  users: {
    create(body: Record<string, unknown>): Promise<{ user_id?: string }>;
    update(id: string, body: Record<string, unknown>): Promise<unknown>;
    delete(id: string): Promise<unknown>;
    roles: {
      assign(id: string, body: { roles: string[] }): Promise<unknown>;
      delete(id: string, body: { roles: string[] }): Promise<unknown>;
    };
  };
};

/** Implementacja oparta na Auth0 Management API (aplikacja M2M). */
export class Auth0IdentityProvider implements IdentityProvider {
  private readonly domain = env('AUTH0_DOMAIN');
  private readonly connection =
    process.env.AUTH0_DB_CONNECTION || 'Username-Password-Authentication';
  private readonly client: ManagementApi;

  constructor(client?: ManagementApi) {
    this.client =
      client ??
      (new ManagementClient({
        domain: this.domain,
        clientId: env('AUTH0_MGMT_CLIENT_ID'),
        clientSecret: env('AUTH0_MGMT_CLIENT_SECRET'),
      }) as unknown as ManagementApi);
  }

  async inviteUser(i: { email: string; firstName: string; lastName: string; role: Role }) {
    // Hasło jest losowe i nikomu nieznane: osoba ustawia własne z linku w e-mailu.
    const created = await this.client.users.create({
      connection: this.connection,
      email: i.email,
      password: `${randomBytes(24).toString('base64url')}aA1!`,
      given_name: i.firstName,
      family_name: i.lastName,
      name: `${i.firstName} ${i.lastName}`,
      email_verified: false,
      verify_email: false,
    });
    const auth0Id = created.user_id;
    if (!auth0Id) throw new Error('Auth0 nie zwróciło identyfikatora konta');

    try {
      await this.client.users.roles.assign(auth0Id, { roles: [env(ROLE_ENV[i.role])] });
      await this.sendPasswordSetupEmail(i.email);
    } catch (e) {
      // Zaproszenie urwane w połowie: usuwamy konto, bo wywołujący wycofa zapis w bazie,
      // a pozostawione konto blokowałoby ponowne zaproszenie tego adresu.
      await this.client.users.delete(auth0Id).catch((cleanup: unknown) => {
        console.error(`Nie udało się usunąć niedokończonego konta Auth0 ${auth0Id}`, cleanup);
      });
      throw e;
    }
    return { auth0Id };
  }

  async setRole(auth0Id: string, role: Role): Promise<void> {
    const target = env(ROLE_ENV[role]);
    const all = Object.values(ROLE_ENV).map(env);
    // Jedna osoba = jedna rola: usuwamy pozostałe role systemu, potem nadajemy docelową.
    await this.client.users.roles.delete(auth0Id, { roles: all.filter((id) => id !== target) });
    await this.client.users.roles.assign(auth0Id, { roles: [target] });
  }

  async block(auth0Id: string): Promise<void> {
    await this.client.users.update(auth0Id, { blocked: true });
  }

  async unblock(auth0Id: string): Promise<void> {
    await this.client.users.update(auth0Id, { blocked: false });
  }

  /** Publiczny punkt końcowy Auth0: wysyła wiadomość z linkiem do ustawienia hasła. */
  private async sendPasswordSetupEmail(email: string): Promise<void> {
    const res = await fetch(`https://${this.domain}/dbconnections/change_password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: env('AUTH0_CLIENT_ID'),
        email,
        connection: this.connection,
      }),
    });
    if (!res.ok) throw new Error(`Auth0: nie udało się wysłać zaproszenia (${res.status})`);
  }
}
