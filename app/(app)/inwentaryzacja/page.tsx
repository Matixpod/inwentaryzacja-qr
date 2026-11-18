import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { buttonVariants } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { listSessions } from '@/server/services/sessions';

export const metadata: Metadata = { title: 'Inwentaryzacja' };

export default async function SessionsPage() {
  const actor = await getActor();
  const staff = actor.role === 'ADMIN' || actor.role === 'TECHNICIAN';
  const sessions = await listSessions(actor);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Inwentaryzacja"
          description={staff ? 'Sesje inwentaryzacyjne: otwarte i zakończone.' : 'Sesje, w których jesteś w zespole spisowym.'}
        />
        {staff && <Link href="/inwentaryzacja/nowa" className={buttonVariants()}>Nowa inwentaryzacja</Link>}
      </div>

      {sessions.length === 0 ? (
        <p className="rounded-lg border border-mist bg-canvas p-4 text-[15px] text-steel md:p-5">
          {staff ? 'Nie ma jeszcze żadnej sesji inwentaryzacyjnej.' : 'Nie należysz do żadnego zespołu spisowego.'}
        </p>
      ) : (
        <ul className="grid gap-3">
          {sessions.map((s) => (
            <li key={s.id}>
              <Link
                // Zespół spisowy trafia od razu do skanowania, obsługa do widoku sesji.
                href={staff || s.status === 'CLOSED' ? `/inwentaryzacja/${s.id}` : `/inwentaryzacja/${s.id}/skanuj`}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-lg border border-mist bg-canvas p-4 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring md:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold">{s.name}</p>
                  <p className="text-[15px] text-steel">{s.scopeLabel}</p>
                  <p className="mt-1 text-[13px] text-slate tabular-nums">
                    {formatDate(s.createdAt)}{s.closedAt ? ` – ${formatDate(s.closedAt)}` : ''}
                    {' · '}pozycji: {s.expected}{' · '}zespół: {s.members}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center rounded-[20px] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${
                    s.status === 'OPEN' ? 'bg-ember-tint text-ember-text' : 'bg-ash text-steel'
                  }`}
                >
                  {s.status === 'OPEN' ? 'Otwarta' : 'Zamknięta'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
