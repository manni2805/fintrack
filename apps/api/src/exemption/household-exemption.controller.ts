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
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import {
  ExemptionBanksResponseDto,
  ExemptionHolderDto,
  ExemptionYearCreateRequestDto,
  ExemptionYearDetailDto,
  ExemptionYearDto,
  ExemptionYearListQueryDto,
} from './dto/exemption.dto.js';
import { ExemptionYearsService } from './exemption-years.service.js';
import { notOwning } from './household-persons.controller.js';

const notVisible = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or it is a shared household whose `shareExemption` is off (also for its admins).',
);

/**
 * The holders and exemption years (S09, B15): all of them in the managing user's private household,
 * in a shared household those shared into it, read-only (ADR 0011, exception).
 */
@ApiTags('exemption')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid')
export class HouseholdExemptionController {
  constructor(private readonly years: ExemptionYearsService) {}

  @Get('exemption-holders')
  @HouseholdAction('exemption.read')
  @ApiOperation({
    summary: 'The holders visible in the household: one person or a couple, oldest first',
    description:
      'In the own private household all of them, in a shared household those shared into it. Holders are created with the years. Persons without a holder are in `GET …/persons`.',
  })
  @ApiOkResponse({ type: [ExemptionHolderDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notVisible })
  listHolders(@CurrentHousehold() household: HouseholdContext): Promise<ExemptionHolderDto[]> {
    return this.years.holders(household);
  }

  @Get('exemption-banks')
  @HouseholdAction('exemption.read')
  @ApiOperation({
    summary: 'The banks B12 offers first',
    description:
      'The bank keys of every account the user may see in any of their households (as in the accounts list), each once, by key. Only the keys.',
  })
  @ApiOkResponse({ type: ExemptionBanksResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notOwning })
  listBanks(@CurrentHousehold() household: HouseholdContext): Promise<ExemptionBanksResponseDto> {
    return this.years.banks(household);
  }

  @Get('exemption-years')
  @HouseholdAction('exemption.read')
  @ApiOperation({
    summary: 'The exemption years with holder, allowance, the sum of the orders and the used sum',
    description:
      'By tax year, then age. Not paged. In a shared household the years of the holders shared into it.',
  })
  @ApiOkResponse({ type: [ExemptionYearDto] })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: taxYear.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notVisible })
  listYears(
    @CurrentHousehold() household: HouseholdContext,
    @Query() query: ExemptionYearListQueryDto,
  ): Promise<ExemptionYearDto[]> {
    return this.years.list(household, query.taxYear);
  }

  @Post('exemption-years')
  @HouseholdAction('exemption.write')
  @ApiOperation({
    summary: 'Start an exemption year for one person (single) or two (joint)',
    description:
      'The holder of the persons is found or created. The device creates the id, so the same request can be sent again: it answers 200 with the stored year.',
  })
  @ApiCreatedResponse({ type: ExemptionYearDetailDto })
  @ApiOkResponse({
    type: ExemptionYearDetailDto,
    description: 'The same request was received before.',
  })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `personIds: PERSON_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...notOwning })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'ID_CONFLICT: the id is taken; EXEMPTION_YEAR_EXISTS: a person has a year of this tax year.',
    ),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse('EXEMPTION_TAX_YEAR_OUT_OF_RANGE with `minTaxYear` and `maxTaxYear`.'),
  })
  async createYear(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: ExemptionYearCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ExemptionYearDetailDto> {
    const { year, created } = await this.years.create(household, dto);
    response.status(created ? 201 : 200);
    return year;
  }
}
