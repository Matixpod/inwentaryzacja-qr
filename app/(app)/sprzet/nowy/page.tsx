import type { Metadata } from 'next';
import { EquipmentForm } from '@/components/equipment/EquipmentForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { getActor } from '@/server/auth/actor';
import { getEquipmentFormOptions } from '@/server/services/equipment';
import { createEquipmentAction } from '../actions';

export const metadata: Metadata = { title: 'Nowy sprzęt' };

export default async function NewEquipmentPage() {
  const actor = await getActor();
  if (actor.role !== 'ADMIN') {
    return <PageHeader title="Brak uprawnień" description="Sprzęt do ewidencji dodaje administrator." />;
  }
  const options = await getEquipmentFormOptions(actor);
  if (options.categories.length === 0) {
    return (
      <PageHeader
        title="Nowy sprzęt"
        description="Najpierw dodaj kategorię sprzętu w Administracji: każdy sprzęt musi ją mieć."
      />
    );
  }
  return (
    <>
      <PageHeader
        title="Nowy sprzęt"
        description="Sprzęt trafia do ewidencji ze statusem „W magazynie” i dostaje stały kod QR."
      />
      <EquipmentForm
        mode="create"
        initial={{ inventoryNumber: '', serialNumber: '', name: '', categoryId: '', purchaseDate: '', value: '', roomId: 'room_warehouse' }}
        categories={options.categories}
        rooms={options.rooms.filter((r) => r.kind !== 'OFFSITE')}
        cancelHref="/sprzet"
        action={createEquipmentAction}
      />
    </>
  );
}
