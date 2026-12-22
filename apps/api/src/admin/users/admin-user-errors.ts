import { ErrorCode } from '@fintrack/shared';
import { ApiException } from '../../http/api-exception.js';

/** 404: no account has this id. */
export const userNotFound = () => new ApiException(404, ErrorCode.NOT_FOUND);
