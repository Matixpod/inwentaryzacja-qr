// Zakłada w Auth0 cztery konta demonstracyjne i łączy je z profilami z danych demo
// (`npm run db:seed`): admin@, technik@, uzytkownik@, audytor@ w domenie DEMO_EMAIL_DOMAIN.
//
// Hasła pochodzą wyłącznie ze zmiennych środowiskowych DEMO_PASSWORD_<ROLA> (albo wspólnej DEMO_PASSWORD)
// i nie są nigdzie wypisywane. Skrypt zmienia zewnętrzny tenant Auth0:
// uruchamiaj go świadomie, na tenancie przeznaczonym do pokazów.
// Użycie: npx tsx scripts/create-demo-auth0-users.ts
// Inna baza niż z .env: ustaw DATABASE_URL przed uruchomieniem (dotenv nie nadpisuje ustawionych zmiennych).
import 'dotenv/config';
import type { Role } from '@prisma/client';
import { ManagementClient } from 'auth0';
import { prisma } from '../server/db';

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Brak zmiennej środowiskowej ${name}`);
  return value;
}

const DOMAIN = process.env.DEMO_EMAIL_DOMAIN ?? 'demo.example';
const ACCOUNTS: { local: string; role: Role; passwordEnv: string }[] = [
  { local: 'admin', role: 'ADMIN', passwordEnv: 'DEMO_PASSWORD_ADMIN' },
  { local: 'technik', role: 'TECHNICIAN', passwordEnv: 'DEMO_PASSWORD_TECHNICIAN' },
  { local: 'uzytkownik', role: 'USER', passwordEnv: 'DEMO_PASSWORD_USER' },
  { local: 'audytor', role: 'AUDITOR', passwordEnv: 'DEMO_PASSWORD_AUDITOR' },
];

async function main() {
  // Wszystkie hasła sprawdzamy przed pierwszą zmianą w Auth0.
  // Hasło osobne dla konta (DEMO_PASSWORD_<ROLA>) albo jedno wspólne (DEMO_PASSWORD).
  const passwords = new Map(
    ACCOUNTS.map((a) => [a.local, process.env[a.passwordEnv] || process.env.DEMO_PASSWORD || env(a.passwordEnv)]),
  );
  const client = new ManagementClient({
    domain: env('AUTH0_DOMAIN'),
    clientId: env('AUTH0_MGMT_CLIENT_ID'),
    clientSecret: env('AUTH0_MGMT_CLIENT_SECRET'),
  });
  const connection = process.env.AUTH0_DB_CONNECTION || 'Username-Password-Authentication';

  for (const account of ACCOUNTS) {
    const email = `${account.local}@${DOMAIN}`;
    const profile = await prisma.user.findUnique({ where: { email } });
    if (!profile) throw new Error(`Brak profilu ${email}: najpierw uruchom npm run db:seed`);
    if (profile.auth0Id) {
      console.log(`${email}: konto już połączone, pomijam.`);
      continue;
    }
    // Konto mogło powstać wcześniej (np. dla innej bazy z tymi samymi danymi demo): wtedy tylko łączymy.
    const existing = (await client.users.listUsersByEmail({ email })).find((u) => u.user_id?.startsWith('auth0|'));
    if (existing?.user_id) {
      await prisma.user.update({ where: { id: profile.id }, data: { auth0Id: existing.user_id } });
      console.log(`${email}: istniejące konto Auth0 połączone z profilem (${account.role}).`);
      continue;
    }
    const created = await client.users.create({
      connection,
      email,
      password: passwords.get(account.local) as string,
      given_name: profile.firstName,
      family_name: profile.lastName,
      name: `${profile.firstName} ${profile.lastName}`,
      // Adres demonstracyjny nie odbiera poczty: potwierdzamy go od razu.
      email_verified: true,
      verify_email: false,
    });
    const auth0Id = created.user_id;
    if (!auth0Id) throw new Error(`Auth0 nie zwróciło identyfikatora konta ${email}`);
    await client.users.roles.assign(auth0Id, { roles: [env(`AUTH0_ROLE_ID_${account.role}`)] });
    await prisma.user.update({ where: { id: profile.id }, data: { auth0Id } });
    console.log(`${email}: konto założone i połączone (${account.role}).`);
  }
  console.log('Uwaga: konto audytora jest w danych demo nieaktywne, dopóki nie zostanie dodane do otwartej sesji.');
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
