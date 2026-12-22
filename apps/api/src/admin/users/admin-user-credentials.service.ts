import { type AdminNotificationEvent, ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { SecondFactorReset } from '../../auth/mfa/second-factor-reset.service.js';
import { SecondFactorService } from '../../auth/mfa/second-factor.service.js';
import {
  type CreatedResetLink,
  PasswordResetLinks,
} from '../../auth/password/password-reset-links.js';
import type { LockedUser } from '../../auth/sign-in/lock-user.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { AdminNotices } from './admin-notices.service.js';
import { userNotFound } from './admin-user-errors.js';
import { assertSomebodyElse, lockPerson } from './administrator-change.js';
import {
  AdministratorProof,
  type ProvenAction,
  type ProvenRequest,
} from './administrator-proof.service.js';

interface CredentialsChange<T> {
  name: ProvenAction;
  event: AdminNotificationEvent;
  /** Throws if the change cannot succeed for this account. */
  assertPossible(userId: string, manager: EntityManager): Promise<void>;
  apply(manager: EntityManager): Promise<T>;
}

/**
 * How a user signs in (S32, B34, ADR 0030): a link to set a new password, and the way back in without
 * the second factor. Both open the way into an account, so both need a proof, and the person is told.
 */
@Injectable()
export class AdminUserCredentialsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly proof: AdministratorProof,
    private readonly links: PasswordResetLinks,
    private readonly factors: SecondFactorService,
    private readonly factorReset: SecondFactorReset,
    private readonly notifications: NotificationsService,
    private readonly notices: AdminNotices,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** A link that works once for 24 hours. Only the answer has it; it is never stored or logged. */
  createPasswordLink(request: ProvenRequest): Promise<CreatedResetLink> {
    const { userId, admin, ip } = request;
    return this.change(request, {
      name: 'passwordResetLink',
      event: 'passwordLinkCreated',
      assertPossible: assertPasswordToReset,
      apply: (manager) =>
        this.links.createIn({ userId, origin: 'admin', createdBy: admin.userId, ip }, manager),
    });
  }

  /** Removes authenticator and recovery codes and ends every session; the password stays. */
  async resetSecondFactor(request: ProvenRequest): Promise<void> {
    const { userId, admin, ip } = request;
    await this.change(request, {
      name: 'mfaReset',
      event: 'secondFactorReset',
      assertPossible: async (id, manager) => {
        if ((await this.factors.status(id, manager)) === null) {
          throw new ApiException(409, ErrorCode.MFA_NOT_ENABLED);
        }
      },
      apply: (manager) =>
        this.factorReset.reset(userId, { origin: 'admin', actorUserId: admin.userId, ip }, manager),
    });
  }

  /**
   * What can never succeed is answered before the password, so no attempt is counted, and again under
   * the locks. The notification is part of the change; the mail follows after the commit.
   */
  private async change<T>(
    request: ProvenRequest,
    { name, event, assertPossible, apply }: CredentialsChange<T>,
  ): Promise<T> {
    const { userId, admin } = request;
    assertSomebodyElse(admin, userId);
    await assertExists(userId, this.dataSource.manager);
    await assertPossible(userId, this.dataSource.manager);
    let done: { person: LockedUser; result: T } | undefined;
    await this.proof.require(name, request, (confirm) =>
      this.dataSource.transaction(async (manager) => {
        const person = await lockPerson(admin, userId, manager);
        await assertPossible(userId, manager);
        const refused = await confirm(manager);
        if (refused !== null) return refused;
        const result = await apply(manager);
        await this.notifications.adminActivity(manager, userId, event);
        done = { person, result };
        return null;
      }),
    );
    if (done === undefined) throw new Error('The change ended without a result');
    this.notices.send(done.person, event, this.clock.now());
    return done.result;
  }
}

async function assertExists(userId: string, manager: EntityManager): Promise<void> {
  const rows = (await manager.query('SELECT 1 FROM app_user WHERE id = $1', [userId])) as unknown[];
  if (rows.length === 0) throw userNotFound();
}

/** 409 for a deactivated account, whose link would not work, and for one without a password. */
async function assertPasswordToReset(userId: string, manager: EntityManager): Promise<void> {
  const [user] = (await manager.query(
    `SELECT deactivated_at IS NOT NULL AS deactivated, password_hash IS NOT NULL AS "hasPassword"
       FROM app_user WHERE id = $1`,
    [userId],
  )) as { deactivated: boolean; hasPassword: boolean }[];
  if (user?.deactivated === true) throw new ApiException(409, ErrorCode.USER_DEACTIVATED);
  if (user?.hasPassword === false) throw new ApiException(409, ErrorCode.USER_HAS_NO_PASSWORD);
}
