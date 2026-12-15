import {
  type BookingType,
  type GoalEvent,
  type GoalInfo,
  type RepeatRule,
  nextRepeatDate,
} from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { seedAccount, seedGoal } from './support.js';

/** A fixed seed: a failure names it and the step, so the run can be repeated exactly. */
const SEED = 0x2026_1214;
const STEPS = 400;

/** mulberry32: small, fast and good enough to choose the next write. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface ModelBooking {
  id: string;
  goalId: string;
  cycleNo: number;
  type: BookingType;
  amountCents: number;
  bookingDate: string;
  deleted: boolean;
}

interface ModelCycle {
  cycleNo: number;
  dueDate: string | null;
  paidOutCents: number;
  endedOn: string;
  payoutId: string;
}

interface ModelGoal {
  id: string;
  targetCents: number;
  repeatRule: RepeatRule;
  dueDate: string | null;
  dueAnchor: string | null;
  cycleNo: number;
  dueChosenCycleNo: number;
  cycles: ModelCycle[];
}

/** What the model expects of a write: the status and the events. */
interface Outcome {
  status: number;
  events: GoalEvent[];
}

/**
 * The rules of the saved amount and the cycles, written down as plainly as possible and apart from
 * the ledger, to compare with the API after every write.
 */
class Model {
  readonly bookings = new Map<string, ModelBooking>();

  constructor(readonly goals: Map<string, ModelGoal>) {}

  saved(goal: ModelGoal): number {
    let sum = 0;
    for (const b of this.bookings.values()) {
      if (!b.deleted && b.goalId === goal.id && b.cycleNo === goal.cycleNo) {
        sum += b.type === 'in' ? b.amountCents : -b.amountCents;
      }
    }
    return sum;
  }

  private goal(id: string): ModelGoal {
    const goal = this.goals.get(id);
    if (goal === undefined) throw new Error(`unknown goal ${id}`);
    return goal;
  }

  /** Applies `change` and keeps it if `check` finds the saved amounts fine; else undoes it. */
  private attempt(
    change: () => void,
    affected: ModelGoal[],
    refused: number,
    events: GoalEvent[],
    payout: ModelBooking | null,
    reachable: boolean,
  ): Outcome {
    const snapshot = this.snapshot();
    const before = new Map(affected.map((goal) => [goal.id, this.saved(goal)]));
    change();
    const after = new Map(affected.map((goal) => [goal.id, this.saved(goal)]));
    if ([...after.values()].some((saved) => saved < 0)) {
      this.restoreSnapshot(snapshot);
      return { status: refused, events: [] };
    }
    for (const goal of affected) {
      const was = before.get(goal.id) ?? 0;
      const now = after.get(goal.id) ?? 0;
      if (reachable && was < goal.targetCents && now >= goal.targetCents) {
        events.push({ type: 'goalReached', goalId: goal.id, cycleNo: goal.cycleNo });
      }
      const completes =
        payout !== null &&
        payout.goalId === goal.id &&
        payout.type === 'out' &&
        goal.repeatRule.type !== 'none' &&
        was > 0 &&
        now === 0;
      if (completes) this.complete(goal, payout, events);
    }
    return { status: 200, events };
  }

  private complete(goal: ModelGoal, payout: ModelBooking, events: GoalEvent[]): void {
    let paid = 0;
    for (const b of this.bookings.values()) {
      if (!b.deleted && b.goalId === goal.id && b.cycleNo === goal.cycleNo && b.type === 'out') {
        paid += b.amountCents;
      }
    }
    goal.cycles.push({
      cycleNo: goal.cycleNo,
      dueDate: goal.dueDate,
      paidOutCents: paid,
      endedOn: payout.bookingDate,
      payoutId: payout.id,
    });
    if (goal.dueDate !== null) {
      const after = goal.dueDate > payout.bookingDate ? goal.dueDate : payout.bookingDate;
      goal.dueDate = nextRepeatDate(goal.dueAnchor ?? goal.dueDate, goal.repeatRule, after);
    }
    goal.cycleNo += 1;
    events.push({ type: 'cycleRestarted', goalId: goal.id, cycleNo: goal.cycleNo });
  }

  create(values: Omit<ModelBooking, 'cycleNo' | 'deleted'>): Outcome {
    const goal = this.goal(values.goalId);
    const booking: ModelBooking = { ...values, cycleNo: goal.cycleNo, deleted: false };
    const outcome = this.attempt(
      () => this.bookings.set(booking.id, booking),
      [goal],
      400,
      [],
      booking,
      true,
    );
    return { ...outcome, status: outcome.status === 200 ? 201 : outcome.status };
  }

  update(id: string, values: Pick<ModelBooking, 'goalId' | 'type' | 'amountCents'>): Outcome {
    const booking = this.bookings.get(id)!;
    const own = this.goal(booking.goalId);
    if (booking.cycleNo !== own.cycleNo) {
      const same =
        values.goalId === booking.goalId &&
        values.type === booking.type &&
        values.amountCents === booking.amountCents;
      return { status: same ? 200 : 409, events: [] };
    }
    const target = this.goal(values.goalId);
    const changed = { ...booking, ...values, cycleNo: target.cycleNo };
    return this.attempt(
      () => this.bookings.set(id, changed),
      target === own ? [own] : [target, own],
      400,
      [],
      changed,
      true,
    );
  }

  delete(id: string): Outcome {
    const booking = this.bookings.get(id)!;
    const goal = this.goal(booking.goalId);
    const events: GoalEvent[] = [];
    const snapshot = this.snapshot();
    if (booking.cycleNo !== goal.cycleNo) {
      const last = goal.cycles.at(-1);
      const empty = ![...this.bookings.values()].some(
        (b) => !b.deleted && b.goalId === goal.id && b.cycleNo === goal.cycleNo,
      );
      if (last === undefined || last.payoutId !== id || !empty) return { status: 409, events };
      goal.cycles.pop();
      if (goal.dueChosenCycleNo !== goal.cycleNo) goal.dueDate = last.dueDate;
      goal.cycleNo = last.cycleNo;
      goal.dueChosenCycleNo = Math.min(goal.dueChosenCycleNo, last.cycleNo);
      events.push({ type: 'cycleReopened', goalId: goal.id, cycleNo: last.cycleNo });
    }
    const outcome = this.attempt(
      () => this.bookings.set(id, { ...booking, deleted: true }),
      [goal],
      409,
      events,
      null,
      false,
    );
    if (outcome.status !== 200) this.restoreSnapshot(snapshot);
    return outcome;
  }

  restore(id: string): Outcome {
    const booking = this.bookings.get(id)!;
    const goal = this.goal(booking.goalId);
    if (booking.cycleNo !== goal.cycleNo) return { status: 409, events: [] };
    const restored = { ...booking, deleted: false };
    return this.attempt(() => this.bookings.set(id, restored), [goal], 409, [], restored, false);
  }

  reschedule(goalId: string, dueDate: string): void {
    const goal = this.goal(goalId);
    if (goal.dueDate === dueDate) return;
    goal.dueDate = dueDate;
    goal.dueAnchor = dueDate;
    goal.dueChosenCycleNo = goal.cycleNo;
  }

  private snapshot(): string {
    return JSON.stringify({ bookings: [...this.bookings], goals: [...this.goals] });
  }

  private restoreSnapshot(snapshot: string): void {
    const { bookings, goals } = JSON.parse(snapshot) as {
      bookings: [string, ModelBooking][];
      goals: [string, ModelGoal][];
    };
    this.bookings.clear();
    for (const [id, booking] of bookings) this.bookings.set(id, booking);
    for (const [id, goal] of goals) Object.assign(this.goal(id), goal);
  }
}

describe('bookings against a model', () => {
  const t = new BookingsTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.stop());

  it(`keeps saved amounts, cycles and due dates as the model does (seed ${SEED})`, async () => {
    const next = random(SEED);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
    const hid = await t.household();
    const account = await seedAccount(t.app, hid);
    const goals = new Map<string, ModelGoal>();
    for (const [repeatRule, dueDate, targetCents] of [
      [{ type: 'monthly' }, '2026-01-31', 600],
      [{ type: 'custom', every: 10, unit: 'day' }, null, 400],
      [{ type: 'none' }, '2026-06-30', 900],
    ] as [RepeatRule, string | null, number][]) {
      const id = await seedGoal(t.app, hid, account, { repeatRule, dueDate, targetCents });
      goals.set(id, {
        id,
        targetCents,
        repeatRule,
        dueDate,
        dueAnchor: dueDate,
        cycleNo: 1,
        dueChosenCycleNo: 1,
        cycles: [],
      });
    }
    const model = new Model(goals);
    // Many requests from one address would meet the global limit of 300 a minute (ADR 0020): every
    // hundred come from another one, as the one trusted proxy reports it.
    let requests = 0;
    const send = (person: Person, method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
      t
        .send(person, method, path)
        .set('X-Forwarded-For', `198.51.100.${Math.floor(requests++ / 100)}`);
    const goalIds = [...goals.keys()];
    const date = () => {
      const day = new Date(Date.UTC(2026, 0, 1) + Math.floor(next() * 348) * 86_400_000);
      return day.toISOString().slice(0, 10);
    };
    const amount = () => pick([100, 100, 200, 300, 500]);
    const type = (): BookingType => (next() < 0.55 ? 'in' : 'out');

    const seen = new Set<string>();
    for (let step = 0; step < STEPS; step++) {
      const live = [...model.bookings.values()].filter((b) => !b.deleted);
      const deleted = [...model.bookings.values()].filter((b) => b.deleted);
      const roll = next();
      let what: string;
      let response: Response;
      let expected: Outcome;
      if (roll < 0.45 || live.length === 0) {
        const values = {
          id: uuidv7(t.clock.now()),
          goalId: pick(goalIds),
          type: type(),
          amountCents: amount(),
          bookingDate: date(),
        };
        what = `create ${JSON.stringify(values)}`;
        expected = model.create(values);
        response = await send('editor', 'post', `/households/${hid}/bookings`).send(values);
      } else if (roll < 0.7) {
        const booking = pick(live);
        const values = {
          goalId: next() < 0.2 ? pick(goalIds) : booking.goalId,
          type: next() < 0.2 ? type() : booking.type,
          amountCents: next() < 0.6 ? amount() : booking.amountCents,
        };
        what = `update ${booking.id} ${JSON.stringify(values)}`;
        expected = model.update(booking.id, values);
        response = await send('editor', 'patch', `/bookings/${booking.id}`).send(values);
      } else if (roll < 0.85) {
        // Often the last payout of a goal, which may reopen its cycle.
        const payouts = [...goals.values()].flatMap(({ cycles }) =>
          cycles.slice(-1).map(({ payoutId }) => model.bookings.get(payoutId)!),
        );
        const booking = payouts.length > 0 && next() < 0.4 ? pick(payouts) : pick(live);
        what = `delete ${booking.id}`;
        expected = model.delete(booking.id);
        response = await send('editor', 'delete', `/bookings/${booking.id}`);
      } else if (roll < 0.93 && deleted.length > 0) {
        const booking = pick(deleted);
        what = `restore ${booking.id}`;
        expected = model.restore(booking.id);
        response = await send('admin', 'post', `/bookings/${booking.id}/restore`);
      } else {
        const goalId = pick(goalIds);
        const dueDate = `2027-0${1 + Math.floor(next() * 9)}-15`;
        what = `reschedule ${goalId} ${dueDate}`;
        model.reschedule(goalId, dueDate);
        expected = { status: 200, events: [] };
        response = await send('editor', 'patch', `/goals/${goalId}`).send({ dueDate });
      }

      const context = `seed ${SEED}, step ${step}: ${what}`;
      for (const { type: event } of expected.events) seen.add(event);
      seen.add(`${what.split(' ')[0]} ${expected.status}`);
      expect(response.status, context).toBe(expected.status);
      if (response.status < 300 && !what.startsWith('reschedule')) {
        expect((response.body as { events: GoalEvent[] }).events, context).toEqual(expected.events);
      }
      const listing = await send('viewer', 'get', `/households/${hid}/goals`);
      if (!Array.isArray(listing.body))
        throw new Error(`${context}: ${JSON.stringify(listing.body)}`);
      const listed = listing.body as GoalInfo[];
      const actual = listed.map(({ id, cycleNo, savedCents, dueDate }) => ({
        id,
        cycleNo,
        savedCents,
        dueDate,
      }));
      const wanted = [...goals.values()].map((goal) => ({
        id: goal.id,
        cycleNo: goal.cycleNo,
        savedCents: model.saved(goal),
        dueDate: goal.dueDate,
      }));
      expect(actual, context).toEqual(expect.arrayContaining(wanted));
    }

    const cycles = await t.storedCycles(hid);
    for (const goal of goals.values()) {
      expect(
        cycles
          .filter(({ goalId }) => goalId === goal.id)
          .map(({ cycleNo, dueDate, paidOutCents, endedOn, payoutBookingId }) => ({
            cycleNo,
            dueDate,
            paidOutCents,
            endedOn,
            payoutId: payoutBookingId,
          })),
        `seed ${SEED}: cycles of ${goal.id}`,
      ).toEqual(goal.cycles);
    }
    // The run did reach the interesting places.
    const all = [...goals.values()];
    expect(
      all.some((goal) => goal.cycles.length > 1),
      `seed ${SEED}`,
    ).toBe(true);
  });
});
