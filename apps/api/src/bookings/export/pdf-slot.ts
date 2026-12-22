import { ErrorCode } from '@fintrack/shared';
import { ApiException } from '../../http/api-exception.js';
import { type ExclusiveSlot, SlotTimeout } from '../../common/exclusive-slot.js';

/**
 * The one slot for PDF exports of this API process (owner decision on PR 60): a PDF of 10,000
 * bookings takes about 270 MB for some seconds, and self-hosters may run on 1–2 GB hosts.
 */
export const PDF_RENDER_SLOT = Symbol('PDF_RENDER_SLOT');

/** How long a PDF request waits for the slot. */
export const PDF_WAIT_MS = 20_000;

/** The `Retry-After` of `503 EXPORT_BUSY`, in seconds. */
const RETRY_AFTER_SECONDS = 15;

/** Runs `task` in the PDF slot; a request that gets no turn in time answers `503 EXPORT_BUSY`. */
export async function inPdfSlot<T>(
  slot: ExclusiveSlot,
  task: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await slot.run(task, signal);
  } catch (error) {
    if (error instanceof SlotTimeout) {
      throw new ApiException(503, ErrorCode.EXPORT_BUSY, {}, undefined, {
        'Retry-After': String(RETRY_AFTER_SECONDS),
      });
    }
    throw error;
  }
}
