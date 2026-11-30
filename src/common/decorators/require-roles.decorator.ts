import { SetMetadata } from '@nestjs/common';
import type { RoleLabel } from '../roles.js';

export const REQUIRED_ROLES_KEY = 'requiredRoles';

// Allows users holding at least one of these roles. Checked by the global
// RolesGuard, after the global SessionGuard.
export const RequireRoles = (...roles: RoleLabel[]) =>
  SetMetadata(REQUIRED_ROLES_KEY, roles);
