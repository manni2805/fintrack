import { ErrorCode } from '@fintrack/shared';
import { type PipeTransform, Injectable } from '@nestjs/common';
import { isUuid } from '../../households/access/household-access.js';
import { ApiException } from '../../http/api-exception.js';

/** 404: no open invitation has this id. A used, withdrawn or expired one looks the same. */
export const invitationNotFound = () => new ApiException(404, ErrorCode.NOT_FOUND);

/** `:invitationId` as the database writes it; what is no UUID is like an unknown id (404). */
@Injectable()
export class InvitationIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isUuid(value)) throw invitationNotFound();
    return value.toLowerCase();
  }
}
