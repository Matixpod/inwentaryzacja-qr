// Wypisuje wyniki otwartego badania porównawczego (punkt D1.3.8 pracy) jako JSON. Tylko odczyt.
// Baza z .env; dla wersji demonstracyjnej:
//   npx dotenv run -q -f .env.neon --override -- tsx scripts/study-export.ts > wyniki.json
import 'dotenv/config';
import { prisma } from '../server/db';
import { getStudyResults } from '../server/services/open-study';

async function main() {
  // Skrypt uruchamia osoba z dostępem do bazy, stąd uprawnienia Admina bez logowania.
  const actor = { id: 'skrypt', role: 'ADMIN' as const, isActive: true, departmentId: null };
  const [results, campaigns, started] = await Promise.all([
    getStudyResults(actor),
    prisma.studyCampaign.findMany({ orderBy: { code: 'asc' } }),
    prisma.studyRun.findMany({ where: { finishedAt: null }, select: { campaignCode: true, startedAt: true, manualStartedAt: true, manualFinishedAt: true, appStartedAt: true, appFinishedAt: true, phoneAgent: true } }),
  ]);
  console.log(JSON.stringify({ exportedAt: new Date(), campaigns, ...results, unfinishedRuns: started }, null, 1));
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
