import type { Metadata } from 'next';
import { CrudTable } from '@/components/admin/CrudTable';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { listDictionaries } from '@/server/services/dictionaries';
import { createRoomAction, deleteRoomAction, updateRoomAction } from '../actions';

export const metadata: Metadata = { title: 'Pomieszczenia' };

export default async function RoomsPage() {
  const { rooms, buildings } = await listDictionaries(await getActor());
  return (
    <>
      <PageHeader
        title="Pomieszczenia"
        description="Każde pomieszczenie dostaje stały kod QR. Magazyn, Serwis IT i Poza siedzibą są systemowe."
      />
      {buildings.length === 0 ? (
        <p className="rounded-lg border border-mist bg-canvas p-5 text-[15px] text-steel">
          Najpierw dodaj budynek: pomieszczenie zawsze należy do budynku.
        </p>
      ) : (
        <CrudTable
          noun="pomieszczenie"
          addLabel="Dodaj pomieszczenie"
          columns={['Nazwa', 'Budynek', 'Kod QR', 'Sprzęt']}
          rows={rooms.map((r) => ({
            id: r.id,
            values: { name: r.name, buildingId: r.buildingId ?? '' },
            cells: [r.name, r.building ?? '—', r.qrCode, String(r.equipmentCount)],
            locked: r.kind === 'STANDARD' ? undefined : 'systemowe',
          }))}
          fields={[
            { name: 'name', label: 'Nazwa', type: 'text' },
            {
              name: 'buildingId',
              label: 'Budynek',
              type: 'select',
              options: buildings.map((b) => ({ value: b.id, label: b.name })),
            },
          ]}
          emptyText="Nie ma jeszcze żadnego pomieszczenia."
          createAction={createRoomAction}
          updateAction={updateRoomAction}
          deleteAction={deleteRoomAction}
        />
      )}
    </>
  );
}
