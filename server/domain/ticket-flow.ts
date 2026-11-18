import type { TicketResult, TicketStage, TicketType } from '@prisma/client';

// Przebieg zgłoszenia (projekt systemu, §8.6 i §8.7): które kroki i które
// wyniki zamknięcia są dozwolone dla rodzaju i etapu. Moduł jest czysty.

export type TicketStep = 'ACCEPT' | 'START_REPAIR' | 'START_SEARCH';

/** Wynik zamknięcia → etapy, z których wolno go użyć. Kolejność = kolejność przycisków. */
const CLOSE_RULES: Record<TicketType, ReadonlyArray<[TicketResult, TicketStage[]]>> = {
  FAILURE: [
    ['RESOLVED_ON_SITE', ['ACCEPTED']],
    ['REPAIRED', ['IN_PROGRESS']],
    ['UNREPAIRABLE', ['IN_PROGRESS']],
    ['UNFOUNDED', ['NEW', 'ACCEPTED', 'IN_PROGRESS']],
  ],
  LOSS: [
    ['FOUND', ['ACCEPTED', 'IN_PROGRESS']],
    ['LOSS_CONFIRMED', ['ACCEPTED', 'IN_PROGRESS']],
    ['UNFOUNDED', ['NEW', 'ACCEPTED', 'IN_PROGRESS']],
  ],
};

/** Wyniki, z którymi można zamknąć zgłoszenie danego rodzaju w danym etapie. */
export function allowedResults(type: TicketType, stage: TicketStage): TicketResult[] {
  return CLOSE_RULES[type].filter(([, stages]) => stages.includes(stage)).map(([result]) => result);
}

/** Kroki pośrednie (bez zamknięcia) dostępne w danym etapie. */
export function allowedSteps(type: TicketType, stage: TicketStage): TicketStep[] {
  if (stage === 'NEW') return ['ACCEPT'];
  if (stage === 'ACCEPTED') return [type === 'FAILURE' ? 'START_REPAIR' : 'START_SEARCH'];
  return [];
}
