'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { phoneOpenedAction, scanAction } from '@/app/b/actions';
import { ManualCodeInput } from '@/components/scanner/ManualCodeInput';
import { QrScanner } from '@/components/scanner/QrScanner';
import { SCAN_TONE, ScanFeedback, type FeedbackView } from '@/components/session/ScanFeedback';

const FREQUENCY = { ok: 880, warn: 520, error: 220 } as const;
/** Po tylu sekundach bez odczytu pojawia się podpowiedź, jak ustawić telefon. */
const STUCK_MS = 6000;

/**
 * Skaner telefonu w otwartym badaniu: ten sam podgląd kamery, pole ręcznego wpisania
 * i pasek wyniku co w sesji inwentaryzacyjnej, ale bez konta i bez zapisu do ewidencji.
 */
export function PhoneScanner({ runId }: { runId: string }) {
  const [view, setView] = useState<FeedbackView>({ kind: 'idle', title: 'Skieruj aparat na kod na ekranie komputera' });
  const [count, setCount] = useState<number | null>(null);
  // Skany idą na serwer po kolei, ale kamera nie czeka na odpowiedź: następny kod można
  // łapać od razu. `waiting` to liczba skanów jeszcze niezapisanych.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [waiting, setWaiting] = useState(0);
  const audio = useRef<AudioContext | null>(null);
  // Każda próba odczytu zeruje odliczanie do podpowiedzi.
  const [attempt, setAttempt] = useState(0);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStuck(true), STUCK_MS);
    return () => clearTimeout(timer);
  }, [attempt]);

  useEffect(() => {
    void phoneOpenedAction(runId, navigator.userAgent);
  }, [runId]);

  const signal = useCallback((sound: 'ok' | 'warn' | 'error' | 'none') => {
    if (sound === 'none') return;
    try {
      navigator.vibrate?.(sound === 'ok' ? 60 : [80, 60, 80]);
      audio.current ??= new AudioContext();
      const oscillator = audio.current.createOscillator();
      const gain = audio.current.createGain();
      oscillator.frequency.value = FREQUENCY[sound];
      gain.gain.value = 0.08;
      oscillator.connect(gain).connect(audio.current.destination);
      oscillator.start();
      oscillator.stop(audio.current.currentTime + (sound === 'ok' ? 0.12 : 0.3));
    } catch {
      // Dźwięk i wibracja to dodatek: ich brak nie może zatrzymać skanowania.
    }
  }, []);

  const submit = useCallback((text: string, manual: boolean) => {
    setStuck(false);
    setAttempt((n) => n + 1);
    // Natychmiastowe potwierdzenie, że kod został złapany; wynik przyjdzie po zapisie.
    try { navigator.vibrate?.(30); } catch { /* wibracja to dodatek */ }
    setWaiting((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        await process();
      } catch {
        setView({ kind: 'error', title: 'Nie zapisano', detail: 'Brak połączenia. Zeskanuj ten kod jeszcze raz.' });
      } finally {
        setWaiting((n) => n - 1);
      }
    });

    async function process() {
      const result = await scanAction(runId, text, manual);
      if (!result.ok) {
        setView({ kind: 'error', title: 'Nie zapisano', detail: result.message });
        return signal('error');
      }
      const { result: outcome, number, name, scanned } = result.data;
      if (outcome === 'ROOM') {
        // Licznik z próby nie przechodzi do właściwego spisu.
        setCount(0);
        setView({ kind: 'room', name: 'pomieszczenie badania. Przewiń stronę na komputerze w dół' });
        return signal('ok');
      }
      if (outcome === 'NO_ROOM') {
        setView({ kind: 'error', title: 'Najpierw zeskanuj kod pomieszczenia', detail: 'To pierwszy, duży kod na stronie.' });
        return signal('error');
      }
      setCount(scanned);
      setView({
        kind: 'scan',
        result: outcome,
        message: outcome === 'MATCH' ? 'Zgodny' : outcome === 'SURPLUS' ? 'Nie ma na liście tego pomieszczenia' : '',
        equipment: name ? { id: number, name, inventoryNumber: number } : undefined,
      });
      signal(SCAN_TONE[outcome].sound);
    }
  }, [runId, signal]);

  return (
    <div className="grid gap-4">
      <ScanFeedback view={waiting > 0 && view.kind === 'idle' ? { kind: 'pending' } : view} />
      <QrScanner onCode={(text) => submit(text, false)} />
      {stuck ? (
        <div role="status" className="rounded-lg border border-warn bg-warn-bg p-3 text-[14px] text-graphite">
          <p className="font-semibold">Kod się nie łapie?</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Powoli przybliż albo oddal telefon. Cały kod ma być w ramce.</li>
            <li>Trzymaj telefon prosto do ekranu, bez odblasków.</li>
            <li>Na komputerze kliknij Powiększ kody.</li>
            <li>Ostatecznie wpisz poniżej numer spod kodu.</li>
          </ul>
        </div>
      ) : (
        <p className="text-[13px] text-steel">Trzymaj telefon 15–25 cm od ekranu. Po udanym skanie telefon zawibruje.</p>
      )}
      <ManualCodeInput onSubmit={(text) => submit(text, true)} />
      {count !== null && (
        <p role="status" className="text-center text-[15px] text-steel">
          Zeskanowano pozycji: {count}{waiting > 0 ? ' · zapisuję…' : ''}
        </p>
      )}
    </div>
  );
}
