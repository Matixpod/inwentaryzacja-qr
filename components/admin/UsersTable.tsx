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
import type { UserRow } from '@/server/services/users';

type Values = Record<string, string>;
type Option = { value: string; label: string };

type Props = {
  users: UserRow[];
  currentUserId: string;
  departments: Option[];
  roleLabels: Record<string, string>;
  inviteAction: (values: Values) => Promise<Result<null>>;
  updateAction: (id: string, values: Values) => Promise<Result<null>>;
  setActiveAction: (id: string, active: boolean) => Promise<Result<{ warning: string | null }>>;
};

type Mode =
  | { kind: 'invite' }
  | { kind: 'edit'; user: UserRow }
  | { kind: 'toggle'; user: UserRow };

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10';

/** Role możliwe do nadania w panelu. Inwentaryzacja powstaje tylko w sesji (osoby z zewnątrz). */
const ASSIGNABLE_ROLES = ['USER', 'TECHNICIAN', 'ADMIN'];

export function UsersTable(props: Props) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [values, setValues] = useState<Values>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));

  const open = (next: Mode) => {
    setError(null);
    setValues(
      next.kind === 'edit'
        ? {
            firstName: next.user.firstName,
            lastName: next.user.lastName,
            departmentId: next.user.departmentId ?? '',
            role: next.user.role,
          }
        : { email: '', firstName: '', lastName: '', departmentId: '', role: 'USER' },
    );
    setMode(next);
  };

  const submit = () => {
    if (!mode) return;
    startTransition(async () => {
      const result =
        mode.kind === 'invite'
          ? await props.inviteAction(values)
          : mode.kind === 'edit'
            ? await props.updateAction(mode.user.id, values)
            : await props.setActiveAction(mode.user.id, !mode.user.isActive);
      const warning = result.ok && result.data && 'warning' in result.data ? result.data.warning : null;
      if (result.ok && warning) {
        toast.warning(warning, { duration: 15000 });
        setMode(null);
      } else if (result.ok) {
        toast.success(
          mode.kind === 'invite'
            ? 'Zaproszenie wysłane'
            : mode.kind === 'edit'
              ? 'Zapisano zmiany'
              : mode.user.isActive
                ? 'Konto dezaktywowane'
                : 'Konto aktywowane',
        );
        setMode(null);
      } else {
        setError(result.message);
      }
    });
  };

  const editing = mode?.kind === 'edit' ? mode.user : null;
  const roleLocked = editing !== null && (editing.id === props.currentUserId || editing.role === 'AUDITOR');

  return (
    <>
      <div className="flex justify-end">
        <Button onClick={() => open({ kind: 'invite' })}>Zaproś użytkownika</Button>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-mist bg-canvas">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="bg-ash text-left text-[13px] text-slate">
              {['Osoba', 'Rola', 'Dział', 'Sprzęt', 'Stan'].map((c) => (
                <th key={c} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">{c}</th>
              ))}
              <th scope="col" className="px-4 py-2.5"><span className="sr-only">Akcje</span></th>
            </tr>
          </thead>
          <tbody>
            {props.users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-steel">
                  Żaden użytkownik nie pasuje do filtrów.
                </td>
              </tr>
            )}
            {props.users.map((u) => (
              <tr key={u.id} className="border-t border-mist">
                <td className="px-4 py-3">
                  <span className="block font-medium text-graphite">{u.firstName} {u.lastName}</span>
                  <span className="block text-[13px] text-slate">{u.email}</span>
                </td>
                <td className="px-4 py-3 text-steel">{props.roleLabels[u.role]}</td>
                <td className="px-4 py-3 text-steel">{u.department ?? u.company ?? '—'}</td>
                <td className="px-4 py-3 text-steel tabular-nums">{u.equipmentCount}</td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-[20px] px-2.5 py-0.5 text-xs font-medium ${
                      u.isActive ? 'bg-ok-bg text-ok' : 'bg-ash text-steel'
                    }`}
                  >
                    <span className={`size-1.5 rounded-full ${u.isActive ? 'bg-ok' : 'bg-steel'}`} />
                    {u.isActive ? 'aktywne' : 'nieaktywne'}
                  </span>
                </td>
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  <span className="inline-flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => open({ kind: 'edit', user: u })}>
                      Edytuj
                    </Button>
                    {u.id !== props.currentUserId && (
                      <Button
                        variant={u.isActive ? 'destructive' : 'outline'}
                        size="sm"
                        onClick={() => open({ kind: 'toggle', user: u })}
                      >
                        {u.isActive ? 'Dezaktywuj' : 'Aktywuj'}
                      </Button>
                    )}
                  </span>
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
                {mode?.kind === 'invite' && 'Zaproszenie użytkownika'}
                {mode?.kind === 'edit' && `${mode.user.firstName} ${mode.user.lastName}`}
                {mode?.kind === 'toggle' &&
                  (mode.user.isActive ? 'Dezaktywować konto?' : 'Aktywować konto?')}
              </DialogTitle>
              <DialogDescription>
                {mode?.kind === 'invite' &&
                  'Osoba dostanie e-mail z linkiem do ustawienia hasła.'}
                {mode?.kind === 'edit' && mode.user.email}
                {mode?.kind === 'toggle' &&
                  (mode.user.isActive
                    ? `${mode.user.firstName} ${mode.user.lastName} straci dostęp od razu i nie zaloguje się ponownie. Historia zostaje.`
                    : `${mode.user.firstName} ${mode.user.lastName} odzyska dostęp z dotychczasową rolą.`)}
              </DialogDescription>
            </DialogHeader>

            {mode?.kind === 'invite' && (
              <div className="grid gap-1.5">
                <Label htmlFor="user-email">E-mail</Label>
                <Input id="user-email" type="email" autoComplete="off" required autoFocus
                  value={values.email ?? ''} onChange={(e) => set('email', e.target.value)} />
              </div>
            )}

            {mode && mode.kind !== 'toggle' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="user-first">Imię</Label>
                    <Input id="user-first" required maxLength={100}
                      value={values.firstName ?? ''} onChange={(e) => set('firstName', e.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="user-last">Nazwisko</Label>
                    <Input id="user-last" required maxLength={100}
                      value={values.lastName ?? ''} onChange={(e) => set('lastName', e.target.value)} />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="user-dept">Dział</Label>
                  <select id="user-dept" className={selectClass}
                    value={values.departmentId ?? ''} onChange={(e) => set('departmentId', e.target.value)}>
                    <option value="">— brak —</option>
                    {props.departments.map((d) => (
                      <option key={d.value} value={d.value}>{d.label}</option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="user-role">Rola</Label>
                  <select id="user-role" className={selectClass} disabled={roleLocked}
                    value={values.role ?? 'USER'} onChange={(e) => set('role', e.target.value)}>
                    {(roleLocked ? [values.role ?? 'USER'] : ASSIGNABLE_ROLES).map((r) => (
                      <option key={r} value={r}>{props.roleLabels[r]}</option>
                    ))}
                  </select>
                  {roleLocked && (
                    <p className="text-[13px] text-slate">
                      {editing?.id === props.currentUserId
                        ? 'Własnej roli nie można zmienić.'
                        : 'Rola osób z zewnątrz nie podlega zmianie.'}
                    </p>
                  )}
                </div>
              </>
            )}

            {error && (
              <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMode(null)} disabled={pending}>
                Anuluj
              </Button>
              <Button type="submit" disabled={pending}
                variant={mode?.kind === 'toggle' && mode.user.isActive ? 'destructive' : 'default'}>
                {pending
                  ? 'Zapisywanie…'
                  : mode?.kind === 'invite'
                    ? 'Wyślij zaproszenie'
                    : mode?.kind === 'toggle'
                      ? mode.user.isActive ? 'Dezaktywuj' : 'Aktywuj'
                      : 'Zapisz'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
