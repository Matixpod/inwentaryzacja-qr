import type { EquipmentStatus, Role } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  ALL_EVENTS,
  ALL_STATUSES,
  TRANSITIONS,
  allowedEvents,
  resolveTransition,
  type EquipmentEvent,
} from '@/server/domain/status-machine';
import { STATUS_LABELS } from '@/server/domain/labels';

const invalid = expect.objectContaining({ code: 'INVALID_TRANSITION' });
const forbidden = expect.objectContaining({ code: 'FORBIDDEN' });

describe('tabela przejść', () => {
  it('ma 7 statusów i 15 zdarzeń', () => {
    expect(ALL_STATUSES).toHaveLength(7);
    expect(ALL_EVENTS).toHaveLength(15);
    expect(new Set(TRANSITIONS.map((t) => t.event)).size).toBe(15);
  });

  it.each(ALL_EVENTS.flatMap((e) => ALL_STATUSES.map((s) => [e, s] as const)))(
    '%s z %s',
    (event, from) => {
      const row = TRANSITIONS.find((t) => t.event === event && t.from.includes(from));
      if (!row) expect(() => resolveTransition(event, from, 'ADMIN')).toThrow(invalid);
      else expect(resolveTransition(event, from, 'ADMIN')).toBe(row.to);
    },
  );

  // Oczekiwania przepisane wprost z §7.1 projektu systemu, niezależnie od TRANSITIONS.
  it.each<[EquipmentEvent, EquipmentStatus, string]>([
    ['INSTALL', 'IN_STOCK', 'IN_USE'],
    ['UNINSTALL', 'IN_USE', 'IN_STOCK'],
    ['ASSIGN', 'IN_STOCK', 'ASSIGNED'],
    ['ASSIGN', 'IN_USE', 'ASSIGNED'],
    ['TRANSFER', 'ASSIGNED', 'ASSIGNED'],
    ['RETURN', 'ASSIGNED', 'IN_STOCK'],
    ['MOVE', 'ASSIGNED', 'SAME'],
    ['MOVE', 'TO_DISPOSE', 'SAME'],
    ['REPAIR_START', 'IN_STOCK', 'IN_REPAIR'],
    ['REPAIR_START', 'IN_USE', 'IN_REPAIR'],
    ['REPAIR_START', 'ASSIGNED', 'IN_REPAIR'],
    ['REPAIR_DONE', 'IN_REPAIR', 'PREVIOUS'],
    ['REPAIR_FAILED', 'IN_REPAIR', 'TO_DISPOSE'],
    ['LOSS', 'IN_STOCK', 'LOST'],
    ['LOSS', 'IN_USE', 'LOST'],
    ['LOSS', 'ASSIGNED', 'LOST'],
    ['FOUND', 'LOST', 'PREVIOUS'],
    ['RETIRE', 'IN_STOCK', 'TO_DISPOSE'],
    ['RETIRE', 'IN_USE', 'TO_DISPOSE'],
  ])('Technik: %s z %s → %s', (event, from, to) => {
    expect(resolveTransition(event, from, 'TECHNICIAN')).toBe(to);
  });

  it('CREATE: tylko bez stanu początkowego i tylko Admin', () => {
    expect(resolveTransition('CREATE', null, 'ADMIN')).toBe('IN_STOCK');
    expect(() => resolveTransition('CREATE', null, 'TECHNICIAN')).toThrow(forbidden);
    expect(() => resolveTransition('CREATE', 'IN_STOCK', 'ADMIN')).toThrow(invalid);
    expect(() => resolveTransition('ASSIGN', null, 'ADMIN')).toThrow(invalid);
  });
});

describe('reguły z §7.2', () => {
  it('UNRETIRE i DISPOSE tylko Admin', () => {
    expect(() => resolveTransition('DISPOSE', 'TO_DISPOSE', 'TECHNICIAN')).toThrow(forbidden);
    expect(() => resolveTransition('DISPOSE', 'LOST', 'TECHNICIAN')).toThrow(forbidden);
    expect(() => resolveTransition('UNRETIRE', 'TO_DISPOSE', 'TECHNICIAN')).toThrow(forbidden);
    expect(resolveTransition('DISPOSE', 'TO_DISPOSE', 'ADMIN')).toBe('DISPOSED');
    expect(resolveTransition('DISPOSE', 'LOST', 'ADMIN')).toBe('DISPOSED');
    expect(resolveTransition('UNRETIRE', 'TO_DISPOSE', 'ADMIN')).toBe('IN_STOCK');
  });

  it('wydanego sprzętu nie można wycofać do likwidacji', () => {
    expect(() => resolveTransition('RETIRE', 'ASSIGNED', 'ADMIN')).toThrow(invalid);
  });

  it('do naprawy nie trafia sprzęt zagubiony ani wycofany', () => {
    expect(() => resolveTransition('REPAIR_START', 'LOST', 'ADMIN')).toThrow(invalid);
    expect(() => resolveTransition('REPAIR_START', 'TO_DISPOSE', 'ADMIN')).toThrow(invalid);
  });

  it('nieistniejące przejście zgłasza INVALID_TRANSITION także roli bez uprawnień', () => {
    expect(() => resolveTransition('RETURN', 'IN_STOCK', 'USER')).toThrow(invalid);
  });

  it('DISPOSED jest stanem końcowym', () => {
    expect(allowedEvents('DISPOSED', 'ADMIN')).toEqual([]);
    for (const event of ALL_EVENTS) {
      expect(() => resolveTransition(event, 'DISPOSED', 'ADMIN')).toThrow(invalid);
    }
  });

  it.each<Role>(['USER', 'AUDITOR'])('%s nie ma żadnych zdarzeń', (role) => {
    for (const status of ALL_STATUSES) {
      expect(allowedEvents(status, role)).toEqual([]);
      for (const event of ALL_EVENTS) {
        expect(() => resolveTransition(event, status, role)).toThrow();
      }
    }
    expect(() => resolveTransition('CREATE', null, role)).toThrow(forbidden);
  });
});

describe('allowedEvents', () => {
  it('Technik przy sprzęcie wydanym', () => {
    expect(allowedEvents('ASSIGNED', 'TECHNICIAN').sort()).toEqual(
      ['LOSS', 'MOVE', 'REPAIR_START', 'RETURN', 'TRANSFER'].sort(),
    );
  });

  it('Admin przy sprzęcie do likwidacji ma więcej niż Technik', () => {
    expect(allowedEvents('TO_DISPOSE', 'TECHNICIAN')).toEqual(['MOVE']);
    expect(allowedEvents('TO_DISPOSE', 'ADMIN').sort()).toEqual(['DISPOSE', 'MOVE', 'UNRETIRE']);
  });
});

describe('etykiety', () => {
  it('każdy status ma polską nazwę z §7', () => {
    expect(ALL_STATUSES.map((s) => STATUS_LABELS[s])).toEqual([
      'W magazynie',
      'W użyciu',
      'Wydany',
      'W naprawie',
      'Zagubiony',
      'Do likwidacji',
      'Zlikwidowany',
    ]);
  });
});
