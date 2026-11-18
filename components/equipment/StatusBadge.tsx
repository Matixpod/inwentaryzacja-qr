import type { EquipmentStatus } from '@prisma/client';
import { STATUS_LABELS } from '@/server/domain/labels';

// Kolory stanu z DESIGN.md (sekcja 2): ostre barwy tylko tam, gdzie potrzebna reakcja.
const TONE: Record<EquipmentStatus, { box: string; dot: string }> = {
  IN_STOCK: { box: 'bg-ash text-steel', dot: 'bg-steel' },
  IN_USE: { box: 'bg-ivory text-brass', dot: 'bg-brass' },
  ASSIGNED: { box: 'bg-ivory text-brass', dot: 'bg-brass' },
  IN_REPAIR: { box: 'bg-warn-bg text-warn', dot: 'bg-warn' },
  LOST: { box: 'bg-danger-bg text-danger', dot: 'bg-danger' },
  TO_DISPOSE: { box: 'bg-surplus-bg text-surplus', dot: 'bg-surplus' },
  DISPOSED: { box: 'bg-ash text-steel', dot: 'bg-steel' },
};

export function StatusBadge({ status }: { status: EquipmentStatus }) {
  const tone = TONE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-[20px] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${tone.box}`}>
      <span className={`size-1.5 rounded-full ${tone.dot}`} />
      {STATUS_LABELS[status]}
    </span>
  );
}
