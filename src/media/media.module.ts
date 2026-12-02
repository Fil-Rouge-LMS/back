import { S3Client } from '@aws-sdk/client-s3';
import { Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ImageCleanupScheduler } from './cleanup/image-cleanup.scheduler.js';
import { ImageCleanupService } from './cleanup/image-cleanup.service.js';
import { ImageDisplayController } from './image-display.controller.js';
import { MediaController } from './media.controller.js';
import { MediaRepository } from './media.repository.js';
import { MediaService } from './media.service.js';
import { S3_CLIENT, s3ClientProvider } from './s3.provider.js';

// The S3 client is not global, unlike DbModule: only this module talks to
// the bucket. AuthModule provides AuthRepository, to read the caller's roles.
@Module({
  imports: [AuthModule],
  controllers: [MediaController, ImageDisplayController],
  providers: [
    MediaService,
    MediaRepository,
    ImageCleanupService,
    ImageCleanupScheduler,
    s3ClientProvider,
  ],
})
export class MediaModule implements OnApplicationShutdown {
  constructor(@Inject(S3_CLIENT) private readonly s3: S3Client) {}

  // close the open connections when the application stops
  onApplicationShutdown() {
    this.s3.destroy();
  }
}
