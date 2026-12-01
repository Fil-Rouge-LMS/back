import { ConfigService } from '@nestjs/config';
import { MediaService, UPLOAD_URL_TTL_SECONDS } from './media.service.js';
import { createS3Client } from './s3.provider.js';

// Signing is a local computation: these tests never call the bucket.
const config = new ConfigService({
  S3_ENDPOINT: 'https://s3.example.com',
  S3_REGION: 'test-region',
  S3_BUCKET: 'test-bucket',
  S3_ACCESS_KEY_ID: 'test-key-id',
  S3_SECRET_ACCESS_KEY: 'test-secret',
});

const service = new MediaService(createS3Client(config), config);

describe('MediaService.createUploadUrl', () => {
  it('builds a random key with the extension of the type', async () => {
    const { key } = await service.createUploadUrl({
      contentType: 'image/webp',
      size: 1000,
    });

    expect(key).toMatch(/^images\/[0-9a-f-]{36}\.webp$/);
  });

  it('never returns the same key twice', async () => {
    const request = { contentType: 'image/png' as const, size: 1000 };
    const first = await service.createUploadUrl(request);
    const second = await service.createUploadUrl(request);

    expect(first.key).not.toBe(second.key);
  });

  it('signs a URL to the key in the configured bucket', async () => {
    const { uploadUrl, key } = await service.createUploadUrl({
      contentType: 'image/png',
      size: 1000,
    });

    const url = new URL(uploadUrl);
    expect(url.host).toBe('s3.example.com');
    expect(url.pathname).toBe(`/test-bucket/${key}`);
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
  });

  it('includes the type and the size in the signature', async () => {
    const { uploadUrl } = await service.createUploadUrl({
      contentType: 'image/png',
      size: 1000,
    });

    const signed = new URL(uploadUrl).searchParams
      .get('X-Amz-SignedHeaders')
      ?.split(';');
    expect(signed).toEqual(
      expect.arrayContaining(['content-type', 'content-length']),
    );
  });

  it('expires after five minutes', async () => {
    const { uploadUrl, expiresIn } = await service.createUploadUrl({
      contentType: 'image/png',
      size: 1000,
    });

    expect(expiresIn).toBe(UPLOAD_URL_TTL_SECONDS);
    expect(new URL(uploadUrl).searchParams.get('X-Amz-Expires')).toBe('300');
  });
});
