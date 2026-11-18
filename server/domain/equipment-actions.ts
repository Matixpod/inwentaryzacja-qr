import type { EquipmentStatus, Role } from '@prisma/client';
import { allowedEvents, type EquipmentEvent } from './status-machine';

// Akcje kontekstowe na karcie sprzętu (§10.3). Lista wynika z maszyny stanów,
// więc interfejs nie pokaże akcji, którą serwer i tak by odrzucił.
// To wygoda: ostateczną decyzję zawsze podejmuje serwis.

export type EquipmentAction =
  | 'ASSIGN' | 'TRANSFER' | 'RETURN' | 'MOVE' | 'INSTALL' | 'UNINSTALL'
  | 'REPORT_FAILURE' | 'REPORT_LOSS'
  | 'RETIRE' | 'UNRETIRE' | 'DISPOSE'
  | 'PRINT_LABEL';

/** Zdarzenia maszyny stanów wywoływane wprost z karty; naprawa i zaginięcie idą przez zgłoszenie. */
const DIRECT: Partial<Record<EquipmentEvent, EquipmentAction>> = {
  ASSIGN: 'ASSIGN', TRANSFER: 'TRANSFER', RETURN: 'RETURN', MOVE: 'MOVE',
  INSTALL: 'INSTALL', UNINSTALL: 'UNINSTALL',
  RETIRE: 'RETIRE', UNRETIRE: 'UNRETIRE', DISPOSE: 'DISPOSE',
};

type ActionActor = { id: string; role: Role };

export type ActionSubject = {
  status: EquipmentStatus;
  holderId: string | null;
  hasOpenTicket: boolean;
  /** Sprzęt jest na liście oczekiwanej otwartej sesji inwentaryzacyjnej. */
  locked: boolean;
};

export function allowedActions(actor: ActionActor, e: ActionSubject): EquipmentAction[] {
  if (e.status === 'DISPOSED') return [];

  if (actor.role === 'USER') {
    // Użytkownik działa tylko na własnym sprzęcie i tylko przez zgłoszenia.
    const own = e.holderId === actor.id && e.status === 'ASSIGNED';
    return own && !e.hasOpenTicket ? ['REPORT_FAILURE', 'REPORT_LOSS'] : [];
  }
  if (actor.role !== 'ADMIN' && actor.role !== 'TECHNICIAN') return [];

  const events = allowedEvents(e.status, actor.role);
  const reports: EquipmentAction[] = [];
  if (!e.hasOpenTicket) {
    if (events.includes('REPAIR_START')) reports.push('REPORT_FAILURE');
    if (events.includes('LOSS')) reports.push('REPORT_LOSS');
  }
  // Blokada ruchów w trakcie inwentaryzacji: zgłoszenia działają normalnie (§9.2).
  if (e.locked) return reports;

  const direct = events
    .map((event) => DIRECT[event])
    .filter((a): a is EquipmentAction => a !== undefined)
    .filter((a) => !(a === 'DISPOSE' && e.hasOpenTicket));
  return [...direct, ...reports, 'PRINT_LABEL'];
}
