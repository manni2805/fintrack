import type { LoginRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { normalizeEmail } from '../../identity/email.js';

/**
 * Sign-in (A03). Only shape and size are checked here: a policy check would tell an attacker which
 * passwords cannot exist. 512 UTF-16 units hold any password of at most 128 code points.
 */
export class LoginRequestDto implements LoginRequest {
  @ApiProperty({ maxLength: 254, example: 'erika@example.org' })
  @Transform(({ value }) => normalizeEmail(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ maxLength: 512, format: 'password' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  password!: string;
}
