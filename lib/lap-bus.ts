// Łącznik między stoperem badania a przyciskami przy pozycjach (strona /badanie):
// przycisk prosi o okrążenie, stoper je zapisuje. Poza pomiarem prośba jest ignorowana.

type Listener = () => void;

export function createLapBus() {
  let isRunning = false;
  let runNumber = 0;
  const lapListeners = new Set<Listener>();
  const stateListeners = new Set<Listener>();
  const notify = () => stateListeners.forEach((l) => l());

  return {
    /** Nowy pomiar: przyciski pozycji wracają do stanu początkowego. */
    start() {
      isRunning = true;
      runNumber += 1;
      notify();
    },
    stop() {
      if (!isRunning) return;
      isRunning = false;
      notify();
    },
    running: () => isRunning,
    run: () => runNumber,
    /** Zwraca `false`, gdy pomiar nie trwa. */
    requestLap(): boolean {
      if (!isRunning) return false;
      lapListeners.forEach((l) => l());
      return true;
    },
    onLap(listener: Listener): () => void {
      lapListeners.add(listener);
      return () => lapListeners.delete(listener);
    },
    subscribe(listener: Listener): () => void {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
  };
}

/** Jeden łącznik na kartę przeglądarki. */
export const lapBus = createLapBus();
