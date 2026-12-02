import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { SessionUser } from '../common/authenticated-request.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequireRoles } from '../common/decorators/require-roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  type RegisterImageRequest,
  registerImageRequestSchema,
  type UploadUrlRequest,
  uploadUrlRequestSchema,
} from '../schemas/media.schema.js';
import { MediaService } from './media.service.js';

@Controller('media')
@RequireRoles('TEACHER', 'ADMIN')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  // Step 1 of an upload: the browser asks for a signed URL, then sends the
  // file directly to the bucket with it. Nothing is created yet: 200, not 201.
  @Post('upload-url')
  @HttpCode(200)
  async createUploadUrl(
    @Body(new ZodValidationPipe(uploadUrlRequestSchema))
    body: UploadUrlRequest,
  ) {
    return {
      status: 'success',
      data: await this.mediaService.createUploadUrl(body),
    };
  }

  // Step 2: the file is in the bucket, the API records its row (201).
  @Post('images')
  async registerImage(
    @Body(new ZodValidationPipe(registerImageRequestSchema))
    body: RegisterImageRequest,
    @CurrentUser() user: SessionUser,
  ) {
    const created = await this.mediaService.registerImage(body, user.id);
    return {
      status: 'success',
      data: {
        id: created.id,
        key: created.storageKey,
        alt: created.alt,
        lessonId: created.lessonId,
        uploadedAt: created.uploadedAt,
      },
    };
  }
}
