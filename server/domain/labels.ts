import type {
  AuditEventType,
  ConfirmationState,
  EquipmentStatus,
  ExpectedOutcome,
  ResolutionAction,
  Mobility,
  Role,
  ScanResult,
  TicketResult,
  TicketStage,
  TicketType,
} from '@prisma/client';

// Polskie nazwy wartości wyliczeniowych. Identyfikatory w kodzie są angielskie,
// a interfejs, dokumenty PDF i eksporty korzystają wyłącznie z tych tabel.

export const STATUS_LABELS: Record<EquipmentStatus, string> = {
  IN_STOCK: 'W magazynie',
  IN_USE: 'W użyciu',
  ASSIGNED: 'Wydany',
  IN_REPAIR: 'W naprawie',
  LOST: 'Zagubiony',
  TO_DISPOSE: 'Do likwidacji',
  DISPOSED: 'Zlikwidowany',
};

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  TECHNICIAN: 'Technik',
  AUDITOR: 'Inwentaryzacja',
  USER: 'Użytkownik',
};

export const MOBILITY_LABELS: Record<Mobility, string> = {
  MOBILE: 'mobilny',
  STATIONARY: 'stacjonarny',
};

export const CONFIRMATION_LABELS: Record<ConfirmationState, string> = {
  PENDING: 'Oczekuje na potwierdzenie',
  CONFIRMED: 'Potwierdzone',
  DISCREPANCY: 'Zgłoszono niezgodność',
};

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  FAILURE: 'Awaria',
  LOSS: 'Zaginięcie',
};

export const TICKET_STAGE_LABELS: Record<TicketStage, string> = {
  NEW: 'Nowe',
  ACCEPTED: 'Przyjęte',
  IN_PROGRESS: 'W realizacji',
  CLOSED: 'Zamknięte',
};

export const TICKET_RESULT_LABELS: Record<TicketResult, string> = {
  RESOLVED_ON_SITE: 'Rozwiązane na miejscu',
  REPAIRED: 'Naprawiony',
  UNREPAIRABLE: 'Nienaprawialny',
  FOUND: 'Odnaleziony',
  LOSS_CONFIRMED: 'Utrata potwierdzona',
  UNFOUNDED: 'Niezasadne',
};

export const SCAN_RESULT_LABELS: Record<ScanResult, string> = {
  MATCH: 'Zgodny (fizycznie)',
  MATCH_REMOTE: 'Zgodny (potwierdzony zdalnie)',
  OTHER_ROOM: 'W innym pomieszczeniu',
  SURPLUS: 'Nadwyżka',
  UNKNOWN_CODE: 'Nieznany kod',
  ALREADY_SCANNED: 'Już zeskanowany',
  SUSPICIOUS: 'Podejrzany',
  NOT_ALLOWED: 'Niedozwolony',
};

export const OUTCOME_LABELS: Record<ExpectedOutcome, string> = {
  MATCH: 'Zgodny (fizycznie)',
  MATCH_REMOTE: 'Zgodny (potwierdzony zdalnie)',
  OTHER_ROOM: 'W innym pomieszczeniu',
  MISSING: 'Brak',
  OPTIONAL_NOT_SCANNED: 'Nieobowiązkowy, niezeskanowany',
};

export const RESOLUTION_ACTION_LABELS: Record<ResolutionAction, string> = {
  UPDATE_LOCATION: 'Zaktualizuj lokalizację',
  MARK_LOST: 'Oznacz jako zagubiony',
  MARK_FOUND: 'Odnaleziony',
  TO_CLARIFY: 'Pozostaw do wyjaśnienia',
  NOTE: 'Notatka',
};

export const AUDIT_EVENT_LABELS: Record<AuditEventType, string> = {
  CREATE: 'Utworzenie',
  IMPORT: 'Utworzenie (import)',
  EDIT: 'Edycja danych',
  STATUS_CHANGE: 'Zmiana statusu',
  MOVE: 'Przeniesienie',
  INSTALL: 'Instalacja',
  UNINSTALL: 'Demontaż',
  ASSIGN: 'Przypisanie',
  TRANSFER: 'Przekazanie',
  RETURN: 'Zwrot',
  RECEIPT_CONFIRMED: 'Potwierdzenie odbioru',
  RECEIPT_DISCREPANCY: 'Niezgodność przy odbiorze',
  TICKET_CREATED: 'Zgłoszenie: utworzone',
  TICKET_ACCEPTED: 'Zgłoszenie: przyjęte',
  TICKET_IN_PROGRESS: 'Zgłoszenie: w realizacji',
  TICKET_CLOSED: 'Zgłoszenie: zamknięte',
  SESSION_OPENED: 'Start sesji inwentaryzacyjnej',
  SESSION_CLOSED: 'Zamknięcie sesji inwentaryzacyjnej',
  SESSION_MEMBER_ADDED: 'Dodanie do zespołu spisowego',
  SESSION_SCAN: 'Skan w sesji',
  SCAN_UNDONE: 'Cofnięcie skanu',
  REMOTE_EXCEPTION_GRANTED: 'Zgoda na potwierdzenie zdalne',
  REMOTE_CONFIRMED: 'Potwierdzenie zdalne',
  REMOTE_CONFIRM_FAILED: 'Nieudane potwierdzenie zdalne',
  CORRECTIVE_ACTION: 'Akcja korygująca',
  RETIRE: 'Oznaczenie do likwidacji',
  UNRETIRE: 'Cofnięcie decyzji o likwidacji',
  DISPOSE: 'Likwidacja',
  ADMIN_CHANGE: 'Zmiana w słownikach',
  USER_INVITED: 'Zaproszenie użytkownika',
  ROLE_CHANGED: 'Zmiana roli',
  USER_DEACTIVATED: 'Dezaktywacja użytkownika',
  USER_REACTIVATED: 'Reaktywacja użytkownika',
};
