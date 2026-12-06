export class SchedulingError extends Error {
  readonly reason?: 'search-limit';

  constructor(message: string, reason?: 'search-limit') {
    super(message);
    this.name = 'SchedulingError';
    this.reason = reason;
  }
}
