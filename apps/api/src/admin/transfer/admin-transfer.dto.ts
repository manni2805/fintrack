import type { AdminTransferRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { MfaProofRequestDto } from '../../auth/mfa/dto/mfa.dto.js';

/** Who becomes the administrator (B38); password and code are those of the current one. */
export class AdminTransferRequestDto extends MfaProofRequestDto implements AdminTransferRequest {
  @ApiProperty({ format: 'uuid', description: 'Active and with a confirmed second factor.' })
  @IsUUID()
  userId!: string;
}
