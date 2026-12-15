import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BookingsService } from './bookings.service.js';
import { BookingDto } from './dto/booking.dto.js';

const notFound = problemResponse(
  'NOT_FOUND: no such booking, it was deleted, or it is in a household whose goals the user cannot see (never 403).',
);

/** One booking (S05, B05). The short path finds the household from the booking (ADR 0011). */
@ApiTags('bookings')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('bookings/:id')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @RecordAction('booking', 'goals.read')
  @ApiOperation({ summary: 'One booking' })
  @ApiOkResponse({ type: BookingDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFound })
  readBooking(@CurrentRecord() booking: RecordContext): Promise<BookingDto> {
    return this.bookings.read(booking);
  }
}
