import type { MfaStatusResponse } from '@fintrack/shared';

/** With this many codes or fewer S15 and B30 ask for new ones. */
const FEW_CODES = 2;

/** Whether the second factor is on and its recovery codes are running out. */
export const fewRecoveryCodes = (status: MfaStatusResponse): boolean =>
  status.enabled && status.recoveryCodesLeft <= FEW_CODES;
