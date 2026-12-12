import { ErrorCode } from '@fintrack/shared';
import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiException } from '../../http/api-exception.js';
import { IS_PUBLIC } from './public.decorator.js';
import { type ActiveSession, SessionService } from './session.service.js';

const SIGNED_IN = Symbol('fintrack:signedInSession');

/** A session with a user: what `@SignedIn()` hands to a handler behind the `AuthGuard`. */
export interface SignedInSession extends ActiveSession {
  userId: string;
}

type RequestWithSession = Request & { [SIGNED_IN]?: SignedInSession };

/**
 * Global guard: every route needs a signed-in session unless it is marked `@Public()`; otherwise
 * 401 UNAUTHENTICATED. Runs before the CSRF check, so an expired session answers 401 (the web app
 * opens the re-login dialog, E5) rather than 403. Public routes never look up a session here, so
 * `GET /api/health` never touches the database.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;
    const request = context.switchToHttp().getRequest<RequestWithSession>();
    const session = await this.sessions.current(request);
    if (session?.userId == null) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    request[SIGNED_IN] = { ...session, userId: session.userId };
    return true;
  }
}

/** The signed-in session the `AuthGuard` found for a request, or `undefined` (public routes). */
export function signedInSessionOf(request: Request): SignedInSession | undefined {
  return (request as RequestWithSession)[SIGNED_IN];
}

/** The signed-in session of a route behind the `AuthGuard` (not for `@Public()` routes). */
export const SignedIn = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SignedInSession => {
    const session = signedInSessionOf(context.switchToHttp().getRequest<Request>());
    if (session === undefined) throw new Error('@SignedIn() used on a route without a session');
    return session;
  },
);
