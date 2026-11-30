import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from '../../auth/auth.factory.js';
import { AUTH } from '../../auth/auth.factory.js';
import type { AuthenticatedRequest } from '../authenticated-request.js';
import { ALLOW_PENDING_PASSWORD_CHANGE_KEY } from '../decorators/allow-pending-password-change.decorator.js';
import { OPTIONAL_SESSION_KEY } from '../decorators/optional-session.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

// Global guard (APP_GUARD): every route requires a session unless it is
// marked @Public(). The Better Auth routes are middleware and do not go
// through guards.
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: Auth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (
      this.reflector.getAllAndOverride<boolean>(OPTIONAL_SESSION_KEY, targets)
    ) {
      await this.attachOptionalUser(request);
      return true;
    }
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session) {
      throw new UnauthorizedException({
        status: 'fail',
        data: { message: 'Vous devez être connecté.' },
      });
    }

    // A temporary password must be replaced (POST /api/auth/change-password)
    // before using the rest of the API.
    if (
      session.user.mustUpdatePassword &&
      !this.reflector.getAllAndOverride<boolean>(
        ALLOW_PENDING_PASSWORD_CHANGE_KEY,
        targets,
      )
    ) {
      throw new ForbiddenException({
        status: 'fail',
        data: {
          code: 'PASSWORD_CHANGE_REQUIRED',
          message: 'Choisissez un nouveau mot de passe pour continuer.',
        },
      });
    }

    request.user = session.user;
    return true;
  }

  // @OptionalSession(): the route stays open, the user is attached when the
  // session is valid. A user who still has to replace a temporary password is
  // treated as a visitor, and a failed lookup never blocks the route.
  private async attachOptionalUser(request: AuthenticatedRequest) {
    if (!request.headers.cookie) return;
    try {
      const session = await this.auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
      });
      if (session && !session.user.mustUpdatePassword) {
        request.user = session.user;
      }
    } catch {
      // visitor
    }
  }
}
