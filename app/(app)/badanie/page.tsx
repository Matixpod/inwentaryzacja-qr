import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { PageHeader } from '@/components/layout/PageHeader';
import { CreateStudyForm } from '@/components/study/CreateStudyForm';
import { DigitalSheet } from '@/components/study/DigitalSheet';
import { LapButton } from '@/components/study/LapButton';
import { OpenSheetLink } from '@/components/study/OpenSheetLink';
import { StudyTimer } from '@/components/study/StudyTimer';
import { buttonVariants } from '@/components/ui/button';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { qrUrl } from '@/server/qr/codes';
import { getStudyStation, listStudySessions } from '@/server/services/study';

// Strona badania porównawczego (punkt D1.3.8 pracy). Celowo bez pozycji w menu: adres /badanie
// dostają tylko osoby wykonujące badanie. Kody QR są na ekranie komputera, skanuje je telefon.

export const metadata: Metadata = { title: 'Badanie' };

type Mode = 'qr' | 'reczny' | 'arkusz' | 'kartka';
const MODES: Mode[] = ['qr', 'reczny', 'arkusz', 'kartka'];

const qrSvg = (code: string) => QRCode.toString(qrUrl(code), { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });

function Qr({ svg, label, size }: { svg: string; label: string; size: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={`block bg-white ${size} [&>svg]:size-full`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export default async function StudyPage({ searchParams }: PageProps<'/badanie'>) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const sessionId = one(params.sesja);
  const roomId = one(params.pokoj);
  const mode = MODES.find((m) => m === one(params.tryb)) ?? 'qr';
  const actor = await getActor();

  if (!sessionId || !roomId) {
    let sessions;
    try {
      sessions = await listStudySessions(actor);
    } catch (e) {
      if (e instanceof DomainError && e.code === 'FORBIDDEN') {
        return <PageHeader title="Brak uprawnień" description="Strona badania jest dostępna dla Technika i Admina." />;
      }
      throw e;
    }
    return (
      <>
        <PageHeader title="Badanie" description="Wybierz swoją sesję, pomieszczenie i metodę spisu." />
        {actor.role === 'ADMIN' && (
          <p className="mb-4"><Link href="/badanie/wyniki" className={buttonVariants({ variant: 'outline' })}>Otwarte badanie: kampanie i wyniki</Link></p>
        )}
        {sessions.length === 0 ? (
          <p className="rounded-lg border border-mist bg-canvas p-4 text-[15px] text-steel">Nie ma jeszcze żadnej sesji badania.</p>
        ) : (
          <ul className="grid gap-3">
            {sessions.map((s) => (
              <li key={s.id} className="rounded-lg border border-mist bg-canvas p-4 md:px-5">
                <p className="text-base font-semibold">{s.name}</p>
                <ul className="mt-3 grid gap-3">
                  {s.rooms.map((r) => {
                    const href = (tryb: Mode) => `/badanie?sesja=${s.id}&pokoj=${r.id}&tryb=${tryb}`;
                    return (
                      <li key={r.id} className="flex flex-wrap items-center gap-2">
                        <span className="w-36 text-[15px] text-steel">Pomieszczenie {r.name}</span>
                        <Link href={href('qr')} className={buttonVariants({ size: 'sm' })}>Spis aplikacją</Link>
                        <Link href={href('reczny')} className={buttonVariants({ size: 'sm', variant: 'outline' })}>Spis ręczny</Link>
                        <Link href={href('arkusz')} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>Arkusz do wydruku</Link>
                        <OpenSheetLink href={href('kartka')} />
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {actor.role === 'ADMIN' && (
          <section className="mt-8 rounded-lg border border-mist bg-canvas p-4 md:p-5">
            <h2 className="mb-1 text-base font-semibold">Nowe badanie</h2>
            <p className="mb-4 text-[15px] text-steel">
              Zakłada budynek, pomieszczenia A, B i C, 66 pozycji sprzętu oraz otwartą sesję z obsługą w zespole.
            </p>
            <CreateStudyForm />
          </section>
        )}
      </>
    );
  }

  let station;
  try {
    station = await getStudyStation(actor, sessionId, roomId);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Strona badania jest dostępna dla Technika i Admina." />;
    }
    throw e;
  }
  const title = `${station.sessionName}, pomieszczenie ${station.room.name}`;

  if (mode === 'kartka') {
    return (
      <>
        <PageHeader title={`Arkusz spisu z natury: ${title}`} description="Zaznaczaj znalezione pozycje. Na końcu wpisz numery spoza listy i numery, których brakuje." />
        <DigitalSheet title={title} rows={station.sheet} />
      </>
    );
  }

  if (mode === 'arkusz') {
    return (
      <>
        <PageHeader title={`Arkusz spisu z natury: ${title}`} description="Znalezioną pozycję zaznacz w ostatniej kolumnie. Wydrukuj tę stronę." />
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr>{['Lp.', 'Nr inwentarzowy', 'Nazwa', 'Jest'].map((h) => <th key={h} className="border border-graphite px-2 py-1 text-left">{h}</th>)}</tr>
          </thead>
          <tbody>
            {station.sheet.map((row, i) => (
              <tr key={row.inventoryNumber}>
                <td className="border border-graphite px-2 py-1 tabular-nums">{i + 1}</td>
                <td className="border border-graphite px-2 py-1 font-mono">{row.inventoryNumber}</td>
                <td className="border border-graphite px-2 py-1">{row.name}</td>
                <td className="w-16 border border-graphite px-2 py-1" />
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 mb-2 text-[15px] font-medium">Sprzęt, którego nie ma na liście:</p>
        <table className="w-full border-collapse text-[14px]">
          <tbody>
            {Array.from({ length: 5 }, (_, i) => (
              <tr key={i}><td className="h-9 border border-graphite px-2 py-1" /></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 mb-2 text-[15px] font-medium">Wynik spisu. Brakuje (numery):</p>
        <div className="h-20 border border-graphite" />
      </>
    );
  }

  const withQr = mode === 'qr';
  const [roomSvg, ...itemSvgs] = withQr
    ? await Promise.all([station.room.qrCode, ...station.stations.flat().map((i) => i.qrCode)].map(qrSvg))
    : [''];
  const svgOf = new Map(station.stations.flat().map((item, i) => [item.id, itemSvgs[i]]));

  return (
    <>
      <PageHeader
        title={title}
        description={
          withQr
            ? 'Spis aplikacją: naciśnij Start, zeskanuj telefonem kod pomieszczenia, potem kody sprzętu. Po ostatnim stanowisku naciśnij Stop.'
            : 'Spis ręczny: naciśnij Start. Po zaznaczeniu pozycji na arkuszu kliknij przy niej Zaznaczone (albo naciśnij spację). Po ostatnim stanowisku wypisz różnice i naciśnij Stop.'
        }
      />
      <StudyTimer label={`${title}, ${withQr ? 'spis aplikacją' : 'spis ręczny'}`} laps={!withQr} />

      {withQr && (
        <section className="flex min-h-[80vh] flex-col items-center justify-center gap-4 border-b border-mist">
          <p className="text-[15px] text-steel">Kod pomieszczenia {station.room.name}: zeskanuj go jako pierwszy</p>
          <Qr svg={roomSvg} label={`Kod QR pomieszczenia ${station.room.name}`} size="size-64" />
          <p className="text-[15px] text-steel">Potem przewiń w dół do pierwszego stanowiska</p>
        </section>
      )}

      {station.stations.map((group, index) => (
        <section
          key={index}
          // Jedno stanowisko zajmuje cały ekran: do następnych trzech pozycji trzeba przewinąć,
          // co zastępuje przejście do kolejnego miejsca w pomieszczeniu.
          className="flex min-h-screen flex-col justify-center gap-6 border-b border-mist py-10"
        >
          <h2 className="text-center text-[15px] text-steel">Stanowisko {index + 1} z {station.stations.length}</h2>
          <ul className="grid grid-cols-3 gap-6">
            {group.map((item) => (
              <li key={item.id} className="flex flex-col items-center gap-3 rounded-lg border border-mist bg-canvas p-4 text-center">
                {withQr && <Qr svg={svgOf.get(item.id) ?? ''} label={`Kod QR sprzętu ${item.inventoryNumber}`} size="size-44 lg:size-56" />}
                <span className={withQr ? 'font-mono text-[14px]' : 'font-mono text-2xl'}>{item.inventoryNumber}</span>
                <span className="text-[14px] text-steel">{item.name}</span>
                {!withQr && <LapButton />}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="flex min-h-[60vh] flex-col items-center justify-center gap-2 text-center">
        <p className="text-xl font-semibold">Koniec pomieszczenia</p>
        <p className="text-[15px] text-steel">
          {withQr ? 'Naciśnij Stop na pasku u góry ekranu.' : 'Wypisz na arkuszu różnice i naciśnij Stop na pasku u góry ekranu.'}
        </p>
      </section>

      {actor.role === 'ADMIN' && one(params.klucz) === '1' && (
        <section className="rounded-lg border border-mist bg-canvas p-4 text-[14px]">
          <p className="font-semibold">Klucz różnic (tylko dla prowadzącego)</p>
          <p>Braki: {station.key.missing.join(', ') || 'brak'}</p>
          <p>Nadwyżki: {station.key.surplus.join(', ') || 'brak'}</p>
        </section>
      )}
    </>
  );
}
