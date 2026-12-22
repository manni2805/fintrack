import { ErrorCode } from '@fintrack/shared';
import { describe, expect, it } from 'vitest';
import { ExclusiveSlot } from '../common/exclusive-slot.js';
import { inLogoSlot } from './logo-slot.js';

describe('inLogoSlot', () => {
  it('answers 503 IMAGE_BUSY with Retry-After when the slot does not become free', async () => {
    const slot = new ExclusiveSlot(5);
    let release!: () => void;
    const busy = slot.run(() => new Promise<void>((resolve) => (release = resolve)));
    await expect(inLogoSlot(slot, () => Promise.resolve())).rejects.toMatchObject({
      status: 503,
      code: ErrorCode.IMAGE_BUSY,
      headers: { 'Retry-After': '5' },
    });
    release();
    await busy;
    await expect(inLogoSlot(slot, () => Promise.resolve('done'))).resolves.toBe('done');
  });

  it('passes on what the conversion throws', async () => {
    const failure = new Error('damaged');
    await expect(inLogoSlot(new ExclusiveSlot(5), () => Promise.reject(failure))).rejects.toBe(
      failure,
    );
  });
});
