import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { CampaignForm, CampaignToggle, CopyLink, RunControls } from '@/components/open-study/ResultsControls';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime, formatDuration } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { ROOM_SIZE } from '@/server/domain/open-study';
import { getStudyResults, listCampaigns, type ResultRow } from '@/server/services/open-study';

// Wyniki otwartego badania porównawczego (punkt D1.3.8 pracy). Bez pozycji w menu, tylko Admin.

export const metadata: Metadata = { title: 'Wyniki badania' };

const num = (x: number | null, digits = 1) => (x === null || Number.isNaN(x) ? '—' : x.toFixed(digits).replace('.', ','));
const time = (s: number | null) => (s === null ? '—' : formatDuration(s * 1000));
const GRAPHITE = '#202020';
const LIGHT = '#bdbdbd';

/** Wykres słupkowy w odcieniach szarości: jedna albo dwie serie na uczestnika. */
function BarChart({ title, labels, series, unit, reference, max: fixedMax }: {
  title: string; labels: string[]; series: { name: string; color: string; values: number[] }[]; unit: string;
  reference?: { value: number; label: string };
  /** Stała górna granica osi (np. 100 dla SUS); domyślnie dopasowana do danych. */
  max?: number;
}) {
  const width = 720, height = 260, left = 48, bottom = 34, top = 12;
  const max = fixedMax ?? Math.max(1, reference?.value ?? 0, ...series.flatMap((s) => s.values)) * 1.08;
  const plotH = height - top - bottom;
  const slot = (width - left - 8) / Math.max(1, labels.length);
  const bar = Math.min(26, (slot - 8) / series.length);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  return (
    <figure className="rounded-lg border border-mist bg-canvas p-4">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-3 text-[15px] font-semibold">
        {title}
        <span className="flex gap-4 text-[13px] font-normal text-steel">
          {series.map((s) => (
            <span key={s.name} className="flex items-center gap-1.5"><span className="inline-block size-3" style={{ background: s.color }} />{s.name}</span>
          ))}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} className="w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={width} y1={y(t)} y2={y(t)} stroke="#e8e8e8" />
            <text x={left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6f6f6f">{Math.round(t)}</text>
          </g>
        ))}
        {labels.map((label, i) => (
          <g key={label}>
            {series.map((s, k) => (
              <rect
                key={s.name}
                x={left + i * slot + (slot - bar * series.length) / 2 + k * bar}
                y={y(s.values[i])} width={bar - 2} height={Math.max(0, top + plotH - y(s.values[i]))} fill={s.color}
              >
                <title>{`${label}, ${s.name}: ${num(s.values[i])} ${unit}`}</title>
              </rect>
            ))}
            <text x={left + i * slot + slot / 2} y={height - 14} textAnchor="middle" fontSize="11" fill="#4d4d4d">{label}</text>
          </g>
        ))}
        {reference && (
          <g>
            <line x1={left} x2={width} y1={y(reference.value)} y2={y(reference.value)} stroke={GRAPHITE} strokeDasharray="5 4" />
            <text x={width - 4} y={y(reference.value) - 5} textAnchor="end" fontSize="11" fill={GRAPHITE}>{reference.label}</text>
          </g>
        )}
        <text x={4} y={top + 4} fontSize="11" fill="#6f6f6f">{unit}</text>
      </svg>
    </figure>
  );
}

function csv(rows: ResultRow[]): string {
  const header = 'uczestnik;kampania;data;kolejnosc;wiek;doswiadczenie;czas_reczna_s;czas_system_s;bledy_reczna;bledy_system;sus;wygodniejsza;do_duzego_spisu;trudnosc_reczna;trudnosc_system;opuszczenia_karty;kody_wpisane_recznie;wykluczone;uwagi';
  const lines = rows.map((r, i) => [
    `U${String(i + 1).padStart(2, '0')}`, r.campaign, r.startedAt.toISOString(), r.manualFirst ? 'reczny-aplikacja' : 'aplikacja-reczny',
    r.age, r.experience, num(r.manualSeconds), num(r.appSeconds), r.manualErrors, r.appErrors, num(r.sus), r.preferred ?? '', r.preferredLarge ?? '', r.easeManual ?? '', r.easeApp ?? '', r.hidden, r.manualEntries,
    r.excluded ? 'tak' : 'nie', // Uwaga jest tekstem od anonimowego uczestnika: apostrof na początku nie pozwala
    // arkuszowi kalkulacyjnemu potraktować jej jako formuły.
    `"${(r.comment ?? '').replace(/\s+/g, ' ').trim().replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`,
  ].join(';'));
  return [header, ...lines].join('\r\n');
}

export default async function StudyResultsPage() {
  const actor = await getActor();
  let results;
  let campaigns;
  try {
    [results, campaigns] = await Promise.all([getStudyResults(actor), listCampaigns(actor)]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Wyniki badania są dostępne dla Admina." />;
    }
    throw e;
  }
  const { rows, summary: s, unfinished } = results;
  const used = rows.filter((r) => !r.excluded);
  const label = (r: ResultRow) => `U${String(rows.indexOf(r) + 1).padStart(2, '0')}`;
  const stat = (d: { median: number | null; mean: number | null; sd: number | null }) => `${num(d.median)} & ${num(d.mean)} & ${num(d.sd)}`;
  const latex = [
    `Czas spisu, metoda ręczna [s] & ${stat(s.manualSeconds)} \\\\ \\hline`,
    `Czas spisu, system [s] & ${stat(s.appSeconds)} \\\\ \\hline`,
    `Liczba błędów, metoda ręczna & ${stat(s.manualErrors)} \\\\ \\hline`,
    `Liczba błędów, system & ${stat(s.appErrors)} \\\\ \\hline`,
  ].join('\n');

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Wyniki badania" description={`Ukończone podejścia: ${rows.length}, w podsumowaniu: ${s.count}, nieukończone: ${unfinished}.`} />
        <span className="flex gap-2">
          <Link href="/badanie" className={buttonVariants({ variant: 'outline' })}>Badanie zespołu</Link>
          {rows.length > 0 && (
            <a download="wyniki-badania.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(`﻿${csv(rows)}`)}`} className={buttonVariants()}>
              Pobierz CSV
            </a>
          )}
        </span>
      </div>

      <section className="mb-8 rounded-lg border border-mist bg-canvas p-4 md:p-5">
        <h2 className="mb-3 text-base font-semibold">Kampanie (odnośniki dla uczestników)</h2>
        {campaigns.length > 0 && (
          <ul className="mb-4 grid gap-2">
            {campaigns.map((c) => (
              <li key={c.code} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px]">
                <span className="font-mono">/b/{c.code}</span>
                <span className="text-steel">{c.label}</span>
                <span className="text-[13px] text-slate tabular-nums">rozpoczęte: {c.started}, ukończone: {c.finished}{c.active ? '' : ', wyłączona'}</span>
                <CopyLink path={`/b/${c.code}`} />
                <CampaignToggle code={c.code} active={c.active} />
              </li>
            ))}
          </ul>
        )}
        <CampaignForm />
      </section>

      {s.count === 0 ? (
        <p className="rounded-lg border border-mist bg-canvas p-4 text-[15px] text-steel">Nie ma jeszcze ukończonych podejść w podsumowaniu.</p>
      ) : (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Czas ręcznie (mediana)', time(s.manualSeconds.median)],
              ['Czas aplikacją (mediana)', time(s.appSeconds.median)],
              ['Skrócenie czasu', s.savingPercent === null ? '—' : `${num(s.savingPercent)}%`],
              ['SUS (średnia)', `${num(s.sus.mean)} (${num(s.sus.min)}–${num(s.sus.max)})`],
              ['Błędy ręcznie (średnia)', num(s.manualErrors.mean, 2)],
              ['Błędy aplikacją (średnia)', num(s.appErrors.mean, 2)],
              ['Czas pozycji ręcznie (mediana)', s.manualItem === null ? '—' : `${num(s.manualItem)} s`],
              ['Czas pozycji aplikacją (mediana)', s.appItem === null ? '—' : `${num(s.appItem)} s`],
              ['Trudność ręcznie (średnia, 1–5)', num(s.easeManual, 2)],
              ['Trudność aplikacją (średnia, 1–5)', num(s.easeApp, 2)],
            ].map(([name, value]) => (
              <div key={name} className="rounded-lg border border-mist bg-canvas p-4">
                <dt className="text-[13px] text-steel">{name}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="mb-6 grid gap-4">
            <BarChart
              title="Czas spisu jednego pomieszczenia" unit="s" labels={used.map(label)}
              series={[
                { name: 'Metoda ręczna', color: GRAPHITE, values: used.map((r) => r.manualSeconds) },
                { name: 'System', color: LIGHT, values: used.map((r) => r.appSeconds) },
              ]}
            />
            <BarChart
              title="Ocena użyteczności SUS" unit="pkt" labels={used.map(label)}
              series={[{ name: 'SUS', color: GRAPHITE, values: used.map((r) => r.sus) }]}
              reference={{ value: 68, label: 'poziom przeciętny: 68' }}
              max={100}
            />
          </div>

          <div className="mb-6">
            <BarChart
              title="Wybór metody (liczba osób)" unit="osób" labels={Object.keys(s.preferred)}
              series={[
                { name: 'Wygodniejsza', color: GRAPHITE, values: Object.values(s.preferred) },
                { name: 'Do spisu 300 sztuk', color: LIGHT, values: Object.values(s.preferredLarge) },
              ]}
            />
          </div>

          <section className="mb-6 rounded-lg border border-mist bg-canvas p-4 md:p-5">
            <h2 className="mb-1 text-base font-semibold">Szacowany czas spisu większej liczby sprzętu</h2>
            <p className="mb-3 text-[14px] text-steel">
              Mediana czasu jednego pomieszczenia ({ROOM_SIZE} pozycji) pomnożona przez liczbę pomieszczeń. Bez przejść między pomieszczeniami.
            </p>
            <table className="w-full max-w-xl border-collapse text-[14px] tabular-nums">
              <thead>
                <tr>{['Liczba sztuk', 'Metoda ręczna', 'System', 'Oszczędność'].map((h) => <th key={h} className="border border-mist px-3 py-1.5 text-left">{h}</th>)}</tr>
              </thead>
              <tbody>
                {[100, 300, 500, 1000].map((n) => {
                  const manual = (s.manualSeconds.median ?? 0) * (n / ROOM_SIZE);
                  const app = (s.appSeconds.median ?? 0) * (n / ROOM_SIZE);
                  return (
                    <tr key={n}>
                      <td className="border border-mist px-3 py-1.5">{n}</td>
                      <td className="border border-mist px-3 py-1.5">{time(manual)}</td>
                      <td className="border border-mist px-3 py-1.5">{time(app)}</td>
                      <td className="border border-mist px-3 py-1.5">{manual >= app ? time(manual - app) : `−${time(app - manual)}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="mb-6 rounded-lg border border-mist bg-canvas p-4 md:p-5">
            <h2 className="mb-2 text-base font-semibold">Do pracy (punkt 3.8)</h2>
            <p className="text-[14px] text-steel">
              Test Wilcoxona dla par: czas n = {s.timeTest?.n ?? '—'}, W = {num(s.timeTest?.W ?? null)}, p = {num(s.timeTest?.p ?? null, 4)};
              błędy n = {s.errorTest?.n ?? '—'}, W = {num(s.errorTest?.W ?? null)}, p = {num(s.errorTest?.p ?? null, 4)}.
              Wiersze tabeli: mediana, średnia, odchylenie standardowe.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-ash p-3 font-mono text-[12px]">{latex}</pre>
          </section>
        </>
      )}

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-mist bg-canvas">
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className="text-left">
                {['Nr', 'Kampania', 'Data', 'Pierwsza', 'Wiek', 'Doświadczenie', 'Ręcznie', 'Aplikacją', 'Błędy R', 'Błędy A', 'SUS', 'Uwagi', ''].map((h) => (
                  <th key={h} className="border-b border-mist px-2 py-2 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.excluded ? 'text-slate line-through decoration-slate/50' : undefined}>
                  <td className="border-b border-mist px-2 py-1.5">{label(r)}</td>
                  <td className="border-b border-mist px-2 py-1.5">{r.campaign}</td>
                  <td className="border-b border-mist px-2 py-1.5 whitespace-nowrap">{formatDateTime(r.startedAt)}</td>
                  <td className="border-b border-mist px-2 py-1.5">{r.manualFirst ? 'ręczna' : 'aplikacja'}</td>
                  <td className="border-b border-mist px-2 py-1.5 whitespace-nowrap">{r.age}</td>
                  <td className="border-b border-mist px-2 py-1.5">{r.experience}</td>
                  <td className="border-b border-mist px-2 py-1.5 whitespace-nowrap">{time(r.manualSeconds)}</td>
                  <td className="border-b border-mist px-2 py-1.5 whitespace-nowrap">{time(r.appSeconds)}</td>
                  <td className="border-b border-mist px-2 py-1.5">{r.manualErrors}</td>
                  <td className="border-b border-mist px-2 py-1.5">{r.appErrors}</td>
                  <td className="border-b border-mist px-2 py-1.5">{num(r.sus)}</td>
                  <td className="max-w-64 border-b border-mist px-2 py-1.5 no-underline">
                    {[r.hidden > 0 ? `opuszczenia karty: ${r.hidden}` : '', r.manualEntries > 0 ? `kody wpisane ręcznie: ${r.manualEntries}` : '', r.comment ?? '']
                      .filter(Boolean).join(' · ')}
                  </td>
                  <td className="border-b border-mist px-2 py-1.5"><RunControls id={r.id} excluded={r.excluded} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
