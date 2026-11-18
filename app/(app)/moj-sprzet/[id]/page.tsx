import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { ReceiptTask } from '@/components/my-equipment/ReceiptTask';
import { buttonVariants } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { CONFIRMATION_LABELS, TICKET_STAGE_LABELS, TICKET_TYPE_LABELS } from '@/server/domain/labels';
import { getMyEquipmentItem } from '@/server/services/my-equipment';
import { confirmReceiptAction, reportDiscrepancyAction } from '../actions';

export const metadata: Metadata = { title: 'Mój sprzęt' };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] font-medium text-slate">{label}</dt>
      <dd className="mt-0.5 text-[15px] text-graphite">{children}</dd>
    </div>
  );
}

export default async function MyEquipmentItemPage({ params }: PageProps<'/moj-sprzet/[id]'>) {
  const { id } = await params;
  const actor = await getActor();
  let item;
  try {
    item = await getMyEquipmentItem(actor, id);
  } catch (e) {
    // Cudzy sprzęt i brak uprawnień wyglądają jak brak strony: nie zdradzamy, że sprzęt istnieje.
    if (e instanceof DomainError && (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN')) notFound();
    throw e;
  }
  const a = item.assignment;

  return (
    <>
      <Link href="/moj-sprzet" className="text-[15px] text-steel underline-offset-4 hover:underline">
        ← Mój sprzęt
      </Link>
      <div className="mt-3 mb-6">
        <p className="font-mono text-[14px] text-steel">{item.inventoryNumber}</p>
        <h1 className="mt-1 font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
          {item.name}
        </h1>
        <div className="mt-2"><StatusBadge status={item.status} /></div>
      </div>

      <div className="grid max-w-2xl gap-3 md:gap-5">
        {a && a.confirmation === 'PENDING' && (
          <ReceiptTask
            equipmentName={item.name}
            inventoryNumber={item.inventoryNumber}
            protocolNumber={a.protocolNumber}
            confirm={confirmReceiptAction.bind(null, a.id)}
            reportDiscrepancy={reportDiscrepancyAction.bind(null, a.id)}
          />
        )}

        <section className="rounded-lg border border-mist bg-canvas p-4 md:p-5">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Field label="Kategoria">{item.category}</Field>
            <Field label="Numer seryjny"><span className="font-mono text-[14px]">{item.serialNumber ?? '—'}</span></Field>
            <Field label="Gdzie jest">{item.location}</Field>
            {a && (
              <>
                <Field label="Wydany">{formatDate(a.startedAt)}</Field>
                <Field label="Protokół">
                  <a href={`/api/pdf/protocol/${a.id}`} target="_blank" rel="noopener" className="font-mono text-[14px] underline underline-offset-4">
                    {a.protocolNumber}
                  </a>
                </Field>
                <Field label="Stan przy wydaniu">{a.conditionOut}</Field>
                <Field label="Odbiór">
                  {CONFIRMATION_LABELS[a.confirmation]}
                  {a.confirmationNote && <span className="block text-[13px] text-slate">{a.confirmationNote}</span>}
                </Field>
              </>
            )}
          </dl>
        </section>

        {item.openTicket && (
          <section className="rounded-lg border border-mist bg-canvas p-4 md:p-5">
            <h2 className="text-base font-semibold">Otwarte zgłoszenie</h2>
            <p className="mt-1 text-[15px]">
              <Link href={`/zgloszenia/${item.openTicket.id}`} className="font-mono text-[14px] underline underline-offset-4">
                {item.openTicket.number}
              </Link>
              {' · '}{TICKET_TYPE_LABELS[item.openTicket.type]}
              {' · '}{TICKET_STAGE_LABELS[item.openTicket.stage]}
            </p>
          </section>
        )}

        {item.canReport && (
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/zgloszenia/nowe?sprzet=${item.id}&typ=awaria`}
              className={`${buttonVariants()} h-11 md:h-10`}
            >
              Zgłoś awarię
            </Link>
            <Link
              href={`/zgloszenia/nowe?sprzet=${item.id}&typ=zaginiecie`}
              className={`${buttonVariants({ variant: 'outline' })} h-11 md:h-10`}
            >
              Zgłoś zaginięcie
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
