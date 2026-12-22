import {
  type AccountSection,
  DEFAULT_PAGE_VIEWS,
  type ExemptionSection,
  type HomeSection,
  type PageViews,
  type PageViewsUpdate,
} from '@fintrack/shared';
import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsObject, ValidateIf, ValidateNested } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';

const byDefault = (on: boolean) => ({ description: `Default \`${on}\`.` });
const visible = (section: HomeSection) => byDefault(DEFAULT_PAGE_VIEWS.home[section]);
const onAccount = (section: AccountSection) => byDefault(DEFAULT_PAGE_VIEWS.account[section]);
const onExemption = (section: ExemptionSection) => byDefault(DEFAULT_PAGE_VIEWS.exemption[section]);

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

/** The sections of every account page S07, in the order of the page; `true` is visible. */
export class AccountViewDto implements Record<AccountSection, boolean> {
  @ApiProperty(onAccount('balance'))
  balance!: boolean;

  @ApiProperty(onAccount('details'))
  details!: boolean;

  @ApiProperty(onAccount('goals'))
  goals!: boolean;

  @ApiProperty(onAccount('recentBookings'))
  recentBookings!: boolean;
}

/** The sections of the tax exemption page S09, in the order of the page; `true` is visible. */
export class ExemptionViewDto implements Record<ExemptionSection, boolean> {
  @ApiProperty(onExemption('distribution'))
  distribution!: boolean;

  @ApiProperty(onExemption('usage'))
  usage!: boolean;

  @ApiProperty(onExemption('orders'))
  orders!: boolean;
}

/** The visible sections of each page in one household. */
export class PageViewsDto implements PageViews {
  @ApiProperty({ type: HomeViewDto })
  home!: HomeViewDto;

  @ApiProperty({ type: AccountViewDto })
  account!: AccountViewDto;

  @ApiProperty({ type: ExemptionViewDto })
  exemption!: ExemptionViewDto;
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

/** Only the sections to change; `null` is no value of a section. */
export class AccountViewUpdateDto implements Partial<Record<AccountSection, boolean>> {
  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  balance?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  details?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  goals?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  recentBookings?: boolean;
}

/** Only the sections to change; `null` is no value of a section. */
export class ExemptionViewUpdateDto implements Partial<Record<ExemptionSection, boolean>> {
  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  distribution?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  usage?: boolean;

  @ApiPropertyOptional()
  @IfPresent()
  @IsBoolean()
  orders?: boolean;
}

/** A page to change: an object with its sections, or `null`. */
const PageUpdate = (sections: new () => object) =>
  applyDecorators(
    ApiPropertyOptional({
      type: sections,
      nullable: true,
      description: '`null` puts the page back to its defaults.',
    }),
    ValidateIf((_object: object, value: unknown) => value !== undefined && value !== null),
    IsObject(),
    ValidateNested(),
    Type(() => sections),
  );

/** Only the pages to change. */
export class PageViewsUpdateDto implements PageViewsUpdate {
  @PageUpdate(HomeViewUpdateDto)
  home?: HomeViewUpdateDto | null;

  @PageUpdate(AccountViewUpdateDto)
  account?: AccountViewUpdateDto | null;

  @PageUpdate(ExemptionViewUpdateDto)
  exemption?: ExemptionViewUpdateDto | null;
}
