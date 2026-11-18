# DESIGN.md — system wizualny aplikacji

> Narzędzie pracy w stylu drukowanego raportu: jasnoszare tło, białe karty, grafitowa typografia i jeden pomarańczowy akcent. Kolor pojawia się tylko tam, gdzie niesie informację.

Inspiracja: [ventriloc.ca](https://ventriloc.ca/en/), a dokładniej pokazany tam ekran „Dashboard Overview” (kafelki KPI, karty wykresów, tabela z etykietami statusu, panel filtrów). Przejmujemy **zasady** (paleta, typografia, budowa kart), nie grafiki ani logo. Elementy strony marketingowej (nagłówek 66 px, pasek logotypów, karty z asymetrycznym rogiem) nas nie dotyczą.

Wymagania funkcjonalne mają pierwszeństwo przed stylem: `../Inzynierka_LateX/materialy/projekt-systemu.md` (§9.4 kolory wyników skanu, §17 mobile-first).

## 1. Zasady

1. **95% achromatycznie.** Tło, karty, tekst i obramowania są w szarościach. Pomarańcz (Ember) to akcent: aktywna pozycja nawigacji, ikona, linia wykresu, podkreślenie linku.
2. **Kolor = stan.** Zielony, żółty, pomarańczowy i czerwony występują wyłącznie jako sygnał stanu (wynik skanu, status, błąd formularza). Nigdy jako dekoracja.
3. **Głębia z kontrastu powierzchni.** Biała karta na tle `#f5f5f5` z cienką ramką. Bez cieni; wyjątkiem są warstwy nad treścią (dialog, menu, toast).
4. **Najpierw telefon** dla skanowania, „Mój sprzęt”, zgłoszeń i sesji. Administracja i raporty najpierw pod komputer, ale używalne na telefonie.
5. **Stan nigdy samym kolorem.** Każdy sygnał ma też etykietę tekstową i ikonę (dostępność, wydruk w szarościach).

## 2. Kolory

### Neutralne i akcent

| Token | Wartość | Rola |
|---|---|---|
| `--color-graphite` | `#202020` | tekst główny, nagłówki, przycisk główny |
| `--color-steel` | `#4d4d4d` | tekst drugorzędny, opisy |
| `--color-slate` | `#6f6f6f` | tekst pomocniczy, etykiety pól, placeholdery |
| `--color-mist` | `#e8e8e8` | ramki kart, linie tabel, separatory |
| `--color-ash` | `#efefef` | tło nagłówka tabeli, pigułka nawigacji, wiersz po najechaniu |
| `--color-fog` | `#f5f5f5` | **tło strony** |
| `--color-canvas` | `#ffffff` | **tło kart**, pól formularza, dialogów |
| `--color-ivory` | `#ebe6dd` | ciepłe tło wyróżnionych bloków i neutralnych etykiet |
| `--color-ember` | `#ff682c` | akcent: ikony, linie wykresów, aktywna nawigacja, fokus |
| `--color-ember-text` | `#c2410c` | pomarańczowy **tekst** na jasnym tle (Ember ma za mały kontrast) |
| `--color-ember-tint` | `#ffefe8` | tło ikon w kafelkach, wypełnienie pod linią wykresu |
| `--color-brass` | `#816729` | drugi akcent: druga seria wykresu, podtytuły, etykieta „aktywny” |

`--color-slate` jest ciemniejszy niż w pierwowzorze (`#828282`), żeby mały tekst spełniał kontrast 4,5:1 na białym tle.

### Kolory stanu (wyjątek funkcjonalny)

Każdy stan ma kolor główny (ikona, ramka, tekst) i tło.

| Stan | Główny | Tło | Wynik skanu (§9.4) | Inne użycia |
|---|---|---|---|---|
| sukces | `#2f7d4f` | `#e6f2ea` | zgodny, zgodny zdalnie | potwierdzony odbiór |
| uwaga | `#8a6500` | `#fbf1cf` | w innym pomieszczeniu, podejrzany | niepotwierdzony odbiór, W naprawie |
| nadwyżka | `#c2410c` | `#ffefe8` | nadwyżka | Do likwidacji |
| błąd | `#b3261e` | `#fbe9e7` | nieznany kod, niedozwolony | Zagubiony, błąd walidacji, akcja nieodwracalna |
| neutralny | `#4d4d4d` | `#efefef` | już zeskanowany | W magazynie, Zlikwidowany, zamknięte |
| informacja | `#816729` | `#ebe6dd` | — | Wydany, W użyciu, otwarta sesja |

Statusy sprzętu celowo korzystają głównie z neutralnego i informacji. Ostre kolory zostają dla sytuacji wymagających reakcji.

Nie dodajemy niebieskiego ani fioletu. Linki są grafitowe z pomarańczowym podkreśleniem.

## 3. Typografia

| Rola | Krój | Uwagi |
|---|---|---|
| Nagłówki stron, nawigacja, przyciski | **Inter Tight** 400, `letter-spacing: -0.02em` | darmowy zamiennik płatnego PolySans; nagłówków stron nie pogrubiamy |
| Tekst, formularze, tabele, tytuły kart, liczby | **Inter** 400 / 500 / 600 | liczby w tabelach i kafelkach: `font-variant-numeric: tabular-nums` |
| Numery inwentarzowe, kody QR | krój o stałej szerokości (`ui-monospace`) | łatwiejsze porównywanie znak po znaku |

Oba kroje ładujemy przez `next/font/google` (podzbiór `latin-ext` dla polskich znaków).

| Token | Rozmiar / interlinia | Użycie |
|---|---|---|
| `text-page` | 32 / 38 px, Inter Tight 400 (telefon: 26 / 32) | tytuł strony |
| `text-section` | 20 / 26 px, Inter Tight 400 | tytuł sekcji |
| `text-card` | 16 / 22 px, Inter 600 | tytuł karty |
| `text-kpi` | 28 / 32 px, Inter 600 | liczba w kafelku |
| `text-body` | 15 / 22 px, Inter 400 (telefon: 16 px) | tekst, pola formularza |
| `text-label` | 13 / 18 px, Inter 500 | etykiety pól, nagłówki tabel |
| `text-caption` | 12 / 16 px, Inter 400 | podtytuły kart, metadane |

Pola formularza na telefonie mają co najmniej 16 px, inaczej Safari na iOS powiększa stronę po dotknięciu pola.

## 4. Odstępy, promienie, układ

- **Siatka odstępów:** 4, 8, 12, 16, 20, 24, 32, 40, 64 px. Odstęp między kartami 20 px (telefon: 12 px).
- **Wnętrze karty:** 20 px (telefon: 16 px). Kafelek KPI: 16 px.
- **Szerokość treści:** do 1200 px, wyśrodkowana. Marginesy boczne: 16 px telefon, 24 px tablet, 32 px komputer.
- **Punkty łamania:** domyślne Tailwind (`sm` 640, `md` 768, `lg` 1024). Panel filtrów i pełna nawigacja od `lg`.
- **Cel dotyku:** co najmniej 44 × 44 px.

| Element | Promień |
|---|---|
| karta, dialog, pole formularza | 8 px |
| przycisk, etykieta statusu | 20 px (pigułka) |
| pigułka nawigacji, awatar, tło ikony | pełny |
| wewnętrzne elementy (zaznaczenie, podpowiedź) | 4 px |

## 5. Komponenty

Budujemy na shadcn/ui i nadpisujemy jego zmienne tokenami z tego pliku (sekcja 7).

**Przyciski.** Wysokość 40 px (telefon: 44 px), pigułka 20 px, Inter Tight 15 px, dopełnienie poziome 20 px.
- główny: tło Graphite, tekst biały; jeden na widok,
- drugorzędny: przezroczysty, ramka 1 px Graphite,
- tekstowy: bez ramki, z szewronem (`Zobacz wszystkie ›`),
- niebezpieczny: ramka i tekst w kolorze błędu; wypełnienie dopiero w dialogu potwierdzenia.
- Pomarańcz nigdy nie jest tłem przycisku.

**Karta.** Tło białe, ramka 1 px Mist, promień 8 px, bez cienia. Nagłówek: tytuł (`text-card`) i podtytuł (`text-caption`, Slate), pod nim linia 1 px Mist, potem treść.

**Kafelek KPI** (dashboardy). Etykieta (`text-label`, Steel) u góry po lewej, okrągła ikona 36 px na tle Ember-tint / Ivory / Ash u góry po prawej, liczba (`text-kpi`), pod spodem krótki kontekst (`text-caption`), np. „w tym 12 wolnych”. Cztery w rzędzie na komputerze, dwa na telefonie. Cały kafelek jest linkiem do przefiltrowanej listy.

**Tabela.** Nagłówek: `text-label`, Slate, tło Ash. Wiersze 48 px, linia 1 px Mist, bez pasków zebry. Liczby do prawej. Na telefonie tabela zamienia się w listę kart (nazwa, numer inwentarzowy, etykieta statusu).

**Etykieta statusu.** Pigułka: `text-caption` 500, dopełnienie 2 × 10 px, kolory z tabeli stanów, poprzedzona kropką 6 px w kolorze głównym.

**Panel filtrów.** Na komputerze kolumna 240 px po lewej od listy (etykieta nad polem, pola na pełną szerokość). Na telefonie przycisk „Filtry” otwiera panel od dołu.

**Nawigacja.** Komputer: pasek górny z nazwą systemu po lewej, pozycjami w pigułce Ash pośrodku i menu użytkownika po prawej; aktywna pozycja ma białe tło. Telefon: dolny pasek z maksymalnie pięcioma pozycjami, „Skanuj” pośrodku jako okrągły grafitowy przycisk.

**Formularze.** Etykieta nad polem, pole 40 px (telefon: 44 px), ramka 1 px Mist, promień 8 px. Fokus: obwódka 2 px Ember. Błąd: ramka i komunikat pod polem w kolorze błędu.

**Wykresy** (dashboardy). Cienka linia 1,5 px, pierwsza seria Ember z wypełnieniem Ember-tint, druga Brass, trzecia Slate. Siatka pozioma Mist, osie bez linii, podpisy `text-caption`. Najwyżej trzy serie.

**Ekran skanowania** (telefon). Od góry: bieżący pokój i licznik „9 / 12”, podgląd kamery (promień 8 px), **pasek wyniku** na pełną szerokość o wysokości co najmniej 72 px (tło i ikona w kolorze stanu, wynik pogrubiony, pod nim szczegół, np. „Zapisany w 2.15, znaleziony w 2.14”), pole ręcznego wpisania numeru, lista oczekiwana z ptaszkami. Pasek wyniku to jedyne miejsce w aplikacji, gdzie kolor stanu wypełnia dużą powierzchnię.

**Puste stany.** Jedno zdanie Steel i jeden przycisk. Bez ilustracji.

## 6. Czego nie robimy

- cieni na kartach i przyciskach,
- pogrubionych nagłówków stron,
- pomarańczowych przycisków i dużych pomarańczowych powierzchni,
- kolorów spoza tabel z sekcji 2,
- ikon innych niż cienkie, jednoliniowe (lucide-react, grubość 1,5),
- animacji dłuższych niż 200 ms; przy `prefers-reduced-motion` wyłączamy je całkiem,
- trybu ciemnego (poza zakresem projektu).

## 7. Tokeny (Tailwind v4)

```css
@theme {
  --color-graphite: #202020;
  --color-steel: #4d4d4d;
  --color-slate: #6f6f6f;
  --color-mist: #e8e8e8;
  --color-ash: #efefef;
  --color-fog: #f5f5f5;
  --color-canvas: #ffffff;
  --color-ivory: #ebe6dd;
  --color-ember: #ff682c;
  --color-ember-text: #c2410c;
  --color-ember-tint: #ffefe8;
  --color-brass: #816729;

  --color-ok: #2f7d4f;
  --color-ok-bg: #e6f2ea;
  --color-warn: #8a6500;
  --color-warn-bg: #fbf1cf;
  --color-surplus: #c2410c;
  --color-surplus-bg: #ffefe8;
  --color-danger: #b3261e;
  --color-danger-bg: #fbe9e7;

  --font-heading: var(--font-inter-tight), ui-sans-serif, system-ui, sans-serif;
  --font-sans: var(--font-inter), ui-sans-serif, system-ui, sans-serif;

  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-pill: 20px;
}
```

Mapowanie na zmienne shadcn/ui: `--background` = Fog, `--card` i `--popover` = Canvas, `--foreground` = Graphite, `--primary` = Graphite, `--primary-foreground` = Canvas, `--secondary` i `--muted` = Ash, `--muted-foreground` = Slate, `--accent` = Ash, `--border` i `--input` = Mist, `--ring` = Ember, `--destructive` = `#b3261e`, `--radius` = 8 px.

## 8. Zrzuty ekranu do pracy

Zrzuty do `../Inzynierka_LateX/grafika/d1/` robimy w szerokości 1280 px (komputer) lub 390 px (telefon), na danych demonstracyjnych. Wytyczne pracy dopuszczają kolor na zrzutach ekranu; diagramy i wykresy w tekście pracy pozostają w odcieniach szarości.
