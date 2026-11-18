'use client';

import { useState, useTransition } from 'react';
import { QrScanner } from '@/components/scanner/QrScanner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';

type Props = {
  attemptsLeft: number;
  action: (values: { rawText: string; serialSuffix: string }) => Promise<Result<{ equipmentName: string }>>;
};

/**
 * Potwierdzenie zdalne (§9.5): kod QR z naklejki i cztery ostatnie znaki numeru
 * seryjnego z tabliczki. Obu rzeczy nie da się podać bez sprzętu w ręku.
 */
export function RemoteConfirm({ attemptsLeft, action }: Props) {
  const [code, setCode] = useState('');
  const [suffix, setSuffix] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  if (done) {
    return (
      <p role="status" className="rounded-lg bg-ok-bg px-4 py-3 font-semibold text-ok">
        Potwierdzono posiadanie sprzętu. Dziękujemy.
      </p>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await action({ rawText: code, serialSuffix: suffix });
          if (result.ok) setDone(true);
          else setError(result.message);
        });
      }}
    >
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">1. Zeskanuj naklejkę na sprzęcie</p>
        {code ? (
          <p role="status" className="rounded-lg bg-ash px-4 py-3 text-[15px]">
            Kod odczytany.{' '}
            <button type="button" className="underline underline-offset-4" onClick={() => setCode('')}>Skanuj ponownie</button>
          </p>
        ) : (
          <QrScanner onCode={setCode} paused={pending} />
        )}
        <Label htmlFor="remote-code" className="mt-1 text-[13px] font-normal text-slate">
          Kamera nie działa? Przepisz kod wydrukowany obok kodu QR.
        </Label>
        <Input
          id="remote-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={300}
          autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="np. K7X2QAB" className="font-mono"
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="remote-suffix">2. Wpisz 4 ostatnie znaki numeru seryjnego z tabliczki</Label>
        <Input
          id="remote-suffix" required value={suffix} onChange={(e) => setSuffix(e.target.value)} maxLength={10}
          autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="np. 7KQ2" className="max-w-40 font-mono"
        />
        <p className="text-[13px] text-slate">Pozostało prób: {attemptsLeft}. Po ich wyczerpaniu sprzęt trzeba przynieść do biura.</p>
      </div>

      {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" className="h-11 w-fit md:h-10" disabled={pending || !code.trim() || !suffix.trim()}>
        {pending ? 'Sprawdzanie…' : 'Potwierdź posiadanie'}
      </Button>
    </form>
  );
}
