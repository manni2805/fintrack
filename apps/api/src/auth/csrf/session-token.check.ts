import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { SynchronizerTokenCheck } from '../../http/cross-site-request.guard.js';
import { SessionService } from '../session/session.service.js';
import { hashEquals, isWellFormedToken, sha256 } from '../session/tokens.js';

/**
 * The synchronizer token check of ADR 0012: a state-changing request needs a valid session
 * (signed in or anonymous pre-session) and `X-CSRF-Token` with that session's token, compared by
 * hash in constant time. Without a session there is no token, so the request is rejected.
 */
@Injectable()
export class SessionTokenCheck implements SynchronizerTokenCheck {
  constructor(private readonly sessions: SessionService) {}

  async verify(request: Request): Promise<boolean> {
    const header = request.headers['x-csrf-token'];
    if (!isWellFormedToken(header)) return false;
    const session = await this.sessions.current(request);
    if (session === null) return false;
    return hashEquals(sha256(header), session.csrfTokenHash);
  }
}
