import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { signedInSessionOf } from '../../auth/session/auth.guard.js';
import { RECORD_ACTION, RecordAccess, type RecordRule, attachRecord } from './record-access.js';

/**
 * Global guard for short paths of single records, `/api/accounts/:id` (ADR 0011): every route with an
 * `:id` parameter and no `:hid`. Like the `HouseholdGuard` it runs after the session and CSRF guards
 * and applies the permission policy once: 404 NOT_FOUND for a record that does not exist, belongs to
 * a household the user is not a member of or is hidden from them, 403 FORBIDDEN for a visible action
 * they may not take.
 *
 * Fail closed: a short path without `@RecordAction()`, or a public one, is a programming error and
 * answers 500 without reaching the handler. A route with another parameter is found by the test
 * that walks all routes (`route-access.spec.ts`).
 */
@Injectable()
export class RecordGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: RecordAccess,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    const rule = this.reflector.getAllAndOverride<RecordRule | undefined>(RECORD_ACTION, [
      context.getHandler(),
      context.getClass(),
    ]);
    const { hid, id } = request.params as Record<string, string | undefined>;
    if (id === undefined || hid !== undefined) {
      if (rule !== undefined) throw new Error('@RecordAction() on a route that is no short path');
      return true;
    }
    if (rule === undefined) throw new Error('A short path needs @RecordAction()');
    const session = signedInSessionOf(request);
    if (session === undefined) throw new Error('A short path cannot be public');
    attachRecord(request, await this.access.require(session.userId, id, rule));
    return true;
  }
}
