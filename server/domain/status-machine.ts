import type { EquipmentStatus, Role } from '@prisma/client';
import { DomainError } from './errors';
import { STATUS_LABELS } from './labels';

// Maszyna stanów sprzętu: jedyne źródło prawdy o dozwolonych zmianach statusu
// (projekt systemu, §7.1). Moduł jest czysty: bez bazy i bez I/O.

export type EquipmentEvent =
  | 'CREATE'
  | 'INSTALL'
  | 'UNINSTALL'
  | 'ASSIGN'
  | 'TRANSFER'
  | 'RETURN'
  | 'MOVE'
  | 'REPAIR_START'
  | 'REPAIR_DONE'
  | 'REPAIR_FAILED'
  | 'LOSS'
  | 'FOUND'
  | 'RETIRE'
  | 'UNRETIRE'
  | 'DISPOSE';

/**
 * Stan docelowy. `PREVIOUS`: status zapamiętany w zgłoszeniu przed naprawą
 * lub zaginięciem. `SAME`: status się nie zmienia (przeniesienie).
 */
export type Target = EquipmentStatus | 'PREVIOUS' | 'SAME';

export type Transition = {
  event: EquipmentEvent;
  /** Pusta lista: zdarzenie tworzy sprzęt (brak stanu początkowego). */
  from: EquipmentStatus[];
  to: Target;
  roles: Role[];
};

const STAFF: Role[] = ['TECHNICIAN', 'ADMIN'];
const ADMIN_ONLY: Role[] = ['ADMIN'];

export const TRANSITIONS: ReadonlyArray<Transition> = [
  { event: 'CREATE', from: [], to: 'IN_STOCK', roles: ADMIN_ONLY },
  { event: 'INSTALL', from: ['IN_STOCK'], to: 'IN_USE', roles: STAFF },
  { event: 'UNINSTALL', from: ['IN_USE'], to: 'IN_STOCK', roles: STAFF },
  { event: 'ASSIGN', from: ['IN_STOCK', 'IN_USE'], to: 'ASSIGNED', roles: STAFF },
  { event: 'TRANSFER', from: ['ASSIGNED'], to: 'ASSIGNED', roles: STAFF },
  { event: 'RETURN', from: ['ASSIGNED'], to: 'IN_STOCK', roles: STAFF },
  { event: 'MOVE', from: ['IN_STOCK', 'IN_USE', 'ASSIGNED', 'TO_DISPOSE'], to: 'SAME', roles: STAFF },
  { event: 'REPAIR_START', from: ['IN_STOCK', 'IN_USE', 'ASSIGNED'], to: 'IN_REPAIR', roles: STAFF },
  { event: 'REPAIR_DONE', from: ['IN_REPAIR'], to: 'PREVIOUS', roles: STAFF },
  { event: 'REPAIR_FAILED', from: ['IN_REPAIR'], to: 'TO_DISPOSE', roles: STAFF },
  { event: 'LOSS', from: ['IN_STOCK', 'IN_USE', 'ASSIGNED'], to: 'LOST', roles: STAFF },
  { event: 'FOUND', from: ['LOST'], to: 'PREVIOUS', roles: STAFF },
  { event: 'RETIRE', from: ['IN_STOCK', 'IN_USE'], to: 'TO_DISPOSE', roles: STAFF },
  { event: 'UNRETIRE', from: ['TO_DISPOSE'], to: 'IN_STOCK', roles: ADMIN_ONLY },
  { event: 'DISPOSE', from: ['TO_DISPOSE', 'LOST'], to: 'DISPOSED', roles: ADMIN_ONLY },
];

export const ALL_EVENTS: ReadonlyArray<EquipmentEvent> = TRANSITIONS.map((t) => t.event);

export const ALL_STATUSES: ReadonlyArray<EquipmentStatus> = [
  'IN_STOCK',
  'IN_USE',
  'ASSIGNED',
  'IN_REPAIR',
  'LOST',
  'TO_DISPOSE',
  'DISPOSED',
];

function findTransition(event: EquipmentEvent, from: EquipmentStatus | null): Transition | undefined {
  return TRANSITIONS.find((t) =>
    t.event === event && (from === null ? t.from.length === 0 : t.from.includes(from)),
  );
}

/**
 * Zwraca stan docelowy zdarzenia albo zgłasza błąd.
 * Najpierw sprawdzane jest istnienie przejścia (`INVALID_TRANSITION`),
 * dopiero potem rola (`FORBIDDEN`).
 */
export function resolveTransition(
  event: EquipmentEvent,
  from: EquipmentStatus | null,
  role: Role,
): Target {
  const transition = findTransition(event, from);
  if (!transition) {
    const state = from === null ? 'brak sprzętu' : STATUS_LABELS[from];
    throw new DomainError(
      'INVALID_TRANSITION',
      `Operacja ${event} jest niedozwolona w stanie: ${state}`,
    );
  }
  if (!transition.roles.includes(role)) {
    throw new DomainError('FORBIDDEN', 'Brak uprawnień do tej operacji');
  }
  return transition.to;
}

/** Zdarzenia, które dana rola może wywołać dla sprzętu w podanym statusie. */
export function allowedEvents(status: EquipmentStatus, role: Role): EquipmentEvent[] {
  return TRANSITIONS.filter((t) => t.from.includes(status) && t.roles.includes(role)).map(
    (t) => t.event,
  );
}
