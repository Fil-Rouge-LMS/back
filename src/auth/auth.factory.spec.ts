import { APIError } from 'better-auth/api';
import {
  buildFullName,
  clearMustUpdatePasswordAfterChange,
  grantStudentRoleOnSignUp,
} from './auth.factory.js';

describe('grantStudentRoleOnSignUp', () => {
  const user = { id: 'u1' };

  it('grants the student role on an HTTP sign-up', async () => {
    const assignRole = vi.fn().mockResolvedValue(undefined);
    const request = new Request('http://localhost/api/auth/sign-up/email');

    await grantStudentRoleOnSignUp({ assignRole })(user, { request });

    expect(assignRole).toHaveBeenCalledWith('u1', 'STUDENT');
  });

  it.each([
    ['a server-side call', {}],
    ['a call without context', null],
  ])('grants no role on %s', async (_label, context) => {
    const assignRole = vi.fn();

    await grantStudentRoleOnSignUp({ assignRole })(user, context);

    expect(assignRole).not.toHaveBeenCalled();
  });

  it('lets a role assignment failure surface', async () => {
    const assignRole = vi.fn().mockRejectedValue(new Error('missing role'));
    const request = new Request('http://localhost/api/auth/sign-up/email');

    await expect(
      grantStudentRoleOnSignUp({ assignRole })(user, { request }),
    ).rejects.toThrow('missing role');
  });
});

describe('buildFullName', () => {
  it('trims the names and rebuilds the full name', () => {
    expect(
      buildFullName({ firstName: ' Ada ', lastName: 'Lovelace ', name: 'x' }),
    ).toEqual({ firstName: 'Ada', lastName: 'Lovelace', name: 'Ada Lovelace' });
  });
});

describe('clearMustUpdatePasswordAfterChange', () => {
  function setup() {
    const clearMustUpdatePassword = vi.fn().mockResolvedValue(undefined);
    const hook = clearMustUpdatePasswordAfterChange({
      clearMustUpdatePassword,
    });
    return { hook, clearMustUpdatePassword };
  }

  it('clears the flag after a successful change-password', async () => {
    const { hook, clearMustUpdatePassword } = setup();

    await hook('/change-password', { token: null, user: { id: 'u1' } });

    expect(clearMustUpdatePassword).toHaveBeenCalledWith('u1');
  });

  it.each([
    ['another route', '/sign-in/email', { user: { id: 'u1' } }],
    ['a refused change', '/change-password', new APIError('BAD_REQUEST')],
    ['an empty response', '/change-password', null],
  ])('does nothing after %s', async (_label, path, returned) => {
    const { hook, clearMustUpdatePassword } = setup();

    await hook(path, returned);

    expect(clearMustUpdatePassword).not.toHaveBeenCalled();
  });
});
