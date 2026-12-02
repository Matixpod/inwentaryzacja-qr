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
 * Odstęp między próbami odczytu. Biblioteka ZXing domyślnie czeka 500 ms, czyli sprawdza
 * obraz dwa razy na sekundę; przy 80 ms kod jest łapany, gdy tylko znajdzie się w kadrze.
 */
const ATTEMPT_MS = 80;
const AFTER_SUCCESS_MS = 250;
/**
 * Krótka przerwa po każdym odczycie: skaner pokazuje, że kod został złapany, i przez ten
 * czas nie przyjmuje następnego. Bez niej dwa sąsiednie kody potrafią wejść jeden po drugim,
 * zanim użytkownik zdąży zobaczyć, co się stało.
 */
const COOLDOWN_MS = 600;

/** Stan widoczny dla użytkownika pod podglądem kamery. */
type Signal = 'ready' | 'caught' | 'same';

/** Wbudowany w przeglądarkę detektor kodów (Chrome na Androidzie, Safari od 17.4): szybszy niż ZXing. */
type NativeDetector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
};

async function nativeDetector(): Promise<NativeDetector | null> {
  const Detector = (window as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  try {
    return (await Detector.getSupportedFormats()).includes('qr_code') ? new Detector({ formats: ['qr_code'] }) : null;
  } catch {
    return null;
  }
}

/** Ciągłe ustawianie ostrości, jeśli aparat to potrafi; brak wsparcia nie jest błędem. */
function keepFocus(stream: MediaStream): void {
  const track = stream.getVideoTracks()[0];
  const capabilities = track?.getCapabilities?.() as { focusMode?: string[] } | undefined;
  if (!capabilities?.focusMode?.includes('continuous')) return;
  void track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
}

/**
 * Skaner kodów QR w przeglądarce. Zgłasza surowy tekst kodu; jego znaczenie rozstrzyga
 * serwer. Używa detektora wbudowanego w przeglądarkę, a gdy go nie ma, biblioteki
 * @zxing/browser. Gdy kamery nie da się użyć, pokazuje przyczynę: ręczne wpisanie numeru
 * jest zawsze dostępne obok.
 */
export function QrScanner({ onCode, paused = false }: { onCode: (text: string) => void; paused?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const pausedRef = useRef(paused);
  const [status, setStatus] = useState<Status>('starting');
  const [signal, setSignal] = useState<Signal>('ready');
  // Numer odczytu: zmiana uruchamia animację paska od początku.
  const [catchNo, setCatchNo] = useState(0);

  useEffect(() => {
    onCodeRef.current = onCode;
    pausedRef.current = paused;
  }, [onCode, paused]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    let last = { text: '', at: 0 };
    let lockedUntil = 0;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;

    const report = (text: string) => {
      if (!text || pausedRef.current) return;
      const now = Date.now();
      if (now < lockedUntil) return;
      if (text === last.text && now - last.at < REPEAT_MS) {
        // Ten sam kod nadal w kadrze: nie zgłaszamy go drugi raz, ale mówimy o tym użytkownikowi.
        setSignal('same');
        // Gdy kod zniknie z kadru, odczyty ustają i po chwili skaner wraca do gotowości.
        clearTimeout(readyTimer);
        readyTimer = setTimeout(() => setSignal('ready'), 800);
        return;
      }
      last = { text, at: now };
      lockedUntil = now + COOLDOWN_MS;
      setSignal('caught');
      setCatchNo((n) => n + 1);
      clearTimeout(readyTimer);
      readyTimer = setTimeout(() => setSignal('ready'), COOLDOWN_MS);
      onCodeRef.current(text);
    };

    async function start() {
      if (!window.isSecureContext) return setStatus('insecure');
      if (!navigator.mediaDevices?.getUserMedia) return setStatus('unavailable');
      const video = videoRef.current;
      if (!video) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          // Tylna kamera telefonu (na komputerze dowolna). Obraz 720p: przy domyślnej,
          // niskiej rozdzielczości moduły kodu zlewają się z większej odległości.
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        const release = () => stream.getTracks().forEach((track) => track.stop());
        if (cancelled) return release();
        keepFocus(stream);

        const detector = await nativeDetector();
        if (detector) {
          video.srcObject = stream;
          await video.play();
          let busy = false;
          const timer = setInterval(async () => {
            if (busy || pausedRef.current || video.readyState < 2) return;
            busy = true;
            try {
              const codes = await detector.detect(video);
              if (codes[0]) report(codes[0].rawValue);
            } catch {
              // Pojedyncza nieudana klatka nie przerywa skanowania.
            } finally {
              busy = false;
            }
          }, ATTEMPT_MS);
          stop = () => {
            clearInterval(timer);
            release();
            video.srcObject = null;
          };
        } else {
          const { BrowserQRCodeReader } = await import('@zxing/browser');
          const reader = new BrowserQRCodeReader(undefined, {
            delayBetweenScanAttempts: ATTEMPT_MS,
            delayBetweenScanSuccess: AFTER_SUCCESS_MS,
          });
          const controls = await reader.decodeFromStream(stream, video, (result) => {
            if (result) report(result.getText());
          });
          stop = () => {
            controls.stop();
            release();
          };
        }
        if (cancelled) stop();
        else setStatus('scanning');
      } catch (e) {
        if (cancelled) return;
        const name = e instanceof DOMException ? e.name : '';
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
      }
    }
    void start();

    return () => {
      cancelled = true;
      clearTimeout(readyTimer);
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
          <div
            aria-hidden
            className={`pointer-events-none absolute inset-[18%] rounded-lg border-2 transition-colors ${
              signal === 'caught' ? 'border-4 border-[#3fbf6f]' : 'border-canvas/80'
            }`}
          />
          {status === 'scanning' && (
            <div className="absolute inset-x-0 bottom-0 bg-graphite/85 px-3 py-2">
              <p role="status" className="flex items-center gap-2 text-[14px] text-canvas">
                <span
                  aria-hidden
                  className={`inline-block size-2.5 rounded-full ${
                    signal === 'ready' ? 'bg-[#3fbf6f]' : signal === 'caught' ? 'bg-ember' : 'bg-[#e0b030]'
                  }`}
                />
                {signal === 'ready' && 'Gotowy: skieruj na kod'}
                {signal === 'caught' && 'Zeskanowano. Chwila…'}
                {signal === 'same' && 'Ten sam kod. Skieruj na następny'}
              </p>
              {/* Pasek odlicza przerwę po odczycie; gdy dojdzie do końca, można skanować dalej. */}
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-canvas/25">
                {signal === 'caught' && (
                  <div
                    key={catchNo}
                    className="scan-cooldown h-full origin-left bg-ember"
                    style={{ animationDuration: `${COOLDOWN_MS}ms` }}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
