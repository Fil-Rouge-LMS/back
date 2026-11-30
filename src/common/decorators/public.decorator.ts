import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

// Opens a route to visitors without a session. Every other route requires
// one: SessionGuard is global.
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
