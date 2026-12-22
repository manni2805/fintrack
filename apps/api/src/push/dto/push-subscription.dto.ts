import type { PushSubscriptionRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, IsObject, ValidateBy, ValidateNested } from 'class-validator';
import {
  PUSH_ENDPOINT_MAX_LENGTH,
  isPushAuthSecret,
  isPushEndpoint,
  isPushPublicKey,
} from '../push-endpoint.js';

/** The field errors are `IS_PUSH_ENDPOINT`, `IS_PUSH_PUBLIC_KEY` and `IS_PUSH_AUTH_SECRET`. */
const Check = (name: string, validate: (value: unknown) => boolean, expected: string) =>
  ValidateBy({
    name,
    validator: { validate, defaultMessage: () => `$property must be ${expected}` },
  });

class PushKeysDto {
  @ApiProperty({
    minLength: 87,
    maxLength: 87,
    description: 'The public key of the browser: 65 bytes, base64url without padding.',
  })
  @Check('isPushPublicKey', isPushPublicKey, 'a P-256 public key of 65 bytes in base64url')
  p256dh!: string;

  @ApiProperty({
    minLength: 22,
    maxLength: 22,
    description: 'The authentication secret of the browser: 16 bytes, base64url without padding.',
  })
  @Check('isPushAuthSecret', isPushAuthSecret, '16 bytes in base64url')
  auth!: string;
}

export class PushSubscriptionRequestDto implements PushSubscriptionRequest {
  @ApiProperty({
    format: 'uri',
    maxLength: PUSH_ENDPOINT_MAX_LENGTH,
    description:
      'The address at the push service of the browser: `https`, without port or credentials, at one of `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com` and `*.notify.windows.com` (ADR 0031).',
  })
  @Check('isPushEndpoint', isPushEndpoint, 'an address at a known push service')
  endpoint!: string;

  @ApiProperty({ type: PushKeysDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys!: PushKeysDto;
}
