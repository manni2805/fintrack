import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Query, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { fieldError } from '../http/api-exception.js';
import { problemResponse } from '../openapi/problem-response.js';
import {
  ExemptionOrderCreateRequestDto,
  ExemptionOrderDto,
  ExemptionYearDetailDto,
  ExemptionYearUpdateRequestDto,
} from './dto/exemption.dto.js';
import { ExemptionUsageListQueryDto, ExemptionUsagePageDto } from './dto/usage.dto.js';
import { ExemptionOrdersService } from './exemption-orders.service.js';
import { ExemptionUsagesService } from './exemption-usages.service.js';
import { ExemptionYearsService } from './exemption-years.service.js';

export const yearNotFound = problemResponse(
  'NOT_FOUND: no such exemption year, or one of another household (never 403).',
);

/** One exemption year (S09, B15). The short path finds the household from the year (ADR 0011). */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('exemption-years/:id')
export class ExemptionYearsController {
  constructor(
    private readonly years: ExemptionYearsService,
    private readonly orders: ExemptionOrdersService,
    private readonly usages: ExemptionUsagesService,
  ) {}

  @Get()
  @RecordAction('exemptionYear', 'exemption.read')
  @ApiOperation({
    summary: 'One exemption year with its orders and allowance',
    description: 'Without usage sums for now; they come with the usages.',
  })
  @ApiOkResponse({ type: ExemptionYearDetailDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...yearNotFound })
  readYear(@CurrentRecord() year: RecordContext): Promise<ExemptionYearDetailDto> {
    return this.years.read(year);
  }

  @Patch()
  @RecordAction('exemptionYear', 'exemption.write')
  @ApiOperation({
    summary: 'Change the assessment: one person (single) or two (joint)',
    description:
      'The year moves with its orders to the holder of the persons, found or created. Joint assessment is refused while the partner has an own year of the tax year (no merge, ADR 0027); single assessment only while the orders fit its allowance. The same persons change nothing.',
  })
  @ApiOkResponse({ type: ExemptionYearDetailDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `personIds: PERSON_UNKNOWN`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...yearNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('EXEMPTION_PARTNER_HAS_YEAR: delete the partner’s year first.'),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_ALLOWANCE_EXCEEDED with `allowanceCents` (the new allowance) and `distributedCents` (the sum of the orders).',
    ),
  })
  assessYear(
    @CurrentRecord() year: RecordContext,
    @Body() dto: ExemptionYearUpdateRequestDto,
  ): Promise<ExemptionYearDetailDto> {
    return this.years.assess(year, dto.personIds);
  }

  @Delete()
  @HttpCode(204)
  @RecordAction('exemptionYear', 'exemption.write')
  @ApiOperation({
    summary: 'Delete an exemption year without orders',
    description: 'For good, without undo. The holder stays.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...yearNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('EXEMPTION_YEAR_HAS_ORDERS: delete the orders first.'),
  })
  deleteYear(@CurrentRecord() year: RecordContext): Promise<void> {
    return this.years.delete(year);
  }

  @Post('orders')
  @RecordAction('exemptionYear', 'exemption.write')
  @ApiOperation({
    summary: 'Create an exemption order of the year at one bank',
    description:
      'The device creates the id, so the same request can be sent again: it answers 200 with the stored order. One order per bank and year; the orders together at most the allowance.',
  })
  @ApiCreatedResponse({ type: ExemptionOrderDto })
  @ApiOkResponse({ type: ExemptionOrderDto, description: 'The same request was received before.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `bankKey: IS_NOT_EMPTY`, `bankName: BANK_KEY_AND_NAME`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...yearNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'ID_CONFLICT: the id is taken; EXEMPTION_BANK_TAKEN: the year has an order at this bank.',
    ),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_ALLOWANCE_EXCEEDED with `allowanceCents` and `distributedCents` (the sum with the new order).',
    ),
  })
  async createOrder(
    @CurrentRecord() year: RecordContext,
    @Body() dto: ExemptionOrderCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ExemptionOrderDto> {
    const { order, created } = await this.orders.create(year, dto);
    response.status(created ? 201 : 200);
    return order;
  }

  @Post('rollover')
  @HttpCode(200)
  @RecordAction('exemptionYear', 'exemption.write')
  @ApiOperation({
    summary: 'Take the orders over into the next tax year of the same holder',
    description:
      'Copies bank and amount of every order into the year of the next tax year, which is created if it is missing and must have no orders. Marks this year as rolled over and answers the next year. No body.',
  })
  @ApiOkResponse({ type: ExemptionYearDetailDto, description: 'The next year.' })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: a body with fields.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...yearNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'EXEMPTION_YEAR_HAS_ORDERS: the next year has orders; EXEMPTION_YEAR_EXISTS: a person of the holder has a year of the next tax year with another holder.',
    ),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_TAX_YEAR_OUT_OF_RANGE: the next tax year cannot be chosen yet; EXEMPTION_ALLOWANCE_EXCEEDED: the orders exceed the allowance of the next year.',
    ),
  })
  rolloverYear(
    @CurrentRecord() year: RecordContext,
    @Body() body: unknown,
  ): Promise<ExemptionYearDetailDto> {
    // No fields: an old client must not believe that it chose the orders.
    const [field] = typeof body === 'object' && body !== null ? Object.keys(body) : [];
    if (field !== undefined) throw fieldError(field, 'UNKNOWN_FIELD');
    return this.years.rollover(year);
  }

  @Get('usages')
  @RecordAction('exemptionYear', 'exemption.read')
  @ApiOperation({
    summary: 'The usages of the year’s orders, paged, newest day first',
    description:
      'Then the newest record, then the id. Filters `orderId` and `month` (`YYYY-MM`) may be repeated; they combine with AND, their values with OR. `sumCents` is the sum of every usage the filter matches.',
  })
  @ApiOkResponse({ type: ExemptionUsagePageDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED: page, pageSize, orderId, month (`MATCHES`).'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such exemption year, one of another household, or an order in the filter that is not one of the year.',
    ),
  })
  listUsages(
    @CurrentRecord() year: RecordContext,
    @Query() query: ExemptionUsageListQueryDto,
  ): Promise<ExemptionUsagePageDto> {
    return this.usages.list(year, query);
  }
}
