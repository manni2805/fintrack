import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BookingsService } from './bookings.service.js';
import { BookingListQueryDto, BookingPageDto } from './dto/booking.dto.js';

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
}
