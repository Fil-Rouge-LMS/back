import { canManageCourse } from './course-access.js';

const course = { creatorId: 'teacher-a' };

describe('canManageCourse', () => {
  it('lets the creator manage the course', () => {
    expect(
      canManageCourse({ id: 'teacher-a', roles: ['TEACHER'] }, course),
    ).toBe(true);
  });

  it('refuses another teacher', () => {
    expect(
      canManageCourse({ id: 'teacher-b', roles: ['TEACHER'] }, course),
    ).toBe(false);
  });

  it('lets any admin manage the course', () => {
    expect(canManageCourse({ id: 'admin', roles: ['ADMIN'] }, course)).toBe(
      true,
    );
  });
});
