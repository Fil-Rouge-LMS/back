import type { Request } from 'express';
import type { Auth } from '../auth/auth.factory.js';

export type SessionUser = Auth['$Infer']['Session']['user'];

// `user` is set by SessionGuard.
export type AuthenticatedRequest = Request & { user?: SessionUser };
