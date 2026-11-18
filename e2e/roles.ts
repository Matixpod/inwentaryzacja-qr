export const ROLES = ['admin', 'technician', 'user'] as const;
export type TestRole = (typeof ROLES)[number];

/** Plik z zapisaną sesją przeglądarki danej roli (tworzy go auth.setup.ts). */
export const authFile = (role: TestRole) => `e2e/.auth/${role}.json`;

export function credentials(role: TestRole): { email: string; password: string } {
  const key = role.toUpperCase();
  const email = process.env[`E2E_${key}_EMAIL`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  if (!email || !password) {
    throw new Error(`Brak E2E_${key}_EMAIL lub E2E_${key}_PASSWORD w .env`);
  }
  return { email, password };
}
