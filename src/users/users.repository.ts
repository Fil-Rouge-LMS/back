import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/db.module.js';
import { DRIZZLE } from '../db/db.module.js';
import { user } from '../db/schema/index.js';

export type ProfileChanges = Pick<
  typeof user.$inferInsert,
  'firstName' | 'lastName' | 'name'
>;

@Injectable()
export class UsersRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // Returns the updated row, or undefined when the user does not exist.
  async updateProfile(userId: string, changes: ProfileChanges) {
    const [updated] = await this.db
      .update(user)
      .set(changes)
      .where(eq(user.id, userId))
      .returning();
    return updated;
  }
}
