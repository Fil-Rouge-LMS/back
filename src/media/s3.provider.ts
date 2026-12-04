import { S3Client } from '@aws-sdk/client-s3';
import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Injection token: MediaService receives the client with @Inject(S3_CLIENT).
export const S3_CLIENT = Symbol('S3_CLIENT');

export function createS3Client(config: ConfigService): S3Client {
  return new S3Client({
    // Without an endpoint, the SDK would call Amazon. Here: Backblaze B2.
    endpoint: config.getOrThrow<string>('S3_ENDPOINT'),
    region: config.getOrThrow<string>('S3_REGION'),
    credentials: {
      accessKeyId: config.getOrThrow<string>('S3_ACCESS_KEY_ID'),
      secretAccessKey: config.getOrThrow<string>('S3_SECRET_ACCESS_KEY'),
    },
    // URLs in the form endpoint/bucket/key rather than bucket.endpoint/key:
    // the form every S3-compatible provider accepts.
    forcePathStyle: true,
    // By default the SDK adds a checksum to each upload. In a signed URL,
    // the browser would then have to send that checksum, which it cannot
    // compute in advance. Only add it when the operation requires it.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export const s3ClientProvider: Provider = {
  provide: S3_CLIENT,
  inject: [ConfigService],
  useFactory: createS3Client,
};
