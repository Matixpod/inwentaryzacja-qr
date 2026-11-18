import type { Metadata } from 'next';
import { CrudTable } from '@/components/admin/CrudTable';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { MOBILITY_LABELS } from '@/server/domain/labels';
import { listDictionaries } from '@/server/services/dictionaries';
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from '../actions';

export const metadata: Metadata = { title: 'Kategorie' };

export default async function CategoriesPage() {
  const { categories } = await listDictionaries(await getActor());
  return (
    <>
      <PageHeader
        title="Kategorie sprzętu"
        description="Sprzęt mobilny z posiadaczem jest w inwentaryzacji pomieszczenia nieobowiązkowy i może być wydany do pracy poza siedzibą."
      />
      <CrudTable
        noun="kategoria"
        addLabel="Dodaj kategorię"
        columns={['Nazwa', 'Rodzaj', 'Sprzęt']}
        rows={categories.map((c) => ({
          id: c.id,
          values: { name: c.name, mobility: c.mobility },
          cells: [c.name, MOBILITY_LABELS[c.mobility], String(c.equipmentCount)],
        }))}
        fields={[
          { name: 'name', label: 'Nazwa', type: 'text' },
          {
            name: 'mobility',
            label: 'Rodzaj',
            type: 'select',
            options: [
              { value: 'STATIONARY', label: 'stacjonarny' },
              { value: 'MOBILE', label: 'mobilny' },
            ],
          },
        ]}
        emptyText="Nie ma jeszcze żadnej kategorii."
        createAction={createCategoryAction}
        updateAction={updateCategoryAction}
        deleteAction={deleteCategoryAction}
      />
    </>
  );
}
