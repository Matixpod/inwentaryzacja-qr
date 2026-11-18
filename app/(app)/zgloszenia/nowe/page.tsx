import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { TicketForm } from '@/components/tickets/TicketForm';
import { buttonVariants } from '@/components/ui/button';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { getTicketTarget } from '@/server/services/tickets';
import { createTicketAction } from '../actions';

export const metadata: Metadata = { title: 'Nowe zgłoszenie' };

function Notice({ title, detail, href, link }: { title: string; detail: string; href: string; link: string }) {
  return (
    <>
      <PageHeader title={title} description={detail} />
      <Link href={href} className={buttonVariants({ variant: 'outline' })}>{link}</Link>
    </>
  );
}

// Formularz otwiera się zawsze dla konkretnego sprzętu: z „Mój sprzęt” albo z karty sprzętu.
export default async function NewTicketPage({ searchParams }: PageProps<'/zgloszenia/nowe'>) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const equipmentId = one(params.sprzet);
  const type = one(params.typ) === 'zaginiecie' ? 'LOSS' : 'FAILURE';

  const actor = await getActor();
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const backHref = staff && equipmentId ? `/sprzet/${equipmentId}` : equipmentId ? `/moj-sprzet/${equipmentId}` : '/moj-sprzet';
  const pick = staff
    ? { href: '/sprzet', link: 'Przejdź do listy sprzętu' }
    : { href: '/moj-sprzet', link: 'Przejdź do „Mój sprzęt”' };

  let target;
  try {
    if (!equipmentId) throw new DomainError('NOT_FOUND', 'Nie wskazano sprzętu');
    target = await getTicketTarget(actor, equipmentId);
  } catch (e) {
    if (e instanceof DomainError && (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN')) {
      return <Notice title="Wybierz sprzęt" detail="Zgłoszenie zakłada się dla konkretnego sprzętu." {...pick} />;
    }
    throw e;
  }
  if (!target.canReport) {
    return (
      <Notice
        title="Nie można założyć zgłoszenia"
        detail={`${target.name} (${target.inventoryNumber}) ma już otwarte zgłoszenie albo jest wycofany z użytku.`}
        href={backHref}
        link="Wróć do sprzętu"
      />
    );
  }

  return (
    <>
      <PageHeader
        title={type === 'FAILURE' ? 'Zgłoszenie awarii' : 'Zgłoszenie zaginięcia'}
        description={`${target.name} · ${target.inventoryNumber}`}
      />
      <div className="max-w-2xl rounded-lg border border-mist bg-canvas p-4 md:p-5">
        {type === 'LOSS' && (
          <p className="mb-4 text-[15px] text-steel">
            Sprzęt otrzyma status „Zagubiony” dopiero wtedy, gdy Technik przyjmie zgłoszenie.
          </p>
        )}
        <TicketForm equipmentId={target.id} type={type} backHref={backHref} action={createTicketAction} />
      </div>
    </>
  );
}
