import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Auth } from '../../auth/auth.factory.js';
import type { AuthenticatedRequest } from '../authenticated-request.js';
import { ALLOW_PENDING_PASSWORD_CHANGE_KEY } from '../decorators/allow-pending-password-change.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { SessionGuard } from './session.guard.js';

function setup(session: unknown, metadata: Record<string, boolean> = {}) {
  const getSession = vi.fn().mockResolvedValue(session);
  const reflector = {
    getAllAndOverride: vi.fn((key: string) => metadata[key]),
  } as unknown as Reflector;
  const guard = new SessionGuard(reflector, {
    api: { getSession },
  } as unknown as Auth);
  const request = {
    headers: { cookie: 'session=abc' },
  } as AuthenticatedRequest;
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { guard, request, context, getSession };
}

describe('SessionGuard', () => {
  it('attaches the user to the request when a session exists', async () => {
    const user = { id: 'u1', mustUpdatePassword: false };
    const { guard, request, context } = setup({ user, session: {} });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBe(user);
  });

  it('forwards the request headers to Better Auth', async () => {
    const { guard, context, getSession } = setup({ user: { id: 'u1' } });

    await guard.canActivate(context);

    const { headers } = getSession.mock.calls[0][0] as { headers: Headers };
    expect(headers.get('cookie')).toBe('session=abc');
  });

  it('answers 401 with a JSend body when there is no session', async () => {
    const { guard, request, context } = setup(null);

    const error = await guard.canActivate(context).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getResponse()).toEqual({
      status: 'fail',
      data: { message: 'Vous devez être connecté.' },
    });
    expect(request.user).toBeUndefined();
  });

  it('lets a @Public() route through without reading the session', async () => {
    const { guard, context, getSession } = setup(null, {
      [IS_PUBLIC_KEY]: true,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getSession).not.toHaveBeenCalled();
  });

  describe('with a temporary password to replace', () => {
    const session = { user: { id: 'u1', mustUpdatePassword: true } };

    it('answers 403 with the PASSWORD_CHANGE_REQUIRED code', async () => {
      const { guard, request, context } = setup(session);

      const error = await guard.canActivate(context).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        status: 'fail',
        data: { code: 'PASSWORD_CHANGE_REQUIRED' },
      });
      expect(request.user).toBeUndefined();
    });

    it('allows a route marked @AllowPendingPasswordChange()', async () => {
      const { guard, request, context } = setup(session, {
        [ALLOW_PENDING_PASSWORD_CHANGE_KEY]: true,
      });

      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(request.user).toBe(session.user);
    });
  });
});
