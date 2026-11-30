import { validateEnv } from './env.validation.js';

const valid = {
  DATABASE_URL: 'postgresql://localhost/db',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('validateEnv', () => {
  it('accepts a complete environment', () => {
    expect(validateEnv(valid)).toBe(valid);
  });

  it.each(['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'])(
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
