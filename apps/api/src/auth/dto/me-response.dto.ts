import type {
  Accent,
  HouseholdRole,
  Language,
  MeHousehold,
  MeResponse,
  Palette,
  Theme,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class MeUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  isInstanceAdmin!: boolean;
}

export class MePreferencesDto {
  @ApiProperty({ enum: ['system', 'light', 'dark'] })
  theme!: Theme;

  @ApiProperty({ enum: ['petrol', 'blue', 'violet', 'berry'] })
  accent!: Accent;

  @ApiProperty({ enum: ['standard', 'soft'] })
  palette!: Palette;

  @ApiProperty({
    enum: ['de', 'en'],
    nullable: true,
    type: String,
    description: 'null until chosen: the device language applies.',
  })
  language!: Language | null;
}

export class MeHouseholdDto implements MeHousehold {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'null for the untouched private household (shown with a translated name).',
  })
  name!: string | null;

  @ApiProperty()
  isPrivate!: boolean;

  @ApiProperty({ enum: ['admin', 'member'] })
  role!: HouseholdRole;

  @ApiProperty()
  canEdit!: boolean;
}

export class MeResponseDto implements MeResponse {
  @ApiProperty({ type: MeUserDto })
  user!: MeUserDto;

  @ApiProperty({ type: MePreferencesDto })
  preferences!: MePreferencesDto;

  @ApiProperty({ type: [MeHouseholdDto], description: 'The private household first.' })
  households!: MeHouseholdDto[];

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  activeHouseholdId!: string | null;
}
