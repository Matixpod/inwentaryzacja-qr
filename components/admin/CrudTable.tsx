'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Result } from '@/server/actions';

export type CrudRow = {
  id: string;
  /** Wartości pól formularza dla tego wiersza. */
  values: Record<string, string>;
  /** Komórki tabeli w kolejności kolumn. */
  cells: string[];
  /** Powód blokady edycji i usuwania (np. pomieszczenie systemowe). */
  locked?: string;
};

export type CrudField =
  | { name: string; label: string; type: 'text' }
  | { name: string; label: string; type: 'select'; options: { value: string; label: string }[] };

type Values = Record<string, string>;
type Action<A extends unknown[]> = (...args: A) => Promise<Result<unknown>>;

type Props = {
  /** Nazwa w bierniku, np. „budynek”: trafia do tytułów okien. */
  noun: string;
  addLabel: string;
  columns: string[];
  rows: CrudRow[];
  fields: CrudField[];
  emptyText: string;
  createAction: Action<[Values]>;
  updateAction: Action<[string, Values]>;
  deleteAction: Action<[string]>;
};

type Mode = { kind: 'create' } | { kind: 'edit'; row: CrudRow } | { kind: 'delete'; row: CrudRow };

/** Tabela słownika z dodawaniem, edycją i usuwaniem w oknie dialogowym. */
export function CrudTable(props: Props) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [values, setValues] = useState<Values>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = (next: Mode) => {
    setError(null);
    setValues(
      next.kind === 'edit'
        ? next.row.values
        : Object.fromEntries(
            props.fields.map((f) => [f.name, f.type === 'select' ? (f.options[0]?.value ?? '') : '']),
          ),
    );
    setMode(next);
  };

  const submit = () => {
    if (!mode) return;
    startTransition(async () => {
      const result =
        mode.kind === 'create'
          ? await props.createAction(values)
          : mode.kind === 'edit'
            ? await props.updateAction(mode.row.id, values)
            : await props.deleteAction(mode.row.id);
      if (result.ok) {
        toast.success(
          mode.kind === 'create' ? 'Dodano' : mode.kind === 'edit' ? 'Zapisano zmiany' : 'Usunięto',
        );
        setMode(null);
      } else {
        // Błąd zostaje w oknie, żeby nie zniknął razem z wpisanymi danymi.
        setError(result.message);
      }
    });
  };

  return (
    <>
      <div className="flex justify-end">
        <Button onClick={() => open({ kind: 'create' })}>{props.addLabel}</Button>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-mist bg-canvas">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="bg-ash text-left text-[13px] font-medium text-slate">
              {props.columns.map((c) => (
                <th key={c} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">
                  {c}
                </th>
              ))}
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                <span className="sr-only">Akcje</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {props.rows.length === 0 && (
              <tr>
                <td colSpan={props.columns.length + 1} className="px-4 py-8 text-center text-steel">
                  {props.emptyText}
                </td>
              </tr>
            )}
            {props.rows.map((row) => (
              <tr key={row.id} className="border-t border-mist">
                {row.cells.map((cell, i) => (
                  <td key={i} className={`px-4 py-3 ${i === 0 ? 'font-medium text-graphite' : 'text-steel'}`}>
                    {cell}
                  </td>
                ))}
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  {row.locked ? (
                    <span className="text-[13px] text-slate">{row.locked}</span>
                  ) : (
                    <span className="inline-flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => open({ kind: 'edit', row })}>
                        Edytuj
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => open({ kind: 'delete', row })}>
                        Usuń
                      </Button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={mode !== null} onOpenChange={(isOpen) => !isOpen && !pending && setMode(null)}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {mode?.kind === 'create' && `Nowy wpis: ${props.noun}`}
                {mode?.kind === 'edit' && `Edycja: ${props.noun}`}
                {mode?.kind === 'delete' && `Usunąć: ${props.noun}?`}
              </DialogTitle>
              {mode?.kind === 'delete' && (
                <DialogDescription>
                  „{mode.row.cells[0]}” zostanie usunięty. Operacja zapisze się w historii.
                </DialogDescription>
              )}
            </DialogHeader>

            {mode?.kind !== 'delete' &&
              props.fields.map((field, index) => (
                <div key={field.name} className="grid gap-1.5">
                  <Label htmlFor={`crud-${field.name}`}>{field.label}</Label>
                  {field.type === 'text' ? (
                    <Input
                      id={`crud-${field.name}`}
                      value={values[field.name] ?? ''}
                      onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
                      autoFocus={index === 0}
                      maxLength={100}
                      required
                    />
                  ) : (
                    <select
                      id={`crud-${field.name}`}
                      value={values[field.name] ?? ''}
                      onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
                      required
                      className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10"
                    >
                      {field.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}

            {error && (
              <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMode(null)} disabled={pending}>
                Anuluj
              </Button>
              <Button type="submit" variant={mode?.kind === 'delete' ? 'destructive' : 'default'} disabled={pending}>
                {pending ? 'Zapisywanie…' : mode?.kind === 'delete' ? 'Usuń' : 'Zapisz'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
