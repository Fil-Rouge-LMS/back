import type { Actor } from '../common/decorators/current-actor.decorator.js';

// A course is managed by its creator, or by any admin. Also meant for the
// modules and lessons of the course.
export function canManageCourse(
  actor: Actor,
  course: { creatorId: string },
): boolean {
  return actor.roles.includes('ADMIN') || course.creatorId === actor.id;
}
