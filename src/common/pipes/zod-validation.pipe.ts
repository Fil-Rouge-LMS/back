import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

// Validates a request body against a Zod schema and returns the parsed value
// (trimmed strings, defaults...). On failure, answers 400 in JSend "fail"
// format, with one message per field: { status: 'fail', data: { title: '...' } }
// Usage: @Body(new ZodValidationPipe(schema)) body: Type
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }

    const data: Record<string, string> = {};
    for (const issue of result.error.issues) {
      // nested fields are joined with dots; errors on the whole body go
      // under "body". Keep the first message of each field.
      const field = issue.path.join('.') || 'body';
      data[field] ??= issue.message;
    }
    throw new BadRequestException({ status: 'fail', data });
  }
}
