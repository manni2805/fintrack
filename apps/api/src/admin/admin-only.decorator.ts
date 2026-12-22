import { UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard.js';

/**
 * For every controller below `/api/admin` (ADR 0030): only the administrator of the instance gets
 * through, and no answer may be kept. A handler must not set a `Cache-Control` of its own; a test
 * fails if a route below `/api/admin` lacks this.
 *
 * Name parameters for what they are, for example `:userId`: a plain `:id` is a record of a household
 * for the global `RecordGuard`, which refuses the route.
 */
export const AdminOnly = (): ClassDecorator & MethodDecorator => UseGuards(AdminGuard);
