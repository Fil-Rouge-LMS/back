import type { RoleLabel } from '../common/roles.js';

export type Actor = { id: string; roles: RoleLabel[] };

// Decided on 30 November 2026: an admin manages every course, a teacher only
// the courses they created. Modules, lessons and their images are checked
// on their parent course.
export function canManageCourse(
  course: { creatorId: string },
  actor: Actor,
): boolean {
  return actor.roles.includes('ADMIN') || course.creatorId === actor.id;
}
