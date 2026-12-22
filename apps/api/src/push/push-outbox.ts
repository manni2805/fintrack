import { AsyncLocalStorage } from 'node:async_hooks';
import type { EntityManager, QueryRunner } from 'typeorm';

/** Where a transaction keeps the notifications it made, on its query runner. */
const MADE = 'fintrack.madeNotifications';

type Deliver = (notificationIds: readonly string[]) => void;

interface Batch {
  ids: string[];
  deliver: Deliver | null;
}

const batches = new AsyncLocalStorage<Batch>();

const madeIn = (runner: QueryRunner): string[] => (runner.data[MADE] ?? []) as string[];

/**
 * Remembers notifications for Web Push until the transaction of `manager` is committed. A
 * transaction that is rolled back takes them with it.
 */
export function announceNotifications(manager: EntityManager, ids: readonly string[]): void {
  if (manager.queryRunner === undefined) return;
  manager.queryRunner.data[MADE] = [...madeIn(manager.queryRunner), ...ids];
}

/** Hands over what a transaction made, once it is committed, or leaves it to the running batch. */
export function releaseNotifications(runner: QueryRunner, deliver: Deliver): void {
  const ids = madeIn(runner);
  if (ids.length === 0) return;
  runner.data[MADE] = [];
  const batch = batches.getStore();
  if (batch === undefined) return deliver(ids);
  batch.ids.push(...ids);
  batch.deliver = deliver;
}

/**
 * Everything that `work` tells the users counts as one batch for Web Push: a run with a transaction
 * per savings rate and household does not become a message for each of them (ADR 0031).
 */
export async function asOnePushBatch<T>(work: () => Promise<T>): Promise<T> {
  const batch: Batch = { ids: [], deliver: null };
  try {
    return await batches.run(batch, work);
  } finally {
    batch.deliver?.(batch.ids);
  }
}
