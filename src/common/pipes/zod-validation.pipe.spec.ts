import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe.js';

const pipe = new ZodValidationPipe(
  z.object({
    title: z.string().trim().min(1, { error: 'Saisissez un titre.' }),
    level: z.enum(['BEGINNER'], { error: 'Choisissez un niveau.' }),
  }),
);

describe('ZodValidationPipe', () => {
  it('returns the parsed value', () => {
    expect(pipe.transform({ title: ' Ada ', level: 'BEGINNER' })).toEqual({
      title: 'Ada',
      level: 'BEGINNER',
    });
  });

  it('answers 400 in JSend with one message per field', () => {
    const error = (() => {
      try {
        pipe.transform({ title: '' });
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toEqual({
      status: 'fail',
      data: { title: 'Saisissez un titre.', level: 'Choisissez un niveau.' },
    });
  });

  it('reports a body that is not an object under "body"', () => {
    expect(() => pipe.transform(undefined)).toThrow(BadRequestException);
    try {
      pipe.transform(undefined);
    } catch (caught) {
      expect(
        Object.keys(
          ((caught as BadRequestException).getResponse() as { data: object })
            .data,
        ),
      ).toEqual(['body']);
    }
  });
});
