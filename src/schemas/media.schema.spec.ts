import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  MAX_IMAGE_SIZE,
  registerImageRequestSchema,
  uploadUrlRequestSchema,
} from './media.schema.js';

const pipe = new ZodValidationPipe(uploadUrlRequestSchema);

// Returns the JSend body of the 400 thrown by the pipe.
function failure(body: unknown) {
  try {
    pipe.transform(body);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse();
  }
  throw new Error('the body was accepted');
}

describe('upload URL request validation', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('accepts %s', (type) => {
    const body = { contentType: type, size: 1000 };
    expect(pipe.transform(body)).toEqual(body);
  });

  it('accepts exactly 5 MB', () => {
    expect(() =>
      pipe.transform({ contentType: 'image/png', size: MAX_IMAGE_SIZE }),
    ).not.toThrow();
  });

  it('refuses another type, such as SVG', () => {
    // SVG can contain scripts: it is not an accepted format.
    expect(failure({ contentType: 'image/svg+xml', size: 1000 })).toEqual({
      status: 'fail',
      data: {
        contentType: 'Format non accepté : PNG, JPG ou WebP uniquement.',
      },
    });
  });

  it('refuses a file above 5 MB', () => {
    expect(
      failure({ contentType: 'image/png', size: MAX_IMAGE_SIZE + 1 }),
    ).toEqual({
      status: 'fail',
      data: { size: "L'image ne doit pas dépasser 5 Mo." },
    });
  });

  it.each([0, -1, 1.5, '1000'])('refuses the size %j', (size) => {
    expect(failure({ contentType: 'image/png', size })).toMatchObject({
      status: 'fail',
      data: { size: expect.any(String) },
    });
  });

  it('reports every invalid field at once', () => {
    expect(failure({})).toMatchObject({
      status: 'fail',
      data: { contentType: expect.any(String), size: expect.any(String) },
    });
  });
});

describe('register image request validation', () => {
  const registerPipe = new ZodValidationPipe(registerImageRequestSchema);
  const key = 'images/7d4242ab-a19a-4fd3-9bbf-0d3c9249ce3c.png';

  function errors(body: unknown) {
    try {
      registerPipe.transform(body);
    } catch (error) {
      return (error as BadRequestException).getResponse();
    }
    throw new Error('the body was accepted');
  }

  it('accepts a cover image and trims the alternative text', () => {
    expect(registerPipe.transform({ key, alt: '  Un clavier  ' })).toEqual({
      key,
      alt: 'Un clavier',
    });
  });

  it('accepts an image of a lesson', () => {
    const lessonId = '0b9f6f0e-8c5a-4d3e-9a51-2f1c6d7e8a90';
    expect(registerPipe.transform({ key, alt: 'x', lessonId })).toMatchObject({
      lessonId,
    });
  });

  it.each([
    'images/../../secret.png',
    'other/7d4242ab-a19a-4fd3-9bbf-0d3c9249ce3c.png',
    'images/7d4242ab-a19a-4fd3-9bbf-0d3c9249ce3c.svg',
    'images/cover.png',
  ])('refuses a key not built by the API: %s', (badKey) => {
    expect(errors({ key: badKey, alt: 'x' })).toEqual({
      status: 'fail',
      data: { key: "La clé de l'image est invalide." },
    });
  });

  it.each(['', '   '])('refuses an empty alternative text: %j', (alt) => {
    expect(errors({ key, alt })).toEqual({
      status: 'fail',
      data: { alt: 'Le texte alternatif est obligatoire.' },
    });
  });

  it('refuses an invalid lesson id', () => {
    expect(errors({ key, alt: 'x', lessonId: '42' })).toMatchObject({
      data: { lessonId: "L'identifiant de la leçon est invalide." },
    });
  });
});
