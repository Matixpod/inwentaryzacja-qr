import type { Metadata } from 'next';
import { CrudTable } from '@/components/admin/CrudTable';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { listDictionaries } from '@/server/services/dictionaries';
import { createBuildingAction, deleteBuildingAction, updateBuildingAction } from '../actions';

export const metadata: Metadata = { title: 'Budynki' };

export default async function BuildingsPage() {
  const { buildings } = await listDictionaries(await getActor());
  return (
    <>
      <PageHeader title="Budynki" description="Budynek można usunąć, gdy nie ma pomieszczeń." />
      <CrudTable
        noun="budynek"
        addLabel="Dodaj budynek"
        columns={['Nazwa', 'Pomieszczenia']}
        rows={buildings.map((b) => ({ id: b.id, values: { name: b.name }, cells: [b.name, String(b.roomCount)] }))}
        fields={[{ name: 'name', label: 'Nazwa', type: 'text' }]}
        emptyText="Nie ma jeszcze żadnego budynku."
        createAction={createBuildingAction}
        updateAction={updateBuildingAction}
        deleteAction={deleteBuildingAction}
      />
    </>
  );
}
