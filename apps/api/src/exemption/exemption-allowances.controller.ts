import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { unauthenticated } from '../households/responses.js';
import { ExemptionAllowanceDto } from './dto/exemption.dto.js';
import { ExemptionYearsService } from './exemption-years.service.js';

/** The saver's allowance per tax year (S09, B12, B15): reference data for every signed-in user. */
@ApiTags('exemption')
@Controller('exemption-allowances')
export class ExemptionAllowancesController {
  constructor(private readonly years: ExemptionYearsService) {}

  @Get()
  @ApiOperation({
    summary: 'The allowance rows, oldest first',
    description:
      'A row applies from its tax year until a later row: the allowance of a year is the latest row whose tax year is not after it (`exemptionAllowanceCents()` in `@fintrack/shared`).',
  })
  @ApiOkResponse({ type: [ExemptionAllowanceDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  listAllowances(): Promise<ExemptionAllowanceDto[]> {
    return this.years.allowances();
  }
}
