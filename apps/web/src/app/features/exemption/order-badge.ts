import { EXEMPTION_NOTICE_PERCENT, type ExemptionOrderInfo } from '@fintrack/shared';

/** The badge of an order that is (almost) used up; compared in cents, as a percentage is rounded. */
export function orderBadge({ usedCents, amountCents }: ExemptionOrderInfo): string | null {
  if (usedCents >= amountCents) return 'exemption.usedUp';
  const almost = usedCents * 100 >= amountCents * EXEMPTION_NOTICE_PERCENT;
  return almost ? 'exemption.almostUsedUp' : null;
}
