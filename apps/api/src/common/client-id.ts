import { CLIENT_ID_OUT_OF_WINDOW, ErrorCode } from '@fintrack/shared';
import { isUUID } from 'class-validator';
import { ApiException } from '../http/api-exception.js';

/** How far the time of an id from a device may be from the time of the server (ADR 0017). */
const WINDOW_MS = 24 * 60 * 60 * 1000;

/** The time in a UUID v7: its first 48 bits are Unix milliseconds (RFC 9562). */
const timeOf = (id: string) => Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);

/**
 * Checks the `id` of a record that the device created (ADR 0017): a UUID v7 whose time is at most
 * 24 hours away from the time of the server. Throws `400 VALIDATION_FAILED` with the field error
 * `id` otherwise. Services call it before they write; whether the id is new is their question.
 */
export function assertClientId(id: string, now: Date): void {
  if (!isUUID(id, '7')) throw invalidId('IS_UUID');
  if (Math.abs(timeOf(id) - now.getTime()) > WINDOW_MS) throw invalidId(CLIENT_ID_OUT_OF_WINDOW);
}

const invalidId = (code: string) =>
  new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, { id: { code, params: {} } });
