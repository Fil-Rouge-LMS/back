import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AuthRepository } from '../auth/auth.repository.js';
import { canManageCourse } from '../catalogue/course-access.js';
import type { Image } from '../db/schema/index.js';
import {
  IMAGE_EXTENSIONS,
  type RegisterImageRequest,
  type UploadUrlRequest,
} from '../schemas/media.schema.js';
import { MediaRepository } from './media.repository.js';
import { S3_CLIENT } from './s3.provider.js';

// Long enough to upload 5 MB on a slow connection, short enough that a
// leaked URL is quickly useless.
export const UPLOAD_URL_TTL_SECONDS = 5 * 60;

// The bucket is private: an image is read through a signed URL, valid 1 h.
export const READ_URL_TTL_SECONDS = 60 * 60;

export type UploadUrl = {
  uploadUrl: string;
  key: string;
  expiresIn: number;
};

// Signs the upload and read URLs, and records the uploaded images.
@Injectable()
export class MediaService {
  private readonly bucket: string;

  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    config: ConfigService,
    private readonly mediaRepository: MediaRepository,
    private readonly authRepository: AuthRepository,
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

  // Step 2 of an upload: once the file is in the bucket, record its row.
  // Checks go from the cheapest (database) to the slowest (bucket).
  async registerImage(
    { key, alt, lessonId }: RegisterImageRequest,
    userId: string,
  ): Promise<Image> {
    if (lessonId) {
      await this.assertCanEditLesson(lessonId, userId);
    }

    if (!(await this.fileExists(key))) {
      throw new BadRequestException({
        status: 'fail',
        data: {
          key: "Fichier introuvable : envoyez l'image avant de l'enregistrer.",
        },
      });
    }

    const created = await this.mediaRepository.insertImage({
      storageKey: key,
      alt,
      lessonId: lessonId ?? null,
    });
    if (!created) {
      throw new ConflictException({
        status: 'fail',
        data: { key: 'Cette image est déjà enregistrée.' },
      });
    }
    return created;
  }

  // Signed URL to read an image. The URL is built on each call: nothing
  // is stored, so changing the bucket or the provider needs no migration.
  async getImageUrl(id: string): Promise<string> {
    const key = await this.mediaRepository.findImageKey(id);
    if (!key) {
      throw new NotFoundException({
        status: 'fail',
        data: { message: 'Image introuvable.' },
      });
    }
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: READ_URL_TTL_SECONDS },
    );
  }

  // Same rule as the lesson itself: the creator of the course, or an admin.
  private async assertCanEditLesson(lessonId: string, userId: string) {
    const lessonCourse = await this.mediaRepository.findLessonCourse(lessonId);
    if (!lessonCourse) {
      throw new NotFoundException({
        status: 'fail',
        data: { lessonId: 'Leçon introuvable.' },
      });
    }

    const roles = await this.authRepository.findRoleLabels(userId);
    if (!canManageCourse({ id: userId, roles }, lessonCourse)) {
      throw new ForbiddenException({
        status: 'fail',
        data: { message: "Vous n'avez pas accès à cette leçon." },
      });
    }
  }

  // HEAD reads the metadata of a file without downloading it.
  private async fileExists(key: string): Promise<boolean> {
    try {
      await this.s3.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return true;
    } catch (error) {
      // 404: the file is not in the bucket. Any other error (network,
      // credentials) is a server problem and must not look like a 400.
      const status = (error as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (status === 404) {
        return false;
      }
      throw error;
    }
  }
}
