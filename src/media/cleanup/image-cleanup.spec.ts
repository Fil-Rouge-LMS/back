import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import { ImageCleanupScheduler } from './image-cleanup.scheduler.js';
import {
  CLEANUP_MIN_AGE_MS,
  ImageCleanupService,
} from './image-cleanup.service.js';
import type { MediaRepository } from '../media.repository.js';

const config = new ConfigService({ S3_BUCKET: 'test-bucket' });
const old = new Date(Date.now() - CLEANUP_MIN_AGE_MS - 60_000);
const recent = new Date();

// Fake bucket: answers the listings page by page and records the deletions.
function fakeBucket(pages: { key: string; lastModified: Date }[][]) {
  const deleted: string[] = [];
  const send = vi.fn(async (command: unknown) => {
    if (command instanceof ListObjectsV2Command) {
      const index = Number(command.input.ContinuationToken ?? 0);
      return {
        Contents: pages[index].map((file) => ({
          Key: file.key,
          LastModified: file.lastModified,
        })),
        IsTruncated: index < pages.length - 1,
        NextContinuationToken: String(index + 1),
      };
    }
    if (command instanceof DeleteObjectCommand) {
      deleted.push(command.input.Key!);
      return {};
    }
    throw new Error('unexpected command');
  });
  return { s3: { send } as unknown as S3Client, send, deleted };
}

function fakeRepository(knownKeys: string[], deletedRows = 0) {
  const calls: string[] = [];
  return {
    calls,
    repository: {
      deleteOrphanImages: vi.fn(async () => {
        calls.push('deleteOrphanImages');
        return deletedRows;
      }),
      findAllStorageKeys: vi.fn(async () => {
        calls.push('findAllStorageKeys');
        return new Set(knownKeys);
      }),
    },
  };
}

describe('ImageCleanupService', () => {
  it('deletes old files without a row, and keeps the others', async () => {
    const bucket = fakeBucket([
      [
        { key: 'images/known.png', lastModified: old },
        { key: 'images/orphan.png', lastModified: old },
        { key: 'images/just-uploaded.png', lastModified: recent },
      ],
    ]);
    const { repository } = fakeRepository(['images/known.png'], 2);
    const cleanup = new ImageCleanupService(
      bucket.s3,
      config,
      repository as unknown as MediaRepository,
    );

    await expect(cleanup.run()).resolves.toEqual({
      deletedRows: 2,
      examinedFiles: 3,
      deletedFiles: 1,
    });
    expect(bucket.deleted).toEqual(['images/orphan.png']);
  });

  it('deletes the rows before reading the keys', async () => {
    const bucket = fakeBucket([[]]);
    const { repository, calls } = fakeRepository([]);
    const cleanup = new ImageCleanupService(
      bucket.s3,
      config,
      repository as unknown as MediaRepository,
    );

    await cleanup.run();

    // otherwise the files of the rows deleted now would survive this run
    expect(calls).toEqual(['deleteOrphanImages', 'findAllStorageKeys']);
  });

  it('removes rows older than 24 h only', async () => {
    const bucket = fakeBucket([[]]);
    const { repository } = fakeRepository([]);
    const cleanup = new ImageCleanupService(
      bucket.s3,
      config,
      repository as unknown as MediaRepository,
    );

    await cleanup.run();

    const [threshold] = repository.deleteOrphanImages.mock
      .calls[0] as unknown as [Date];
    const age = Date.now() - threshold.getTime();
    expect(age).toBeGreaterThanOrEqual(CLEANUP_MIN_AGE_MS);
    expect(age).toBeLessThan(CLEANUP_MIN_AGE_MS + 5_000);
  });

  it('examines every page of the listing', async () => {
    const bucket = fakeBucket([
      [{ key: 'images/a.png', lastModified: old }],
      [{ key: 'images/b.png', lastModified: old }],
      [{ key: 'images/c.png', lastModified: old }],
    ]);
    const { repository } = fakeRepository([]);
    const cleanup = new ImageCleanupService(
      bucket.s3,
      config,
      repository as unknown as MediaRepository,
    );

    const report = await cleanup.run();

    expect(report.examinedFiles).toBe(3);
    expect(bucket.deleted).toEqual([
      'images/a.png',
      'images/b.png',
      'images/c.png',
    ]);
  });

  it('only lists the images/ prefix of its own bucket', async () => {
    const bucket = fakeBucket([[]]);
    const { repository } = fakeRepository([]);
    const cleanup = new ImageCleanupService(
      bucket.s3,
      config,
      repository as unknown as MediaRepository,
    );

    await cleanup.run();

    const [listing] = bucket.send.mock.calls[0] as [ListObjectsV2Command];
    expect(listing.input).toMatchObject({
      Bucket: 'test-bucket',
      Prefix: 'images/',
    });
  });
});

describe('ImageCleanupScheduler', () => {
  const report = { deletedRows: 0, examinedFiles: 0, deletedFiles: 0 };

  function scheduler(enabled: string | undefined, run: () => Promise<unknown>) {
    return new ImageCleanupScheduler(
      { run } as unknown as ImageCleanupService,
      new ConfigService({ IMAGE_CLEANUP_ENABLED: enabled }),
    );
  }

  it.each([undefined, 'false', 'yes'])(
    'does nothing unless IMAGE_CLEANUP_ENABLED is "true" (%s)',
    async (enabled) => {
      const run = vi.fn(async () => report);

      await scheduler(enabled, run).handleCron();

      expect(run).not.toHaveBeenCalled();
    },
  );

  it('runs the cleanup when enabled', async () => {
    const run = vi.fn(async () => report);

    await scheduler('true', run).handleCron();

    expect(run).toHaveBeenCalledOnce();
  });

  it('does not start a run while the previous one is still going', async () => {
    let finish!: () => void;
    const run = vi.fn(
      () => new Promise((resolve) => (finish = () => resolve(report))),
    );
    const job = scheduler('true', run);

    const first = job.handleCron();
    await job.handleCron();
    finish();
    await first;

    expect(run).toHaveBeenCalledOnce();
  });

  it('survives a failed run, which is retried at the next hour', async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('bucket unavailable'))
      .mockResolvedValueOnce(report);
    const job = scheduler('true', run);
    vi.spyOn(job['logger'], 'error').mockImplementation(() => {});

    await expect(job.handleCron()).resolves.toBeUndefined();
    await job.handleCron();

    expect(run).toHaveBeenCalledTimes(2);
  });
});
