import {
  PERSON_NAME_MAX_LENGTH,
  type PersonCreateRequest,
  type PersonInfo,
  type PersonUpdateRequest,
} from '@fintrack/shared';
import { ApiProperty, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, IsUUID } from 'class-validator';
import { MaxCodePoints, OneLine, trimmed } from '../../http/dto-fields.js';

export class PersonDto implements PersonInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({
    maxLength: PERSON_NAME_MAX_LENGTH,
    description: 'For a person with an app account (the user’s own) the account’s current name.',
  })
  name!: string;

  @ApiProperty({
    description:
      'The person is linked to an app account (the user’s own): it cannot be renamed or deleted here.',
  })
  hasAccount!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class PersonCreateRequestDto implements PersonCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: PERSON_NAME_MAX_LENGTH, description: 'Stored trimmed.' })
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(PERSON_NAME_MAX_LENGTH)
  @OneLine()
  name!: string;
}

export class PersonUpdateRequestDto
  extends PickType(PersonCreateRequestDto, ['name'] as const)
  implements PersonUpdateRequest {}
