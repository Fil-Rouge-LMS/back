import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  IMAGE_EXTENSIONS,
  type UploadUrlRequest,
} from '../schemas/media.schema.js';
import { S3_CLIENT } from './s3.provider.js';

// Long enough to upload 5 MB on a slow connection, short enough that a
// leaked URL is quickly useless.
export const UPLOAD_URL_TTL_SECONDS = 5 * 60;

export type UploadUrl = {
  uploadUrl: string;
  key: string;
  expiresIn: number;
};

// Signs the upload URLs for the bucket.
@Injectable()
export class MediaService {
  private readonly bucket: string;

  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    config: ConfigService,
  ) {
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
  }

  async createUploadUrl({
    contentType,
    size,
  }: UploadUrlRequest): Promise<UploadUrl> {
    // The key is chosen by the API, never by the browser: a random UUID
    // cannot overwrite another file or guess an existing one.
    const key = `images/${randomUUID()}.${IMAGE_EXTENSIONS[contentType]}`;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: size,
    });

    const uploadUrl = await getSignedUrl(this.s3, command, {
      expiresIn: UPLOAD_URL_TTL_SECONDS,
      // Part of the signature: the browser must send exactly this type and
      // this size, otherwise the bucket refuses the upload.
      signableHeaders: new Set(['content-type', 'content-length']),
    });

    return { uploadUrl, key, expiresIn: UPLOAD_URL_TTL_SECONDS };
  }
}
