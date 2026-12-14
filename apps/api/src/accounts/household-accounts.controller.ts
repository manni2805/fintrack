import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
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
  })
  @ApiCreatedResponse({ type: AccountDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `name: ACCOUNT_NAME_TAKEN`, `bankName: BANK_KEY_AND_NAME`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notVisible })
  createAccount(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: AccountCreateRequestDto,
  ): Promise<AccountDto> {
    return this.accounts.create(household, dto);
  }
}
