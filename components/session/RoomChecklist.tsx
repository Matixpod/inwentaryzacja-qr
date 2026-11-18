'use client';

import { Check } from 'lucide-react';
import { usePolling } from '@/hooks/usePolling';
import type { ChecklistItem } from '@/server/services/session-progress';

type Props = {
  sessionId: string;
  /** `null`: sesja działu, pokazujemy całą listę. */
  roomId: string | null;
  roomName: string | null;
  /** Zmiana wymusza natychmiastowe odświeżenie (własny skan). */
  refreshKey: number;
};

/**
 * Lista oczekiwana bieżącego pokoju z ptaszkami (§9.4 p. 2): skanujący widzi,
 * czego jeszcze szukać. Ptaszki pojawiają się także po skanach innych osób.
 */
export function RoomChecklist({ sessionId, roomId, roomName, refreshKey }: Props) {
  const url = `/api/sessions/${sessionId}/progress?${roomId ? `roomId=${encodeURIComponent(roomId)}` : 'lista=1'}`;
  const { data, error } = usePolling<{ checklist?: ChecklistItem[] }>(url, 4000, refreshKey);
  const items = data?.checklist;

  const mandatory = items?.filter((i) => !i.optional) ?? [];
  const done = mandatory.filter((i) => i.counted).length;

  return (
    <section aria-label="Lista oczekiwana" className="rounded-lg border border-mist bg-canvas">
      <header className="flex items-baseline justify-between gap-3 border-b border-mist px-4 py-2">
        <h2 className="text-sm font-semibold">{roomName ? `Oczekiwane w ${roomName}` : 'Lista oczekiwana'}</h2>
        {items && (
          <p className="font-heading text-xl tracking-[-0.02em] tabular-nums" aria-label={`Zeskanowano ${done} z ${mandatory.length}`}>
            {done} / {mandatory.length}
          </p>
        )}
      </header>
      {!items ? (
        <p className="px-4 py-3 text-[15px] text-steel">{error ? 'Brak połączenia. Skany są nadal zapisywane.' : 'Wczytywanie…'}</p>
      ) : items.length === 0 ? (
        <p className="px-4 py-3 text-[15px] text-steel">W tym pomieszczeniu nie oczekujemy żadnego sprzętu.</p>
      ) : (
        <ul>
          {items.map((i) => (
            <li key={i.equipmentId} className="flex min-h-12 items-center gap-3 border-b border-mist px-4 py-1.5 last:border-b-0">
              <span
                aria-hidden
                className={`flex size-6 shrink-0 items-center justify-center rounded-full ${i.counted ? 'bg-ok-bg text-ok' : 'border border-mist'}`}
              >
                {i.counted && <Check className="size-4" />}
              </span>
              <span className="min-w-0">
                <span className={`block truncate text-[15px] ${i.counted ? 'text-steel' : 'text-graphite'}`}>
                  {i.name}
                  <span className="sr-only">{i.counted ? ' (zeskanowany)' : ' (do zeskanowania)'}</span>
                </span>
                <span className="block text-[13px] text-slate">
                  <span className="font-mono">{i.inventoryNumber}</span>
                  {i.optional && ' · nieobowiązkowy'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
