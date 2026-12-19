import { Body, Controller, Delete, Get, HttpCode, Patch } from '@nestjs/common';
import {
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
import { ExemptionOrdersService } from './exemption-orders.service.js';

const orderNotFound = problemResponse(
  'NOT_FOUND: no such exemption order, or one of another household (never 403).',
);

/** One exemption order (S09, B12). The short path finds the household from the order (ADR 0011). */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('exemption-orders/:id')
export class ExemptionOrdersController {
  constructor(private readonly orders: ExemptionOrdersService) {}

  @Get()
  @RecordAction('exemptionOrder', 'exemption.read')
  @ApiOperation({ summary: 'One exemption order' })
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
      'EXEMPTION_ALLOWANCE_EXCEEDED with `allowanceCents` and `distributedCents` (the sum with the change).',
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
  @ApiOperation({ summary: 'Delete an exemption order', description: 'For good, without undo.' })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...orderNotFound })
  deleteOrder(@CurrentRecord() order: RecordContext): Promise<void> {
    return this.orders.delete(order);
  }
}
