import type { Actor } from '../common/decorators/current-actor.decorator.js';

// Decided on 30 November 2026: an admin manages every course, a teacher only
// the courses they created. Modules, lessons and their images are checked
// on their parent course.
export function canManageCourse(
  actor: Actor,
  course: { creatorId: string },
): boolean {
  return actor.roles.includes('ADMIN') || course.creatorId === actor.id;
}
