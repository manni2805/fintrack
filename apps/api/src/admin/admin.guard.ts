import { ErrorCode } from '@fintrack/shared';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { signedInSessionOf } from '../auth/session/auth.guard.js';
import { ApiException } from '../http/api-exception.js';
import { isAdministrator } from '../instance/administrator.js';

/**
 * Lets only the administrator through (ADR 0030); use it with `@AdminOnly()`. It runs after the
 * global guards, so the session and the CSRF token are checked already. The role is read on every
 * request: nothing is cached and nothing is kept in the session, so a transfer works at once.
 *
 * Fail closed: a route that is `@Public()` by mistake has no session here and answers 401.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    http.getResponse<Response>().setHeader('Cache-Control', 'no-store');
    const session = signedInSessionOf(http.getRequest<Request>());
    if (session === undefined) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    if (!(await isAdministrator(session.userId, this.dataSource.manager))) {
      throw new ApiException(403, ErrorCode.FORBIDDEN);
    }
    return true;
  }
}
