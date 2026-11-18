import type { Role } from '@prisma/client';

/**
 * Operacje na kontach u dostawcy tożsamości (Auth0). Serwisy korzystają
 * wyłącznie z tego interfejsu, dzięki czemu testy podstawiają atrapę
 * i nie łączą się z Auth0.
 */
export interface IdentityProvider {
  /** Zakłada konto, nadaje rolę i wysyła e-mail z linkiem do ustawienia hasła. */
  inviteUser(i: {
    email: string;
    firstName: string;
    lastName: string;
    role: Role;
  }): Promise<{ auth0Id: string }>;
  setRole(auth0Id: string, role: Role): Promise<void>;
  block(auth0Id: string): Promise<void>;
  unblock(auth0Id: string): Promise<void>;
}

let provider: IdentityProvider | null = null;

export function setIdentityProvider(p: IdentityProvider): void {
  provider = p;
}

export async function getIdentityProvider(): Promise<IdentityProvider> {
  if (!provider) {
    const { Auth0IdentityProvider } = await import('./auth0-identity');
    provider = new Auth0IdentityProvider();
  }
  return provider;
}
