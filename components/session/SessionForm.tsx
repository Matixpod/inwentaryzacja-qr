'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';
import type { SessionFormOptions } from '@/server/services/sessions';

type Values = {
  scope: 'ROOMS' | 'DEPARTMENT';
  name: string;
  roomIds: string[];
  departmentId: string;
  memberIds: string[];
};

type Props = {
  options: SessionFormOptions;
  initialRoomId?: string;
  action: (values: Values) => Promise<Result<{ id: string }>>;
};

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10';
const checkClass = 'flex min-h-11 items-center gap-3 rounded-lg px-2 text-[15px] hover:bg-ash md:min-h-9';

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function SessionForm({ options, initialRoomId, action }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<Values>({
    scope: 'ROOMS',
    name: '',
    roomIds: initialRoomId && options.rooms.some((r) => r.id === initialRoomId) ? [initialRoomId] : [],
    departmentId: '',
    memberIds: [],
  });
  const [personFilter, setPersonFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));

  const buildings = [...new Set(options.rooms.map((r) => r.building ?? 'Pomieszczenia systemowe'))];
  const filter = personFilter.trim().toLowerCase();
  // Zaznaczone osoby zostają na liście także wtedy, gdy nie pasują do filtra.
  const people = options.people.filter(
    (p) => !filter || p.label.toLowerCase().includes(filter) || values.memberIds.includes(p.id),
  );

  return (
    <form
      className="grid max-w-3xl gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await action(values);
          if (result.ok) {
            toast.success('Sesja założona. Lista oczekiwana została zamrożona.');
            router.push(`/inwentaryzacja/${result.data.id}`);
          } else {
            setError(result.message);
          }
        });
      }}
    >
      <section className="grid gap-4 rounded-lg border border-mist bg-canvas p-4 md:p-5">
        <div className="grid gap-1.5">
          <Label htmlFor="session-name">Nazwa sesji</Label>
          <Input
            id="session-name" required maxLength={100} placeholder="np. Dział Programistów, listopad 2026"
            value={values.name} onChange={(e) => set('name', e.target.value)}
          />
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Zakres</legend>
          <label className={checkClass}>
            <input type="radio" name="scope" className="size-4 accent-[#202020]" checked={values.scope === 'ROOMS'} onChange={() => set('scope', 'ROOMS')} />
            Pomieszczenia: cały sprzęt, który w nich stoi
          </label>
          <label className={checkClass}>
            <input type="radio" name="scope" className="size-4 accent-[#202020]" checked={values.scope === 'DEPARTMENT'} onChange={() => set('scope', 'DEPARTMENT')} />
            Dział: sprzęt osób z działu, także poza siedzibą
          </label>
        </fieldset>

        {values.scope === 'ROOMS' ? (
          <fieldset className="grid gap-3">
            <legend className="mb-1 text-sm font-medium">Pomieszczenia ({values.roomIds.length})</legend>
            {buildings.map((building) => (
              <div key={building}>
                <p className="px-2 text-[13px] font-medium text-slate">{building}</p>
                <div className="grid sm:grid-cols-2 md:grid-cols-3">
                  {options.rooms
                    .filter((r) => (r.building ?? 'Pomieszczenia systemowe') === building)
                    .map((r) => (
                      <label key={r.id} className={checkClass}>
                        <input
                          type="checkbox" className="size-4 accent-[#202020]"
                          checked={values.roomIds.includes(r.id)}
                          onChange={() => set('roomIds', toggle(values.roomIds, r.id))}
                        />
                        {r.label}
                      </label>
                    ))}
                </div>
              </div>
            ))}
          </fieldset>
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor="session-department">Dział</Label>
            <select
              id="session-department" required className={selectClass}
              value={values.departmentId} onChange={(e) => set('departmentId', e.target.value)}
            >
              <option value="" disabled>— wybierz —</option>
              {options.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </div>
        )}
      </section>

      <section className="grid gap-3 rounded-lg border border-mist bg-canvas p-4 md:p-5">
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Zespół spisowy ({values.memberIds.length})</legend>
          <p className="text-[13px] text-slate">
            Osoby z zespołu skanują sprzęt w tej sesji, niezależnie od swojej roli. Nikt nie potwierdzi własnego sprzętu.
            Osobę z zewnątrz (audytora, firmę spisową) dodasz po założeniu sesji, w jej widoku.
          </p>
          <Input
            aria-label="Szukaj osoby" placeholder="Szukaj osoby" value={personFilter}
            onChange={(e) => setPersonFilter(e.target.value)}
          />
          <div className="grid max-h-72 overflow-y-auto sm:grid-cols-2">
            {people.map((p) => (
              <label key={p.id} className={checkClass}>
                <input
                  type="checkbox" className="size-4 accent-[#202020]" value={p.id}
                  checked={values.memberIds.includes(p.id)}
                  onChange={() => set('memberIds', toggle(values.memberIds, p.id))}
                />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <p className="text-[15px] text-steel">
        Po założeniu sesji sprzętu z jej listy nie można przypisywać, przenosić ani wycofywać aż do zamknięcia.
        Zgłoszenia awarii i zaginięć działają normalnie.
      </p>
      {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 md:h-10" disabled={pending}>
          {pending ? 'Zakładanie…' : 'Rozpocznij inwentaryzację'}
        </Button>
        <Button type="button" variant="outline" className="h-11 md:h-10" disabled={pending} onClick={() => router.push('/inwentaryzacja')}>
          Anuluj
        </Button>
      </div>
    </form>
  );
}
