import { S3Client } from '@aws-sdk/client-s3';
import { Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { S3_CLIENT, s3ClientProvider } from './s3.provider.js';

// Not global, unlike DbModule: only this module talks to the bucket.
@Module({
  controllers: [MediaController],
  providers: [MediaService, s3ClientProvider],
})
export class MediaModule implements OnApplicationShutdown {
  constructor(@Inject(S3_CLIENT) private readonly s3: S3Client) {}

  // close the open connections when the application stops
  onApplicationShutdown() {
    this.s3.destroy();
  }
}
