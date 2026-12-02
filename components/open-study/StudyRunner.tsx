'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import {
  beginMethodAction, checkAction, finishAppAction, finishManualAction, hiddenAction, runViewAction, submitSurveyAction,
} from '@/app/b/actions';
import { ScanFeedback } from '@/components/session/ScanFeedback';
import { Button } from '@/components/ui/button';
import { formatDuration } from '@/lib/format';
import type { Result } from '@/server/actions';
import type { Method, RunView } from '@/server/services/open-study';
import { InstructionPanel } from './InstructionPanel';

type Props = {
  initial: RunView;
  /** Kody QR jako SVG: klucz to numer pozycji, `phone` (adres skanera) albo `room`. */
  qr: Record<string, string>;
  statements: readonly string[];
  preferences: readonly string[];
};

// Co sekundę: komputer ma szybko zauważyć, że telefon zeskanował kod pomieszczenia.
const POLL_MS = 1000;
const fieldClass = 'w-full rounded-lg border border-input bg-card p-3 font-mono text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Qr({ svg, label, size }: { svg: string; label: string; size: string }) {
  // SVG pochodzi z biblioteki qrcode uruchomionej na serwerze na naszych własnych numerach.
  return <span role="img" aria-label={label} className={`block bg-white ${size} [&>svg]:size-full`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Stations({ stations, qr, big = false, scrollHint = false }: { stations: RunView['appStations']; qr?: Record<string, string>; big?: boolean; scrollHint?: boolean }) {
  return (
    <>
      {stations.map((group, index) => (
        // Jedno stanowisko zajmuje prawie cały ekran: przewinięcie zastępuje przejście do kolejnego miejsca.
        <section key={index} id={`stanowisko-${index + 1}`} className="flex min-h-[85vh] flex-col justify-center gap-5 border-b border-mist py-8">
          <h3 className="text-center text-[15px] text-steel">Stanowisko {index + 1} z {stations.length}</h3>
          <ul className="grid grid-cols-3 gap-4">
            {group.map((item) => (
              <li key={item.number} className="flex flex-col items-center gap-2 rounded-lg border border-mist bg-canvas p-3 text-center">
                {qr && <Qr svg={qr[item.number] ?? ''} label={`Kod QR ${item.number}`} size={big ? 'size-60 xl:size-72' : 'size-44 xl:size-56'} />}
                <span className={qr ? 'font-mono text-[14px]' : 'font-mono text-xl'}>{item.number}</span>
                <span className="text-[13px] text-steel">{item.name}</span>
              </li>
            ))}
          </ul>
          {scrollHint && index === 0 && stations.length > 1 && (
            // Tylko przy pierwszym stanowisku: dalej uczestnik już wie, że sprzęt jest niżej.
            <div className="flex flex-col items-center gap-3 text-center">
              <p className="text-[17px] font-semibold">Zaznaczone? Przewiń w dół do stanowiska 2</p>
              <p className="text-[14px] text-steel">Stanowisk jest {stations.length}. Każde następne jest niżej na stronie.</p>
              <button
                type="button"
                aria-label="Przewiń do stanowiska 2"
                onClick={() => document.getElementById('stanowisko-2')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                className="scroll-hint grid size-12 place-items-center rounded-full bg-graphite text-canvas"
              >
                <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14M5 12l7 7 7-7" />
                </svg>
              </button>
            </div>
          )}
        </section>
      ))}
    </>
  );
}

/** Przełącznik rozmiaru kodów: większy kod łatwiej złapać aparatem z większej odległości. */
function SizeToggle({ big, onChange }: { big: boolean; onChange: (v: boolean) => void }) {
  return (
    <Button type="button" size="sm" variant="outline" aria-pressed={big} onClick={() => onChange(!big)}>
      {big ? 'Zmniejsz kody' : 'Powiększ kody'}
    </Button>
  );
}

/** Pytanie z kilkoma odpowiedziami do wyboru (jedna). */
function Choice<T extends string | number>({ legend, name, options, value, onChange, hint }: {
  legend: string; name: string; options: readonly T[]; value: T | null; onChange: (v: T) => void; hint?: string;
}) {
  return (
    <fieldset className="rounded-lg border border-mist bg-canvas p-4">
      <legend className="float-left mb-1 w-full text-[15px]">{legend}</legend>
      {hint && <p className="clear-both mb-2 text-[13px] text-steel">{hint}</p>}
      <div className="clear-both flex flex-wrap gap-2 pt-2">
        {options.map((option) => (
          <label
            key={option}
            className={`grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-[22px] border px-4 text-[15px] ${
              value === option ? 'border-graphite bg-graphite text-canvas' : 'border-mist'
            }`}
          >
            <input
              type="radio" name={name} className="sr-only" checked={value === option}
              aria-label={`${legend} ${option}`} onChange={() => onChange(option)}
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const RATINGS = [1, 2, 3, 4, 5] as const;

export function StudyRunner({ initial, qr, statements, preferences }: Props) {
  const [view, setView] = useState(initial);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const [checked, setChecked] = useState(() => new Set(initial.checked));
  const [missing, setMissing] = useState('');
  const [extra, setExtra] = useState('');
  const [sus, setSus] = useState<number[]>(() => Array(statements.length).fill(0));
  const [comment, setComment] = useState('');
  const [big, setBig] = useState(false);
  const [preferred, setPreferred] = useState<string | null>(null);
  const [preferredLarge, setPreferredLarge] = useState<string | null>(null);
  const [easeManual, setEaseManual] = useState<number | null>(null);
  const [easeApp, setEaseApp] = useState<number | null>(null);
  const { id, phase } = view;

  const apply = useCallback((result: Result<RunView>) => {
    if (result.ok) {
      setError('');
      setView(result.data);
      window.scrollTo({ top: 0 });
    } else setError(result.message);
  }, []);
  const act = (fn: () => Promise<Result<RunView>>) => startTransition(async () => apply(await fn()));

  // Postęp telefonu (połączenie, próba, liczba skanów) widać na komputerze dzięki odpytywaniu.
  useEffect(() => {
    if (phase !== 'connect' && phase !== 'app') return;
    const timer = setInterval(async () => {
      const result = await runViewAction(id);
      if (result.ok) setView((current) => (current.phase === phase ? result.data : current));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [id, phase]);

  // Opuszczenie karty w trakcie pomiaru zostaje odnotowane przy wyniku.
  useEffect(() => {
    if (phase !== 'manual' && phase !== 'app') return;
    const onChange = () => { if (document.hidden) void hiddenAction(id); };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [id, phase]);

  function toggle(number: string) {
    const next = new Set(checked);
    const value = !next.has(number);
    if (value) next.add(number);
    else next.delete(number);
    setChecked(next);
    void checkAction(id, number, value).then((result) => { if (!result.ok) setError(result.message); });
  }

  const begin = (method: Method) => act(() => beginMethodAction(id, method));
  const order = view.manualFirst ? ['ręczny', 'aplikacją'] : ['aplikacją', 'ręczny'];

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 md:px-6 lg:flex lg:gap-6">
      <InstructionPanel phase={phase} />
      <div className="min-w-0 flex-1">
      {error && <p role="alert" className="mb-4 rounded-lg border border-destructive bg-danger-bg p-3 text-[15px] text-destructive">{error}</p>}

      {phase === 'connect' && (
        <div className="mx-auto grid max-w-3xl gap-8">
          <header>
            <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Krok 1 z 4: połącz telefon</h1>
            <p className="mt-1 text-[15px] text-steel">
              Wykonasz ten sam spis dwa razy: raz ręcznie na arkuszu, raz naszą aplikacją w telefonie. Oceniamy aplikację;
              spis ręczny jest punktem odniesienia. Twoja kolejność: spis {order[0]}, potem spis {order[1]}.
            </p>
          </header>
          <section className="flex flex-wrap items-center gap-6 rounded-lg border border-mist bg-canvas p-5">
            <Qr svg={qr.phone} label="Kod QR otwierający skaner w telefonie" size="size-48" />
            <div className="grid gap-2 text-[15px]">
              <p className="font-semibold">Zeskanuj ten kod aparatem telefonu</p>
              <p className="text-steel">Telefon otworzy skaner. Zezwól na użycie kamery.</p>
              <p role="status" className={view.phoneConnected ? 'font-medium text-ok' : 'text-steel'}>
                {view.phoneConnected ? 'Telefon połączony' : 'Czekam na telefon…'}
              </p>
            </div>
          </section>
          <section className="rounded-lg border border-mist bg-canvas p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="text-[15px] font-semibold">Próba: zeskanuj skanerem w telefonie te trzy kody</p>
              <SizeToggle big={big} onChange={setBig} />
            </div>
            <p role="status" className="mb-3 text-[15px] text-steel">Zeskanowano {view.practiceScanned} z 3. Po trzecim kodzie badanie przejdzie dalej.</p>
            <ul className="mb-4 list-disc space-y-1 rounded-lg bg-ash py-3 pr-4 pl-8 text-[14px] text-steel">
              <li>Trzymaj telefon prosto do ekranu, 15–25 cm od kodu. Kod ma się zmieścić w ramce.</li>
              <li>Kod się nie łapie po kilku sekundach? Powoli przybliż albo oddal telefon.</li>
              <li>Nadal nic? Kliknij Powiększ kody albo zwiększ jasność ekranu.</li>
              <li>Po udanym skanie telefon zawibruje i pokaże zielony pasek. Od razu skanuj następny kod.</li>
            </ul>
            <ul className="grid grid-cols-3 gap-4">
              {view.practice.map((item) => (
                <li key={item.number} className="flex flex-col items-center gap-2 text-center">
                  <Qr svg={qr[item.number]} label={`Kod próbny ${item.number}`} size={big ? 'size-60' : 'size-44'} />
                  <span className="font-mono text-[14px]">{item.number}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {phase === 'manual-intro' && (
        <div className="mx-auto grid max-w-2xl gap-5 py-8">
          <header>
            <p className="text-[13px] font-medium tracking-wide text-steel uppercase">Punkt odniesienia</p>
            <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Spis ręczny</h1>
            <p className="mt-1 text-[15px] text-steel">
              Tak wygląda spis bez systemu: lista na kartce i odhaczanie. Arkusz na ekranie zastępuje kartkę.
              Tej części nie oceniamy, służy do porównania z aplikacją.
            </p>
          </header>
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-steel">
            <li>Sprzęt jest pokazany na stanowiskach, po trzy pozycje. Do następnego stanowiska przewijasz stronę.</li>
            <li>Obok jest arkusz: lista sprzętu, który powinien być w pomieszczeniu. Każdą znalezioną pozycję zaznaczasz.</li>
            <li>Na końcu wpisujesz pod arkuszem dwie rzeczy: sprzęt spoza listy i sprzęt, którego brakuje.</li>
          </ol>
          <div className="grid gap-3 rounded-lg border border-mist bg-canvas p-4 text-[14px]">
            <p className="font-semibold">Dwa rodzaje różnic, których szukasz</p>
            <p><span className="font-semibold">Nadwyżka:</span> sprzęt stoi w pomieszczeniu, ale jego numeru nie ma na arkuszu. Wpisz numer w polu „Sprzęt, którego nie ma na arkuszu”.</p>
            <p><span className="font-semibold">Brak:</span> numer jest na arkuszu, ale takiego sprzętu nie ma na żadnym stanowisku. Po przejściu wszystkich stanowisk zostanie niezaznaczony. Wpisz go w polu „Wynik spisu: brakuje”.</p>
            <table aria-label="Przykład arkusza" className="w-full border-collapse text-[13px]">
              <tbody>
                {[['INW/0/01', 'Laptop', true, 'znaleziony na stanowisku'], ['INW/0/02', 'Monitor', false, 'nigdzie go nie ma: brak'], ['INW/0/03', 'Drukarka', true, 'znaleziona na stanowisku']].map(([number, name, found, note]) => (
                  <tr key={String(number)} className={found ? 'bg-ash' : undefined}>
                    <td className="border border-graphite px-2 py-0.5 font-mono">{number}</td>
                    <td className="border border-graphite px-2 py-0.5">{name}</td>
                    <td className="w-10 border border-graphite text-center">{found ? '☑' : '☐'}</td>
                    <td className="border border-graphite px-2 py-0.5 text-steel">{note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[14px] text-steel">Szukaj numerów wzrokiem, bez wyszukiwania w przeglądarce. Czas liczy się od kliknięcia Start.</p>
          <Button className="h-11 justify-self-start" disabled={pending} onClick={() => begin('manual')}>Start</Button>
        </div>
      )}

      {phase === 'app-intro' && (
        <div className="mx-auto grid max-w-2xl gap-5 py-8">
          <header>
            <p className="text-[13px] font-medium tracking-wide text-steel uppercase">Oceniany system</p>
            <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Spis naszą aplikacją</h1>
            <p className="mt-1 text-[15px] text-steel">
              To jest system, który oceniamy: zamiast odhaczać na liście, skanujesz kody telefonem.
              Niczego nie zapisujesz, braki i nadwyżki aplikacja ustala sama.
            </p>
          </header>
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-steel">
            <li>Weź telefon z otwartym skanerem.</li>
            <li>Zeskanuj kod pomieszczenia: pierwszy, duży kod na stronie.</li>
            <li>Zeskanuj kod każdej pozycji na każdym stanowisku. Do następnego stanowiska przewijasz stronę.</li>
            <li>Po ostatnim stanowisku kliknij Zakończ spis aplikacją.</li>
          </ol>
          <div className="grid gap-3 rounded-lg border border-mist bg-canvas p-4">
            <p className="text-[15px] font-semibold">Co zobaczysz w telefonie po skanie i co wtedy robić</p>
            {([
              ['MATCH', 'Zgodny', 'Sprzęt jest na liście tego pomieszczenia. Skanuj następny kod.'],
              ['SURPLUS', 'Nie ma na liście tego pomieszczenia', 'Sprzęt stoi tu, choć nie powinien. To nie Twój błąd: aplikacja to zapisała. Skanuj dalej.'],
              ['ALREADY_SCANNED', '', 'Ten kod był już zaliczony. Nic się nie psuje, skanuj następny.'],
              ['UNKNOWN_CODE', '', 'Aparat złapał coś innego niż kod z badania. Spróbuj jeszcze raz albo wpisz numer spod kodu.'],
            ] as const).map(([result, message, action]) => (
              <div key={result} className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <ScanFeedback view={{ kind: 'scan', result, message, equipment: result === 'UNKNOWN_CODE' ? undefined : { id: 'x', name: 'Monitor Dell U2723QE', inventoryNumber: 'INW/2/07' } }} />
                <p className="text-[14px] text-steel">{action}</p>
              </div>
            ))}
            <p className="text-[14px] text-steel">
              <span className="font-semibold text-graphite">Brak</span> nie pojawia się w telefonie: sprzęt z listy, którego nie zeskanujesz,
              aplikacja sama wykaże jako brak po zakończeniu spisu.
            </p>
          </div>
          <p className="text-[14px] text-steel">
            Kod się nie łapie? Przybliż albo oddal telefon, a na stronie spisu użyj przycisku Powiększ kody. Czas liczy się od kliknięcia Start.
          </p>
          <Button className="h-11 justify-self-start" disabled={pending} onClick={() => begin('app')}>Start</Button>
        </div>
      )}

      {phase === 'manual' && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(24rem,30rem)]">
          <div>
            <h1 className="font-heading text-[22px] tracking-[-0.02em]">Spis ręczny: przewijaj stanowiska i zaznaczaj na arkuszu</h1>
            <Stations stations={view.manualStations} scrollHint />
            <p className="py-10 text-center text-[15px] text-steel">Koniec pomieszczenia. Uzupełnij pola pod arkuszem i zakończ spis.</p>
          </div>
          <div className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto">
            <table className="w-full border-collapse bg-canvas text-[13px]">
              <thead>
                <tr>{['Nr inwentarzowy', 'Nazwa', 'Jest'].map((h) => <th key={h} className="border border-graphite px-2 py-1 text-left">{h}</th>)}</tr>
              </thead>
              <tbody>
                {view.sheet.map((row) => (
                  <tr key={row.number} className={checked.has(row.number) ? 'bg-ash' : undefined}>
                    <td className="border border-graphite px-2 py-0.5 font-mono">{row.number}</td>
                    <td className="border border-graphite px-2 py-0.5">{row.name}</td>
                    <td className="w-12 border border-graphite text-center">
                      <input type="checkbox" aria-label={`Jest: ${row.number}`} className="size-5 align-middle" checked={checked.has(row.number)} onChange={() => toggle(row.number)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 grid gap-3">
              <label className="grid gap-1 text-[14px] font-medium">
                Sprzęt, którego nie ma na arkuszu (wpisz numery)
                <textarea rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} className={fieldClass} />
              </label>
              <label className="grid gap-1 text-[14px] font-medium">
                Wynik spisu: brakuje (wpisz numery niezaznaczone)
                <textarea rows={2} value={missing} onChange={(e) => setMissing(e.target.value)} className={fieldClass} />
              </label>
              <Button className="h-11" disabled={pending} onClick={() => act(() => finishManualAction(id, missing, extra))}>
                Zakończ spis ręczny
              </Button>
            </div>
          </div>
        </div>
      )}

      {phase === 'app' && (
        <div className="mx-auto max-w-4xl">
          <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-b border-mist bg-canvas px-4 py-3">
            <h1 className="font-heading text-[20px] tracking-[-0.02em]">Spis naszą aplikacją</h1>
            <span className="flex flex-wrap items-center gap-3">
              <p role="status" className="text-[15px] text-steel">
                {view.roomScanned ? `Zeskanowano pozycji: ${view.scanned}` : 'Zeskanuj kod pomieszczenia'}
              </p>
              <SizeToggle big={big} onChange={setBig} />
            </span>
          </div>
          <section className="flex min-h-[70vh] flex-col items-center justify-center gap-4 border-b border-mist">
            {view.roomScanned ? (
              // Po skanie pomieszczenia kod znika, a strona wyraźnie kieruje w dół do sprzętu.
              <div role="status" className="flex flex-col items-center gap-4 text-center">
                <p className="rounded-[20px] bg-ok-bg px-4 py-1.5 text-[15px] font-semibold text-ok">Pomieszczenie zeskanowane</p>
                <p className="font-heading text-[28px] tracking-[-0.02em]">Teraz przewiń w dół do stanowiska 1</p>
                <p className="text-[15px] text-steel">Sprzęt jest niżej, po trzy pozycje na stanowisko.</p>
                <button
                  type="button"
                  aria-label="Przewiń do stanowiska 1"
                  onClick={() => document.getElementById('stanowisko-1')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  className="scroll-hint grid size-16 place-items-center rounded-full bg-graphite text-canvas"
                >
                  <svg aria-hidden viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 5v14M5 12l7 7 7-7" />
                  </svg>
                </button>
              </div>
            ) : (
              <>
                <p className="text-[15px] text-steel">Kod pomieszczenia: zeskanuj go jako pierwszy</p>
                <Qr svg={qr.room} label="Kod QR pomieszczenia" size={big ? 'size-80' : 'size-56'} />
                <p className="text-[15px] text-steel">Po zeskanowaniu przewiniesz w dół do pierwszego stanowiska</p>
              </>
            )}
          </section>
          <Stations stations={view.appStations} qr={qr} big={big} />
          <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
            <p className="text-[15px] text-steel">Koniec pomieszczenia.</p>
            <Button className="h-11" disabled={pending} onClick={() => act(() => finishAppAction(id))}>Zakończ spis aplikacją</Button>
          </div>
        </div>
      )}

      {phase === 'survey' && (
        <form
          className="mx-auto grid max-w-2xl gap-6 py-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (!preferred || !preferredLarge || !easeManual || !easeApp) return;
            act(() => submitSurveyAction(id, { sus, preferred, preferredLarge, easeManual, easeApp, comment }));
          }}
        >
          <header>
            <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em]">Krok 4 z 4: ankieta</h1>
            <p className="mt-1 text-[15px] text-steel">
              Wykonałeś lub wykonałaś ten sam spis dwiema metodami. Spis ręczny na arkuszu pokazywał, jak robi się to bez systemu.
              Spis aplikacją w telefonie to nasz system, który chcemy ocenić. Nie ma dobrych ani złych odpowiedzi.
            </p>
          </header>

          <section className="grid gap-4">
            <h2 className="text-[17px] font-semibold">Część 1 z 3: porównanie obu metod</h2>
            <Choice legend="Która metoda była dla Ciebie wygodniejsza?" name="preferred" options={preferences} value={preferred} onChange={setPreferred} />
            <Choice
              legend="Którą metodą wolałbyś lub wolałabyś spisać 300 sztuk sprzętu w firmie?" name="preferred-large"
              options={preferences} value={preferredLarge} onChange={setPreferredLarge}
            />
            <Choice
              legend="Jak trudny był spis ręczny na arkuszu?" hint="1: bardzo łatwy, 5: bardzo trudny" name="ease-manual"
              options={RATINGS} value={easeManual} onChange={setEaseManual}
            />
            <Choice
              legend="Jak trudny był spis aplikacją w telefonie?" hint="1: bardzo łatwy, 5: bardzo trudny" name="ease-app"
              options={RATINGS} value={easeApp} onChange={setEaseApp}
            />
          </section>

          <section className="grid gap-4">
            <div>
              <h2 className="text-[17px] font-semibold">Część 2 z 3: ocena aplikacji do skanowania</h2>
              <p className="mt-1 text-[15px] text-steel">
                Poniższe stwierdzenia dotyczą wyłącznie aplikacji w telefonie, którą skanowałeś lub skanowałaś kody.
                Nie oceniaj arkusza ani tej strony z pytaniami. 1: zdecydowanie się nie zgadzam, 5: zdecydowanie się zgadzam.
              </p>
            </div>
            {statements.map((statement, index) => (
              <fieldset key={statement} className="rounded-lg border border-mist bg-canvas p-4">
                <legend className="float-left mb-3 w-full text-[15px]">{index + 1}. {statement}</legend>
                <div className="clear-both flex items-center gap-2">
                  <span className="hidden text-[12px] text-steel sm:block">nie zgadzam się</span>
                  {RATINGS.map((value) => (
                    <label
                      key={value}
                      className={`grid size-11 cursor-pointer place-items-center rounded-full border text-[15px] ${
                        sus[index] === value ? 'border-graphite bg-graphite text-canvas' : 'border-mist'
                      }`}
                    >
                      <input
                        type="radio" name={`sus-${index}`} value={value} className="sr-only" checked={sus[index] === value}
                        aria-label={`Stwierdzenie ${index + 1}: ocena ${value}`}
                        onChange={() => setSus((current) => current.map((v, i) => (i === index ? value : v)))}
                      />
                      {value}
                    </label>
                  ))}
                  <span className="hidden text-[12px] text-steel sm:block">zgadzam się</span>
                </div>
              </fieldset>
            ))}
          </section>

          <section className="grid gap-3">
            <h2 className="text-[17px] font-semibold">Część 3 z 3: Twoje uwagi</h2>
            <label className="grid gap-1 text-[15px]">
              Co sprawiło Ci największą trudność w spisie aplikacją i co warto w niej poprawić? (nieobowiązkowe)
              <textarea rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} className={fieldClass.replace('font-mono ', '')} />
            </label>
          </section>

          <Button
            type="submit" className="h-11 justify-self-start"
            disabled={pending || sus.some((v) => v === 0) || !preferred || !preferredLarge || !easeManual || !easeApp}
          >
            {pending ? 'Wysyłanie…' : 'Prześlij wynik'}
          </Button>
        </form>
      )}

      {phase === 'done' && view.summary && (
        <div className="mx-auto grid max-w-2xl gap-6 py-10">
          <header className="text-center">
            <h1 className="font-heading text-[30px] tracking-[-0.02em]">Dziękujemy, wynik jest zapisany</h1>
            <p className="mt-2 text-[15px] text-steel">
              Twój udział realnie pomaga nam w pracy dyplomowej. Poniżej Twój wynik i miejsce na tle innych uczestników.
            </p>
          </header>
          <dl className="grid grid-cols-2 gap-3">
            {[
              ['Spis ręczny', view.summary.manualSeconds === null ? '—' : formatDuration(view.summary.manualSeconds * 1000)],
              ['Spis aplikacją', view.summary.appSeconds === null ? '—' : formatDuration(view.summary.appSeconds * 1000)],
              ['Pomyłki w spisie ręcznym', String(view.summary.manualErrors)],
              ['Pomyłki w spisie aplikacją', String(view.summary.appErrors)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-mist bg-canvas p-4">
                <dt className="text-[13px] text-steel">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {view.summary.manualSeconds !== null && view.summary.appSeconds !== null && view.summary.appSeconds < view.summary.manualSeconds && (
            <p className="rounded-lg bg-ok-bg p-4 text-center text-[15px] text-ok">
              Aplikacją spisałeś lub spisałaś pomieszczenie {(view.summary.manualSeconds / Math.max(view.summary.appSeconds, 1)).toFixed(1).replace('.', ',')} raza szybciej niż ręcznie.
            </p>
          )}

          {view.ranking && (
            <section className="grid gap-4">
              <div>
                <h2 className="text-[19px] font-semibold">Ranking</h2>
                <p className="text-[14px] text-steel">Najpierw liczy się poprawność spisu, potem czas. Ranking jest anonimowy.</p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {([['Spis aplikacją', view.ranking.app], ['Spis ręczny', view.ranking.manual]] as const).map(([name, ranking]) => (
                  <div key={name} className="rounded-lg border border-mist bg-canvas p-4">
                    <p className="text-[13px] text-steel">{name}</p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums">
                      {ranking.place}. miejsce <span className="text-[15px] font-normal text-steel">na {ranking.total}</span>
                    </p>
                    <p className="mt-1 min-h-5 text-[14px] text-steel">
                      {ranking.total === 1
                        ? 'Jesteś pierwszą osobą w rankingu.'
                        : ranking.place === 1
                          ? 'Najlepszy wynik do tej pory.'
                          : `Lepiej niż ${ranking.betterThanPercent}% pozostałych uczestników.`}
                    </p>
                    <table aria-label={`Ranking: ${name}`} className="mt-3 w-full border-collapse text-[14px] tabular-nums">
                      <thead>
                        <tr className="text-left text-[12px] text-steel">
                          <th className="py-1 font-medium">Miejsce</th><th className="py-1 font-medium">Czas</th><th className="py-1 font-medium">Pomyłki</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ranking.top.map((row) => (
                          <tr key={row.place} className={row.own ? 'bg-ash font-semibold' : undefined}>
                            <td className="border-t border-mist px-1 py-1">{row.place}.{row.own ? ' (Ty)' : ''}</td>
                            <td className="border-t border-mist py-1">{formatDuration(row.seconds * 1000)}</td>
                            <td className="border-t border-mist py-1">{row.errors}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="text-center text-[15px] text-steel">Możesz zamknąć tę stronę i kartę w telefonie. Jeśli znasz kogoś, kto mógłby pomóc, podeślij mu odnośnik, który dostałeś lub dostałaś.</p>
        </div>
      )}

      </div>
    </main>
  );
}
