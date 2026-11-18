import type { TicketStage, TicketType } from '@prisma/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { TicketStageBadge } from '@/components/tickets/TicketStageBadge';
import { formatDate } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { TICKET_TYPE_LABELS } from '@/server/domain/labels';
import { listMyTickets, listTicketQueue, type TicketRow } from '@/server/services/tickets';

export const metadata: Metadata = { title: 'Zgłoszenia' };

const STAGE_FILTERS: { key: string; label: string; stage?: TicketStage[] }[] = [
  { key: '', label: 'Otwarte' },
  { key: 'nowe', label: 'Nowe', stage: ['NEW'] },
  { key: 'przyjete', label: 'Przyjęte', stage: ['ACCEPTED'] },
  { key: 'w-realizacji', label: 'W realizacji', stage: ['IN_PROGRESS'] },
  { key: 'zamkniete', label: 'Zamknięte', stage: ['CLOSED'] },
];

const TYPE_FILTERS: { key: string; label: string; type?: TicketType }[] = [
  { key: '', label: 'Wszystkie' },
  { key: 'awaria', label: 'Awarie', type: 'FAILURE' },
  { key: 'zaginiecie', label: 'Zaginięcia', type: 'LOSS' },
];

function TicketList({ rows, empty, showPeople }: { rows: TicketRow[]; empty: string; showPeople: boolean }) {
  if (rows.length === 0) {
    return <p className="rounded-lg border border-mist bg-canvas p-4 text-[15px] text-steel md:p-5">{empty}</p>;
  }
  return (
    <ul className="grid gap-3">
      {rows.map((t) => (
        <li key={t.id}>
          <Link
            href={`/zgloszenia/${t.id}`}
            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-lg border border-mist bg-canvas p-4 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring md:px-5"
          >
            <div className="min-w-0">
              <p className="text-[13px] text-slate">
                <span className="font-mono">{t.number}</span>{' · '}{TICKET_TYPE_LABELS[t.type]}{' · '}{formatDate(t.createdAt)}
              </p>
              <p className="mt-0.5 truncate text-base font-semibold">{t.equipmentName}</p>
              <p className="text-[13px] text-steel">
                <span className="font-mono">{t.inventoryNumber}</span>
                {showPeople && <>{' · '}zgłosił(a) {t.reporter}{t.assignee ? ` · zajmuje się ${t.assignee}` : ''}</>}
              </p>
            </div>
            <TicketStageBadge stage={t.stage} result={t.result} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Pills({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto px-1">
      <ul className="flex w-max items-center gap-1 rounded-full bg-ash p-1">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? 'page' : undefined}
              className={`flex h-9 items-center rounded-full px-4 font-heading text-[15px] tracking-[-0.02em] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                item.active ? 'bg-canvas text-graphite' : 'text-steel hover:text-graphite'
              }`}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default async function TicketsPage({ searchParams }: PageProps<'/zgloszenia'>) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const actor = await getActor();

  if (actor.role === 'USER') {
    const rows = await listMyTickets(actor);
    return (
      <>
        <PageHeader title="Zgłoszenia" description="Twoje zgłoszenia awarii i zaginięć. Nowe założysz z „Mój sprzęt”." />
        <TicketList rows={rows} empty="Nie masz żadnych zgłoszeń." showPeople={false} />
      </>
    );
  }

  const stageFilter = STAGE_FILTERS.find((f) => f.key === one(params.etap)) ?? STAGE_FILTERS[0];
  const typeFilter = TYPE_FILTERS.find((f) => f.key === one(params.typ)) ?? TYPE_FILTERS[0];
  let queue;
  try {
    queue = await listTicketQueue(actor, { stage: stageFilter.stage, type: typeFilter.type });
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Zgłoszenia są dostępne dla pracowników." />;
    }
    throw e;
  }
  const href = (etap: string, typ: string) => {
    const query = new URLSearchParams();
    if (etap) query.set('etap', etap);
    if (typ) query.set('typ', typ);
    const text = query.toString();
    return text ? `/zgloszenia?${text}` : '/zgloszenia';
  };

  return (
    <>
      <PageHeader
        title="Zgłoszenia"
        description={queue.newCount > 0 ? `Nowe, czekające na przyjęcie: ${queue.newCount}` : 'Żadne zgłoszenie nie czeka na przyjęcie.'}
      />
      <div className="mb-5 grid gap-3">
        <Pills
          label="Etap zgłoszenia"
          items={STAGE_FILTERS.map((f) => ({
            href: href(f.key, typeFilter.key),
            label: f.key === 'nowe' && queue.newCount > 0 ? `${f.label} (${queue.newCount})` : f.label,
            active: f === stageFilter,
          }))}
        />
        <Pills
          label="Rodzaj zgłoszenia"
          items={TYPE_FILTERS.map((f) => ({ href: href(stageFilter.key, f.key), label: f.label, active: f === typeFilter }))}
        />
      </div>
      <TicketList rows={queue.rows} empty="Brak zgłoszeń dla wybranych filtrów." showPeople />
    </>
  );
}
