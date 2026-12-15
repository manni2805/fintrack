import { Body, Controller, Get, Post, Query, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BookingsService } from './bookings.service.js';
import { BookingListQueryDto, BookingPageDto } from './dto/booking.dto.js';
import { BookingCreateRequestDto, BookingWriteResponseDto } from './dto/booking-write.dto.js';

const notVisible = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or goals are not shared with them.',
);

/** The bookings of a household (S04, S08, B03, B04). */
@ApiTags('bookings')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/bookings')
export class HouseholdBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @HouseholdAction('goals.read')
  @ApiOperation({
    summary: 'The bookings of the household, newest booking date first, one page',
    description:
      'Deleted bookings are not listed. Filters combine with AND; a filter that is repeated matches any of its values.',
  })
  @ApiOkResponse({ type: BookingPageDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `cycleNo: CYCLE_NEEDS_GOAL`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: as for the household, and for a goal or account in a filter that does not exist, is in another household or that the user cannot see.',
    ),
  })
  listBookings(
    @CurrentHousehold() household: HouseholdContext,
    @Query() query: BookingListQueryDto,
  ): Promise<BookingPageDto> {
    return this.bookings.list(household, query);
  }

  @Get('years')
  @HouseholdAction('goals.read')
  @ApiOperation({ summary: 'The years with bookings, newest first' })
  @ApiOkResponse({ schema: { type: 'array', items: { type: 'integer' } } })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notVisible })
  listBookingYears(@CurrentHousehold() household: HouseholdContext): Promise<number[]> {
    return this.bookings.years(household);
  }

  @Post()
  @HouseholdAction('goals.write')
  @ApiOperation({
    summary: 'Deposit into or withdraw from a savings goal',
    description:
      'The booking goes into the current cycle of the goal. The device creates the id, so the same request can be sent again: it answers 200 with the stored booking, the goal as it is now and no events, as long as no value has changed.',
  })
  @ApiCreatedResponse({ type: BookingWriteResponseDto })
  @ApiOkResponse({
    type: BookingWriteResponseDto,
    description: 'The same request was received before.',
  })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `goalId: GOAL_UNKNOWN`, `bookingDate: DATE_IN_FUTURE`, `amountCents: WITHDRAWAL_EXCEEDS_SAVED` with `maxCents`, `amountCents: SAVED_TOO_HIGH`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notVisible })
  @ApiResponse({
    status: 409,
    ...problemResponse('ID_CONFLICT: the id is taken by another booking, also a deleted one.'),
  })
  async createBooking(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: BookingCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BookingWriteResponseDto> {
    const { response: body, created } = await this.bookings.create(household, dto);
    response.status(created ? 201 : 200);
    return body;
  }
}
