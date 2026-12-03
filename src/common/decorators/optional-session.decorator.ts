import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Public } from './public.decorator.js';

export const OPTIONAL_SESSION_KEY = 'optionalSession';

// A public route that still reads the session when there is one: the handler
// gets the user through @CurrentUser(), or undefined for a visitor. Used when
// the answer depends on who asks (a draft course is shown to its managers).
export const OptionalSession = () =>
  applyDecorators(Public(), SetMetadata(OPTIONAL_SESSION_KEY, true));
