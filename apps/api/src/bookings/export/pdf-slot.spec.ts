import { ErrorCode } from '@fintrack/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../http/api-exception.js';
import { ExclusiveSlot } from '../../common/exclusive-slot.js';
import { PDF_WAIT_MS, inPdfSlot } from './pdf-slot.js';

describe('inPdfSlot', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits 20 seconds for the slot', () => {
    expect(PDF_WAIT_MS).toBe(20_000);
  });

  it('answers 503 EXPORT_BUSY with Retry-After 15 when the slot stays busy', async () => {
    const slot = new ExclusiveSlot(PDF_WAIT_MS);
    let finish!: () => void;
    const running = inPdfSlot(slot, () => new Promise<void>((resolve) => (finish = resolve)));
    const refused = inPdfSlot(slot, () => Promise.resolve());
    const result = refused.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(PDF_WAIT_MS);
    const error = await result;
    expect(error).toBeInstanceOf(ApiException);
    expect(error).toMatchObject({
      code: ErrorCode.EXPORT_BUSY,
      headers: { 'Retry-After': '15' },
    });
    expect((error as ApiException).getStatus()).toBe(503);
    finish();
    await running;
  });

  it('passes other errors on and frees the slot', async () => {
    const slot = new ExclusiveSlot(PDF_WAIT_MS);
    await expect(inPdfSlot(slot, () => Promise.reject(new Error('broken')))).rejects.toThrow(
      'broken',
    );
    await expect(inPdfSlot(slot, () => Promise.resolve('pdf'))).resolves.toBe('pdf');
  });
});
