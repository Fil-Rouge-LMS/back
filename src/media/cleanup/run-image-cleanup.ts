// Runs the image cleanup once, by hand: npm run media:cleanup
// Runs from the compiled code (dist/): NestJS injection needs the decorator
// metadata that tsc emits and tsx does not. In the Docker image:
// node dist/media/cleanup/run-image-cleanup.js
// Optional: --min-age-minutes=N lowers the 24 h threshold, to try the cleanup
// on files just uploaded (development bucket only).
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../app.module.js';
import {
  CLEANUP_MIN_AGE_MS,
  ImageCleanupService,
} from './image-cleanup.service.js';

const option = process.argv.find((arg) => arg.startsWith('--min-age-minutes='));
const minAgeMs = option
  ? Number(option.split('=')[1]) * 60 * 1000
  : CLEANUP_MIN_AGE_MS;
if (!Number.isFinite(minAgeMs) || minAgeMs < 0) {
  throw new Error('--min-age-minutes must be a positive number');
}

// An application context starts the modules without the HTTP server.
const app = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error', 'warn'],
});
try {
  console.log(
    `Cleaning bucket ${process.env.S3_BUCKET}, files and rows older than ` +
      `${minAgeMs / 60000} min`,
  );
  const report = await app.get(ImageCleanupService).run(minAgeMs);
  console.log(report);
} finally {
  await app.close();
}
