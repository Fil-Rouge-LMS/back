import type { Request } from 'express';
import type { Auth } from '../auth/auth.factory.js';
import type { RoleLabel } from './roles.js';

export type SessionUser = Auth['$Infer']['Session']['user'];

// `user` is set by SessionGuard; `roles` by RolesGuard, on routes that
// declare @RequireRoles().
export type AuthenticatedRequest = Request & {
  user?: SessionUser;
  roles?: RoleLabel[];
};
