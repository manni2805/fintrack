import type { BookingInfo, GoalInfo } from '@fintrack/shared';
import { Booking } from '../../src/bookings/booking.entity.js';
import { GoalCycle } from '../../src/bookings/goal-cycle.entity.js';
import { GoalsTestApp } from './goal-support.js';

/** The API and the people of the account tests, with helpers for bookings (S04, S05, S08). */
export class BookingsTestApp extends GoalsTestApp {
  /** The stored bookings of a household, deleted ones too, oldest first. */
  storedBookings(householdId: string): Promise<Booking[]> {
    return this.dataSource
      .getRepository(Booking)
      .find({ where: { householdId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }

  /** The completed cycles of a household, by goal and number. */
  storedCycles(householdId: string): Promise<GoalCycle[]> {
    return this.dataSource
      .getRepository(GoalCycle)
      .find({ where: { householdId }, order: { goalId: 'ASC', cycleNo: 'ASC' } });
  }
}

/** The body of a write: the booking, the goals and the events. */
export interface WriteBody {
  booking: BookingInfo;
  goals: GoalInfo[];
  events: { type: string; goalId: string; cycleNo: number }[];
}
