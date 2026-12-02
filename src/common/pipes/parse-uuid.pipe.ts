import { BadRequestException, ParseUUIDPipe } from '@nestjs/common';

// ParseUUIDPipe with a JSend error, for route parameters such as :courseId.
export function parseUuid(parameter: string) {
  return new ParseUUIDPipe({
    exceptionFactory: () =>
      new BadRequestException({
        status: 'fail',
        data: { [parameter]: 'Identifiant invalide.' },
      }),
  });
}
