import { BANKS, type BankInfo, type BankKey } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export const BANK_KEYS = BANKS.map((bank) => bank.key);

export class BankDto implements BankInfo {
  @ApiProperty({ enum: BANK_KEYS })
  key!: BankKey;

  @ApiProperty({ description: 'A proper name, the same in every language.' })
  name!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Set if the household has its own logo for the bank. New with every upload; use it as `?v=` in the address of the logo.',
  })
  logoVersion!: string | null;
}
