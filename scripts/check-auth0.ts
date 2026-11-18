// Sprawdza konfigurację Auth0 bez zmieniania czegokolwiek w tenancie:
// dane aplikacji M2M, uprawnienia Management API i identyfikatory ról z .env.
// Użycie: npx tsx scripts/check-auth0.ts
import 'dotenv/config';
import { ManagementClient } from 'auth0';

const ROLES = ['ADMIN', 'TECHNICIAN', 'AUDITOR', 'USER'] as const;

async function main() {
  const client = new ManagementClient({
    domain: process.env.AUTH0_DOMAIN!,
    clientId: process.env.AUTH0_MGMT_CLIENT_ID!,
    clientSecret: process.env.AUTH0_MGMT_CLIENT_SECRET!,
  });

  let ok = true;
  const check = async (label: string, fn: () => Promise<string>) => {
    try {
      console.log(`OK    ${label}: ${await fn()}`);
    } catch (e) {
      ok = false;
      const err = e as { statusCode?: number; message?: string };
      console.log(`BŁĄD  ${label}: ${err.statusCode ?? ''} ${String(err.message).split('\n')[0]}`);
    }
  };

  for (const role of ROLES) {
    await check(`rola ${role} (read:roles)`, async () => {
      const r = await client.roles.get(process.env[`AUTH0_ROLE_ID_${role}`]!);
      return String(r.name);
    });
  }
  await check('lista użytkowników (read:users)', async () => {
    const page = await client.users.list({ per_page: 5 });
    return `${page.data.length} kont na pierwszej stronie`;
  });

  const res = await fetch(`https://${process.env.AUTH0_DOMAIN}/.well-known/openid-configuration`);
  console.log(`${res.ok ? 'OK   ' : 'BŁĄD '} domena tenanta odpowiada (${res.status})`);
  if (!ok || !res.ok) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
