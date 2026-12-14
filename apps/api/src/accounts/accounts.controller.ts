import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { AccountsService } from './accounts.service.js';
import { AccountDto, AccountUpdateRequestDto } from './dto/account.dto.js';

const notFound = problemResponse(
  'NOT_FOUND: no such account, or it is in a household whose balances the user cannot see (never 403).',
);

/** One account (S07, B09, B10). The short path finds the household from the account (ADR 0011). */
@ApiTags('accounts')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('accounts/:id')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @RecordAction('account', 'accounts.read')
  @ApiOperation({ summary: 'One account' })
  @ApiOkResponse({ type: AccountDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFound })
  readAccount(@CurrentRecord() account: RecordContext): Promise<AccountDto> {
    return this.accounts.read(account);
  }

  @Patch()
  @RecordAction('account', 'accounts.update')
  @ApiOperation({
    summary: 'Edit the account itself (its owner or an admin)',
    description:
      'Only the fields sent change. The balance has its own endpoint and is refused here (UNKNOWN_FIELD).',
  })
  @ApiOkResponse({ type: AccountDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `name: ACCOUNT_NAME_TAKEN`, `bankName: BANK_KEY_AND_NAME`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  updateAccount(
    @CurrentRecord() account: RecordContext,
    @Body() dto: AccountUpdateRequestDto,
  ): Promise<AccountDto> {
    return this.accounts.update(account, dto);
  }
}
