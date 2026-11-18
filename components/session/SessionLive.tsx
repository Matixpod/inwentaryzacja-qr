'use client';

import { usePolling } from '@/hooks/usePolling';
import { formatTime } from '@/lib/format';
import { SCAN_RESULT_LABELS } from '@/server/domain/labels';
import type { SessionProgress } from '@/server/services/session-progress';

/** Po przejściu przez JSON daty są tekstem. */
type Wire = Omit<SessionProgress, 'recent'> & {
  recent: (Omit<SessionProgress['recent'][number], 'at'> & { at: string | Date })[];
};

const PROBLEM_TONE: Record<SessionProgress['problems'][number]['kind'], string> = {
  OTHER_ROOM: 'bg-warn-bg text-warn',
  SURPLUS: 'bg-surplus-bg text-surplus',
  UNKNOWN_CODE: 'bg-danger-bg text-danger',
  SUSPICIOUS: 'bg-warn-bg text-warn',
};

function Bar({ value, max }: { value: number; max: number }) {
  const percent = max === 0 ? 100 : Math.round((value / max) * 100);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ash" role="presentation">
      <div className="h-full rounded-full bg-graphite" style={{ width: `${percent}%` }} />
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-mist bg-canvas">
      <h2 className="border-b border-mist px-4 py-3 text-base font-semibold md:px-5">{title}</h2>
      <div className="p-4 md:p-5">{children}</div>
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-[15px] text-steel">{children}</p>;

/** Postęp sesji odświeżany co 4 s, dopóki sesja jest otwarta (§9.6). */
export function SessionLive({ sessionId, initial, live }: { sessionId: string; initial: SessionProgress; live: boolean }) {
  const { data, error } = usePolling<{ progress: Wire }>(live ? `/api/sessions/${sessionId}/progress` : null);
  const p: Wire = data?.progress ?? initial;

  return (
    <div className="grid gap-3 md:gap-5">
      <section className="rounded-lg border border-mist bg-canvas p-4 md:p-5" aria-label="Postęp ogólny">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] font-medium text-steel">Zeskanowane pozycje obowiązkowe</p>
            <p className="font-heading text-[40px] leading-[44px] tracking-[-0.02em] tabular-nums">
              {p.counted} / {p.mandatory}
            </p>
          </div>
          <p className="text-[13px] text-slate">
            Nieobowiązkowe: {p.optionalCounted} z {p.total - p.mandatory}
            {live && (error ? ' · brak połączenia, ponawiam' : ' · odświeżane na bieżąco')}
          </p>
        </div>
        <div className="mt-3"><Bar value={p.counted} max={p.mandatory} /></div>
      </section>

      <div className="grid gap-3 md:gap-5 lg:grid-cols-2">
        {p.rooms.length > 0 && (
          <Card title="Pomieszczenia">
            <ul className="grid gap-3">
              {p.rooms.map((r) => (
                <li key={r.roomId}>
                  <div className="mb-1 flex justify-between gap-3 text-[15px]">
                    <span>{r.name}</span>
                    <span className="tabular-nums text-steel">{r.counted} / {r.expected}</span>
                  </div>
                  <Bar value={r.counted} max={r.expected} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card title="Zespół spisowy">
          <ul className="grid gap-2">
            {p.members.map((m) => (
              <li key={m.userId} className="flex justify-between gap-3 text-[15px]">
                <span>{m.name}</span>
                <span className="tabular-nums text-steel">{m.scans}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={`Do wyjaśnienia (${p.problems.length})`}>
          {p.problems.length === 0 ? <Empty>Brak problemów.</Empty> : (
            <ul className="grid gap-2">
              {p.problems.map((x) => (
                <li key={x.scanId} className="flex flex-wrap items-start gap-2 text-[15px]">
                  <span className={`rounded-[20px] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${PROBLEM_TONE[x.kind]}`}>
                    {SCAN_RESULT_LABELS[x.kind]}
                  </span>
                  <span className="min-w-0 flex-1 break-words">{x.label}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Ostatnie skany">
          {p.recent.length === 0 ? <Empty>Nikt jeszcze nie skanował.</Empty> : (
            <ul className="grid gap-2">
              {p.recent.map((s, i) => (
                <li key={`${String(s.at)}-${i}`} className="text-[15px]">
                  <span className="tabular-nums text-slate">{formatTime(new Date(s.at))}</span>{' '}
                  {s.equipmentName ?? 'nieznany kod'}
                  <span className="block text-[13px] text-slate">
                    {SCAN_RESULT_LABELS[s.result]} · {s.by}{s.roomName ? ` · ${s.roomName}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {p.remote.length > 0 && (
          <Card title="Potwierdzenia zdalne">
            <ul className="grid gap-2">
              {p.remote.map((r) => (
                <li key={r.equipmentId} className="flex justify-between gap-3 text-[15px]">
                  <span>{r.name}<span className="block text-[13px] text-slate">{r.holder}</span></span>
                  <span className={r.confirmed ? 'text-ok' : 'text-steel'}>{r.confirmed ? 'potwierdzone' : 'czeka'}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
