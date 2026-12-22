import { Account } from '../accounts/account.entity.js';
import { AuditEvent } from '../audit/audit-event.entity.js';
import { BankLogo } from '../banks/bank-logo.entity.js';
import { Booking } from '../bookings/booking.entity.js';
import { GoalCycle } from '../bookings/goal-cycle.entity.js';
import { ExemptionHolder } from '../exemption/exemption-holder.entity.js';
import { Person } from '../exemption/person.entity.js';
import { Goal } from '../goals/goal.entity.js';
import { Household } from '../households/household.entity.js';
import { HouseholdInvitation } from '../households/household-invitation.entity.js';
import { HouseholdMember } from '../households/household-member.entity.js';
import { AppUser } from '../identity/app-user.entity.js';
import { PasswordResetToken } from '../identity/password-reset-token.entity.js';
import { UserPreferences } from '../identity/user-preferences.entity.js';
import { UserRecoveryCode } from '../identity/user-recovery-code.entity.js';
import { UserSession } from '../identity/user-session.entity.js';
import { UserTotp } from '../identity/user-totp.entity.js';
import { InstanceSettings } from '../instance/instance-settings.entity.js';
import { AppInvitation } from '../invitations/app-invitation.entity.js';
import { Notification } from '../notifications/notification.entity.js';
import { PushSubscription } from '../push/push-subscription.entity.js';
import { Rate } from '../rates/rate.entity.js';

/**
 * Every TypeORM entity of the API. Listed explicitly (like the migrations) so the API, the CLI and
 * the tests see the same set; the feature slices add their entities here.
 */
export const entities = [
  Account,
  AppInvitation,
  AppUser,
  AuditEvent,
  BankLogo,
  Booking,
  ExemptionHolder,
  Goal,
  GoalCycle,
  Household,
  HouseholdInvitation,
  HouseholdMember,
  InstanceSettings,
  Notification,
  PasswordResetToken,
  Person,
  PushSubscription,
  Rate,
  UserPreferences,
  UserRecoveryCode,
  UserSession,
  UserTotp,
];
