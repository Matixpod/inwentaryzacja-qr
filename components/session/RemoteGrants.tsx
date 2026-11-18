'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Result } from '@/server/actions';
import type { RemoteCandidate } from '@/server/services/remote';

type Props = {
  items: RemoteCandidate[];
  action: (equipmentId: string, reason: string) => Promise<Result<null>>;
};

/** Zgody Admina na potwierdzenie zdalne sprzętu poza siedzibą (§9.5). */
export function RemoteGrants({ items, action }: Props) {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const grant = (equipmentId: string) => {
    setError(null);
    startTransition(async () => {
      const result = await action(equipmentId, reasons[equipmentId] ?? '');
      if (result.ok) toast.success('Zgoda przyznana. Posiadacz ma zadanie w „Mój sprzęt”.');
      else setError(result.message);
    });
  };

  return (
    <section className="mt-3 rounded-lg border border-mist bg-canvas md:mt-5" aria-label="Sprzęt poza siedzibą">
      <header className="border-b border-mist px-4 py-3 md:px-5">
        <h2 className="text-base font-semibold">Sprzęt poza siedzibą</h2>
        <p className="text-xs text-slate">
          Domyślnie posiadacz przynosi sprzęt do biura. Wyjątkowo możesz zezwolić na potwierdzenie zdalne:
          posiadacz skanuje kod na sprzęcie i wpisuje końcówkę numeru seryjnego.
        </p>
      </header>
      <ul>
        {items.map((i) => (
          <li key={i.equipmentId} className="grid gap-2 border-b border-mist px-4 py-3 last:border-b-0 md:px-5">
            <p className="text-[15px]">
              <span className="font-medium">{i.name}</span>{' '}
              <span className="font-mono text-[13px] text-steel">{i.inventoryNumber}</span>
              <span className="block text-[13px] text-slate">{i.holder}</span>
            </p>
            {i.confirmed ? (
              <p className="text-[13px] text-ok">Zeskanowany albo potwierdzony.</p>
            ) : i.granted ? (
              <p className="text-[13px] text-steel">Zgoda przyznana: czeka na potwierdzenie posiadacza.</p>
            ) : !i.hasSerial ? (
              <p className="text-[13px] text-slate">Brak numeru seryjnego: sprzęt trzeba przynieść do skanu.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Input
                  aria-label={`Uzasadnienie zgody: ${i.name}`}
                  placeholder="Uzasadnienie (opcjonalnie)"
                  maxLength={300}
                  className="min-w-0 flex-1 md:h-10"
                  value={reasons[i.equipmentId] ?? ''}
                  onChange={(e) => setReasons((r) => ({ ...r, [i.equipmentId]: e.target.value }))}
                />
                <Button variant="outline" className="h-11 md:h-10" disabled={pending} onClick={() => grant(i.equipmentId)}>
                  Zezwól na potwierdzenie zdalne
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="m-4 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
    </section>
  );
}
