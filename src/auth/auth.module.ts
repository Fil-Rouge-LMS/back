import {
  Inject,
  Logger,
  MiddlewareConsumer,
  Module,
  NestModule,
  OnApplicationBootstrap,
  RequestMethod,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { toNodeHandler } from 'better-auth/node';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { SessionGuard } from '../common/guards/session.guard.js';
import { DRIZZLE } from '../db/db.module.js';
import type { Auth } from './auth.factory.js';
import { AUTH, createAuth } from './auth.factory.js';
import { AuthRepository } from './auth.repository.js';

// Allow-list of the Better Auth routes the application exposes: every other
// one answers 404, including routes added by a future version of the library.
// The global prefix makes them /api/auth/..., the base path of Better Auth.
const EXPOSED_ROUTES = [
  { path: 'auth/sign-up/email', method: RequestMethod.POST },
  { path: 'auth/sign-in/email', method: RequestMethod.POST },
  { path: 'auth/sign-out', method: RequestMethod.POST },
  { path: 'auth/get-session', method: RequestMethod.GET },
  { path: 'auth/change-password', method: RequestMethod.POST },
];

const EXPECTED_ROLE_COUNT = 3;

@Module({
  providers: [
    { provide: AUTH, inject: [DRIZZLE], useFactory: createAuth },
    AuthRepository,
    // Secure by default: every route requires a session (unless @Public()),
    // then the roles declared with @RequireRoles(). Guards run in this order.
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AUTH, AuthRepository],
})
export class AuthModule implements NestModule, OnApplicationBootstrap {
  private readonly logger = new Logger(AuthModule.name);

  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly authRepository: AuthRepository,
  ) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(toNodeHandler(this.auth)).forRoutes(...EXPOSED_ROUTES);
  }

  // Without the roles, a sign-up creates the account then fails with a 500
  // when granting the student role.
  async onApplicationBootstrap() {
    try {
      const count = await this.authRepository.countRoles();
      if (count < EXPECTED_ROLE_COUNT) {
        this.logger.error(
          `Only ${count} of ${EXPECTED_ROLE_COUNT} roles found: run the seed (npm run db:seed) before opening sign-up`,
        );
      }
    } catch (error) {
      this.logger.error('Could not check the roles', error as Error);
    }
  }
}
