import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { RemoteConfirm } from '@/components/my-equipment/RemoteConfirm';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { getRemoteTask } from '@/server/services/remote';
import { confirmRemotelyAction } from '../../../../inwentaryzacja/actions';

export const metadata: Metadata = { title: 'Potwierdź posiadanie' };

export default async function RemoteConfirmPage({
  params,
}: PageProps<'/moj-sprzet/potwierdz/[sessionId]/[equipmentId]'>) {
  const { sessionId, equipmentId } = await params;
  let task;
  try {
    task = await getRemoteTask(await getActor(), sessionId, equipmentId);
  } catch (e) {
    // Brak zgody, cudzy sprzęt, zamknięta sesja: wszystko wygląda jak brak strony.
    if (e instanceof DomainError && (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN')) notFound();
    throw e;
  }

  return (
    <>
      <Link href="/moj-sprzet" className="text-[15px] text-steel underline-offset-4 hover:underline">← Mój sprzęt</Link>
      <div className="mt-3">
        <PageHeader
          title="Potwierdź posiadanie"
          description={`${task.equipmentName} · ${task.inventoryNumber} · inwentaryzacja „${task.sessionName}”`}
        />
      </div>
      <div className="max-w-md rounded-lg border border-mist bg-canvas p-4 md:p-5">
        {task.confirmed ? (
          <p role="status" className="rounded-lg bg-ok-bg px-4 py-3 font-semibold text-ok">
            Potwierdzono posiadanie sprzętu w tej inwentaryzacji. Dziękujemy.
          </p>
        ) : (
          <RemoteConfirm attemptsLeft={task.attemptsLeft} action={confirmRemotelyAction.bind(null, task.sessionId)} />
        )}
      </div>
    </>
  );
}
