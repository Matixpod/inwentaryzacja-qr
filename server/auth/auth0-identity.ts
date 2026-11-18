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

/** Implementacja oparta na Auth0 Management API (aplikacja M2M). */
export class Auth0IdentityProvider implements IdentityProvider {
  private readonly domain = env('AUTH0_DOMAIN');
  private readonly connection =
    process.env.AUTH0_DB_CONNECTION || 'Username-Password-Authentication';
  private readonly client = new ManagementClient({
    domain: this.domain,
    clientId: env('AUTH0_MGMT_CLIENT_ID'),
    clientSecret: env('AUTH0_MGMT_CLIENT_SECRET'),
  });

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

    await this.client.users.roles.assign(auth0Id, { roles: [env(ROLE_ENV[i.role])] });
    await this.sendPasswordSetupEmail(i.email);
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
