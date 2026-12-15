import { BOOKING_RESTORE_MINUTES } from '@fintrack/shared';
import { Body, Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BookingsService } from './bookings.service.js';
import { BookingDto } from './dto/booking.dto.js';
import {
  BookingDeleteResponseDto,
  BookingUpdateRequestDto,
  BookingWriteResponseDto,
} from './dto/booking-write.dto.js';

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

  @Patch()
  @RecordAction('booking', 'goals.write')
  @ApiOperation({
    summary: 'Edit a booking',
    description:
      'Only the fields sent change; `editedAt` only if a value changes. Another `goalId` moves the booking into the current cycle of that goal; the answer has both goals, the new one first. A booking of a completed cycle keeps its goal, amount and type: only the date and the note can change.',
  })
  @ApiOkResponse({ type: BookingWriteResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `goalId: GOAL_UNKNOWN`, `goalId: DEPOSIT_ALREADY_WITHDRAWN` with `minCents` and `goalId: SAVED_TOO_HIGH` for the goal a move leaves, `bookingDate: DATE_IN_FUTURE`, `bookingDate: RATE_DATE_TAKEN` for a booking of a rate moved onto another date of the rate that has one, `amountCents: WITHDRAWAL_EXCEEDS_SAVED` with `maxCents`, `amountCents: DEPOSIT_ALREADY_WITHDRAWN` with `minCents`, `amountCents: SAVED_TOO_HIGH`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('CYCLE_COMPLETED: the amount or type of a booking of a completed cycle.'),
  })
  updateBooking(
    @CurrentRecord() booking: RecordContext,
    @Body() dto: BookingUpdateRequestDto,
  ): Promise<BookingWriteResponseDto> {
    return this.bookings.update(booking, dto);
  }

  @Delete()
  @HttpCode(200)
  @RecordAction('booking', 'goals.write')
  @ApiOperation({
    summary: 'Delete a booking',
    description: `The booking is gone at once; \`POST /api/bookings/{id}/restore\` brings it back for ${BOOKING_RESTORE_MINUTES} minutes. A booking of a completed cycle stays, except the payout that completed the cycle just before the current one while the current one has no bookings: deleting it reopens that cycle (event \`cycleReopened\`).`,
  })
  @ApiOkResponse({ type: BookingDeleteResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'CYCLE_COMPLETED; DEPOSIT_ALREADY_WITHDRAWN: some of the deposit was withdrawn again; SAVED_TOO_HIGH: without the withdrawal more than the largest amount would be saved.',
    ),
  })
  deleteBooking(@CurrentRecord() booking: RecordContext): Promise<BookingDeleteResponseDto> {
    return this.bookings.delete(booking);
  }

  @Post('restore')
  @HttpCode(200)
  @RecordAction('restorableBooking', 'goals.write')
  @ApiOperation({
    summary: 'Undo the delete of a booking',
    description: `Within ${BOOKING_RESTORE_MINUTES} minutes of the delete, for everybody who may edit the goals; it puts the booking back into its cycle. A booking that is not deleted is answered as it is. Restoring the payout whose delete reopened a cycle completes the cycle again.`,
  })
  @ApiOkResponse({ type: BookingWriteResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such booking, it was purged a day after the delete, or it is in a household whose goals the user cannot see.',
    ),
  })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'RESTORE_WINDOW_ENDED with `minutes`; RESTORE_NOT_POSSIBLE: its cycle is completed, or the saved amount would leave its range.',
    ),
  })
  restoreBooking(@CurrentRecord() booking: RecordContext): Promise<BookingWriteResponseDto> {
    return this.bookings.restore(booking);
  }
}
