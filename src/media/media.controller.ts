import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { RequireRoles } from '../common/decorators/require-roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  type UploadUrlRequest,
  uploadUrlRequestSchema,
} from '../schemas/media.schema.js';
import { MediaService } from './media.service.js';

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  // Step 1 of an upload: the browser asks for a signed URL, then sends the
  // file directly to the bucket with it. Nothing is created yet: 200, not 201.
  @Post('upload-url')
  @HttpCode(200)
  @RequireRoles('TEACHER', 'ADMIN')
  async createUploadUrl(
    @Body(new ZodValidationPipe(uploadUrlRequestSchema))
    body: UploadUrlRequest,
  ) {
    return {
      status: 'success',
      data: await this.mediaService.createUploadUrl(body),
    };
  }
}
