import type { Metadata } from 'next';
import Link from 'next/link';
import { TaskLinks } from '@/components/dashboard/Panels';
import { StatusBadge } from '@/components/equipment/StatusBadge';
import { PageHeader } from '@/components/layout/PageHeader';
import { ReceiptTask } from '@/components/my-equipment/ReceiptTask';
import { getActor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';
import { TICKET_STAGE_LABELS, TICKET_TYPE_LABELS } from '@/server/domain/labels';
import { getMyEquipment, getMyTasks } from '@/server/services/my-equipment';
import { confirmReceiptAction, reportDiscrepancyAction } from './actions';

export const metadata: Metadata = { title: 'Mój sprzęt' };

export default async function MyEquipmentPage() {
  const actor = await getActor();
  let items;
  let tasks;
  try {
    [items, tasks] = await Promise.all([getMyEquipment(actor), getMyTasks(actor)]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'FORBIDDEN') {
      return <PageHeader title="Brak uprawnień" description="Osobom z zewnątrz nie wydaje się sprzętu." />;
    }
    throw e;
  }
  const receipts = tasks.filter((t) => t.kind === 'CONFIRM_RECEIPT');

  return (
    <>
      <PageHeader title="Mój sprzęt" description="Sprzęt, za który odpowiadasz." />

      {tasks.length > 0 && (
        <div className="mb-6 grid gap-3">
          <h2 className="text-base font-semibold">Do zrobienia</h2>
          {receipts.map((t) => (
            <ReceiptTask
              key={t.assignmentId}
              equipmentName={t.equipmentName}
              inventoryNumber={t.inventoryNumber}
              protocolNumber={t.protocolNumber}
              confirm={confirmReceiptAction.bind(null, t.assignmentId)}
              reportDiscrepancy={reportDiscrepancyAction.bind(null, t.assignmentId)}
            />
          ))}
          {/* Potwierdzenie zdalne i udział w inwentaryzacji prowadzą na własne ekrany. */}
          <TaskLinks tasks={tasks} />
        </div>
      )}

      {items.length === 0 ? (
        <p className="rounded-lg border border-mist bg-canvas p-4 text-[15px] text-steel md:p-5">
          Nie masz przypisanego sprzętu.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 md:gap-5">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`/moj-sprzet/${item.id}`}
                className="block rounded-lg border border-mist bg-canvas p-4 outline-none hover:border-steel focus-visible:ring-2 focus-visible:ring-ring md:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold">{item.name}</p>
                    <p className="font-mono text-[13px] text-steel">{item.inventoryNumber}</p>
                  </div>
                  <StatusBadge status={item.status} />
                </div>
                <p className="mt-3 text-[15px] text-steel">{item.location}</p>
                {item.openTicket && (
                  <p className="mt-2 text-[13px] text-slate">
                    {TICKET_TYPE_LABELS[item.openTicket.type]}{' '}
                    <span className="font-mono">{item.openTicket.number}</span>
                    {' · '}{TICKET_STAGE_LABELS[item.openTicket.stage]}
                  </p>
                )}
                {item.pendingAssignmentId && (
                  <p className="mt-2 text-[13px] font-medium text-ember-text">Czeka na potwierdzenie odbioru</p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
