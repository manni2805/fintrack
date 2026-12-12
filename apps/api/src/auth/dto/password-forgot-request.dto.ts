import type { PasswordForgotRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength } from 'class-validator';
import { normalizeEmail } from '../../identity/email.js';

/** Reset by mail (A04). The address is normalised like the sign-in address. */
export class PasswordForgotRequestDto implements PasswordForgotRequest {
  @ApiProperty({ maxLength: 254, example: 'erika@example.org' })
  @Transform(({ value }) => normalizeEmail(value))
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
