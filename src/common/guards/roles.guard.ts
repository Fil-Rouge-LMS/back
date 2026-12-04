import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthRepository } from '../../auth/auth.repository.js';
import type { AuthenticatedRequest } from '../authenticated-request.js';
import { REQUIRED_ROLES_KEY } from '../decorators/require-roles.decorator.js';
import type { RoleLabel } from '../roles.js';

// Global guard (APP_GUARD), registered after SessionGuard. A route without
// @RequireRoles() is open to every signed-in user.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authRepository: AuthRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<RoleLabel[] | undefined>(
      REQUIRED_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const { user } = request;
    // An empty @RequireRoles() allows nobody, and a role-protected route
    // stays closed if it was also marked @Public() by mistake.
    if (required.length && user) {
      const roles = await this.authRepository.findRoleLabels(user.id);
      if (required.some((role) => roles.includes(role))) {
        // read by @CurrentActor(), so that services do not query them again
        request.roles = roles;
        return true;
      }
    }
    throw new ForbiddenException({
      status: 'fail',
      data: { message: "Vous n'avez pas accès à cette ressource." },
    });
  }
}
