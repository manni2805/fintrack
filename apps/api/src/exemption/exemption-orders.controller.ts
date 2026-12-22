import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { ExemptionOrderDto, ExemptionOrderUpdateRequestDto } from './dto/exemption.dto.js';
import { ExemptionUsageCreateRequestDto, ExemptionUsageDto } from './dto/usage.dto.js';
import { ExemptionOrdersService } from './exemption-orders.service.js';
import { ExemptionUsagesService } from './exemption-usages.service.js';

const orderNotFound = problemResponse(
  'NOT_FOUND: no such exemption order, or one the user cannot read (never 403); a change by anyone but the managing user.',
);

/** One exemption order (S09, B12). The short path finds the household from the order (ADR 0011). */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('exemption-orders/:id')
export class ExemptionOrdersController {
  constructor(
    private readonly orders: ExemptionOrdersService,
    private readonly usages: ExemptionUsagesService,
  ) {}

  @Get()
  @RecordAction('exemptionOrder', 'exemption.read')
  @ApiOperation({
    summary: 'One exemption order with its used sum',
    description: 'Its usages are in `GET /api/exemption-years/:id/usages?orderId=`.',
  })
  @ApiOkResponse({ type: ExemptionOrderDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...orderNotFound })
  readOrder(@CurrentRecord() order: RecordContext): Promise<ExemptionOrderDto> {
    return this.orders.read(order);
  }

  @Patch()
  @RecordAction('exemptionOrder', 'exemption.write')
  @ApiOperation({
    summary: 'Change the bank or the amount of an exemption order',
    description: 'Only the fields sent change.',
  })
  @ApiOkResponse({ type: ExemptionOrderDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `bankKey: IS_NOT_EMPTY`, `bankName: BANK_KEY_AND_NAME`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...orderNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('EXEMPTION_BANK_TAKEN: the year has an order at this bank.'),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_ALLOWANCE_EXCEEDED with `allowanceCents` and `distributedCents` (the sum with the change); EXEMPTION_ORDER_BELOW_USAGE with `usedCents`: the amount is below the active usages.',
    ),
  })
  updateOrder(
    @CurrentRecord() order: RecordContext,
    @Body() dto: ExemptionOrderUpdateRequestDto,
  ): Promise<ExemptionOrderDto> {
    return this.orders.update(order, dto);
  }

  @Delete()
  @HttpCode(204)
  @RecordAction('exemptionOrder', 'exemption.write')
  @ApiOperation({
    summary: 'Delete an exemption order without usages',
    description: 'For good, without undo, with its deleted usages.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...orderNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('EXEMPTION_ORDER_HAS_USAGES: delete the usages first.'),
  })
  deleteOrder(@CurrentRecord() order: RecordContext): Promise<void> {
    return this.orders.delete(order);
  }

  @Post('usages')
  @RecordAction('exemptionOrder', 'exemption.write')
  @ApiOperation({
    summary: 'Record a usage of the order: interest or dividends the bank offset against it',
    description:
      'The device creates the id, so the same request can be sent again: it answers 200 with the stored usage. The usages of an order together at most its amount.',
  })
  @ApiCreatedResponse({ type: ExemptionUsageDto })
  @ApiOkResponse({ type: ExemptionUsageDto, description: 'The same request was received before.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `usageDate: USAGE_DATE_OUTSIDE_TAX_YEAR` (with `taxYear`), `usageDate: DATE_IN_FUTURE`, `accountId: ACCOUNT_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...orderNotFound })
  @ApiResponse({ status: 409, ...problemResponse('ID_CONFLICT: the id is taken.') })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_ORDER_EXCEEDED with `orderCents` and `usedCents` (the other active usages of the order).',
    ),
  })
  async createUsage(
    @CurrentRecord() order: RecordContext,
    @Body() dto: ExemptionUsageCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ExemptionUsageDto> {
    const { usage, created } = await this.usages.create(order, dto);
    response.status(created ? 201 : 200);
    return usage;
  }
}
