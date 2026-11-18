import type { Role } from '@prisma/client';
import type { IdentityProvider } from '@/server/auth/identity';

/** Atrapa dostawcy tożsamości: zapisuje wywołania i może zasymulować awarię Auth0. */
export class FakeIdentityProvider implements IdentityProvider {
  calls: [method: string, ...args: unknown[]][] = [];
  failWith: Error | null = null;
  private seq = 0;

  private record(method: string, ...args: unknown[]): void {
    this.calls.push([method, ...args]);
    if (this.failWith) throw this.failWith;
  }

  async inviteUser(i: { email: string; firstName: string; lastName: string; role: Role }) {
    this.record('inviteUser', i);
    this.seq += 1;
    return { auth0Id: `auth0|fake-${this.seq}` };
  }

  async setRole(auth0Id: string, role: Role): Promise<void> {
    this.record('setRole', auth0Id, role);
  }

  async block(auth0Id: string): Promise<void> {
    this.record('block', auth0Id);
  }

  async unblock(auth0Id: string): Promise<void> {
    this.record('unblock', auth0Id);
  }
}
