// Błędy domenowe: jedyny rodzaj błędu, który serwisy zgłaszają celowo.
// Warstwa akcji (server/actions.ts) zamienia je na wynik dla interfejsu.

export type ErrorCode =
  | 'UNAUTHENTICATED' // brak sesji logowania
  | 'FORBIDDEN' // brak uprawnień do operacji
  | 'NOT_FOUND'
  | 'INVALID_TRANSITION' // zmiana statusu spoza tabeli przejść
  | 'LOCKED_BY_SESSION' // sprzęt objęty otwartą sesją inwentaryzacyjną
  | 'CONFLICT' // duplikat albo przegrana równoległa operacja
  | 'VALIDATION' // niepoprawne dane wejściowe
  | 'IN_USE' // nie można usunąć: obiekt jest używany
  | 'EXTERNAL'; // usługa zewnętrzna (Auth0) nie wykonała operacji

export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
