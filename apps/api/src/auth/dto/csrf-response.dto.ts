import type { CsrfResponse } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class CsrfResponseDto implements CsrfResponse {
  @ApiProperty({
    description: 'Synchronizer token of the current session; send it as `X-CSRF-Token`.',
    example: 'q3T0W8m0bZr3o2c9Hc8b7E5uQd1hJ0x4lKk2vN6sYpA',
  })
  csrfToken!: string;
}
