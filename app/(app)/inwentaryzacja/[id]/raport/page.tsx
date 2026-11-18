import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { DiscrepancyActions } from '@/components/session/DiscrepancyActions';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { RESOLUTION_ACTION_LABELS as ACTION_LABELS } from '@/server/domain/labels';
import { getDiscrepancyReport, type DiscrepancyLine } from '@/server/services/discrepancies';
import { resolveDiscrepancyAction } from '../../actions';

export const metadata: Metadata = { title: 'Raport różnic' };

const KIND: Record<DiscrepancyLine['kind'], { label: string; tone: string }> = {
  MISSING: { label: 'Brak', tone: 'bg-danger-bg text-danger' },
  OTHER_ROOM: { label: 'W innym pomieszczeniu', tone: 'bg-warn-bg text-warn' },
  SURPLUS: { label: 'Nadwyżka', tone: 'bg-surplus-bg text-surplus' },
  SUSPICIOUS: { label: 'Podejrzany', tone: 'bg-warn-bg text-warn' },
  UNKNOWN_CODE: { label: 'Nieznany kod', tone: 'bg-danger-bg text-danger' },
};

function Tile({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="rounded-lg border border-mist bg-canvas p-4">
      <p className="text-[13px] font-medium text-steel">{label}</p>
      <p className="font-heading text-[32px] leading-9 tracking-[-0.02em] tabular-nums">{value}</p>
      {note && <p className="text-xs text-slate">{note}</p>}
    </div>
  );
}

export default async function DiscrepancyReportPage({ params }: PageProps<'/inwentaryzacja/[id]/raport'>) {
  const { id } = await params;
  let report;
  try {
    report = await getDiscrepancyReport(await getActor(), id);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Raport widzi zespół spisowy sesji oraz Technik i Admin." />;
    }
    if (e instanceof DomainError && e.code === 'VALIDATION') {
      return (
        <>
          <PageHeader title="Raport jeszcze niedostępny" description={e.message} />
          <Link href={`/inwentaryzacja/${id}`} className={buttonVariants({ variant: 'outline' })}>Wróć do sesji</Link>
        </>
      );
    }
    throw e;
  }
  const { session, counts, lines } = report;
  const open = lines.filter((l) => !l.resolution).length;

  return (
    <>
      <Link href={`/inwentaryzacja/${session.id}`} className="text-[15px] text-steel underline-offset-4 hover:underline">
        ← {session.name}
      </Link>
      <div className="mt-3">
        <PageHeader
          title="Raport różnic"
          description={`${session.name} · ${formatDateTime(session.openedAt)}${session.closedAt ? ` – ${formatDateTime(session.closedAt)}` : ''} · zespół: ${session.members.join(', ')}`}
        />
      </div>

      <p className="mb-5 flex flex-wrap gap-x-5 gap-y-2">
        <a href={`/api/pdf/sessions/${session.id}/sheet`} target="_blank" rel="noopener" className="text-[15px] underline underline-offset-4">Arkusz spisu z natury (PDF)</a>
        <a href={`/api/pdf/sessions/${session.id}/discrepancies`} target="_blank" rel="noopener" className="text-[15px] underline underline-offset-4">Raport różnic (PDF)</a>
        <a href={`/api/csv/session-${session.id}`} download className="text-[15px] underline underline-offset-4">Lista pozycji (CSV)</a>
      </p>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
        <Tile label="Zgodne" value={counts.MATCH + counts.MATCH_REMOTE} note={counts.MATCH_REMOTE > 0 ? `w tym zdalnie: ${counts.MATCH_REMOTE}` : undefined} />
        <Tile label="Braki" value={counts.MISSING} note={counts.OPTIONAL_NOT_SCANNED > 0 ? `nieobowiązkowe niezeskanowane: ${counts.OPTIONAL_NOT_SCANNED}` : undefined} />
        <Tile label="W innym pomieszczeniu" value={counts.OTHER_ROOM} />
        <Tile label="Nadwyżki i nieznane kody" value={counts.SURPLUS + counts.UNKNOWN_CODE + counts.SUSPICIOUS} />
      </div>

      <section className="rounded-lg border border-mist bg-canvas">
        <header className="border-b border-mist px-4 py-3 md:px-5">
          <h2 className="text-base font-semibold">Różnice ({lines.length})</h2>
          <p className="text-xs text-slate">
            {lines.length === 0 ? 'Spis zgodny z ewidencją.' : open > 0 ? `Do rozstrzygnięcia: ${open}` : 'Wszystkie pozycje rozstrzygnięte.'}
          </p>
        </header>
        <ul>
          {lines.map((line) => (
            <li
              key={'scanId' in line.target ? `s-${line.target.scanId}` : `e-${line.target.equipmentId}`}
              className="border-b border-mist px-4 py-3 last:border-b-0 md:px-5"
            >
              <div className="flex flex-wrap items-start gap-2">
                <span className={`rounded-[20px] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${KIND[line.kind].tone}`}>
                  {KIND[line.kind].label}
                </span>
                <p className="min-w-0 flex-1 text-[15px] break-words">{line.label}</p>
              </div>
              {(line.changedByTicket || line.manual) && (
                <p className="mt-1 text-[13px] text-slate">
                  {line.changedByTicket && `Zmieniony w trakcie sesji przez zgłoszenie ${line.changedByTicket}. `}
                  {line.manual && 'Numer wpisano ręcznie.'}
                </p>
              )}
              {line.resolution ? (
                <p className="mt-2 text-[13px] text-steel">
                  <span className="font-medium text-graphite">{ACTION_LABELS[line.resolution.action]}</span>
                  {line.resolution.note ? `: ${line.resolution.note}` : ''}
                  {' · '}{line.resolution.by}, {formatDateTime(line.resolution.at)}
                </p>
              ) : (
                <DiscrepancyActions
                  target={line.target}
                  label={line.label}
                  allowed={line.allowed}
                  action={resolveDiscrepancyAction.bind(null, session.id)}
                />
              )}
            </li>
          ))}
        </ul>
      </section>

      {report.reprintLabels.length > 0 && (
        <section className="mt-3 rounded-lg border border-mist bg-canvas p-4 md:mt-5 md:p-5">
          <h2 className="text-base font-semibold">Naklejki do ponownego druku</h2>
          <p className="mt-1 text-[15px] text-steel">
            Ten sprzęt wpisano ręcznie, więc jego naklejka jest prawdopodobnie uszkodzona:{' '}
            <span className="font-mono text-[14px] text-graphite">{report.reprintLabels.join(', ')}</span>
          </p>
        </section>
      )}
    </>
  );
}
