import {
  BANK_LOGO_MAX_MEGABYTES,
  BANK_LOGO_TYPES,
  type BankKey,
  ErrorCode,
} from '@fintrack/shared';
import { Controller, Delete, Get, HttpCode, Param, Put, Req, Res } from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { RateLimiter } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { forbiddenResponse, notFoundResponse, unauthenticated } from '../households/responses.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { BodyTooLarge, readBody } from '../http/read-body.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BankKeyPipe } from './bank-key.pipe.js';
import { BanksService } from './banks.service.js';
import { BANK_KEYS, BankDto } from './dto/bank.dto.js';

/** The logo is drawn as an image and never opened as a document (ADR 0013, ADR 0029). */
const LOGO_POLICY = "default-src 'none'; frame-ancestors 'none'; sandbox";

const noSuchBank = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or no bank of the catalogue has this key.',
);

/** The uploaded file: the raw body, at most 2 MB, whatever its `Content-Type` says. */
async function uploadedImage(request: Request): Promise<Buffer> {
  try {
    return await readBody(request, BANK_LOGO_MAX_MEGABYTES * 1024 * 1024);
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      throw new ApiException(413, ErrorCode.IMAGE_TOO_LARGE, {
        maxMegabytes: BANK_LOGO_MAX_MEGABYTES,
      });
    }
    // The client went away; nobody reads this answer.
    throw new ApiException(400, ErrorCode.BAD_REQUEST);
  }
}

/** The banks of a household and their logos (S17, B27). */
@ApiTags('banks')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid')
export class BanksController {
  constructor(
    private readonly banks: BanksService,
    private readonly limiter: RateLimiter,
  ) {}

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

  @Put('bank-logos/:bankKey')
  @HouseholdAction('bankLogos.manage')
  @ApiOperation({
    summary: 'Upload an own logo for a bank, in place of the one there is (B27)',
    description: `Admins only. The body is the file itself: a still PNG, JPEG or WebP, recognised by its content, at most ${BANK_LOGO_MAX_MEGABYTES} MB and 4096 × 4096 pixels. It is drawn anew as a PNG of 128 × 128 pixels in sRGB without metadata, whole and in the middle; the uploaded file is not kept. Per account 30 in 15 minutes.`,
  })
  @ApiParam({ name: 'bankKey', enum: BANK_KEYS })
  @ApiConsumes(...BANK_LOGO_TYPES)
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiOkResponse({ type: BankDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...noSuchBank })
  @ApiResponse({ status: 413, ...problemResponse('IMAGE_TOO_LARGE with `maxMegabytes`.') })
  @ApiResponse({
    status: 415,
    ...problemResponse('IMAGE_TYPE_UNSUPPORTED: no PNG, JPEG or WebP, or animated.'),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse('IMAGE_DIMENSIONS_TOO_LARGE with `maxSide`; IMAGE_UNREADABLE: damaged.'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  @ApiResponse({
    status: 503,
    ...problemResponse(
      'IMAGE_BUSY with Retry-After (5 seconds): the API converts one image at a time, and the upload did not get its turn within 10 seconds.',
    ),
  })
  async putBankLogo(
    @CurrentHousehold() household: HouseholdContext,
    @Param('bankKey', BankKeyPipe) bankKey: BankKey,
    @Req() request: Request,
  ): Promise<BankDto> {
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.bankLogoUploadAccount, subject: household.userId }],
      clientAddress(request),
    );
    return this.banks.replaceLogo(household, bankKey, await uploadedImage(request));
  }

  @Delete('bank-logos/:bankKey')
  @HouseholdAction('bankLogos.manage')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove the own logo of a bank (B27)',
    description: 'Admins only. Answers 204 also when there is none.',
  })
  @ApiParam({ name: 'bankKey', enum: BANK_KEYS })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...noSuchBank })
  async deleteBankLogo(
    @CurrentHousehold() household: HouseholdContext,
    @Param('bankKey', BankKeyPipe) bankKey: BankKey,
  ): Promise<void> {
    await this.banks.removeLogo(household, bankKey);
  }
}
