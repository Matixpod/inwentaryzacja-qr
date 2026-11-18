import type { Role } from '@prisma/client';
import type { Metadata } from 'next';
import { UsersTable } from '@/components/admin/UsersTable';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { getActor } from '@/server/auth/actor';
import { ROLE_LABELS } from '@/server/domain/labels';
import { listDictionaries } from '@/server/services/dictionaries';
import { listUsers } from '@/server/services/users';
import { inviteUserAction, setUserActiveAction, updateUserAction } from './actions';

export const metadata: Metadata = { title: 'Użytkownicy' };

const ROLES = Object.keys(ROLE_LABELS) as Role[];
const selectClass =
  'h-10 rounded-lg border border-input bg-card px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default async function UsersPage({ searchParams }: PageProps<'/admin/uzytkownicy'>) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const role = ROLES.find((r) => r === one(params.rola));
  const departmentId = one(params.dzial) || undefined;
  const state = one(params.stan);
  const active = state === 'aktywne' ? true : state === 'nieaktywne' ? false : undefined;

  const actor = await getActor();
  const [users, { departments }] = await Promise.all([
    listUsers(actor, { role, departmentId, active }),
    listDictionaries(actor),
  ]);

  return (
    <>
      <PageHeader
        title="Użytkownicy"
        description="Konta powstają z zaproszenia. Konta się dezaktywuje, nie usuwa: historia zostaje."
      />

      {/* Filtry w adresie strony: wynik da się odświeżyć i udostępnić. */}
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-[13px] font-medium text-slate">
          Rola
          <select name="rola" defaultValue={role ?? ''} className={selectClass}>
            <option value="">wszystkie</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-[13px] font-medium text-slate">
          Dział
          <select name="dzial" defaultValue={departmentId ?? ''} className={selectClass}>
            <option value="">wszystkie</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-[13px] font-medium text-slate">
          Stan
          <select name="stan" defaultValue={state} className={selectClass}>
            <option value="">wszystkie</option>
            <option value="aktywne">aktywne</option>
            <option value="nieaktywne">nieaktywne</option>
          </select>
        </label>
        <Button type="submit" variant="outline">Filtruj</Button>
      </form>

      <UsersTable
        users={users}
        currentUserId={actor.id}
        departments={departments.map((d) => ({ value: d.id, label: d.name }))}
        roleLabels={ROLE_LABELS}
        inviteAction={inviteUserAction}
        updateAction={updateUserAction}
        setActiveAction={setUserActiveAction}
      />
    </>
  );
}
