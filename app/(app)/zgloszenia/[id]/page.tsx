import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { TicketActions } from '@/components/tickets/TicketActions';
import { TicketStageBadge } from '@/components/tickets/TicketStageBadge';
import { formatDateTime } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { TICKET_TYPE_LABELS } from '@/server/domain/labels';
import { getTicket } from '@/server/services/tickets';
import { ticketStepAction } from '../actions';

export const metadata: Metadata = { title: 'Zgłoszenie' };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] font-medium text-slate">{label}</dt>
      <dd className="mt-0.5 text-[15px] text-graphite">{children}</dd>
    </div>
  );
}

export default async function TicketPage({ params }: PageProps<'/zgloszenia/[id]'>) {
  const { id } = await params;
  const actor = await getActor();
  let ticket;
  try {
    ticket = await getTicket(actor, id);
  } catch (e) {
    if (e instanceof DomainError && (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN')) notFound();
    throw e;
  }
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const equipmentHref = staff ? `/sprzet/${ticket.equipment.id}` : `/moj-sprzet/${ticket.equipment.id}`;

  return (
    <>
      <Link href="/zgloszenia" className="text-[15px] text-steel underline-offset-4 hover:underline">
        ← Zgłoszenia
      </Link>
      <div className="mt-3 mb-6">
        <p className="font-mono text-[14px] text-steel">{ticket.number}</p>
        <h1 className="mt-1 font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
          {TICKET_TYPE_LABELS[ticket.type]}: {ticket.equipment.name}
        </h1>
        <div className="mt-2"><TicketStageBadge stage={ticket.stage} result={ticket.result} /></div>
      </div>

      <div className="mb-5">
        <TicketActions steps={ticket.steps} results={ticket.results} action={ticketStepAction.bind(null, ticket.id)} />
      </div>

      <div className="grid gap-3 md:gap-5 lg:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-3 md:gap-5">
          <section className="rounded-lg border border-mist bg-canvas p-4 md:p-5">
            <h2 className="text-base font-semibold">Opis</h2>
            <p className="mt-2 text-[15px] whitespace-pre-wrap text-graphite">{ticket.description}</p>
          </section>

          <section className="rounded-lg border border-mist bg-canvas p-4 md:p-5">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3">
              <Field label="Sprzęt">
                {/* Po utracie lub zwrocie sprzęt nie jest już w „Mój sprzęt”, więc Użytkownik nie dostaje odnośnika. */}
                {staff || ticket.stage !== 'CLOSED' ? (
                  <Link href={equipmentHref} className="underline underline-offset-4">{ticket.equipment.name}</Link>
                ) : ticket.equipment.name}
                <span className="block font-mono text-[13px] text-steel">{ticket.equipment.inventoryNumber}</span>
              </Field>
              <Field label="Status sprzętu"><StatusBadge status={ticket.equipment.status} /></Field>
              <Field label="Zgłaszający">{ticket.reporter}</Field>
              <Field label="Zajmuje się">{ticket.assignee ?? '—'}</Field>
              <Field label="Zgłoszono">{formatDateTime(ticket.createdAt)}</Field>
              {ticket.closedAt && <Field label="Zamknięto">{formatDateTime(ticket.closedAt)}</Field>}
              {ticket.session && <Field label="Inwentaryzacja">{ticket.session.name}</Field>}
            </dl>
          </section>
        </div>

        <section className="rounded-lg border border-mist bg-canvas">
          <header className="border-b border-mist px-4 py-3 md:px-5">
            <h2 className="text-base font-semibold">Przebieg</h2>
            <p className="text-xs text-slate">Najnowsze na górze</p>
          </header>
          <ol className="grid gap-4 p-4 md:p-5">
            {ticket.history.map((h) => (
              <li key={h.id} className="border-l-2 border-mist pl-3">
                <p className="text-[15px] font-medium">{h.label}</p>
                <p className="text-[13px] text-slate tabular-nums">{formatDateTime(h.at)} · {h.actor ?? 'system'}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
