import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthRepository } from '../../auth/auth.repository.js';
import type { RoleLabel } from '../roles.js';
import { RolesGuard } from './roles.guard.js';

function setup(options: {
  required?: RoleLabel[];
  roles?: RoleLabel[];
  user?: { id: string };
}) {
  const reflector = {
    getAllAndOverride: vi.fn().mockReturnValue(options.required),
  } as unknown as Reflector;
  const findRoleLabels = vi.fn().mockResolvedValue(options.roles ?? []);
  const guard = new RolesGuard(reflector, {
    findRoleLabels,
  } as unknown as AuthRepository);
  const request: { user?: { id: string }; roles?: RoleLabel[] } = {
    user: options.user,
  };
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { guard, context, findRoleLabels, request };
}

const user = { id: 'u1' };

describe('RolesGuard', () => {
  it('allows a user holding the required role', async () => {
    const { guard, context, findRoleLabels } = setup({
      required: ['ADMIN'],
      roles: ['ADMIN'],
      user,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findRoleLabels).toHaveBeenCalledWith('u1');
  });

  it('stores the roles on the request for @CurrentActor()', async () => {
    const { guard, context, request } = setup({
      required: ['TEACHER', 'ADMIN'],
      roles: ['TEACHER'],
      user,
    });

    await guard.canActivate(context);

    expect(request.roles).toEqual(['TEACHER']);
  });

  it('allows a user holding one of several required roles', async () => {
    const { guard, context } = setup({
      required: ['TEACHER', 'ADMIN'],
      roles: ['TEACHER'],
      user,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('denies a user without the required role', async () => {
    const { guard, context } = setup({
      required: ['ADMIN'],
      roles: ['STUDENT'],
      user,
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('allows any signed-in user when the route declares no role', async () => {
    const { guard, context, findRoleLabels } = setup({ user });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findRoleLabels).not.toHaveBeenCalled();
  });

  it('denies everyone when @RequireRoles() is empty', async () => {
    const { guard, context, findRoleLabels } = setup({
      required: [],
      roles: ['ADMIN'],
      user,
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(findRoleLabels).not.toHaveBeenCalled();
  });

  it('denies a role-protected route without a user (marked @Public())', async () => {
    const { guard, context } = setup({ required: ['ADMIN'] });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
