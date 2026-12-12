import { describe, expect, it, vi } from 'vitest';
import { BackgroundTasks } from './background-tasks.js';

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
});
