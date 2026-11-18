'use client';

import type { ScanResult } from '@prisma/client';
import Link from 'next/link';
import { useCallback, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { ManualCodeInput } from '@/components/scanner/ManualCodeInput';
import { QrScanner } from '@/components/scanner/QrScanner';
import { Button } from '@/components/ui/button';
import type { Result } from '@/server/actions';
import { SCAN_RESULT_LABELS } from '@/server/domain/labels';
import type { ScanContext, ScanFeedback as Feedback } from '@/server/services/scanning';
import { RoomChecklist } from './RoomChecklist';
import { SCAN_TONE, ScanFeedback, type FeedbackView } from './ScanFeedback';

type Outcome = { kind: 'room'; room: { id: string; name: string } } | { kind: 'scan'; feedback: Feedback };

type Props = {
  context: ScanContext;
  scan: (values: { rawText: string; roomId: string | null; manual: boolean }) => Promise<Result<Outcome>>;
  undo: (scanId: string) => Promise<Result<null>>;
};

type OwnScan = { scanId: string; result: ScanResult; label: string; undone: boolean };

const FREQUENCY = { ok: 880, warn: 520, error: 220 } as const;

/** Krótki sygnał dźwiękowy i wibracja: wynik słychać bez patrzenia na ekran (§9.4). */
function useSignal() {
  const audio = useRef<AudioContext | null>(null);
  return useCallback((sound: 'ok' | 'warn' | 'error' | 'none') => {
    if (sound === 'none') return;
    try {
      navigator.vibrate?.(sound === 'ok' ? 60 : [80, 60, 80]);
      audio.current ??= new AudioContext();
      const ctx = audio.current;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.frequency.value = FREQUENCY[sound];
      gain.gain.value = 0.08;
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + (sound === 'ok' ? 0.12 : 0.3));
    } catch {
      // Dźwięk i wibracja to dodatek: ich brak nie może zatrzymać skanowania.
    }
  }, []);
}

const ROOM_EVENT = 'sesja:pokoj';

/**
 * Bieżący pokój trzymany w sessionStorage: przetrwa odświeżenie strony na
 * telefonie, a znika po zamknięciu karty.
 */
function useCurrentRoom(key: string, rooms: { id: string }[]) {
  const subscribe = useCallback((notify: () => void) => {
    window.addEventListener(ROOM_EVENT, notify);
    return () => window.removeEventListener(ROOM_EVENT, notify);
  }, []);
  const stored = useSyncExternalStore(subscribe, () => window.sessionStorage.getItem(key), () => null);
  const choose = useCallback(
    (id: string | null) => {
      if (id) window.sessionStorage.setItem(key, id);
      else window.sessionStorage.removeItem(key);
      window.dispatchEvent(new Event(ROOM_EVENT));
    },
    [key],
  );
  return [stored && rooms.some((r) => r.id === stored) ? stored : null, choose] as const;
}

export function SessionScanner({ context, scan, undo }: Props) {
  const needsRoom = context.scope === 'ROOMS';
  const [roomId, chooseRoom] = useCurrentRoom(`sesja:${context.id}:pokoj`, context.rooms);
  const [view, setView] = useState<FeedbackView>({ kind: 'idle', title: '' });
  const [own, setOwn] = useState<OwnScan[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [pending, startTransition] = useTransition();
  const signal = useSignal();

  const handle = useCallback(
    (rawText: string, manual: boolean) => {
      startTransition(async () => {
        const result = await scan({ rawText, roomId, manual });
        if (!result.ok) {
          setView({ kind: 'error', title: 'Skan nie został zapisany', detail: result.message });
          signal('error');
          return;
        }
        if (result.data.kind === 'room') {
          chooseRoom(result.data.room.id);
          setView({ kind: 'room', name: result.data.room.name });
          signal('ok');
          return;
        }
        const f = result.data.feedback;
        setView({ kind: 'scan', result: f.result, message: f.message, equipment: f.equipment });
        signal(SCAN_TONE[f.result].sound);
        setOwn((list) => [
          { scanId: f.scanId, result: f.result, label: f.equipment?.name ?? 'Nieznany kod', undone: false },
          ...list,
        ].slice(0, 8));
        setRefresh((n) => n + 1);
      });
    },
    [scan, roomId, chooseRoom, signal],
  );

  const undoOne = (scanId: string) => {
    startTransition(async () => {
      const result = await undo(scanId);
      if (result.ok) {
        setOwn((list) => list.map((s) => (s.scanId === scanId ? { ...s, undone: true } : s)));
        setView({ kind: 'idle', title: 'Skan cofnięty' });
        setRefresh((n) => n + 1);
      } else {
        setView({ kind: 'error', title: 'Nie udało się cofnąć skanu', detail: result.message });
      }
    });
  };

  const currentRoom = context.rooms.find((r) => r.id === roomId) ?? null;
  const lastScan = view.kind === 'scan' ? view : null;
  const idleTitle = needsRoom && !roomId ? 'Zeskanuj kod pomieszczenia albo wybierz je z listy' : 'Zeskanuj kod sprzętu';

  return (
    <div className="mx-auto grid max-w-md gap-4">
      {needsRoom && (
        <div className="grid gap-1.5">
          <label htmlFor="current-room" className="text-sm font-medium">Bieżące pomieszczenie</label>
          <select
            id="current-room"
            value={roomId ?? ''}
            onChange={(e) => chooseRoom(e.target.value || null)}
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">— zeskanuj kod pomieszczenia —</option>
            {context.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
      )}

      <QrScanner onCode={(text) => handle(text, false)} paused={pending} />

      <ScanFeedback view={pending ? { kind: 'pending' } : view.kind === 'idle' && !view.title ? { kind: 'idle', title: idleTitle } : view} />

      {context.staff && lastScan?.equipment && (
        <Link
          href={`/zgloszenia/nowe?sprzet=${lastScan.equipment.id}&typ=awaria`}
          className="text-[15px] text-steel underline underline-offset-4"
        >
          Zgłoś awarię tego sprzętu
        </Link>
      )}

      <ManualCodeInput onSubmit={(text) => handle(text, true)} disabled={pending} />

      {own.length > 0 && (
        <section aria-label="Twoje ostatnie skany" className="rounded-lg border border-mist bg-canvas">
          <h2 className="border-b border-mist px-4 py-2 text-sm font-semibold">Twoje ostatnie skany</h2>
          <ul>
            {own.map((s) => (
              <li key={s.scanId} className="flex min-h-12 items-center justify-between gap-3 border-b border-mist px-4 py-1.5 last:border-b-0">
                <span className={`min-w-0 text-[15px] ${s.undone ? 'text-slate line-through' : ''}`}>
                  <span className="block truncate">{s.label}</span>
                  <span className="block text-[13px] text-slate">{s.undone ? 'cofnięty' : SCAN_RESULT_LABELS[s.result]}</span>
                </span>
                {!s.undone && (
                  <Button variant="outline" size="sm" className="h-9" disabled={pending} onClick={() => undoOne(s.scanId)}>
                    Cofnij
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(currentRoom || !needsRoom) && (
        <RoomChecklist sessionId={context.id} roomId={currentRoom?.id ?? null} roomName={currentRoom?.name ?? null} refreshKey={refresh} />
      )}
    </div>
  );
}
