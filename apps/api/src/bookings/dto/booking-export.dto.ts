import { EXPORT_FORMATS, type ExportFormat, LANGUAGES, type Language } from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';
import { BookingListQueryDto } from './booking.dto.js';

/** The filters of the list of bookings without its pages, the format and the language (B11). */
export class BookingExportQueryDto extends OmitType(BookingListQueryDto, [
  'page',
  'pageSize',
] as const) {
  @ApiProperty({ enum: EXPORT_FORMATS })
  @IsIn(EXPORT_FORMATS)
  format!: ExportFormat;

  @ApiPropertyOptional({
    enum: LANGUAGES,
    description:
      'The language of texts and number formats. Without it: the language of the account, else the best one of `Accept-Language`, else English.',
  })
  @IfPresent()
  @IsIn(LANGUAGES)
  lang?: Language;
}
