import type { Metadata } from 'next';
import { CrudTable } from '@/components/admin/CrudTable';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { listDictionaries } from '@/server/services/dictionaries';
import { createDepartmentAction, deleteDepartmentAction, updateDepartmentAction } from '../actions';

export const metadata: Metadata = { title: 'Działy' };

export default async function DepartmentsPage() {
  const { departments } = await listDictionaries(await getActor());
  return (
    <>
      <PageHeader title="Działy" description="Sprzęt należy do działu przez swojego posiadacza." />
      <CrudTable
        noun="dział"
        addLabel="Dodaj dział"
        columns={['Nazwa', 'Użytkownicy']}
        rows={departments.map((d) => ({ id: d.id, values: { name: d.name }, cells: [d.name, String(d.userCount)] }))}
        fields={[{ name: 'name', label: 'Nazwa', type: 'text' }]}
        emptyText="Nie ma jeszcze żadnego działu."
        createAction={createDepartmentAction}
        updateAction={updateDepartmentAction}
        deleteAction={deleteDepartmentAction}
      />
    </>
  );
}
