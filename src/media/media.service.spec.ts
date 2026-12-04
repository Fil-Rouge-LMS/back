import { S3Client } from '@aws-sdk/client-s3';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthRepository } from '../auth/auth.repository.js';
import type { RoleLabel } from '../common/roles.js';
import type { Image } from '../db/schema/index.js';
import type { MediaRepository } from './media.repository.js';
import {
  MediaService,
  READ_URL_TTL_SECONDS,
  UPLOAD_URL_TTL_SECONDS,
} from './media.service.js';
import { createS3Client } from './s3.provider.js';

// Signing is a local computation: these tests never call the bucket.
const config = new ConfigService({
  S3_ENDPOINT: 'https://s3.example.com',
  S3_REGION: 'test-region',
  S3_BUCKET: 'test-bucket',
  S3_ACCESS_KEY_ID: 'test-key-id',
  S3_SECRET_ACCESS_KEY: 'test-secret',
});

// createUploadUrl only uses the S3 client: the repositories are not called.
const service = new MediaService(
  createS3Client(config),
  config,
  {} as MediaRepository,
  {} as AuthRepository,
);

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

describe('MediaService.registerImage', () => {
  const key = 'images/7d4242ab-a19a-4fd3-9bbf-0d3c9249ce3c.png';
  const lessonId = '0b9f6f0e-8c5a-4d3e-9a51-2f1c6d7e8a90';
  const saved: Image = {
    id: 'image-1',
    storageKey: key,
    alt: 'Schéma du clavier',
    uploadedAt: new Date(),
    lessonId: null,
  };

  // Fakes for the bucket and the database. Each test sets what they answer.
  let send: ReturnType<typeof vi.fn>;
  let mediaRepository: {
    findLessonCourse: ReturnType<typeof vi.fn>;
    insertImage: ReturnType<typeof vi.fn>;
  };
  let roles: RoleLabel[];
  let registering: MediaService;

  beforeEach(() => {
    send = vi.fn().mockResolvedValue({}); // HEAD: the file exists
    mediaRepository = {
      findLessonCourse: vi.fn().mockResolvedValue({ creatorId: 'teacher-1' }),
      insertImage: vi.fn().mockResolvedValue(saved),
    };
    roles = ['TEACHER'];
    registering = new MediaService(
      { send } as unknown as S3Client,
      config,
      mediaRepository as unknown as MediaRepository,
      { findRoleLabels: async () => roles } as unknown as AuthRepository,
    );
  });

  it('records a cover image (no lesson)', async () => {
    const created = await registering.registerImage(
      { key, alt: 'Schéma du clavier' },
      'teacher-1',
    );

    expect(created).toBe(saved);
    expect(mediaRepository.insertImage).toHaveBeenCalledWith({
      storageKey: key,
      alt: 'Schéma du clavier',
      lessonId: null,
    });
    expect(mediaRepository.findLessonCourse).not.toHaveBeenCalled();
  });

  it('records an image of a lesson of my own course', async () => {
    await registering.registerImage({ key, alt: 'x', lessonId }, 'teacher-1');

    expect(mediaRepository.insertImage).toHaveBeenCalledWith(
      expect.objectContaining({ lessonId }),
    );
  });

  it('answers 404 for an unknown lesson', async () => {
    mediaRepository.findLessonCourse.mockResolvedValue(undefined);

    await expect(
      registering.registerImage({ key, alt: 'x', lessonId }, 'teacher-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("answers 403 for a lesson of another teacher's course", async () => {
    await expect(
      registering.registerImage({ key, alt: 'x', lessonId }, 'teacher-2'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(mediaRepository.insertImage).not.toHaveBeenCalled();
  });

  it('lets an admin attach an image to any lesson', async () => {
    roles = ['ADMIN'];

    await expect(
      registering.registerImage({ key, alt: 'x', lessonId }, 'admin-1'),
    ).resolves.toBe(saved);
  });

  it('answers 400 when the file is not in the bucket', async () => {
    send.mockRejectedValue({ $metadata: { httpStatusCode: 404 } });

    await expect(
      registering.registerImage({ key, alt: 'x' }, 'teacher-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mediaRepository.insertImage).not.toHaveBeenCalled();
  });

  it('lets a bucket outage fail as a server error, not a 400', async () => {
    const outage = new Error('network down');
    send.mockRejectedValue(outage);

    await expect(
      registering.registerImage({ key, alt: 'x' }, 'teacher-1'),
    ).rejects.toBe(outage);
  });

  it('answers 409 when the key is already recorded', async () => {
    mediaRepository.insertImage.mockResolvedValue(undefined);

    await expect(
      registering.registerImage({ key, alt: 'x' }, 'teacher-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('MediaService.getImageUrl', () => {
  const key = 'images/7d4242ab-a19a-4fd3-9bbf-0d3c9249ce3c.png';

  function serviceWith(found: string | undefined) {
    return new MediaService(
      createS3Client(config),
      config,
      { findImageKey: async () => found } as unknown as MediaRepository,
      {} as AuthRepository,
    );
  }

  it('signs a read URL to the key of the image, valid 1 h', async () => {
    const url = new URL(await serviceWith(key).getImageUrl('image-1'));

    expect(url.pathname).toBe(`/test-bucket/${key}`);
    expect(url.searchParams.get('x-id')).toBe('GetObject');
    expect(url.searchParams.get('X-Amz-Expires')).toBe(
      String(READ_URL_TTL_SECONDS),
    );
  });

  it('answers 404 for an unknown image', async () => {
    await expect(
      serviceWith(undefined).getImageUrl('image-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
