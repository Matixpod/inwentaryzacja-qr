import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { SessionScanner } from '@/components/session/SessionScanner';
import { buttonVariants } from '@/components/ui/button';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { getScanContext } from '@/server/services/scanning';
import { sessionScanAction, undoScanAction } from '../../actions';

export const metadata: Metadata = { title: 'Skanowanie w sesji' };

export default async function SessionScanPage({ params }: PageProps<'/inwentaryzacja/[id]/skanuj'>) {
  const { id } = await params;
  let context;
  try {
    context = await getScanContext(await getActor(), id);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return (
        <>
          <PageHeader
            title="Skanowanie niedostępne"
            description="Skanować mogą osoby z zespołu spisowego, dopóki sesja jest otwarta."
          />
          <Link href="/inwentaryzacja" className={buttonVariants({ variant: 'outline' })}>Wróć do listy sesji</Link>
        </>
      );
    }
    throw e;
  }

  return (
    <>
      <div className="mx-auto mb-4 max-w-md">
        <p className="text-[13px] text-slate">Inwentaryzacja</p>
        <h1 className="font-heading text-[22px] leading-7 tracking-[-0.02em]">{context.name}</h1>
      </div>
      <SessionScanner
        context={context}
        scan={sessionScanAction.bind(null, context.id)}
        undo={undoScanAction}
      />
    </>
  );
}
