import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExclusiveSlot, SlotTimeout } from './exclusive-slot.js';

/** A task that runs until `finish` is called. */
function pending() {
  let finish!: (value: string) => void;
  let fail!: (error: Error) => void;
  const done = new Promise<string>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { task: () => done, finish, fail };
}

describe('ExclusiveSlot', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs a task at once when the slot is free', async () => {
    const slot = new ExclusiveSlot(20_000);
    await expect(slot.run(() => Promise.resolve('pdf'))).resolves.toBe('pdf');
    expect(slot.waiting).toBe(0);
  });

  it('lets a second task wait until the first one is done', async () => {
    const slot = new ExclusiveSlot(20_000);
    const first = pending();
    const running = slot.run(first.task);
    let secondStarted = false;
    const second = slot.run(() => {
      secondStarted = true;
      return Promise.resolve('second');
    });
    await vi.advanceTimersByTimeAsync(19_000);
    expect(secondStarted).toBe(false);
    expect(slot.waiting).toBe(1);
    first.finish('first');
    await expect(running).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    expect(slot.waiting).toBe(0);
  });

  it('gives up after the wait with SlotTimeout and never runs the task', async () => {
    const slot = new ExclusiveSlot(20_000);
    const first = pending();
    const running = slot.run(first.task);
    const task = vi.fn(() => Promise.resolve('late'));
    const second = slot.run(task);
    const refused = expect(second).rejects.toBeInstanceOf(SlotTimeout);
    await vi.advanceTimersByTimeAsync(20_000);
    await refused;
    expect(slot.waiting).toBe(0);
    first.finish('first');
    await running;
    expect(task).not.toHaveBeenCalled();
    // The slot is free again.
    await expect(slot.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });

  it('frees the slot when a task throws', async () => {
    const slot = new ExclusiveSlot(20_000);
    await expect(slot.run(() => Promise.reject(new Error('broken')))).rejects.toThrow('broken');
    await expect(slot.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });

  it('hands the slot to the next waiting task when a task throws', async () => {
    const slot = new ExclusiveSlot(20_000);
    const first = pending();
    const running = slot.run(first.task);
    const second = slot.run(() => Promise.resolve('second'));
    first.fail(new Error('broken'));
    await expect(running).rejects.toThrow('broken');
    await expect(second).resolves.toBe('second');
  });

  it('takes waiting tasks in order', async () => {
    const slot = new ExclusiveSlot(20_000);
    const first = pending();
    const order: string[] = [];
    const all = [
      slot.run(first.task),
      slot.run(() => Promise.resolve(order.push('second'))),
      slot.run(() => Promise.resolve(order.push('third'))),
    ];
    first.finish('first');
    await Promise.all(all);
    expect(order).toEqual(['second', 'third']);
  });

  it('stops waiting when the request is aborted, and gives up the slot of an aborted task', async () => {
    const slot = new ExclusiveSlot(20_000);
    const first = pending();
    const running = slot.run(first.task);
    const client = new AbortController();
    const task = vi.fn(() => Promise.resolve('gone'));
    const second = slot.run(task, client.signal);
    const gone = new Error('client gone');
    client.abort(gone);
    await expect(second).rejects.toBe(gone);
    expect(slot.waiting).toBe(0);
    first.finish('first');
    await running;
    expect(task).not.toHaveBeenCalled();
    await expect(slot.run(() => Promise.resolve('x'), client.signal)).rejects.toBe(gone);
    await expect(slot.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });
});
