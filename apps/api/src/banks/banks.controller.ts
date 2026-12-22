import type { BankKey } from '@fintrack/shared';
import { Controller, Get, Param, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { notFoundResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BankKeyPipe } from './bank-key.pipe.js';
import { BanksService } from './banks.service.js';
import { BANK_KEYS, BankDto } from './dto/bank.dto.js';

/** The logo is drawn as an image and never opened as a document (ADR 0013, ADR 0029). */
const LOGO_POLICY = "default-src 'none'; frame-ancestors 'none'; sandbox";

/** The banks of a household and their logos (S17, B27). */
@ApiTags('banks')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid')
export class BanksController {
  constructor(private readonly banks: BanksService) {}

  @Get('banks')
  @HouseholdAction('household.read')
  @ApiOperation({
    summary: 'The bank catalogue, with the version of each own logo of the household',
    description: 'For every member. A bank that is entered as a name has no logo and is not here.',
  })
  @ApiOkResponse({ type: [BankDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFoundResponse })
  listBanks(@CurrentHousehold() household: HouseholdContext): Promise<BankDto[]> {
    return this.banks.list(household);
  }

  @Get('bank-logos/:bankKey')
  @HouseholdAction('household.read')
  @ApiOperation({
    summary: 'The own logo of a bank, a PNG of 128 × 128 pixels',
    description:
      'For every member. `Cache-Control: private, no-cache` with an `ETag`: the browser asks before every use and gets `304` while the logo is the same.',
  })
  @ApiParam({ name: 'bankKey', enum: BANK_KEYS })
  @ApiProduces('image/png')
  @ApiOkResponse({ content: { 'image/png': { schema: { type: 'string', format: 'binary' } } } })
  @ApiResponse({ status: 304, description: 'The logo has not changed (`If-None-Match`).' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such household, the user is not a member, no bank has this key, or the household has no logo for it.',
    ),
  })
  async getBankLogo(
    @CurrentHousehold() household: HouseholdContext,
    @Param('bankKey', BankKeyPipe) bankKey: BankKey,
    @Res() response: Response,
  ): Promise<void> {
    const { image, version } = await this.banks.logo(household, bankKey);
    response.setHeader('Content-Type', 'image/png');
    response.setHeader('Content-Security-Policy', LOGO_POLICY);
    response.setHeader('ETag', `"${version}"`);
    // Express answers 304 without the image when the browser has this version.
    response.send(image);
  }
}
