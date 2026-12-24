/** An error that can be returned to API clients as `{ error, field? }`. */
export class FleetError extends Error {
  readonly status: number;
  readonly field?: string;

  constructor(message: string, status = 400, field?: string) {
    super(message);
    this.name = 'FleetError';
    this.status = status;
    this.field = field;
  }
}

export function badRequest(message: string, field?: string): never {
  throw new FleetError(message, 400, field);
}

export function notFound(message: string): never {
  throw new FleetError(message, 404);
}

export function conflict(message: string, field?: string): never {
  throw new FleetError(message, 409, field);
}
