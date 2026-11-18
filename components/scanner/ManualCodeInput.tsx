'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Ręczne wpisanie numeru inwentarzowego albo kodu z naklejki (np. gdy naklejka jest uszkodzona). */
export function ManualCodeInput({ onSubmit, disabled = false }: { onSubmit: (text: string) => void; disabled?: boolean }) {
  const [text, setText] = useState('');
  return (
    <form
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSubmit(text);
      }}
    >
      <Label htmlFor="manual-code">Numer inwentarzowy lub kod z naklejki</Label>
      <div className="flex gap-2">
        <Input
          id="manual-code"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={50}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="np. IT/2026/0153"
          className="font-mono"
        />
        <Button type="submit" disabled={disabled || !text.trim()}>Szukaj</Button>
      </div>
    </form>
  );
}
