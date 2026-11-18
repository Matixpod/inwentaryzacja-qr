# inwentaryzacja-qr

System webowy do ewidencji sprzętu i inwentaryzacji z wykorzystaniem kodów QR. Projekt dyplomowy inżynierski, Uniwersytet WSB Merito w Poznaniu, Wydział Ekonomiczny w Szczecinie.

Autorzy: Mateusz Podporski, Albert Sobczak, Kacper Matysiak, Kamil Brauner.

## Uruchomienie lokalne

Wymagany Node.js 24.

```
npm install
cp .env.example .env
```

Baza danych, jedna z dwóch dróg:

- **Docker:** `npm run db:up` uruchamia bazę deweloperską (port 5432) i testową (port 5433).
- **Bez Dockera:** `npm run db:local` uruchamia wbudowany PostgreSQL 17 na porcie 5433 z obiema bazami (dane w `.pgdata/`). Proces zostaje w terminalu, kończy go Ctrl+C. W `.env` ustaw wtedy port 5433.

Następnie:

```
npm run test:db      # migracje na bazie testowej
npm run db:migrate   # migracje na bazie deweloperskiej
npm run dev          # http://localhost:3100
npm run dev:https    # HTTPS w sieci lokalnej, potrzebne do kamery w telefonie
npm test             # testy jednostkowe i integracyjne (Vitest, baza testowa)
npm run lint
```

Dane demonstracyjne (300 sztuk sprzętu, 41 osób): `SEED_DEMO=1 npm run db:seed`, w PowerShellu
`$env:SEED_DEMO='1'; npm run db:seed`. Wdrożenie: `docs/wdrozenie.md`.

Testy korzystają zawsze z bazy z pliku `.env.test`, niezależnie od `.env`.

W Windows polecenia `npm test` i `npx vitest` uruchamiaj z PowerShella lub cmd. W Git Bash Vitest nie rozpoznaje ścieżek w postaci `/c/...` i kończy się błędem.
