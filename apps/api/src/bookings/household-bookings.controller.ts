import { EXPORT_MAX_BOOKINGS } from '@fintrack/shared';
import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { RateLimiter, perAddress } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import { clientAddress } from '../http/client-address.js';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BookingsService } from './bookings.service.js';
import { BookingExportQueryDto } from './dto/booking-export.dto.js';
import { BookingListQueryDto, BookingPageDto } from './dto/booking.dto.js';
import { BookingCreateRequestDto, BookingWriteResponseDto } from './dto/booking-write.dto.js';
import { BookingsExportService, type ExportFile } from './export/bookings-export.service.js';

const notVisible = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or goals are not shared with them.',
);

/** The bookings of a household (S04, S08, B03, B04). */
@ApiTags('bookings')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/bookings')
export class HouseholdBookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly exports: BookingsExportService,
    private readonly limiter: RateLimiter,
  ) {}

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

  @Get('export')
  @HouseholdAction('goals.read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The bookings of the list as a CSV or PDF file (B11)',
    description: `The bookings that \`GET /api/households/{hid}/bookings\` lists with the same filters, all of them, newest booking date first, in the language of \`lang\` (ADR 0004, ADR 0016). The account column only for a member who may see the accounts. At most ${EXPORT_MAX_BOOKINGS} bookings. Per account 10 a minute and 60 an hour, per client address 30 in 15 minutes. One PDF at a time per API process; a PDF request waits up to 20 seconds for its turn. Every export is audited with its format and number of bookings.`,
  })
  @ApiProduces('text/csv', 'application/pdf')
  @ApiOkResponse({
    description:
      'The file, with `Content-Disposition: attachment` and the name `fintrack-transactions-<year|all>[-<MM>].csv|pdf`, and `Cache-Control: no-store`.',
    content: {
      'text/csv': { schema: { type: 'string' } },
      'application/pdf': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `cycleNo: CYCLE_NEEDS_GOAL`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: as for the household, and for a goal, account or savings rate in a filter that does not exist, is in another household or that the user cannot see.',
    ),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      `EXPORT_TOO_LARGE with \`limit\` (${EXPORT_MAX_BOOKINGS}) and \`count\`: the filter matches more bookings.`,
    ),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  @ApiResponse({
    status: 503,
    ...problemResponse(
      'EXPORT_BUSY with Retry-After (15 seconds): the API builds one PDF at a time, and the slot did not become free within 20 seconds. CSV is never refused this way.',
    ),
  })
  async exportBookings(
    @CurrentHousehold() household: HouseholdContext,
    @Query() query: BookingExportQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    const ip = clientAddress(request);
    await this.limiter.consume(
      [
        ...RATE_LIMITS.bookingExportAccount.map((limit) => ({ limit, subject: household.userId })),
        perAddress(RATE_LIMITS.bookingExportIp, ip),
      ],
      ip,
    );
    // A client that goes away stops the wait for the PDF slot and the PDF itself.
    const client = new AbortController();
    response.on('close', () => {
      if (!response.writableFinished) client.abort(new Error('The client closed the connection'));
    });
    let file: ExportFile;
    try {
      file = await this.exports.export(
        household,
        query,
        request.headers['accept-language'],
        client.signal,
      );
    } catch (error) {
      // Nobody is left to answer; the error is no fault of the API.
      if (client.signal.aborted) return undefined;
      throw error;
    }
    // Sent as a stream: Express adds no ETag, and the file is never stored anyway.
    response.setHeader('Content-Type', file.contentType);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    );
    return new StreamableFile(file.body);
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
