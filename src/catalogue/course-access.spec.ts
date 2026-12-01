import { canManageCourse } from './course-access.js';

const course = { creatorId: 'teacher-1' };

describe('canManageCourse', () => {
  it('lets the creator manage the course', () => {
    expect(
      canManageCourse(course, { id: 'teacher-1', roles: ['TEACHER'] }),
    ).toBe(true);
  });

  it('refuses another teacher', () => {
    expect(
      canManageCourse(course, { id: 'teacher-2', roles: ['TEACHER'] }),
    ).toBe(false);
  });

  it('lets an admin manage any course', () => {
    expect(canManageCourse(course, { id: 'admin-1', roles: ['ADMIN'] })).toBe(
      true,
    );
  });
});
