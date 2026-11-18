# inwentaryzacja-qr

Aplikacja do projektu dyplomowego: responsywny system webowy do ewidencji sprzętu i inwentaryzacji z kodami QR, niezmienialnym rejestrem zdarzeń (Audit Log) i kontrolą dostępu opartą na rolach (RBAC, Auth0).

Tekst pracy leży obok, w `../Inzynierka_LateX`. Jeśli sesja jest uruchomiona w tym folderze, dodaj tamten poleceniem `/add-dir ../Inzynierka_LateX`.

## Źródła prawdy (czytaj przed zadaniem)

- **Plan implementacji:** `../Inzynierka_LateX/docs/superpowers/plans/2026-11-05-system-inwentaryzacji.md`. Zadania T1–T25, sygnatury, testy i ograniczenia globalne. Ścieżki w planie są względne wobec korzenia tego repozytorium.
- **Projekt systemu:** `../Inzynierka_LateX/materialy/projekt-systemu.md` (odwołania „§N” w planie).
- Przy sprzeczności: wymogi uczelni > projekt systemu > plan. O sprzeczności informuj, nie rozstrzygaj po cichu.

## Stack

Next.js (App Router) + TypeScript (strict), Tailwind + shadcn/ui, Prisma + PostgreSQL, Auth0 (`@auth0/nextjs-auth0`), Vitest, Playwright. Node 24. Język interfejsu: polski. Identyfikatory w kodzie: angielskie.

## Zasady kodu (skrót „Global Constraints” z planu)

- Każda funkcja w `server/services/*` zaczyna się od `requireRole(...)` lub `requireSessionMember(...)`. Ukrywanie przycisków w UI to nie zabezpieczenie.
- Zmiana danych i wpis do `AuditEvent` w jednej transakcji. Tabela `AuditEvent` jest chroniona triggerem przed `UPDATE` i `DELETE`.
- Zmiany statusu sprzętu wyłącznie przez maszynę stanów (`server/domain/status-machine.ts`).
- TDD: najpierw test, potem kod (kroki zadań w planie).

## Po zakończeniu każdego zadania: aktualizacja pracy

1. Dopisz do właściwego punktu D1.3 w `../Inzynierka_LateX/sekcje/D1_3_badania.tex` opis tego, co **faktycznie** zbudowano: decyzje, uzasadnienie, ewentualnie krótki fragment kodu jako rysunek. Bez planów i obietnic.
2. Przestrzegaj `../Inzynierka_LateX/materialy/wytyczne_designu.md`: przypisy `\autocite`, brak cudzysłowów, tytuły obiektów nad nimi, `\zrodlo{…}`, limit ok. 30 000 znaków na cały D1.3.
3. Tam, gdzie potrzebny jest zrzut ekranu, wstaw rysunek ze ścieżką `grafika/d1/<nazwa>.png` i `\uzupelnij{zrzut ekranu}`.
4. Skompiluj pracę (`latexmk` w `../Inzynierka_LateX`) i sprawdź, że nie ma błędów.
5. Tekst jest **szkicem dla autora danego punktu**. Autor przeredagowuje go własnymi słowami: zarządzenie wymaga samodzielnego opracowania części przez każdego członka zespołu, a prace są sprawdzane w JSA.

| Zadania z planu | Punkt pracy | Autor punktu |
|---|---|---|
| T1–T4, T8, T9 | D1.3.2 Architektura i wybór technologii, D1.3.3 Model danych i model stanów | Albert Sobczak |
| T5–T7 | D1.3.4 Model uprawnień i bezpieczeństwo | Kamil Brauner |
| T10–T12, T17–T20 | D1.3.6 Interfejs, skanowanie QR, zgłoszenia i dokumenty | Kacper Matysiak |
| T13–T16, T22 | D1.3.5 Procesy i moduł inwentaryzacji | Mateusz Podporski |
| T21 | D1.3.3 (rejestr zdarzeń) | Albert Sobczak |
| T23–T25 | D1.3.7 Testy systemu, Załącznik 2 (instrukcja uruchomienia) | Kamil Brauner, Albert Sobczak |

## Uwagi do środowiska

- `create-next-app` wymaga pustego folderu, a tu są już `CLAUDE.md` i `README.md`. W T1 generuj projekt w folderze tymczasowym i przenieś pliki tutaj.
- Baza lokalna: na komputerze Mateusza nie ma Dockera. `npm run db:local` uruchamia wbudowany PostgreSQL 17 (pakiet `embedded-postgres`) na porcie 5433 z bazami `inwentaryzacja` i `inwentaryzacja_test`; proces musi działać w tle podczas testów. `docker-compose.yml` zostaje dla osób z Dockerem i odpowiada konfiguracji CI (nie był tu uruchamiany).
- Vitest uruchamiaj narzędziem PowerShell, nie Bash: w Git Bash ścieżka `/c/...` powoduje błąd `Cannot read properties of undefined (reading 'config')`.
- Prisma jest przypięta do wersji 6 (plan zakłada `directUrl` w schemacie i klasyczny generator). Next.js to wersja 16: przed pisaniem kodu stron czytaj `AGENTS.md` i dokumentację w `node_modules/next/dist/docs/`.
- Wygląd interfejsu: `DESIGN.md`.
- Testy w przeglądarce: `npx playwright test` (uruchamiaj narzędziem PowerShell). Logują się kontami testowymi z `.env` (`E2E_<ROLA>_EMAIL` / `E2E_<ROLA>_PASSWORD`), działają na bazie deweloperskiej i serwerze `npm run dev` (port 3100), sprzątają po sobie. Haseł nie wypisuj i nie wpisuj w argumenty narzędzi: czyta je wyłącznie `e2e/roles.ts`. Testy nie wysyłają zaproszeń ani nie blokują kont w Auth0.
- Port 3000 zajmuje inny projekt użytkownika; ta aplikacja działa na 3100.

## Commity

Osobno w każdym repozytorium. Komunikaty po polsku, w formie z planu (`feat(…): …`).
