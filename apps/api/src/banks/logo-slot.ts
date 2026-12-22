import { ErrorCode } from '@fintrack/shared';
import { type ExclusiveSlot, SlotTimeout } from '../common/exclusive-slot.js';
import { ApiException } from '../http/api-exception.js';

/**
 * The one slot for converting logos in this API process (ADR 0029): an image of 4096 × 4096 pixels
 * can take more than 100 MB while it is decoded.
 */
export const LOGO_CONVERSION_SLOT = Symbol('LOGO_CONVERSION_SLOT');

/** How long an upload waits for the slot. */
export const LOGO_WAIT_MS = 10_000;

/** The `Retry-After` of `503 IMAGE_BUSY`, in seconds. */
const RETRY_AFTER_SECONDS = 5;

/** Runs `task` in the slot; an upload that gets no turn in time answers `503 IMAGE_BUSY`. */
export async function inLogoSlot<T>(slot: ExclusiveSlot, task: () => Promise<T>): Promise<T> {
  try {
    return await slot.run(task);
  } catch (error) {
    if (error instanceof SlotTimeout) {
      throw new ApiException(503, ErrorCode.IMAGE_BUSY, {}, undefined, {
        'Retry-After': String(RETRY_AFTER_SECONDS),
      });
    }
    throw error;
  }
}
