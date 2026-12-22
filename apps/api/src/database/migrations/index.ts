import { Baseline1796688000000 } from './1796688000000-Baseline.js';
import { AuthFoundation1796742000000 } from './1796742000000-AuthFoundation.js';
import { InvitationsAndResetTokens1796900000000 } from './1796900000000-InvitationsAndResetTokens.js';
import { HouseholdInvitations1797000000000 } from './1797000000000-HouseholdInvitations.js';
import { ResetTokenPerOriginClass1797100000000 } from './1797100000000-ResetTokenPerOriginClass.js';
import { SessionAuthMethod1797200000000 } from './1797200000000-SessionAuthMethod.js';
import { AccountsWithoutPassword1797210000000 } from './1797210000000-AccountsWithoutPassword.js';
import { PendingSignIn1797220000000 } from './1797220000000-PendingSignIn.js';
import { SecondFactor1797230000000 } from './1797230000000-SecondFactor.js';
import { Accounts1797260000000 } from './1797260000000-Accounts.js';
import { Goals1797270000000 } from './1797270000000-Goals.js';
import { Bookings1797280000000 } from './1797280000000-Bookings.js';
import { Rates1797290000000 } from './1797290000000-Rates.js';
import { Notifications1797300000000 } from './1797300000000-Notifications.js';
import { HouseholdActivityNotifications1797310000000 } from './1797310000000-HouseholdActivityNotifications.js';
import { TaxExemption1797320000000 } from './1797320000000-TaxExemption.js';
import { ExemptionUsages1797330000000 } from './1797330000000-ExemptionUsages.js';
import { ExemptionShares1797340000000 } from './1797340000000-ExemptionShares.js';
import { BankLogos1797350000000 } from './1797350000000-BankLogos.js';
import { SingleAdministrator1797360000000 } from './1797360000000-SingleAdministrator.js';
import { UserAdministration1797370000000 } from './1797370000000-UserAdministration.js';
import { AdminNotifications1797380000000 } from './1797380000000-AdminNotifications.js';
import { AppInvitationNote1797390000000 } from './1797390000000-AppInvitationNote.js';
import { JobRun1797400000000 } from './1797400000000-JobRun.js';
import { PushSubscriptions1797410000000 } from './1797410000000-PushSubscriptions.js';
import { HouseholdTimeZone1797450000000 } from './1797450000000-HouseholdTimeZone.js';

/**
 * Every migration in the order it runs. Listed explicitly instead of a file glob, so the API, the
 * migration command, the TypeORM CLI and the tests load exactly the same set. Add new migrations at
 * the end.
 */
export const migrations = [
  Baseline1796688000000,
  AuthFoundation1796742000000,
  InvitationsAndResetTokens1796900000000,
  HouseholdInvitations1797000000000,
  ResetTokenPerOriginClass1797100000000,
  SessionAuthMethod1797200000000,
  AccountsWithoutPassword1797210000000,
  PendingSignIn1797220000000,
  SecondFactor1797230000000,
  Accounts1797260000000,
  Goals1797270000000,
  Bookings1797280000000,
  Rates1797290000000,
  Notifications1797300000000,
  HouseholdActivityNotifications1797310000000,
  TaxExemption1797320000000,
  ExemptionUsages1797330000000,
  ExemptionShares1797340000000,
  BankLogos1797350000000,
  SingleAdministrator1797360000000,
  UserAdministration1797370000000,
  AdminNotifications1797380000000,
  AppInvitationNote1797390000000,
  JobRun1797400000000,
  PushSubscriptions1797410000000,
  HouseholdTimeZone1797450000000,
];
