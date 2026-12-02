'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { lapBus } from '@/lib/lap-bus';

/** Przycisk przy pozycji w spisie ręcznym: zapisuje okrążenie stopera, jeden raz na pomiar. */
export function LapButton() {
  const running = useSyncExternalStore(lapBus.subscribe, lapBus.running, () => false);
  const run = useSyncExternalStore(lapBus.subscribe, lapBus.run, () => 0);
  const [doneInRun, setDoneInRun] = useState(-1);
  const done = doneInRun === run;

  return (
    <Button
      variant={done ? 'secondary' : 'default'}
      disabled={!running || done}
      onClick={() => {
        if (lapBus.requestLap()) setDoneInRun(run);
      }}
    >
      {done ? 'Zapisano' : 'Zaznaczone'}
    </Button>
  );
}
