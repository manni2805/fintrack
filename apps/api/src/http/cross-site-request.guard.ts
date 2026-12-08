import { ErrorCode } from '@fintrack/shared';
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ApiException } from './api-exception.js';
import { isCrossSiteRequest, isSafeMethod } from './cross-site.js';

/**
 * Second half of the CSRF protection (ADR 0012): the synchronizer token. Sessions arrive with the
 * authentication slice, which provides the real check under this token; until then no session
 * cookie exists that a forged request could ride on.
 */
export interface SynchronizerTokenCheck {
  /** True if the request carries the CSRF token of its session (or has no session). */
  verify(request: Request): boolean | Promise<boolean>;
}

export const SYNCHRONIZER_TOKEN_CHECK = Symbol('SYNCHRONIZER_TOKEN_CHECK');

/** Placeholder until sessions exist; replaced by the authentication slice. */
@Injectable()
export class NoSessionsYetTokenCheck implements SynchronizerTokenCheck {
  verify(): boolean {
    return true;
  }
}

const csrfInvalid = () => new ApiException(403, ErrorCode.CSRF_INVALID);

/**
 * Global guard for every state-changing request (POST, PUT, PATCH, DELETE), without exemptions:
 * rejects cross-site requests by `Sec-Fetch-Site` and `Origin`, then asks the synchronizer token
 * check. Answers 403 CSRF_INVALID.
 */
@Injectable()
export class CrossSiteRequestGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SYNCHRONIZER_TOKEN_CHECK) private readonly tokenCheck: SynchronizerTokenCheck,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (isSafeMethod(request.method)) return true;

    const headers = {
      origin: request.headers.origin,
      secFetchSite: request.headers['sec-fetch-site'],
    };
    if (isCrossSiteRequest(headers, this.config.appOrigin)) throw csrfInvalid();
    if (!(await this.tokenCheck.verify(request))) throw csrfInvalid();
    return true;
  }
}
