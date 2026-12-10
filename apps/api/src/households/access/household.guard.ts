import type { HouseholdAction } from '@fintrack/shared';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { signedInSessionOf } from '../../auth/session/auth.guard.js';
import { HOUSEHOLD_ACTION, HouseholdAccess, attachHousehold } from './household-access.js';

/**
 * Global guard for every route with a `:hid` parameter (ADR 0011). It runs after the session and
 * CSRF guards, resolves the signed-in user's membership in `:hid` once and applies the permission
 * policy to the route's `@HouseholdAction()`: 404 NOT_FOUND for a household the user is not a
 * member of (or an area hidden from them), 403 FORBIDDEN for a visible action they may not take.
 *
 * Fail closed: a `:hid` route without `@HouseholdAction()`, or a public one, is a programming error
 * and answers 500 without reaching the handler.
 */
@Injectable()
export class HouseholdGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: HouseholdAccess,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    const action = this.reflector.getAllAndOverride<HouseholdAction | undefined>(HOUSEHOLD_ACTION, [
      context.getHandler(),
      context.getClass(),
    ]);
    const householdId = (request.params as Record<string, string | undefined>)['hid'];
    if (householdId === undefined) {
      if (action !== undefined) throw new Error('@HouseholdAction() on a route without :hid');
      return true;
    }
    if (action === undefined) throw new Error('A :hid route needs @HouseholdAction()');
    const session = signedInSessionOf(request);
    if (session === undefined) throw new Error('A :hid route cannot be public');
    attachHousehold(request, await this.access.require(session.userId, householdId, action));
    return true;
  }
}
