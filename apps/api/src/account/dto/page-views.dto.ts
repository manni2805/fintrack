import {
  DEFAULT_PAGE_VIEWS,
  type HomeSection,
  type PageViews,
  type PageViewsUpdate,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsObject, ValidateIf, ValidateNested } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';

const visible = (section: HomeSection) => ({
  description: `Default \`${DEFAULT_PAGE_VIEWS.home[section]}\`.`,
});

/** The sections of the overview S01, in the order of the page; `true` is visible. */
export class HomeViewDto implements Record<HomeSection, boolean> {
  @ApiProperty(visible('keyFigures'))
  keyFigures!: boolean;

  @ApiProperty(visible('goalsDue'))
  goalsDue!: boolean;

  @ApiProperty(visible('recentBookings'))
  recentBookings!: boolean;

  @ApiProperty(visible('depositsPerMonth'))
  depositsPerMonth!: boolean;

  @ApiProperty(visible('savedOverTime'))
  savedOverTime!: boolean;

  @ApiProperty(visible('ratesPerMonth'))
  ratesPerMonth!: boolean;
}

/** The visible sections of each page in one household. */
export class PageViewsDto implements PageViews {
  @ApiProperty({ type: HomeViewDto })
  home!: HomeViewDto;
}

/** Only the sections to change; `null` is no value of a section. */
export class HomeViewUpdateDto implements Partial<Record<HomeSection, boolean>> {
  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  keyFigures?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  goalsDue?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  recentBookings?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  depositsPerMonth?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  savedOverTime?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  ratesPerMonth?: boolean;
}

/** Only the pages to change. */
export class PageViewsUpdateDto implements PageViewsUpdate {
  @ApiPropertyOptional({
    type: HomeViewUpdateDto,
    nullable: true,
    description: '`null` puts the page back to its defaults.',
  })
  @ValidateIf((_object: object, value: unknown) => value !== undefined && value !== null)
  @IsObject()
  @ValidateNested()
  @Type(() => HomeViewUpdateDto)
  home?: HomeViewUpdateDto | null;
}
