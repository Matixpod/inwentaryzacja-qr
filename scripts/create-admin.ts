// Dodaje do lokalnej bazy profil pierwszego Admina. Konto Auth0 o tym samym
// e-mailu zostanie z nim połączone przy pierwszym logowaniu.
// Użycie: npx tsx scripts/create-admin.ts <e-mail> <imię> <nazwisko>
import 'dotenv/config';
import { prisma } from '../server/db';
import { recordEvent } from '../server/audit/record';

async function main() {
  const [emailArg, firstName, lastName] = process.argv.slice(2);
  if (!emailArg || !firstName || !lastName) {
    throw new Error('Użycie: npx tsx scripts/create-admin.ts <e-mail> <imię> <nazwisko>');
  }
  const email = emailArg.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Profil ${email} już istnieje (rola ${existing.role}).`);
    return;
  }
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { email, firstName, lastName, role: 'ADMIN' } });
    await recordEvent(tx, {
      actorId: null,
      type: 'USER_INVITED',
      entityType: 'USER',
      entityId: user.id,
      after: { email, role: 'ADMIN' },
      context: { reason: 'pierwszy administrator (skrypt create-admin)' },
    });
  });
  console.log(`Dodano profil Admina: ${email}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
