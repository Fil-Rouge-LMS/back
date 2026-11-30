import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from '../authenticated-request.js';
import type { RoleLabel } from '../roles.js';

// The signed-in user and the roles RolesGuard has just read.
export type Actor = { id: string; roles: RoleLabel[] };

// Use it only on routes that declare @RequireRoles(): RolesGuard sets the
// roles there. Elsewhere `roles` is empty.
export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return { id: request.user!.id, roles: request.roles ?? [] };
  },
);
