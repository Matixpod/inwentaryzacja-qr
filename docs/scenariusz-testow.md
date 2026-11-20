# Ręczna droga testowa

Przejście przez cały system na wdrożeniu demonstracyjnym, krok po kroku. Każdy krok ma oczekiwany
wynik; jeśli zobaczysz coś innego, zapisz numer kroku i co się stało.

- **Adres:** https://inwentaryzacja-six.vercel.app
- **Czas:** około 45 minut (części A–F), plus 15 minut na część G i H.
- **Potrzebne:** komputer, telefon z aparatem, najlepiej drukarka (część H).
- **Dane:** numery sprzętu poniżej pochodzą z danych demonstracyjnych z 20.11.2026. Testy zmieniają
  dane i nie da się ich cofnąć (rejestr zdarzeń jest niezmienialny), więc drugie przejście zacznie
  od innego stanu: wtedy zamiast podanych numerów weź dowolny sprzęt o tym samym statusie.

## Konta

Hasło do wszystkich czterech kont jest w `.env` (`DEMO_PASSWORD`). Najwygodniej otworzyć każde konto
w osobnym oknie prywatnym albo w innej przeglądarce.

| Konto | Rola | Kim jest w danych demo |
|---|---|---|
| `admin@demo.example` | Admin | Adam Administrator |
| `technik@demo.example` | Technik | Tomasz Technik |
| `uzytkownik@demo.example` | Użytkownik | Urszula Użytkownik, Księgowość, pokój Biurowiec B / 1.11 |
| `audytor@demo.example` | Inwentaryzacja | Aleksander Audytor, konto nieaktywne do kroku F1 |

## Zanim zaczniesz

1. W Auth0 muszą być dopisane adresy zwrotne produkcji (`docs/wdrozenie.md`, krok 2).
2. Wejdź na adres aplikacji bez logowania. **Oczekiwane:** przekierowanie na stronę logowania Auth0.

---

## A. Logowanie i uprawnienia (5 min)

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| A1 | Admin | Zaloguj się | Pulpit: „Sprzęt w ewidencji” 298, kafelki Wolny, Zagubiony, Do likwidacji; wykresy według działu; ostatnie zdarzenia |
| A2 | Technik | Zaloguj się | Pulpit z kafelkami zgłoszeń, napraw i odbiorów; **nie ma** wartości sprzętu ani pozycji Historia i Administracja |
| A3 | Użytkownik | Zaloguj się | Pulpit tylko z własnymi sprawami: zadanie „Potwierdź odbiór”, Mój sprzęt (2 pozycje), Moje zgłoszenia (Z/2026/001); żadnych liczb o całej firmie |
| A4 | Użytkownik | Wpisz w pasku adresu `/sprzet`, potem `/admin`, `/historia`, `/szukaj` | Za każdym razem „Brak uprawnień” |
| A5 | Technik | Wpisz `/admin/uzytkownicy` i `/historia` | „Brak uprawnień” |
| A6 | Audytor | Spróbuj się zalogować | Strona „Brak dostępu” (konto jest nieaktywne do kroku F1) |

## B. Sprzęt, skan i operacje (10 min)

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| B1 | Technik | Sprzęt → wpisz w „Szukaj” `latitude`, wybierz status „W magazynie” | Lista zawęża się do laptopów Dell Latitude w magazynie |
| B2 | Technik | Skanuj → w polu ręcznym wpisz `lap/2024/0069` (małymi literami) | Otwiera się karta „Dell Latitude 5450”, status W magazynie, widoczny kod QR |
| B3 | Technik | Na karcie sprawdź przyciski | Są: Przypisz, Zainstaluj, Przenieś, Do likwidacji, Zgłoś awarię, Zgłoś zaginięcie, Drukuj naklejkę. Nie ma: Zwrot, Przekaż, Zlikwiduj |
| B4 | Technik | Przypisz → osoba „Użytkownik Urszula”, zaznacz „Wydany do pracy poza siedzibą”, stan „sprawny, z zasilaczem” | Komunikat z numerem protokołu `P/2026/…`; status Wydany; pomieszczenie Poza siedzibą; w przypisaniach „Oczekuje na potwierdzenie” |
| B5 | Technik | Kliknij numer protokołu w sekcji Przypisania | Otwiera się PDF „Protokół przekazania sprzętu” z polskimi znakami, obiema stronami i miejscami na podpisy |
| B6 | Technik | Skanuj → wpisz `WIFI:S:Biuro;;` | Pasek „Nieznany kod”, bez błędu |
| B7 | Technik | Karta `PRJ/2026/0003` → Zainstaluj → pomieszczenie „Biurowiec A / 1.01 Recepcja” | Status W użyciu, bez posiadacza |
| B8 | Technik | Karta `MON/2024/0053` → Zainstaluj → „Biurowiec A / 1.01 Recepcja” | Jak wyżej (ten monitor „zgubimy” w części E) |
| B9 | Technik | Na karcie projektora: Przenieś → spróbuj wybrać Magazyn | Odmowa z komunikatem, że sprzęt w użyciu nie może stać w Magazynie (użyj demontażu) |
| B10 | Technik | Historia na karcie projektora | Wpisy „Instalacja” i „Utworzenie (import)” z opisem zmiany słowami |

## C. Mój sprzęt i potwierdzenie odbioru (5 min, telefon)

Zaloguj się na telefonie jako Użytkownik.

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| C1 | Użytkownik | Otwórz aplikację na telefonie | Dolny pasek: Pulpit, Mój sprzęt, Skanuj (okrągły przycisk), Zgłoszenia |
| C2 | Użytkownik | Mój sprzęt | Dwa zadania „Potwierdź odbiór” (stary laptop i nowy z kroku B4) oraz trzy pozycje sprzętu |
| C3 | Użytkownik | Przy laptopie `LAP/2024/0069`: Zgłaszam niezgodność → wpisz „brak zasilacza” → wyślij | Zadanie znika; na karcie sprzętu „Zgłoszono niezgodność” z opisem |
| C4 | Użytkownik | Przy laptopie `LAP/2024/0057`: Potwierdzam odbiór | Zadanie znika; na karcie „Potwierdzone” |
| C5 | Użytkownik | Otwórz kartę swojego monitora | Nie ma numeru seryjnego ani kodu QR; jest odnośnik do protokołu |
| C6 | Technik | Pulpit | „Niezgodności przy odbiorze” wzrosło o 1 |
| C7 | Użytkownik | Wpisz w adresie `/moj-sprzet/` i dowolny ciąg znaków | Polska strona „Nie ma takiej strony” z nawigacją |

## D. Zgłoszenie awarii od początku do końca (7 min)

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| D1 | Użytkownik | Mój sprzęt → monitor `MON/2024/0049` → Zgłoś awarię → opis → wyślij | Zgłoszenie `Z/2026/006`, etap Nowe; brak przycisków obsługi |
| D2 | Użytkownik | Wróć na kartę monitora | Zniknęły przyciski „Zgłoś…”, jest „Otwarte zgłoszenie” |
| D3 | Technik | Zgłoszenia → Nowe | Na liście Z/2026/001 i Z/2026/006; licznik nowych w nagłówku |
| D4 | Technik | Otwórz Z/2026/006 → Przyjmij zgłoszenie | Etap Przyjęte; sprzęt nadal Wydany |
| D5 | Technik | Odbierz do naprawy | Etap W realizacji; status sprzętu W naprawie |
| D6 | Użytkownik | Mój sprzęt | Monitor nadal na liście, status W naprawie, miejsce Serwis IT |
| D7 | Technik | Naprawiony → potwierdź w oknie | Zamknięte: naprawiony; sprzęt wraca do Wydany, Biurowiec B / 1.11, ten sam posiadacz |
| D8 | Technik | Otwórz Z/2026/005 (zaginięcie, przyjęte) → Odnaleziony → potwierdź | Sprzęt wraca do stanu sprzed zaginięcia (Wydany) |

## E. Inwentaryzacja pomieszczenia (12 min, telefon do skanowania)

W Recepcji stoją teraz dwie rzeczy z kroków B7 i B8.

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| E1 | Technik | Inwentaryzacja → Nowa inwentaryzacja → nazwa „Recepcja, test”, zaznacz „Biurowiec A / 1.01 Recepcja”, zespół: Użytkownik Urszula → Rozpocznij | Widok sesji, postęp 0 / 2, ostrzeżenie o blokadzie ruchów |
| E2 | Technik | Otwórz kartę projektora `PRJ/2026/0003` | Komunikat „Trwa inwentaryzacja…”; nie ma przycisków Przenieś i Zdemontuj; „Zgłoś awarię” zostaje |
| E3 | Technik | Spróbuj założyć drugą sesję dla tej samej Recepcji | Odmowa: zakres nakłada się na otwartą sesję |
| E4 | Technik | Wejdź na `…/inwentaryzacja/<ta sesja>/skanuj` (dopisz `/skanuj` do adresu) | „Skanowanie niedostępne”: Technik nie jest w zespole |
| E5 | Użytkownik (telefon) | Pulpit → zadanie „Udział w inwentaryzacji” | Ekran skanowania z nazwą sesji |
| E6 | Użytkownik | Bez wyboru pomieszczenia wpisz ręcznie `PRJ/2026/0003` | „Skan nie został zapisany”: najpierw pomieszczenie |
| E7 | Użytkownik | Wybierz pomieszczenie Recepcja | Lista oczekiwana 0 / 2 z dwiema pozycjami |
| E8 | Użytkownik | Wpisz `PRJ/2026/0003` | Zielony pasek „Zgodny (fizycznie)”, dźwięk, lista 1 / 2 z ptaszkiem |
| E9 | Użytkownik | Wpisz ten sam numer jeszcze raz | Szary pasek „Już zeskanowany”, z imieniem, godziną i pokojem |
| E10 | Użytkownik | Wpisz `LAP/2024/0073` (laptop z magazynu) | Pomarańczowy pasek „Nadwyżka” |
| E11 | Użytkownik | Wpisz `LAP/2024/0057` (własny laptop) | Czerwony pasek „Niedozwolony: nie możesz potwierdzić własnego sprzętu” |
| E12 | Użytkownik | Wpisz `abc123`, potem przy tym skanie „Cofnij” | „Nieznany kod”; po cofnięciu pozycja przekreślona |
| E13 | Technik | Widok sesji (nie odświeżaj, poczekaj kilka sekund) | Postęp sam zmienia się na 1 / 2; „Do wyjaśnienia (1)” z nadwyżką; ostatnie skany |
| E14 | Technik | Zamknij sesję → okno ostrzega o 1 braku → potwierdź | Raport różnic: Braki 1, Zgodne 1, nadwyżka; „Do rozstrzygnięcia: 2” |
| E15 | Technik | Przy monitorze `MON/2024/0053`: Oznacz jako zagubiony | Pozycja rozstrzygnięta; w Zgłoszeniach nowe zaginięcie w etapie Przyjęte z opisem „Brak w inwentaryzacji…”; monitor ma status Zagubiony |
| E16 | Technik | Przy laptopie-nadwyżce: Zaktualizuj lokalizację | Laptop ma teraz pomieszczenie Recepcja |
| E17 | Technik | W raporcie: Arkusz spisu (PDF), Raport różnic (PDF), Lista pozycji (CSV) | Dwa PDF-y z polskimi znakami i miejscem na podpis Urszuli; CSV otwiera się w Excelu z poprawnymi literami i kolumnami |
| E18 | Użytkownik | Wejdź ponownie na ekran skanowania tej sesji | „Skanowanie niedostępne” (sesja zamknięta) |
| E19 | Technik | Karta projektora | Blokada zniknęła, przyciski wróciły |

## F. Osoba z zewnątrz (5 min)

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| F1 | Technik | Załóż sesję „Recepcja, audyt” dla Recepcji (zespół: Urszula). W widoku sesji: Dodaj osobę z zewnątrz → Aleksander, Audytor, `audytor@demo.example` | „Dodano do zespołu”; w składzie zespołu dopisek „z zewnątrz”. To reaktywacja istniejącego konta, więc e-mail nie przychodzi |
| F2 | Audytor | Zaloguj się | Pulpit „Moje sesje” z jedną sesją i przyciskiem Skanuj; w nawigacji tylko „Moje sesje” |
| F3 | Audytor | Skanuj → wybierz Recepcję → wpisz `PRJ/2026/0003` | „Zgodny (fizycznie)” |
| F4 | Audytor | Wpisz w adresie `/sprzet`, `/moj-sprzet`, `/zgloszenia` | Brak uprawnień albo pusta lista; żadnych danych firmy |
| F5 | Technik | Zamknij sesję | Sesja zamknięta |
| F6 | Audytor | Odśwież stronę | „Brak dostępu”: konto straciło dostęp po zamknięciu ostatniej sesji |

## G. Administracja, import, historia, wyszukiwarka (8 min)

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| G1 | Admin | Administracja → Kategorie → spróbuj usunąć „Laptopy” | Odmowa: kategoria ma sprzęt |
| G2 | Admin | Administracja → Użytkownicy → spróbuj dezaktywować Urszulę | Odmowa: osoba ma przypisany sprzęt |
| G3 | Admin | Administracja → Użytkownicy → edytuj Aleksandra Audytora (zmień firmę albo nazwisko) | Zapis bez błędu |
| G4 | Admin | Administracja → Import sprzętu → pobierz szablon, dopisz wiersz z kategorią „Tablety” i wgraj | Podgląd z błędem „Nie ma kategorii «Tablety»” przy numerze linii; brak przycisku Importuj |
| G5 | Admin | Popraw kategorię na „Laptopy”, zmień numery inwentarzowe na własne, wgraj ponownie → Importuj | „Import nr 2 zakończony”; sprzęt jest na liście, status W magazynie, w historii „Utworzenie (import)” |
| G6 | Admin | Wgraj ten sam plik jeszcze raz | Błąd „Numer inwentarzowy jest już w ewidencji” |
| G7 | Admin | Szukaj → `latitdue` (z literówką) | Wyniki z laptopami Latitude |
| G8 | Admin | Szukaj → `urszula` | W grupie Osoby: Urszula Użytkownik; kliknięcie pokazuje jej sprzęt |
| G9 | Admin | Historia → filtr „Rodzaj zdarzenia: Akcja korygująca” | Wpisy z kroków E15 i E16 z opisem zmiany i odnośnikiem do sprzętu |
| G10 | Admin | Sprzęt → zestawienia CSV „według działu” i „według osoby” | Pliki z polskimi nagłówkami; kwoty z przecinkiem |
| G11 | Admin | Karta monitora `MON/2024/0053` (Zagubiony) → sprawdź przyciski | Jest „Zlikwiduj” dopiero po zamknięciu zgłoszenia zaginięcia; przy otwartym zgłoszeniu likwidacja jest niedostępna |

## H. Sprawdzenia z telefonem i drukarką (15 min)

Tych rzeczy nie obejmują testy automatyczne, więc są najważniejsze do ręcznego sprawdzenia.

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| H1 | Technik | Sprzęt → zaznacz kilka pozycji → Drukuj naklejki; wydrukuj w skali 100% (bez dopasowania do strony) | Arkusz 3 × 8; na papierze samoprzylepnym 70 × 37 mm etykiety trafiają w pola |
| H2 | dowolny (telefon) | Zeskanuj wydrukowaną naklejkę **zwykłym aparatem telefonu** | Otwiera się aplikacja: po zalogowaniu karta sprzętu (Technik) albo „Ten sprzęt nie jest przypisany do Ciebie” (Użytkownik) |
| H3 | Technik (telefon) | Skanuj → zezwól na kamerę → skieruj na naklejkę | Karta sprzętu otwiera się bez wpisywania numeru |
| H4 | Technik (telefon) | Pomieszczenie Recepcja → Drukuj naklejkę → zeskanuj ją | Widok pomieszczenia z listą sprzętu i przyciskiem „Rozpocznij inwentaryzację tego pomieszczenia” |
| H5 | członek zespołu (telefon) | W otwartej sesji zeskanuj naklejkę pomieszczenia, potem sprzętu | Pomieszczenie ustawia się samo; wynik skanu z dźwiękiem i wibracją (wibracja nie działa na iPhonie) |
| H6 | Użytkownik (telefon) | Menu przeglądarki → Dodaj do ekranu głównego | Ikona „Ewidencja”; aplikacja otwiera się bez paska adresu |
| H7 | Admin | Administracja → Użytkownicy → Zaproś użytkownika na **prawdziwy** adres e-mail | Przychodzi wiadomość z linkiem do ustawienia hasła; po ustawieniu da się zalogować |

## I. Potwierdzenie zdalne (opcjonalnie, 10 min)

Sesja działu obejmuje cały sprzęt Księgowości (kilkadziesiąt pozycji), więc po jej zamknięciu raport
będzie miał wiele braków. Rób to na końcu.

| Nr | Kto | Co zrobić | Oczekiwany wynik |
|---|---|---|---|
| I1 | Technik | Karta `LAP/2024/0069` (laptop Urszuli poza siedzibą) → zapisz 4 ostatnie znaki numeru seryjnego i kod pod kodem QR | Numer seryjny widzi tylko obsługa |
| I2 | Admin | Nowa inwentaryzacja → zakres Dział → Księgowość, zespół: Tomasz Technik | Sesja założona |
| I3 | Technik | Widok tej sesji | **Nie ma** sekcji „Sprzęt poza siedzibą” (zgody daje tylko Admin) |
| I4 | Admin | Widok sesji → Sprzęt poza siedzibą → przy laptopie Urszuli „Zezwól na potwierdzenie zdalne” | „Zgoda przyznana: czeka na potwierdzenie posiadacza” |
| I5 | Użytkownik (telefon) | Mój sprzęt → zadanie „Potwierdź posiadanie” → wpisz kod z naklejki i **błędne** 4 znaki | „Końcówka się nie zgadza. Pozostało prób: 4” |
| I6 | Użytkownik | Wpisz poprawne 4 znaki | „Potwierdzono posiadanie sprzętu”; zadanie znika |
| I7 | Admin | Widok sesji | W „Potwierdzenia zdalne” status „potwierdzone”; potem zamknij sesję |

---

## Co zgłaszać

Dla każdego kroku, który nie dał oczekiwanego wyniku: numer kroku, konto, urządzenie i przeglądarka,
co zobaczyłeś, najlepiej zrzut ekranu. Po przejściu części H uzupełnij listę kontrolną na końcu
`docs/wdrozenie.md`.
