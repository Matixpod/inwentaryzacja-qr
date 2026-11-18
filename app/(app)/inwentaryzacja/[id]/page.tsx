import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { AddExternalMember } from '@/components/session/AddExternalMember';
import { AddMember } from '@/components/session/AddMember';
import { RemoteGrants } from '@/components/session/RemoteGrants';
import { CloseSession } from '@/components/session/CloseSession';
import { SessionLive } from '@/components/session/SessionLive';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { getSessionOverview, getSessionProgress } from '@/server/services/session-progress';
import { listRemoteCandidates } from '@/server/services/remote';
import { getSessionFormOptions } from '@/server/services/sessions';
import { addExternalMemberAction, addMemberAction, closeSessionAction, grantRemoteAction } from '../actions';

export const metadata: Metadata = { title: 'Sesja inwentaryzacyjna' };

export default async function SessionPage({ params }: PageProps<'/inwentaryzacja/[id]'>) {
  const { id } = await params;
  const actor = await getActor();
  let overview;
  let progress;
  try {
    [overview, progress] = await Promise.all([getSessionOverview(actor, id), getSessionProgress(actor, id)]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Sesję widzi jej zespół spisowy oraz Technik i Admin." />;
    }
    throw e;
  }
  const open = overview.status === 'OPEN';
  const candidates =
    overview.staff && open
      ? (await getSessionFormOptions(actor)).people.filter((p) => !overview.members.some((m) => m.userId === p.id))
      : [];

  // Zgody na potwierdzenie zdalne: tylko Admin, tylko otwarta sesja działu (§9.5).
  const remote =
    actor.role === 'ADMIN' && open && overview.scope === 'DEPARTMENT' ? await listRemoteCandidates(actor, id) : [];

  return (
    <>
      <Link href="/inwentaryzacja" className="text-[15px] text-steel underline-offset-4 hover:underline">
        ← Inwentaryzacja
      </Link>
      <div className="mt-3 mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
            {overview.name}
          </h1>
          <p className="mt-1 text-[15px] text-steel">{overview.scopeLabel}</p>
          <p className="mt-1 text-[13px] text-slate">
            {open ? 'Otwarta' : 'Zamknięta'} · założył(a) {overview.createdBy} · {formatDateTime(overview.createdAt)}
            {overview.closedAt ? ` – ${formatDateTime(overview.closedAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {open && overview.member && (
            <Link href={`/inwentaryzacja/${overview.id}/skanuj`} className={`${buttonVariants()} h-11 md:h-10`}>
              Skanuj
            </Link>
          )}
          {open && overview.staff && (
            <CloseSession
              sessionId={overview.id}
              missing={progress.mandatory - progress.counted}
              action={closeSessionAction.bind(null, overview.id)}
            />
          )}
          {!open && (
            <Link href={`/inwentaryzacja/${overview.id}/raport`} className={`${buttonVariants()} h-11 md:h-10`}>
              Raport różnic
            </Link>
          )}
        </div>
      </div>

      {open && (
        <p className="mb-5 rounded-lg bg-warn-bg px-4 py-3 text-[15px] text-warn">
          Do zamknięcia sesji sprzętu z jej listy nie można przypisywać, przenosić ani wycofywać. Zgłoszenia działają normalnie.
        </p>
      )}

      <SessionLive sessionId={overview.id} initial={progress} live={open} />

      <section className="mt-3 rounded-lg border border-mist bg-canvas p-4 md:mt-5 md:p-5">
        <h2 className="text-base font-semibold">Skład zespołu</h2>
        <ul className="mt-2 flex flex-wrap gap-2">
          {overview.members.map((m) => (
            <li key={m.userId} className="rounded-[20px] bg-ash px-3 py-1 text-[15px]">
              {m.name}{m.external && <span className="text-slate"> · z zewnątrz</span>}
            </li>
          ))}
        </ul>
        {overview.staff && open && <AddMember people={candidates} action={addMemberAction.bind(null, overview.id)} />}
        {overview.staff && open && <AddExternalMember action={addExternalMemberAction.bind(null, overview.id)} />}
      </section>

      {remote.length > 0 && <RemoteGrants items={remote} action={grantRemoteAction.bind(null, overview.id)} />}
    </>
  );
}
