// Checked by ConfigModule when the application starts: a missing variable
// stops the start-up instead of failing on the first request.
const REQUIRED = [
  'DATABASE_URL',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  // S3-compatible storage for uploaded images (Backblaze B2 today).
  // Generic names: changing provider only changes the values.
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
];

// Same minimum as Better Auth recommends for its secret.
const MIN_SECRET_LENGTH = 32;

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const problems = REQUIRED.filter(
    (name) => typeof config[name] !== 'string' || !config[name],
  ).map((name) => `${name} is missing`);

  const secret = config.BETTER_AUTH_SECRET;
  if (
    config.NODE_ENV === 'production' &&
    typeof secret === 'string' &&
    secret.length < MIN_SECRET_LENGTH
  ) {
    problems.push(
      `BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production`,
    );
  }

  if (problems.length) {
    throw new Error(`Invalid environment: ${problems.join('; ')}`);
  }
  return config;
}
