'use client';

import { useEffect, useRef, useState } from 'react';

type Status = 'starting' | 'scanning' | 'insecure' | 'denied' | 'unavailable';

const MESSAGES: Record<Exclude<Status, 'starting' | 'scanning'>, string> = {
  insecure: 'Kamera działa tylko przez bezpieczne połączenie (HTTPS). Wpisz numer ręcznie.',
  denied: 'Brak zgody na użycie kamery. Zezwól na nią w ustawieniach przeglądarki albo wpisz numer ręcznie.',
  unavailable: 'Nie udało się uruchomić kamery na tym urządzeniu. Wpisz numer ręcznie.',
};

/** Ten sam kod trzymany przed kamerą nie jest zgłaszany częściej niż co 2,5 s. */
const REPEAT_MS = 2500;

/**
 * Skaner kodów QR w przeglądarce (@zxing/browser). Zgłasza surowy tekst kodu;
 * jego znaczenie rozstrzyga serwer. Gdy kamery nie da się użyć, pokazuje
 * przyczynę: ręczne wpisanie numeru jest zawsze dostępne obok.
 */
export function QrScanner({ onCode, paused = false }: { onCode: (text: string) => void; paused?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const pausedRef = useRef(paused);
  const [status, setStatus] = useState<Status>('starting');

  useEffect(() => {
    onCodeRef.current = onCode;
    pausedRef.current = paused;
  }, [onCode, paused]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    let last = { text: '', at: 0 };

    async function start() {
      if (!window.isSecureContext) return setStatus('insecure');
      if (!navigator.mediaDevices?.getUserMedia) return setStatus('unavailable');
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromConstraints(
          // Tylna kamera telefonu; na komputerze dowolna dostępna.
          { video: { facingMode: { ideal: 'environment' } }, audio: false },
          videoRef.current ?? undefined,
          (result) => {
            if (!result || pausedRef.current) return;
            const text = result.getText();
            const now = Date.now();
            if (text === last.text && now - last.at < REPEAT_MS) return;
            last = { text, at: now };
            onCodeRef.current(text);
          },
        );
        if (cancelled) controls.stop();
        else {
          stop = () => controls.stop();
          setStatus('scanning');
        }
      } catch (e) {
        if (cancelled) return;
        const name = e instanceof DOMException ? e.name : '';
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
      }
    }
    void start();

    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  const problem = status === 'insecure' || status === 'denied' || status === 'unavailable';

  return (
    <div className="overflow-hidden rounded-lg border border-mist bg-graphite">
      {problem ? (
        <p role="status" className="bg-canvas p-4 text-[15px] text-steel">{MESSAGES[status]}</p>
      ) : (
        <div className="relative aspect-[4/3] w-full">
          <video ref={videoRef} muted playsInline className="size-full object-cover" aria-label="Podgląd kamery" />
          {status === 'starting' && (
            <p className="absolute inset-0 grid place-items-center text-[15px] text-canvas">Uruchamianie kamery…</p>
          )}
          {/* Ramka celownika: sama obwódka, bez zasłaniania obrazu. */}
          <div aria-hidden className="pointer-events-none absolute inset-[18%] rounded-lg border-2 border-canvas/80" />
        </div>
      )}
    </div>
  );
}
