'use client';

import { useEffect, useState } from 'react';

/**
 * Odpytuje adres co `intervalMs` i zwraca ostatnią odpowiedź JSON.
 * Gdy karta jest ukryta (telefon w kieszeni), odpytywanie się zatrzymuje,
 * a po powrocie od razu pobiera świeże dane. Zmiana `refreshKey` wymusza
 * natychmiastowe pobranie, np. tuż po własnym skanie.
 */
export function usePolling<T>(
  url: string | null,
  intervalMs = 4000,
  refreshKey: unknown = 0,
): { data: T | undefined; error: unknown } {
  const [state, setState] = useState<{ url: string | null; data: T | undefined; error: unknown }>({
    url, data: undefined, error: undefined,
  });

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = async () => {
      try {
        const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as T;
        if (!cancelled) setState({ url, data, error: undefined });
      } catch (error) {
        // Ostatnie dobre dane zostają na ekranie; błąd sieci jest przejściowy.
        if (!cancelled) setState((s) => ({ url, data: s.url === url ? s.data : undefined, error }));
      }
    };
    const start = () => {
      void load();
      timer = setInterval(load, intervalMs);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      stop();
      if (document.visibilityState === 'visible') start();
    };

    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [url, intervalMs, refreshKey]);

  // Dane innego adresu (np. poprzedniego pokoju) nie są pokazywane.
  return state.url === url ? { data: state.data, error: state.error } : { data: undefined, error: undefined };
}
