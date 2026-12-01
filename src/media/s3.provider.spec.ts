import { ConfigService } from '@nestjs/config';
import { createS3Client } from './s3.provider.js';

const config = new ConfigService({
  S3_ENDPOINT: 'https://s3.example.com',
  S3_REGION: 'test-region',
  S3_ACCESS_KEY_ID: 'test-key-id',
  S3_SECRET_ACCESS_KEY: 'test-secret',
});

describe('createS3Client', () => {
  it('uses the configured endpoint and region', async () => {
    const client = createS3Client(config);

    const endpoint = await client.config.endpoint?.();
    expect(endpoint?.hostname).toBe('s3.example.com');
    expect(await client.config.region()).toBe('test-region');
  });

  it('only adds checksums when the operation requires them', async () => {
    const client = createS3Client(config);

    expect(await client.config.requestChecksumCalculation()).toBe(
      'WHEN_REQUIRED',
    );
  });

  it('refuses to start without credentials', () => {
    expect(() => createS3Client(new ConfigService({}))).toThrow();
  });
});
