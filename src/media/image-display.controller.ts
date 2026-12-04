import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Redirect,
} from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import { MediaService, READ_URL_TTL_SECONDS } from './media.service.js';

// Kept apart from MediaController, whose routes all require the teacher or
// admin role: displaying an image is open to every visitor.
@Public()
@Controller('media')
export class ImageDisplayController {
  constructor(private readonly mediaService: MediaService) {}

  // Used as <img src=".../api/media/images/:id">: the browser follows the
  // redirect to the private bucket with a signed URL, valid 1 h.
  // Public, like the catalogue: an id is a random UUID, impossible to guess.
  @Get('images/:id')
  @Redirect()
  // The browser reuses the redirect for 50 min, less than the 1 h of the
  // signed URL, so it never follows an expired URL. Reusing the same URL
  // also lets it keep the image in its cache.
  @Header('Cache-Control', `private, max-age=${READ_URL_TTL_SECONDS - 10 * 60}`)
  // Helmet sends "same-origin" on every response, which forbids a page of
  // another origin (the front) from displaying this response as an image.
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  async displayImage(
    @Param(
      'id',
      // a value that is not a UUID cannot be an image: 404, not a SQL error
      new ParseUUIDPipe({
        exceptionFactory: () =>
          new NotFoundException({
            status: 'fail',
            data: { message: 'Image introuvable.' },
          }),
      }),
    )
    id: string,
  ) {
    return { url: await this.mediaService.getImageUrl(id), statusCode: 302 };
  }
}
