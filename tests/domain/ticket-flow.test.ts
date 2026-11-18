import type { TicketStage, TicketType } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { allowedResults, allowedSteps } from '@/server/domain/ticket-flow';

describe('allowedSteps', () => {
  it.each<[TicketType, TicketStage, string[]]>([
    ['FAILURE', 'NEW', ['ACCEPT']],
    ['FAILURE', 'ACCEPTED', ['START_REPAIR']],
    ['FAILURE', 'IN_PROGRESS', []],
    ['FAILURE', 'CLOSED', []],
    ['LOSS', 'NEW', ['ACCEPT']],
    ['LOSS', 'ACCEPTED', ['START_SEARCH']],
    ['LOSS', 'IN_PROGRESS', []],
    ['LOSS', 'CLOSED', []],
  ])('%s w etapie %s → %j', (type, stage, steps) => {
    expect(allowedSteps(type, stage)).toEqual(steps);
  });
});

describe('allowedResults (§8.6, §8.7)', () => {
  it.each<[TicketType, TicketStage, string[]]>([
    ['FAILURE', 'NEW', ['UNFOUNDED']],
    ['FAILURE', 'ACCEPTED', ['RESOLVED_ON_SITE', 'UNFOUNDED']],
    ['FAILURE', 'IN_PROGRESS', ['REPAIRED', 'UNREPAIRABLE', 'UNFOUNDED']],
    ['FAILURE', 'CLOSED', []],
    ['LOSS', 'NEW', ['UNFOUNDED']],
    ['LOSS', 'ACCEPTED', ['FOUND', 'LOSS_CONFIRMED', 'UNFOUNDED']],
    ['LOSS', 'IN_PROGRESS', ['FOUND', 'LOSS_CONFIRMED', 'UNFOUNDED']],
    ['LOSS', 'CLOSED', []],
  ])('%s w etapie %s → %j', (type, stage, results) => {
    expect(allowedResults(type, stage)).toEqual(results);
  });
});
