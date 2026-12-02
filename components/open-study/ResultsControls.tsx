'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import {
  createCampaignAction, deleteRunAction, setCampaignActiveAction, setExcludedAction,
} from '@/app/(app)/badanie/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Result } from '@/server/actions';

function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<Result<null>>, done?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) return void toast.error(result.message);
      done?.();
      router.refresh();
    });
  return [pending, run] as const;
}

export function CampaignForm() {
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [pending, run] = useRun();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => createCampaignAction(code, label), () => { setCode(''); setLabel(''); });
      }}
    >
      <label className="grid gap-1 text-[13px] font-medium text-slate">
        Kod w adresie (np. znajomi)
        <Input value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} maxLength={30} className="w-44" required />
      </label>
      <label className="grid gap-1 text-[13px] font-medium text-slate">
        Opis grupy
        <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} className="w-64" required />
      </label>
      <Button type="submit" disabled={pending}>Dodaj kampanię</Button>
    </form>
  );
}

export function CampaignToggle({ code, active }: { code: string; active: boolean }) {
  const [pending, run] = useRun();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setCampaignActiveAction(code, !active))}>
      {active ? 'Wyłącz' : 'Włącz'}
    </Button>
  );
}

export function CopyLink({ path }: { path: string }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        await navigator.clipboard?.writeText(`${window.location.origin}${path}`);
        toast.success('Skopiowano odnośnik');
      }}
    >
      Kopiuj odnośnik
    </Button>
  );
}

export function RunControls({ id, excluded }: { id: string; excluded: boolean }) {
  const [pending, run] = useRun();
  return (
    <span className="flex gap-1">
      <Button size="xs" variant="outline" disabled={pending} onClick={() => run(() => setExcludedAction(id, !excluded))}>
        {excluded ? 'Przywróć' : 'Wyklucz'}
      </Button>
      <Button
        size="xs"
        variant="destructive"
        disabled={pending}
        onClick={() => {
          if (window.confirm('Usunąć to podejście razem ze zdarzeniami? Tego nie da się cofnąć.')) run(() => deleteRunAction(id));
        }}
      >
        Usuń
      </Button>
    </span>
  );
}
