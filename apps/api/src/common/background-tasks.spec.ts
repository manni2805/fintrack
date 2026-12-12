import { describe, expect, it, vi } from 'vitest';
import { BACKGROUND_TASK_LIMITS, BackgroundTasks } from './background-tasks.js';

describe('BackgroundTasks', () => {
  it('starts a task only after the caller has returned', async () => {
    const tasks = new BackgroundTasks();
    const order: string[] = [];
    tasks.run('test', () => {
      order.push('task');
      return Promise.resolve();
    });
    order.push('caller');
    await tasks.drain();
    expect(order).toEqual(['caller', 'task']);
  });

  it('waits for tasks started by running tasks', async () => {
    const tasks = new BackgroundTasks();
    let done = false;
    tasks.run('outer', () => {
      tasks.run('inner', async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        done = true;
      });
      return Promise.resolve();
    });
    await tasks.drain();
    expect(done).toBe(true);
  });

  it('logs a failure by task name and error class, never its message', async () => {
    const tasks = new BackgroundTasks();
    const written: string[] = [];
    const capture = (chunk: unknown) => {
      written.push(String(chunk));
      return true;
    };
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
    try {
      tasks.run('passwordForgot', () =>
        Promise.reject(new TypeError('nothing for erika@example.test')),
      );
      await tasks.drain();
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
    const logs = written.join('');
    expect(logs).toContain('passwordForgot');
    expect(logs).toContain('TypeError');
    expect(logs).not.toContain('erika');
  });

  it('runs at most 4 tasks at once by default and queues up to 100 more', () => {
    expect(BACKGROUND_TASK_LIMITS).toEqual({ running: 4, queued: 100 });
  });

  it('runs at most the limit at once, queues the next ones and drops beyond the queue', async () => {
    const tasks = new BackgroundTasks({ running: 2, queued: 1 });
    let running = 0;
    let peak = 0;
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const task = (name: string) => async () => {
      started.push(name);
      running += 1;
      peak = Math.max(peak, running);
      await gate;
      running -= 1;
    };
    const written: string[] = [];
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      written.push(String(chunk));
      return true;
    });
    let accepted: boolean[];
    try {
      accepted = ['a', 'b', 'c', 'd'].map((name) => tasks.run(name, task(name)));
      await new Promise((resolve) => setImmediate(resolve));
      expect(started).toEqual(['a', 'b']);
      release();
      await tasks.drain();
    } finally {
      stdout.mockRestore();
    }
    expect(accepted).toEqual([true, true, true, false]);
    expect(started).toEqual(['a', 'b', 'c']);
    expect(peak).toBe(2);
    const logs = written.join('');
    expect(logs).toContain('Background task dropped');
    expect(logs).toMatch(/['"]d['"]/);
  });

  it('never starts a queued task before the caller has returned, even when a slot frees', async () => {
    const tasks = new BackgroundTasks({ running: 1, queued: 1 });
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    tasks.run('a', async () => {
      started.push('a');
      await gate;
    });
    await new Promise((resolve) => setImmediate(resolve));
    // A request handler: queues a task while 'a' runs, and 'a' finishes meanwhile.
    tasks.run('b', () => {
      started.push('b');
      return Promise.resolve();
    });
    release();
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    expect(started).toEqual(['a']);
    await tasks.drain();
    expect(started).toEqual(['a', 'b']);
  });

  it('on shutdown waits for running tasks only and drops the queued ones', async () => {
    const tasks = new BackgroundTasks({ running: 1, queued: 5 });
    const started: string[] = [];
    for (const name of ['a', 'b', 'c']) {
      tasks.run(name, async () => {
        started.push(name);
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
    }
    await new Promise((resolve) => setImmediate(resolve));
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await tasks.onApplicationShutdown();
    } finally {
      stdout.mockRestore();
    }
    expect(started).toEqual(['a']);
  });
});
