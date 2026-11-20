# Wdrożenie demonstracyjne

Stan na 20.11.2026: **baza na Neon założona i zmigrowana** (projekt „Inżynierka”, Frankfurt,
PostgreSQL 18, ustawienia regionalne `C.UTF-8`; adresy połączeń w `.env.neon`, poza repozytorium).
Dane demo założone, konta demo połączone. **Aplikacja wdrożona: https://inwentaryzacja-six.vercel.app**
(projekt Vercel `inwentaryzacja`, zespół matixpod-s-projects, wdrożenie poleceniem `vercel deploy --prod`;
repozytorium nie ma zdalnego adresu, więc nie ma wdrożeń automatycznych). Sprawdzone bez logowania:
strony publiczne, manifest, przekierowanie do Auth0 z adresem zwrotnym produkcji, 401 dla dokumentów.
**Do zrobienia:** adresy zwrotne w Auth0 (krok 2), potem lista kontrolna na końcu.

Kolejne wdrożenie po zmianach w kodzie: `npx vercel deploy --prod --scope matixpod-s-projects`.
Migracje na Neon: `npx dotenv run -q -f .env.neon --override -- prisma migrate deploy`.

## Decyzje do podjęcia przed wdrożeniem

1. **Dostawca bazy PostgreSQL: Neon** (decyzja z 20.11.2026; projekt systemu, §16, poprawiony).
   Pierwotnie planowany Supabase odpadł z braku wolnych projektów na koncie.
2. **Ustawienia regionalne bazy.** Baza powinna mieć kodowanie UTF-8 i ustawienia regionalne, które
   znają polskie litery (np. dostawca ICU z `pl-PL` albo `C.UTF-8`). W bazie z ustawieniem `C`
   PostgreSQL nie zrównuje „Ż” z „ż”, a rozszerzenie `pg_trgm` pomija polskie litery. Aplikacja ma
   na to obejście (szuka kilku zapisów słowa), ale tolerancja literówek dla słów z polskimi znakami
   wtedy nie działa. Sprawdzenie: `SELECT 'Żółta' ILIKE '%żółta%';` powinno zwrócić `true`.
3. **Domena** aplikacji (adres trafia do kodów QR na naklejkach: zmiana domeny po wydruku oznacza
   ponowny druk, chyba że stara domena przekierowuje na nową).

## Kroki

### 1. Baza danych

- Utwórz bazę. Zapisz dwa adresy: przez pooler (`DATABASE_URL`) i bezpośredni (`DIRECT_URL`,
  używany przez migracje).
- Migracje: `npx prisma migrate deploy` (z `DIRECT_URL`). Migracje włączają rozszerzenie `pg_trgm`
  i zakładają wyzwalacze chroniące rejestr zdarzeń.
- Sprawdź niezmienialność rejestru: `UPDATE "AuditEvent" SET "entityId" = 'x';` musi zakończyć się
  błędem. Uwaga: wyzwalacz dla `UPDATE` i `DELETE` działa na poziomie wiersza, więc na pustej tabeli
  polecenie po prostu niczego nie zmienia; sprawdzenie ma sens dopiero po założeniu danych.
  `TRUNCATE` jest blokowany zawsze.
- Zalecane: osobna rola bazy dla aplikacji bez uprawnień `UPDATE`, `DELETE`, `TRUNCATE` do tabeli
  `AuditEvent` (druga linia obrony obok wyzwalaczy). Niezrobione w repozytorium.

### 2. Auth0

- Aplikacja Regular Web: do „Allowed Callback URLs” dopisz `https://<domena>/auth/callback`,
  do „Allowed Logout URLs” `https://<domena>`.
- W „Connections” aplikacji wyłącz logowanie kontem Google: konta powstają wyłącznie z zaproszenia.
- Samodzielna rejestracja w bazie użytkowników Auth0 pozostaje wyłączona.
- Dostawca poczty: własny SMTP (np. Resend); szablon „Change Password” pełni rolę zaproszenia,
  więc jego treść powinna to mówić wprost.

### 3. Vercel

- Zmienne środowiskowe z `.env.example` (bez sekcji kont testowych `E2E_*`).
  `APP_BASE_URL` = adres produkcyjny, `COMPANY_NAME` = nazwa na naklejkach i dokumentach.
- Czcionki do PDF trafiają do funkcji serwerowych dzięki `outputFileTracingIncludes` w `next.config.ts`.

### 4. Dane demonstracyjne

- `SEED_DEMO=1 npm run db:seed` zakłada 300 sztuk sprzętu, 41 osób, 5 zgłoszeń i jedną zamkniętą
  sesję. Ponowne uruchomienie niczego nie zmienia. Rejestru zdarzeń nie da się wyczyścić: pełne
  odtworzenie danych oznacza nową bazę.
- Konta do pokazu: ustaw `DEMO_PASSWORD_ADMIN`, `DEMO_PASSWORD_TECHNICIAN`, `DEMO_PASSWORD_USER`,
  `DEMO_PASSWORD_AUDITOR`, potem `npx tsx scripts/create-demo-auth0-users.ts`. Skrypt zakłada cztery
  konta w Auth0 i łączy je z profilami. Haseł nie zapisuj w repozytorium ani w tekście pracy.

### 5. Aplikacja na telefonie

Manifest (`/manifest.webmanifest`) pozwala dodać aplikację do ekranu głównego. Aplikacja nie działa
bez połączenia z siecią: dane ewidencji zawsze pochodzą z serwera.

## Lista kontrolna po wdrożeniu (do wypełnienia)

| Sprawdzenie | Wynik | Data, kto |
|---|---|---|
| Logowanie każdym z czterech kont demo | | |
| Skan wydrukowanej naklejki telefonem otwiera kartę sprzętu | | |
| Odczyt kodu kamerą w ekranie „Skanuj” i w sesji (dźwięk, wibracja) | | |
| Wydruk arkusza naklejek 3 × 8 na papierze samoprzylepnym trafia w pola | | |
| PDF z polskimi znakami (protokół, arkusz spisu) | | |
| Zaproszenie nowego użytkownika dochodzi e-mailem | | |
| Dezaktywowane konto nie wchodzi do aplikacji | | |
| `UPDATE "AuditEvent"` kończy się błędem | | |
| `SELECT 'Żółta' ILIKE '%żółta%'` zwraca `true` | | |

Przed obroną: darmowe plany baz usypiają nieużywany projekt. Wejdź do aplikacji dzień wcześniej.
