import { Body, Controller, Get, Post, Res } from '@nestjs/common';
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
import { AccountsService } from './accounts.service.js';
import { AccountCreateRequestDto, AccountDto } from './dto/account.dto.js';

const notVisible = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or balances are not shared with them.',
);

/** The accounts of a household (S06, B09). */
@ApiTags('accounts')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/accounts')
export class HouseholdAccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @HouseholdAction('accounts.read')
  @ApiOperation({
    summary: 'All accounts of the household, in the order they were created',
    description: 'Not paged: a household has at most 100 accounts.',
  })
  @ApiOkResponse({ type: [AccountDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notVisible })
  listAccounts(@CurrentHousehold() household: HouseholdContext): Promise<AccountDto[]> {
    return this.accounts.list(household);
  }

  @Post()
  @HouseholdAction('accounts.create')
  @ApiOperation({
    summary: 'Add an account; the creator becomes its owner',
    description:
      'The device creates the id, so the same request can be sent again: it answers 200 with the stored account as long as no value has changed.',
  })
  @ApiCreatedResponse({ type: AccountDto })
  @ApiOkResponse({ type: AccountDto, description: 'The same request was received before.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `name: ACCOUNT_NAME_TAKEN`, `bankName: BANK_KEY_AND_NAME`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notVisible })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'ID_CONFLICT: the id is taken by another account; ACCOUNT_LIMIT_REACHED with `limit`.',
    ),
  })
  async createAccount(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: AccountCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccountDto> {
    const { account, created } = await this.accounts.create(household, dto);
    response.status(created ? 201 : 200);
    return account;
  }
}
