import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { EquipmentActions } from '@/components/equipment/EquipmentActions';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { PageHeader } from '@/components/layout/PageHeader';
import { buttonVariants } from '@/components/ui/button';
import { formatDate, formatDateOnly, formatDateTime, formatMoney } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import {
  CONFIRMATION_LABELS, MOBILITY_LABELS, TICKET_STAGE_LABELS, TICKET_TYPE_LABELS,
} from '@/server/domain/labels';
import { getEquipmentHistory } from '@/server/services/audit-log';
import { getEquipmentCard, getEquipmentFormOptions } from '@/server/services/equipment';
import { equipmentOperationAction } from '../actions';

export const metadata: Metadata = { title: 'Karta sprzętu' };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] font-medium text-slate">{label}</dt>
      <dd className="mt-0.5 text-[15px] text-graphite">{children}</dd>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-mist bg-canvas">
      <header className="border-b border-mist px-4 py-3 md:px-5">
        <h2 className="text-base font-semibold">{title}</h2>
        {subtitle && <p className="text-xs text-slate">{subtitle}</p>}
      </header>
      <div className="p-4 md:p-5">{children}</div>
    </section>
  );
}

export default async function EquipmentCardPage({ params }: PageProps<'/sprzet/[id]'>) {
  const { id } = await params;
  const actor = await getActor();
  let card;
  let options;
  let history;
  try {
    [card, options, history] = await Promise.all([
      getEquipmentCard(actor, id), getEquipmentFormOptions(actor), getEquipmentHistory(actor, id),
    ]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Pełna karta sprzętu jest dostępna dla Technika i Admina." />;
    }
    throw e;
  }
  // Kod QR jako SVG: adres naklejki, bez danych sprzętu (treść generuje biblioteka z naszego adresu).
  const qrSvg = await QRCode.toString(card.qrUrl, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[14px] text-steel">{card.inventoryNumber}</p>
          <h1 className="mt-1 font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
            {card.name}
          </h1>
          <div className="mt-2"><StatusBadge status={card.status} /></div>
        </div>
        {card.status !== 'DISPOSED' && (
          <Link href={`/sprzet/${card.id}/edytuj`} className={buttonVariants({ variant: 'outline' })}>
            Edytuj dane
          </Link>
        )}
      </div>

      {card.lockedBy && (
        <p className="mb-5 rounded-lg bg-warn-bg px-4 py-3 text-[15px] text-warn">
          Trwa inwentaryzacja „{card.lockedBy}”. Do jej zamknięcia sprzętu nie można przypisywać ani przenosić;
          zgłoszenia działają normalnie.
        </p>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        <EquipmentActions
          actions={card.actions}
          currentRoomId={card.room.id}
          currentHolderId={card.holder?.id ?? null}
          mobile={card.category.mobility === 'MOBILE'}
          people={options.people}
          rooms={options.rooms}
          action={equipmentOperationAction.bind(null, card.id)}
        />
        {/* Naprawa i zaginięcie idą przez zgłoszenie (§7.2), stąd odnośniki zamiast okien. */}
        {card.actions.includes('REPORT_FAILURE') && (
          <Link href={`/zgloszenia/nowe?sprzet=${card.id}&typ=awaria`} className={buttonVariants({ variant: 'outline' })}>
            Zgłoś awarię
          </Link>
        )}
        {card.actions.includes('PRINT_LABEL') && (
          // Zwykły odnośnik: PDF otwiera się w nowej karcie, bez nawigacji aplikacji.
          <a href={`/api/pdf/labels?equipment=${card.id}`} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline' })}>
            Drukuj naklejkę
          </a>
        )}
        {card.actions.includes('REPORT_LOSS') && (
          <Link href={`/zgloszenia/nowe?sprzet=${card.id}&typ=zaginiecie`} className={buttonVariants({ variant: 'outline' })}>
            Zgłoś zaginięcie
          </Link>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-5">
          <Card title="Dane">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3">
              <Field label="Kategoria">{card.category.name} ({MOBILITY_LABELS[card.category.mobility]})</Field>
              <Field label="Numer seryjny"><span className="font-mono text-[14px]">{card.serialNumber ?? '—'}</span></Field>
              <Field label="Kod QR">
                <span className="font-mono text-[14px]">{card.qrCode}</span>
                <span
                  role="img"
                  aria-label={`Kod QR sprzętu ${card.inventoryNumber}`}
                  className="mt-2 block size-24 [&>svg]:size-full"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              </Field>
              <Field label="Pomieszczenie">
                {card.room.building ? `${card.room.building} / ${card.room.name}` : card.room.name}
              </Field>
              <Field label="Posiadacz">
                {card.holder ? (
                  <>
                    {card.holder.name}
                    {card.holder.department && <span className="block text-[13px] text-slate">{card.holder.department}</span>}
                  </>
                ) : '—'}
              </Field>
              <Field label="Data zakupu">{card.purchaseDate ? formatDateOnly(card.purchaseDate) : '—'}</Field>
              <Field label="Wartość">{card.value ? formatMoney(card.value) : '—'}</Field>
            </dl>
          </Card>

          {card.openTicket && (
            <Card title="Otwarte zgłoszenie">
              <p className="text-[15px]">
                <Link href={`/zgloszenia/${card.openTicket.id}`} className="font-mono text-[14px] underline underline-offset-4">
                  {card.openTicket.number}
                </Link>
                {' · '}{TICKET_TYPE_LABELS[card.openTicket.type]}
                {' · '}{TICKET_STAGE_LABELS[card.openTicket.stage]}
              </p>
            </Card>
          )}

          <Card title="Przypisania" subtitle="Historia posiadaczy z numerami protokołów">
            {card.assignments.length === 0 ? (
              <p className="text-[15px] text-steel">Ten sprzęt nie był jeszcze nikomu wydany.</p>
            ) : (
              <ul className="grid gap-3">
                {card.assignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[15px]">
                    <span className="font-medium">{a.user}</span>
                    <span className="text-steel tabular-nums">
                      {formatDate(a.startedAt)} – {a.endedAt ? formatDate(a.endedAt) : 'trwa'}
                    </span>
                    <span className="w-full text-[13px] text-slate">
                      Protokół{' '}
                      <a href={`/api/pdf/protocol/${a.id}`} target="_blank" rel="noopener" className="font-mono underline underline-offset-4">
                        {a.protocolNumber}
                      </a>
                      {a.returnProtocolNumber && (
                        <>
                          {' · '}zwrot{' '}
                          <a href={`/api/pdf/protocol/${a.id}?kind=IN`} target="_blank" rel="noopener" className="font-mono underline underline-offset-4">
                            {a.returnProtocolNumber}
                          </a>
                        </>
                      )}
                      {' · '}{CONFIRMATION_LABELS[a.confirmation]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Historia" subtitle="Rejestr zdarzeń: najnowsze na górze">
          <a href={`/api/csv/history-${card.id}`} download className="mb-4 block text-[13px] text-steel underline underline-offset-4">
            Pobierz historię (CSV)
          </a>
          <ol className="grid gap-4">
            {history.map((t) => (
              <li key={t.id} className="border-l-2 border-mist pl-3">
                <p className="text-[15px] font-medium">{t.label}</p>
                {t.change && <p className="text-[13px] text-steel">{t.change}</p>}
                <p className="text-[13px] text-slate tabular-nums">
                  {formatDateTime(t.at)} · {t.actor ?? 'system'}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
