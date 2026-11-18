// Lokalny PostgreSQL bez Dockera (pakiet embedded-postgres).
// Uruchamia jeden serwer na porcie 5433 z bazami `inwentaryzacja` (dev)
// i `inwentaryzacja_test` (testy). Dane leżą w .pgdata/ (poza repozytorium).
// Zatrzymanie: Ctrl+C.
import { existsSync } from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const PORT = 5433;
const DATABASES = ['inwentaryzacja', 'inwentaryzacja_test'];
const dataDir = path.resolve('.pgdata');

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port: PORT,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: (e) => console.error(e),
  });

  if (!existsSync(path.join(dataDir, 'PG_VERSION'))) {
    await pg.initialise();
  }
  await pg.start();

  const client = pg.getPgClient();
  await client.connect();
  for (const name of DATABASES) {
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
  }
  await client.end();

  console.log(`PostgreSQL działa na localhost:${PORT} (bazy: ${DATABASES.join(', ')})`);

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
