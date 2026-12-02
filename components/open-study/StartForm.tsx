'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { startRunAction } from '@/app/b/actions';
import { Button } from '@/components/ui/button';

function Choice({ legend, name, options, value, onChange }: {
  legend: string; name: string; options: readonly string[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[15px] font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option}
            className={`cursor-pointer rounded-[20px] border px-4 py-2 text-[15px] ${
              value === option ? 'border-graphite bg-graphite text-canvas' : 'border-mist bg-canvas'
            }`}
          >
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} className="sr-only" />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function StartForm({ campaign, ages, experiences }: { campaign: string; ages: readonly string[]; experiences: readonly string[] }) {
  const router = useRouter();
  const [age, setAge] = useState('');
  const [experience, setExperience] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="grid gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await startRunAction(campaign, age, experience);
          if (!result.ok) return setError(result.message);
          router.push(`/b/r/${result.data.id}`);
        });
      }}
    >
      <Choice legend="Ile masz lat?" name="age" options={ages} value={age} onChange={setAge} />
      <Choice legend="Czy brałeś lub brałaś udział w inwentaryzacji (spisie sprzętu)?" name="experience" options={experiences} value={experience} onChange={setExperience} />
      {error && <p role="alert" className="text-[15px] text-destructive">{error}</p>}
      <Button type="submit" className="h-11 justify-self-start" disabled={pending || !age || !experience}>
        {pending ? 'Przygotowuję…' : 'Zgadzam się i zaczynam'}
      </Button>
    </form>
  );
}
