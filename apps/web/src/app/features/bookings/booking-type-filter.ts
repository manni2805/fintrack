import { BOOKING_TYPES, type BookingType } from '@fintrack/shared';

/** The segments “All”, “Paid in” and “Paid out” of S08 and S04. */
export function typeSegments(text: (key: string) => string): { value: string; label: string }[] {
  return ['all', ...BOOKING_TYPES].map((value) => ({
    value,
    label: text(`transaction.show.${value}`),
  }));
}

/** The type of a segment; `undefined` for all. */
export function typeOf(segment: string | undefined): BookingType | undefined {
  return BOOKING_TYPES.find((type) => type === segment);
}
