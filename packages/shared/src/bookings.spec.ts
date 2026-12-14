import { describe, expect, it } from 'vitest';
import {
  BOOKING_FILTER_MAX_VALUES,
  BOOKING_NOTE_MAX_LENGTH,
  BOOKING_RESTORE_MINUTES,
  BOOKING_TYPES,
  MAX_BOOKING_CENTS,
  MAX_SAVED_CENTS,
  MIN_BOOKING_CENTS,
} from './index.js';

describe('bookings', () => {
  it('have the limits of the data model', () => {
    expect({
      BOOKING_FILTER_MAX_VALUES,
      BOOKING_NOTE_MAX_LENGTH,
      BOOKING_RESTORE_MINUTES,
      MAX_BOOKING_CENTS,
      MAX_SAVED_CENTS,
      MIN_BOOKING_CENTS,
    }).toEqual({
      BOOKING_FILTER_MAX_VALUES: 100,
      BOOKING_NOTE_MAX_LENGTH: 140,
      BOOKING_RESTORE_MINUTES: 10,
      MAX_BOOKING_CENTS: 99_999_999_999,
      MAX_SAVED_CENTS: 99_999_999_999,
      MIN_BOOKING_CENTS: 1,
    });
  });

  it('have the types that are stored; none is renamed or removed', () => {
    expect(BOOKING_TYPES).toEqual(['in', 'out']);
  });
});
