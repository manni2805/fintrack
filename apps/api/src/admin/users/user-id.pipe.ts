import { type PipeTransform, Injectable } from '@nestjs/common';
import { isUuid } from '../../households/access/household-access.js';
import { userNotFound } from './admin-user-errors.js';

/** `:userId` as the database writes it; what is no UUID is like an id that does not exist (404). */
@Injectable()
export class UserIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isUuid(value)) throw userNotFound();
    return value.toLowerCase();
  }
}
