import type { PushTestResponse } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class PushTestResponseDto implements PushTestResponse {
  @ApiProperty({
    type: 'integer',
    description: 'The own devices with Web Push; 0: there is none and nothing was sent.',
  })
  devices!: number;

  @ApiProperty({
    type: 'integer',
    description:
      'How many of them the push service took the message for. A device it no longer knows is removed.',
  })
  accepted!: number;
}
