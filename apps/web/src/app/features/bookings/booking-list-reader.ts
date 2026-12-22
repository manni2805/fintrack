import { inject } from '@angular/core';
import type { BookingInfo } from '@fintrack/shared';
import {
  PagedListReader,
  type PagedRequest,
} from '../../building-blocks/paged-list/paged-list-reader';
import type { ListPart } from '../../core/api/first-entries';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';

export type ListRequest = PagedRequest<BookingFilter>;

/** Reads the bookings of S08 and S04 for a filter. */
export class BookingListReader extends PagedListReader<BookingFilter, ListPart<BookingInfo>> {
  constructor() {
    const bookings = inject(BookingsService);
    super({
      page: ({ householdId, filter }, paging) => bookings.list(householdId, filter, paging),
      first: ({ householdId, filter }, count) => bookings.first(householdId, filter, count),
    });
  }
}
