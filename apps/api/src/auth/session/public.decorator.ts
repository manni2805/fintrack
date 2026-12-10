import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'fintrack:isPublic';

/**
 * Marks a route that needs no signed-in user. Every other route requires one (`AuthGuard`).
 * Public state-changing routes still need the CSRF token of a (pre-)session.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);
