import {
  ACCENTS,
  type Accent,
  LANGUAGES,
  type Language,
  PALETTES,
  type Palette,
  type PreferencesResponse,
  type PreferencesUpdateRequest,
  type ProfileUpdateRequest,
  type SessionInfo,
  THEMES,
  type Theme,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { NAME_MAX_LENGTH } from '../../instance/dto/setup-request.dto.js';

/** Validate only when the field is present; unlike `@IsOptional()` a `null` is still rejected. */
const IfPresent = () => ValidateIf((_object: object, value: unknown) => value !== undefined);

export class SessionInfoDto implements SessionInfo {
  @ApiProperty({ format: 'uuid', description: 'Random id; never the internal session id.' })
  publicId!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Updated at most once a minute.' })
  lastSeenAt!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: 200,
    description: 'The User-Agent at sign-in, control characters removed, at most 200 characters.',
  })
  userAgent!: string | null;

  @ApiProperty({ description: 'The session of this request.' })
  current!: boolean;
}

export class SessionParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  publicId!: string;
}

export class PreferencesResponseDto implements PreferencesResponse {
  @ApiProperty({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'The household the app opens first; the private one if the stored one is gone.',
  })
  activeHouseholdId!: string | null;

  @ApiProperty({ enum: THEMES })
  theme!: Theme;

  @ApiProperty({ enum: ACCENTS })
  accent!: Accent;

  @ApiProperty({ enum: PALETTES })
  palette!: Palette;

  @ApiProperty({
    enum: LANGUAGES,
    type: String,
    nullable: true,
    description: 'null until chosen: the device language applies.',
  })
  language!: Language | null;
}

/** Only the fields to change; `null` is not a value of any of them. */
export class PreferencesUpdateRequestDto implements PreferencesUpdateRequest {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'A household the user is a member of; otherwise 404 NOT_FOUND.',
  })
  @IfPresent()
  @IsUUID()
  activeHouseholdId?: string;

  @ApiPropertyOptional({ enum: THEMES })
  @IfPresent()
  @IsIn(THEMES)
  theme?: Theme;

  @ApiPropertyOptional({ enum: ACCENTS })
  @IfPresent()
  @IsIn(ACCENTS)
  accent?: Accent;

  @ApiPropertyOptional({ enum: PALETTES })
  @IfPresent()
  @IsIn(PALETTES)
  palette?: Palette;

  @ApiPropertyOptional({ enum: LANGUAGES })
  @IfPresent()
  @IsIn(LANGUAGES)
  language?: Language;
}

export class ProfileUpdateRequestDto implements ProfileUpdateRequest {
  @ApiProperty({ maxLength: NAME_MAX_LENGTH, description: 'Display name, stored trimmed.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;
}
