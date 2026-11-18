'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';

type Values = { firstName: string; lastName: string; email: string; company: string };
type Props = { action: (values: Values) => Promise<Result<{ name: string }>> };

const EMPTY: Values = { firstName: '', lastName: '', email: '', company: '' };

/** Osoba z zewnątrz (§9.3): tylko imię, nazwisko, e-mail i opcjonalnie firma. */
export function AddExternalMember({ action }: Props) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Values>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (key: keyof Values, value: string) => setValues((v) => ({ ...v, [key]: value }));

  if (!open) {
    return (
      <Button variant="outline" className="mt-4 h-11 md:h-10" onClick={() => setOpen(true)}>
        Dodaj osobę z zewnątrz
      </Button>
    );
  }
  return (
    <form
      className="mt-4 grid gap-3 rounded-lg border border-mist p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await action(values);
          if (result.ok) {
            toast.success(`${result.data.name}: dodano do zespołu. Zaproszenie przyjdzie e-mailem.`);
            setValues(EMPTY);
            setOpen(false);
          } else {
            setError(result.message);
          }
        });
      }}
    >
      <p className="text-[13px] text-slate">
        Osoba dostanie zaproszenie e-mailem i będzie mogła wyłącznie skanować w tej sesji.
        Po zamknięciu wszystkich jej sesji konto przestanie działać.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="ext-first">Imię</Label>
          <Input id="ext-first" required maxLength={100} value={values.firstName} onChange={(e) => set('firstName', e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ext-last">Nazwisko</Label>
          <Input id="ext-last" required maxLength={100} value={values.lastName} onChange={(e) => set('lastName', e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ext-email">Adres e-mail</Label>
          <Input id="ext-email" type="email" required maxLength={254} value={values.email} onChange={(e) => set('email', e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ext-company">Firma (opcjonalnie)</Label>
          <Input id="ext-company" maxLength={100} value={values.company} onChange={(e) => set('company', e.target.value)} />
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 md:h-10" disabled={pending}>{pending ? 'Zapraszanie…' : 'Zaproś i dodaj'}</Button>
        <Button type="button" variant="outline" className="h-11 md:h-10" disabled={pending} onClick={() => setOpen(false)}>Anuluj</Button>
      </div>
    </form>
  );
}
