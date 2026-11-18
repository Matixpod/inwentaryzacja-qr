import type { TicketResult, TicketStage } from '@prisma/client';
import { TICKET_RESULT_LABELS, TICKET_STAGE_LABELS } from '@/server/domain/labels';

// Kolor tylko tam, gdzie ktoś ma zareagować: nowe zgłoszenie czeka na przyjęcie.
const TONE: Record<TicketStage, string> = {
  NEW: 'bg-ember-tint text-ember-text',
  ACCEPTED: 'bg-ivory text-brass',
  IN_PROGRESS: 'bg-warn-bg text-warn',
  CLOSED: 'bg-ash text-steel',
};

export function TicketStageBadge({ stage, result }: { stage: TicketStage; result?: TicketResult | null }) {
  return (
    <span className={`inline-flex items-center rounded-[20px] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[stage]}`}>
      {TICKET_STAGE_LABELS[stage]}
      {stage === 'CLOSED' && result ? `: ${TICKET_RESULT_LABELS[result].toLowerCase()}` : ''}
    </span>
  );
}
