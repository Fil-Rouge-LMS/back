import { validateEnv } from './env.validation.js';

const valid = {
  DATABASE_URL: 'postgresql://localhost/db',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:3000',
  S3_ENDPOINT: 'https://s3.example.com',
  S3_REGION: 'test-region',
  S3_BUCKET: 'test-bucket',
  S3_ACCESS_KEY_ID: 'test-key-id',
  S3_SECRET_ACCESS_KEY: 'test-secret',
};

describe('validateEnv', () => {
  it('accepts a complete environment', () => {
    expect(validateEnv(valid)).toBe(valid);
  });

  it.each([
    'DATABASE_URL',
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_URL',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
  ])(
    'refuses a missing %s',
    (name) => {
      expect(() => validateEnv({ ...valid, [name]: undefined })).toThrow(
        `${name} is missing`,
      );
    },
  );

  it('refuses a short secret in production', () => {
    expect(() =>
      validateEnv({
        ...valid,
        NODE_ENV: 'production',
        BETTER_AUTH_SECRET: 'change-me',
      }),
    ).toThrow('at least 32 characters');
  });

  it('accepts a short secret outside production', () => {
    expect(() =>
      validateEnv({ ...valid, BETTER_AUTH_SECRET: 'change-me' }),
    ).not.toThrow();
  });
});
