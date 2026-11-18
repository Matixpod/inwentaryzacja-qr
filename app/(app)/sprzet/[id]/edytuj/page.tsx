import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EquipmentForm } from '@/components/equipment/EquipmentForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { toDateInput } from '@/lib/format';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { getEquipmentCard, getEquipmentFormOptions } from '@/server/services/equipment';
import { updateEquipmentAction } from '../../actions';

export const metadata: Metadata = { title: 'Edycja sprzętu' };

export default async function EditEquipmentPage({ params }: PageProps<'/sprzet/[id]/edytuj'>) {
  const { id } = await params;
  const actor = await getActor();
  let card;
  let options;
  try {
    [card, options] = await Promise.all([getEquipmentCard(actor, id), getEquipmentFormOptions(actor)]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'NOT_FOUND') notFound();
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Dane sprzętu edytuje Technik lub Admin." />;
    }
    throw e;
  }
  return (
    <>
      <PageHeader
        title={`Edycja: ${card.inventoryNumber}`}
        description="Status, pomieszczenie i posiadacza zmieniają operacje na karcie sprzętu, nie edycja danych."
      />
      <EquipmentForm
        mode="edit"
        initial={{
          inventoryNumber: card.inventoryNumber,
          serialNumber: card.serialNumber ?? '',
          name: card.name,
          categoryId: card.category.id,
          purchaseDate: toDateInput(card.purchaseDate),
          value: card.value?.replace('.', ',') ?? '',
        }}
        categories={options.categories}
        cancelHref={`/sprzet/${card.id}`}
        action={updateEquipmentAction.bind(null, card.id)}
      />
    </>
  );
}
