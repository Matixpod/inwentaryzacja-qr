// Wypisuje skany jednej sesji z odstępami czasu między kolejnymi skanami (badanie porównawcze,
// punkt D1.3.8 pracy). Tylko odczyt. Wynik to CSV ze średnikami na standardowym wyjściu.
// Użycie: npx tsx scripts/session-scan-times.ts <fragment nazwy sesji albo jej identyfikator>
// Baza z .env; dla wersji demonstracyjnej:
//   npx dotenv run -q -f .env.neon --override -- tsx scripts/session-scan-times.ts "Badanie MP"
import 'dotenv/config';
import { prisma } from '../server/db';

async function main() {
  const query = process.argv[2];
  if (!query) throw new Error('Użycie: npx tsx scripts/session-scan-times.ts <fragment nazwy sesji albo identyfikator>');
  const sessions = await prisma.inventorySession.findMany({
    where: { OR: [{ id: query }, { name: { contains: query, mode: 'insensitive' } }] },
    orderBy: { createdAt: 'asc' },
  });
  if (sessions.length === 0) throw new Error(`Nie znaleziono sesji: ${query}`);
  if (sessions.length > 1) {
    throw new Error(`Pasuje kilka sesji, podaj dokładniejszą nazwę albo identyfikator:\n${sessions.map((s) => `  ${s.id}  ${s.name}`).join('\n')}`);
  }
  const session = sessions[0];
  const scans = await prisma.scan.findMany({
    where: { sessionId: session.id },
    include: { equipment: { select: { inventoryNumber: true } } },
    orderBy: { createdAt: 'asc' },
  });
  console.log(`# Sesja: ${session.name} (${session.id}), skanów: ${scans.length}`);
  console.log('nr;godzina;odstep_s;numer_inwentarzowy;wynik;wpisano_recznie;cofniety');
  let previous: Date | null = null;
  scans.forEach((scan, index) => {
    const gap = previous ? ((scan.createdAt.getTime() - previous.getTime()) / 1000).toFixed(1).replace('.', ',') : '';
    previous = scan.createdAt;
    console.log(
      [
        index + 1,
        scan.createdAt.toISOString().slice(11, 23),
        gap,
        scan.equipment?.inventoryNumber ?? scan.rawCode,
        scan.result,
        scan.manual ? 'tak' : 'nie',
        scan.undone ? 'tak' : 'nie',
      ].join(';'),
    );
  });
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
