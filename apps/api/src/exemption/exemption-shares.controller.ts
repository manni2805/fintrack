import { Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { ExemptionShareDto } from './dto/exemption.dto.js';
import { ExemptionSharesService } from './exemption-shares.service.js';

const holderNotFound = problemResponse(
  'NOT_FOUND: no such holder, or the user does not manage it (also if they can read it through a shared household).',
);
const shareNotFound = problemResponse(
  'NOT_FOUND: no such holder or household, a holder the user does not manage, a private household, or one the user is not a member of. The answer is the same for all of them.',
);

/**
 * The shared households in which a holder can be seen (B33), for the managing user only. On the
 * paths with `:hid` the guard checks the shared household and the service checks the holder.
 */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid', description: 'The holder.' })
@Controller('exemption-holders/:id/shares')
export class ExemptionSharesController {
  constructor(private readonly shares: ExemptionSharesService) {}

  // The action is the write: only the managing user learns where a holder is shared.
  @Get()
  @RecordAction('exemptionHolder', 'exemption.write')
  @ApiOperation({
    summary: 'The shared households the holder is shared into, oldest share first',
    description: 'Also those whose `shareExemption` is off: the data appears there once it is on.',
  })
  @ApiOkResponse({ type: [ExemptionShareDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...holderNotFound })
  listShares(@CurrentRecord() holder: RecordContext): Promise<ExemptionShareDto[]> {
    return this.shares.list(holder);
  }

  @Put(':hid')
  @HttpCode(204)
  @HouseholdAction('exemption.share')
  @ApiParam({ name: 'hid', format: 'uuid', description: 'The shared household.' })
  @ApiOperation({
    summary: 'Show the holder in a shared household, read-only',
    description:
      'Idempotent, without a body. Also while `shareExemption` of the household is off. The share ends with the membership of the user.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...shareNotFound })
  createShare(
    @CurrentHousehold() household: HouseholdContext,
    @Param('id') holderId: string,
  ): Promise<void> {
    return this.shares.share(household, holderId);
  }

  @Delete(':hid')
  @HttpCode(204)
  @HouseholdAction('exemption.share')
  @ApiParam({ name: 'hid', format: 'uuid', description: 'The shared household.' })
  @ApiOperation({
    summary: 'No longer show the holder in a shared household',
    description: 'Also 204 if it was not shared.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...shareNotFound })
  deleteShare(
    @CurrentHousehold() household: HouseholdContext,
    @Param('id') holderId: string,
  ): Promise<void> {
    return this.shares.unshare(household, holderId);
  }
}
