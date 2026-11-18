'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';

type Option = { id: string; label: string };

type Props = {
  mode: 'create' | 'edit';
  initial: Record<string, string>;
  categories: Option[];
  /** Tylko przy tworzeniu: pomieszczenie początkowe. */
  rooms?: Option[];
  cancelHref: string;
  action: (values: Record<string, string>) => Promise<Result<{ id: string }>>;
};

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10';

export function EquipmentForm(props: Props) {
  const router = useRouter();
  const [values, setValues] = useState(props.initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const field = (name: string) => ({
    id: `eq-${name}`,
    value: values[name] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues((v) => ({ ...v, [name]: e.target.value })),
  });

  return (
    <form
      className="grid max-w-2xl gap-4 rounded-lg border border-mist bg-canvas p-4 md:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await props.action(values);
          if (result.ok) {
            toast.success(props.mode === 'create' ? 'Dodano sprzęt' : 'Zapisano zmiany');
            router.push(`/sprzet/${result.data.id}`);
          } else {
            setError(result.message);
          }
        });
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="eq-inventoryNumber">Numer inwentarzowy</Label>
          <Input {...field('inventoryNumber')} required maxLength={50} className="font-mono" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="eq-serialNumber">Numer seryjny (opcjonalnie)</Label>
          <Input {...field('serialNumber')} maxLength={100} className="font-mono" />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="eq-name">Nazwa / model</Label>
        <Input {...field('name')} required maxLength={150} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="eq-categoryId">Kategoria</Label>
          <select {...field('categoryId')} required className={selectClass}>
            <option value="" disabled>— wybierz —</option>
            {props.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
        {props.rooms && (
          <div className="grid gap-1.5">
            <Label htmlFor="eq-roomId">Pomieszczenie</Label>
            <select {...field('roomId')} className={selectClass}>
              {props.rooms.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="eq-purchaseDate">Data zakupu (opcjonalnie)</Label>
          <Input {...field('purchaseDate')} type="date" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="eq-value">Wartość w zł (opcjonalnie)</Label>
          <Input {...field('value')} inputMode="decimal" placeholder="np. 4800,50" />
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <Link href={props.cancelHref} className={buttonVariants({ variant: 'outline' })}>Anuluj</Link>
        <Button type="submit" disabled={pending}>
          {pending ? 'Zapisywanie…' : props.mode === 'create' ? 'Dodaj sprzęt' : 'Zapisz zmiany'}
        </Button>
      </div>
    </form>
  );
}
