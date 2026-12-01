import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { RoleLabel } from '../common/roles.js';
import type { Database } from '../db/db.module.js';
import { DRIZZLE } from '../db/db.module.js';
import { role, user, userRole } from '../db/schema/index.js';

@Injectable()
export class AuthRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async findRoleLabels(userId: string): Promise<RoleLabel[]> {
    const rows = await this.db
      .select({ label: role.label })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.id))
      .where(eq(userRole.userId, userId));
    return rows.map((row) => row.label as RoleLabel);
  }

  async assignRole(userId: string, label: RoleLabel): Promise<void> {
    const [found] = await this.db
      .select({ id: role.id })
      .from(role)
      .where(eq(role.label, label));
    if (!found) {
      throw new Error(`Role ${label} is missing: run npm run db:seed`);
    }
    await this.db
      .insert(userRole)
      .values({ userId, roleId: found.id })
      .onConflictDoNothing();
  }

  async clearMustUpdatePassword(userId: string): Promise<void> {
    await this.db
      .update(user)
      .set({ mustUpdatePassword: false })
      .where(eq(user.id, userId));
  }

  async countRoles(): Promise<number> {
    return this.db.$count(role);
  }
}
