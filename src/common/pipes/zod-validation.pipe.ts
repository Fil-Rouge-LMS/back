import { BadRequestException, Injectable } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

// Validates a @Body() or @Query() against a Zod schema and returns the parsed
// value (trimmed strings, defaults...). On failure, answers 400 in JSend "fail"
// format, with one message per field: { status: 'fail', data: { title: '...' } }
// Errors that concern the whole object (refine, empty body) go under "body".
// Usage: @Body(new ZodValidationPipe(schema)) body: Type
@Injectable()
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }

    const data: Record<string, string> = {};
    for (const issue of result.error.issues) {
      // strictObject reports unknown fields at the root: name each of them
      const keys =
        issue.code === 'unrecognized_keys'
          ? issue.keys
          : [issue.path.join('.') || 'body'];
      for (const key of keys) {
        // keep the first message of each field
        data[key] ??= issue.message;
      }
    }
    throw new BadRequestException({ status: 'fail', data });
  }
}
