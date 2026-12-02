'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDuration } from '@/lib/format';
import { lapBus } from '@/lib/lap-bus';

const seconds = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',');

/**
 * Stoper badania przypięty do góry ekranu. W spisie ręcznym okrążenie (jedna pozycja)
 * zapisuje przycisk przy pozycji albo spacja; w spisie aplikacją mierzony jest tylko
 * czas łączny, bo godzinę każdego skanu zapisuje system. Po zatrzymaniu wynik można skopiować.
 */
export function StudyTimer({ label, laps: withLaps }: { label: string; laps: boolean }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [marks, setMarks] = useState<number[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const lastMark = useRef(0);

  const running = startedAt !== null && total === null;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, [running]);

  // Opuszczenie strony kończy pomiar także dla przycisków pozycji.
  useEffect(() => () => lapBus.stop(), []);

  const start = useCallback(() => {
    const t = performance.now();
    lastMark.current = t;
    setMarks([]);
    setTotal(null);
    setNow(t);
    setStartedAt(t);
    lapBus.start();
  }, []);

  const lap = useCallback(() => {
    const t = performance.now();
    const previous = lastMark.current;
    lastMark.current = t;
    setMarks((list) => [...list, t - previous]);
  }, []);

  const stop = useCallback(() => {
    if (startedAt === null) return;
    const t = performance.now();
    if (withLaps) {
      const previous = lastMark.current;
      setMarks((list) => [...list, t - previous]);
    }
    setTotal(t - startedAt);
    lapBus.stop();
  }, [startedAt, withLaps]);

  useEffect(() => {
    if (!running || !withLaps) return;
    const off = lapBus.onLap(lap);
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      event.preventDefault(); // spacja nie może przewijać strony
      lap();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      off();
      window.removeEventListener('keydown', onKey);
    };
  }, [running, withLaps, lap]);

  const elapsed = total ?? (startedAt === null ? 0 : now - startedAt);
  const report = total === null
    ? ''
    : [
        label,
        `czas łączny: ${formatDuration(total)} (${seconds(total)} s)`,
        ...(withLaps ? ['okrążenia [s] (ostatnie: ustalanie różnic):', ...marks.map((m, i) => `${i + 1};${seconds(m)}`)] : []),
      ].join('\n');

  return (
    <div className="sticky top-0 z-20 -mx-4 mb-6 border-b border-mist bg-canvas px-4 py-3 md:-mx-6 md:px-6 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-2xl tabular-nums" aria-live="off">{formatDuration(elapsed)}</span>
        {withLaps && <span className="text-[15px] text-steel">zapisane pozycje: {marks.length}</span>}
        {!running && <Button onClick={start}>{total === null ? 'Start' : 'Od nowa'}</Button>}
        {running && <Button variant="destructive" onClick={stop}>Stop</Button>}
      </div>
      {total !== null && (
        <div className="mt-3 grid gap-2">
          <label className="text-[13px] font-medium text-slate" htmlFor="study-report">
            Wynik: skopiuj i wyślij prowadzącemu
          </label>
          <textarea
            id="study-report"
            readOnly
            value={report}
            rows={withLaps ? 8 : 3}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-lg border border-input bg-card p-3 font-mono text-[13px]"
          />
          <Button variant="outline" className="justify-self-start" onClick={() => navigator.clipboard?.writeText(report)}>
            Kopiuj wynik
          </Button>
        </div>
      )}
    </div>
  );
}
