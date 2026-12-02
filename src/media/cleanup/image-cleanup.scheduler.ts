import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ImageCleanupService } from './image-cleanup.service.js';

// Runs the cleanup inside the API. Every hour rather than once a day: on
// Render's free plan the API sleeps when nobody uses it, and a job planned
// at a fixed time would rarely find it awake. A run that finds nothing to
// delete only costs one listing of the bucket.
@Injectable()
export class ImageCleanupScheduler {
  private readonly logger = new Logger(ImageCleanupScheduler.name);
  private readonly enabled: boolean;
  private running = false;

  constructor(
    private readonly cleanup: ImageCleanupService,
    config: ConfigService,
  ) {
    // Opt-in: the job deletes files, so it only runs where it was turned on
    // explicitly, with the database that matches the bucket.
    this.enabled = config.get<string>('IMAGE_CLEANUP_ENABLED') === 'true';
  }

  @Cron(CronExpression.EVERY_HOUR)
  async handleCron() {
    // a slow run must not overlap with the next one
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      const report = await this.cleanup.run();
      this.logger.log(
        `Image cleanup: ${report.deletedRows} row(s) and ` +
          `${report.deletedFiles}/${report.examinedFiles} file(s) deleted`,
      );
    } catch (error) {
      // a failed run is retried at the next hour; it must not stop the API
      this.logger.error('Image cleanup failed', error);
    } finally {
      this.running = false;
    }
  }
}
