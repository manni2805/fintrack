import type { GoalInfo, RateInfo } from '@fintrack/shared';
import { lockHousehold } from '../../src/households/access/household-access.js';
import { type RateRun, bookDueDates } from '../../src/rates/rate-booking.js';
import { Rate } from '../../src/rates/rate.entity.js';
import { BookingsTestApp } from './booking-support.js';

/** The API and the people of the account tests, with helpers for savings rates (S03, B06, B07). */
export class RatesTestApp extends BookingsTestApp {
  /** Books the due dates of one rate up to `today` as the run does, under the household lock. */
  bookDue(householdId: string, rateId: string, today: string): Promise<RateRun> {
    return this.dataSource.transaction(async (manager) => {
      await lockHousehold(manager, householdId);
      const rate = await manager.findOneByOrFail(Rate, { householdId, id: rateId });
      return bookDueDates(manager, rate, { today, now: this.clock.now() });
    });
  }

  /** The stored rates of a household, oldest first. */
  storedRates(householdId: string): Promise<Rate[]> {
    return this.dataSource
      .getRepository(Rate)
      .find({ where: { householdId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }
}

/** The body of a write of a rate: the rate, its goal and the events of what was booked. */
export interface RateWriteBody {
  rate: RateInfo;
  goals: GoalInfo[];
  events: { type: string; goalId: string; cycleNo: number }[];
}
