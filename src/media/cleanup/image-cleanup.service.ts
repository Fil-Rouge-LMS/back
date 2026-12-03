import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaRepository } from '../media.repository.js';
import { S3_CLIENT } from '../s3.provider.js';

// See .doc/decision-nettoyage-images-r2.md. The browser uploads the file
// before the API records its row, so a recent file without a row is not
// necessarily an orphan: only files and rows older than this are removed.
export const CLEANUP_MIN_AGE_MS = 24 * 60 * 60 * 1000;

// Only this prefix is examined: the files of the application, as built by
// MediaService.createUploadUrl. Anything else in the bucket is left alone.
const IMAGE_PREFIX = 'images/';

export type CleanupReport = {
  deletedRows: number;
  examinedFiles: number;
  deletedFiles: number;
};

@Injectable()
export class ImageCleanupService {
  private readonly bucket: string;

  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    config: ConfigService,
    private readonly mediaRepository: MediaRepository,
  ) {
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
  }

  // The order matters: the files of the rows deleted at step 1 have no row
  // any more, so step 2 of the same run deletes them.
  async run(minAgeMs = CLEANUP_MIN_AGE_MS): Promise<CleanupReport> {
    const threshold = new Date(Date.now() - minAgeMs);

    // 1. orphan rows (for example a cover that was replaced)
    const deletedRows =
      await this.mediaRepository.deleteOrphanImages(threshold);

    // 2. files without a row. The keys are read after step 1, and only
    // files older than the threshold are candidates: a file uploaded during
    // this run is recent, so it is never deleted.
    const knownKeys = await this.mediaRepository.findAllStorageKeys();
    let examinedFiles = 0;
    let deletedFiles = 0;
    for await (const file of this.listImageFiles()) {
      examinedFiles++;
      if (knownKeys.has(file.key) || file.lastModified >= threshold) {
        continue;
      }
      // One request per file: DeleteObjects (batch) requires a checksum that
      // not every S3-compatible provider accepts, and volumes are small.
      await this.s3.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: file.key }),
      );
      deletedFiles++;
    }

    return { deletedRows, examinedFiles, deletedFiles };
  }

  // A listing returns at most 1000 files: follow the continuation token
  // until the last page, otherwise some files would never be examined.
  private async *listImageFiles() {
    let continuationToken: string | undefined;
    do {
      const page = await this.s3.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: IMAGE_PREFIX,
          ContinuationToken: continuationToken,
        }),
      );
      for (const object of page.Contents ?? []) {
        if (object.Key && object.LastModified) {
          yield { key: object.Key, lastModified: object.LastModified };
        }
      }
      continuationToken = page.IsTruncated
        ? page.NextContinuationToken
        : undefined;
    } while (continuationToken);
  }
}
