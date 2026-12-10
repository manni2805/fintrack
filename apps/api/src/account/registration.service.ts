import { ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { COMMON_PASSWORDS, type CommonPasswordCheck } from '../auth/password/common-passwords.js';
import { PasswordHasher } from '../auth/password/password-hasher.js';
import { passwordPolicyError } from '../auth/password/password-policy.js';
import { RateLimiter, perAddress } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import {
  SessionService,
  type StartedSession,
  passwordSession,
} from '../auth/session/session.service.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { insertAccount, isEmailTaken } from '../identity/new-account.js';
import { InstanceSettingsService } from '../instance/instance-settings.service.js';
import { AppInvitationService } from '../invitations/app-invitation.service.js';
import type { RegisterRequestDto } from './dto/register-request.dto.js';

/**
 * What allows a sign-up (ADR 0010): registration mode `open`, or an app invitation in `invite`
 * mode. The households slice adds a third kind – a household invitation while
 * `household_invite_signup` is on, in `invite` and `closed` mode – resolved from the same
 * `invitationToken` in `grant()`, and joins the new account to the household in `register()`.
 */
type SignUpGrant = { via: 'open' } | { via: 'appInvitation'; invitationId: string };

const registrationClosed = () => new ApiException(403, ErrorCode.REGISTRATION_CLOSED);
const invitationInvalid = () => new ApiException(404, ErrorCode.INVITATION_INVALID);
const emailTaken = () => new ApiException(409, ErrorCode.EMAIL_TAKEN);

/** Sign-up (A02, A05): a new account with its private household, signed in at once. */
@Injectable()
export class RegistrationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: InstanceSettingsService,
    private readonly invitations: AppInvitationService,
    private readonly hasher: PasswordHasher,
    @Inject(COMMON_PASSWORDS) private readonly commonPasswords: CommonPasswordCheck,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Checks in this order, so that nobody without a way to sign up learns anything about existing
   * accounts: the rate limit per address, the pending instance setup (403 REGISTRATION_CLOSED: the
   * first account must be the instance admin), the registration mode and invitation (403
   * REGISTRATION_CLOSED, 404 INVITATION_INVALID, 403 INVITATION_EMAIL_MISMATCH), the password
   * policy (400), and only then whether the address already has an account (409 EMAIL_TAKEN, as A02
   * asks). Then one transaction creates the account, uses up the invitation and starts a new
   * session in place of the request's pre-session.
   */
  async register(dto: RegisterRequestDto, request: Request): Promise<StartedSession> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.signUpIp, ip)], ip);
    const grant = await this.grant(dto);
    const policyError = passwordPolicyError(dto.password, this.commonPasswords);
    if (policyError !== null) {
      throw new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, { password: policyError });
    }
    if (await this.emailExists(dto.email)) throw emailTaken();

    const stored = await this.hasher.hash(dto.password);
    const previous = await this.sessions.current(request);
    try {
      return await this.dataSource.transaction(async (manager) => {
        // The lock of the setup: a sign-up and the setup never both create the first account.
        await this.settings.ensure(manager);
        await manager.query('SELECT id FROM instance_settings WHERE id = 1 FOR UPDATE');
        if (await this.settings.setupRequired(manager)) throw registrationClosed();
        const now = this.clock.now();
        const { userId } = await insertAccount(
          manager,
          {
            name: dto.name,
            email: dto.email,
            password: stored,
            language: dto.language,
            isInstanceAdmin: false,
          },
          now,
        );
        if (grant.via === 'appInvitation') {
          const accepted = await this.invitations.accept(grant.invitationId, userId, manager);
          if (!accepted) throw invitationInvalid();
        }
        // Rotation: the pre-session that carried the CSRF token ends, a new session begins.
        if (previous !== null) await this.sessions.end(previous.id, manager);
        await this.audit.record(
          {
            action: 'auth.signUp',
            actorUserId: userId,
            target:
              grant.via === 'appInvitation'
                ? { type: 'app_invitation', id: grant.invitationId }
                : null,
            meta: { ip, via: grant.via },
          },
          manager,
        );
        await this.audit.record(
          { action: 'auth.signIn.succeeded', actorUserId: userId, meta: { ip } },
          manager,
        );
        return this.sessions.start(userId, manager, passwordSession(request));
      });
    } catch (error) {
      // A concurrent sign-up with the same address committed first.
      if (isEmailTaken(error)) throw emailTaken();
      throw error;
    }
  }

  /** Whether this request may create an account at all (ADR 0010). */
  private async grant(dto: RegisterRequestDto): Promise<SignUpGrant> {
    // Before the setup only A00 may create an account: it becomes the instance admin.
    if (await this.settings.setupRequired()) throw registrationClosed();
    const { registrationMode } = await this.settings.get();
    // `closed`: no sign-up. Household invitations with `household_invite_signup` come later.
    if (registrationMode === 'closed') throw registrationClosed();
    if (dto.invitationToken === undefined) {
      if (registrationMode === 'open') return { via: 'open' };
      throw registrationClosed();
    }
    // A token that is given is always checked, in `open` mode too, so a link is never half used.
    const invitation = await this.invitations.findUsable(dto.invitationToken, dto.email);
    if (invitation === null) throw invitationInvalid();
    if (!invitation.emailMatches) throw new ApiException(403, ErrorCode.INVITATION_EMAIL_MISMATCH);
    return { via: 'appInvitation', invitationId: invitation.id };
  }

  private async emailExists(email: string): Promise<boolean> {
    const [row] = (await this.dataSource.query(
      'SELECT EXISTS (SELECT 1 FROM app_user WHERE email = CAST($1 AS citext)) AS taken',
      [email],
    )) as { taken: boolean }[];
    return row?.taken === true;
  }
}
