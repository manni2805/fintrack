import { LANGUAGES, type Language, type SetupRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { normalizeEmail } from '../../identity/email.js';

/** Maximum length of a display name (UTF-16 units); the data model leaves it open. */
export const NAME_MAX_LENGTH = 100;

/**
 * Instance setup (A00). The password's length and the common-password check are applied by the
 * service (field errors `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON`); 512
 * UTF-16 units here only cap the request.
 */
export class SetupRequestDto implements SetupRequest {
  @ApiProperty({ maxLength: NAME_MAX_LENGTH, description: 'Display name, not a login.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;

  @ApiProperty({
    maxLength: 254,
    description: 'Stored trimmed and in Unicode NFC; unique without regard to case.',
  })
  @Transform(({ value }) => normalizeEmail(value))
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    format: 'password',
    description: '12 to 128 characters (Unicode code points, NFC), not a common password.',
  })
  @IsString()
  @MaxLength(512)
  password!: string;

  @ApiProperty({ enum: LANGUAGES, description: 'The language used on the setup page.' })
  @IsIn(LANGUAGES)
  language!: Language;
}
