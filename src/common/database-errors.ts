// PostgreSQL error code of a UNIQUE constraint violation. Drizzle wraps the
// driver error: the code is on the error itself or on its cause.
const UNIQUE_VIOLATION = '23505';

export function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  return code === UNIQUE_VIOLATION || cause?.code === UNIQUE_VIOLATION;
}
