import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthRepository } from '../auth/auth.repository.js';
import type { SessionUser } from '../common/authenticated-request.js';
import type { Actor } from '../common/decorators/current-actor.decorator.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import { CatalogueService } from './catalogue.service.js';

const course = { id: 'c1', creatorId: 'teacher-a', title: 'Cours' };
const owner: Actor = { id: 'teacher-a', roles: ['TEACHER'] };
const otherTeacher: Actor = { id: 'teacher-b', roles: ['TEACHER'] };
const admin: Actor = { id: 'admin', roles: ['ADMIN'] };

function setup(found: unknown = course, roles: string[] = []) {
  const repository = {
    insertCourse: vi
      .fn()
      .mockImplementation((values) => ({ id: 'c1', ...values })),
    findActiveCourseById: vi.fn().mockResolvedValue(found),
    listManagedCourses: vi.fn().mockResolvedValue({
      items: [course],
      total: 21,
      counts: { all: 21, published: 5, draft: 16 },
    }),
    updateCourse: vi.fn().mockResolvedValue({ ...course, title: 'Nouveau' }),
    softDeleteCourse: vi.fn().mockResolvedValue(true),
    listCatalogue: vi
      .fn()
      .mockResolvedValue({ items: [], total: 25, facets: {} }),
    findCourseProgram: vi.fn().mockResolvedValue(found),
  };
  const findRoleLabels = vi.fn().mockResolvedValue(roles);
  const service = new CatalogueService(
    repository as unknown as CatalogueRepository,
    { findRoleLabels } as unknown as AuthRepository,
  );
  return { service, repository, findRoleLabels };
}

describe('CatalogueService', () => {
  it('creates a draft owned by the caller', async () => {
    const { service, repository } = setup();

    await service.createCourse(owner, {
      title: 'Cours',
      theme: 'COMPUTER_BASICS',
      level: 'BEGINNER',
    });

    expect(repository.insertCourse).toHaveBeenCalledWith(
      expect.objectContaining({ creatorId: 'teacher-a', status: 'DRAFT' }),
    );
  });

  describe('listManagedCourses', () => {
    const query = { page: 2, limit: 10 };

    it('lists only their courses to a teacher', async () => {
      const { service, repository } = setup();

      await service.listManagedCourses(owner, query);

      expect(repository.listManagedCourses).toHaveBeenCalledWith(
        query,
        'teacher-a',
      );
    });

    it('lists every course to an admin', async () => {
      const { service, repository } = setup();

      await service.listManagedCourses(admin, query);

      expect(repository.listManagedCourses).toHaveBeenCalledWith(
        query,
        undefined,
      );
    });

    it('returns the page, the page count and the tab counts', async () => {
      const { service } = setup();

      await expect(service.listManagedCourses(owner, query)).resolves.toEqual({
        items: [course],
        total: 21,
        page: 2,
        limit: 10,
        totalPages: 3,
        counts: { all: 21, published: 5, draft: 16 },
      });
    });

    it('counts one page for an empty list', async () => {
      const { service, repository } = setup();
      repository.listManagedCourses.mockResolvedValue({
        items: [],
        total: 0,
        counts: { all: 0, published: 0, draft: 0 },
      });

      await expect(
        service.listManagedCourses(owner, { page: 1, limit: 10 }),
      ).resolves.toMatchObject({ totalPages: 1 });
    });
  });

  it.each([
    [
      'update',
      (s: CatalogueService) =>
        s.updateCourse(otherTeacher, 'c1', { title: 'x' }),
    ],
    ['delete', (s: CatalogueService) => s.deleteCourse(otherTeacher, 'c1')],
  ])('refuses to %s the course of another teacher', async (_label, call) => {
    const { service, repository } = setup();

    await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.updateCourse).not.toHaveBeenCalled();
    expect(repository.softDeleteCourse).not.toHaveBeenCalled();
  });

  it('lets an admin update any course', async () => {
    const { service, repository } = setup();

    await expect(
      service.updateCourse(admin, 'c1', { title: 'Nouveau' }),
    ).resolves.toMatchObject({ title: 'Nouveau' });
    expect(repository.updateCourse).toHaveBeenCalledWith('c1', {
      title: 'Nouveau',
    });
  });

  it('soft-deletes the course of its owner', async () => {
    const { service, repository } = setup();

    await service.deleteCourse(owner, 'c1');

    expect(repository.softDeleteCourse).toHaveBeenCalledWith('c1');
  });

  it('answers 404 when the course is deleted in the meantime', async () => {
    const { service, repository } = setup();
    repository.softDeleteCourse.mockResolvedValue(false);

    await expect(service.deleteCourse(owner, 'c1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns the pagination with the page count', async () => {
    const { service, repository } = setup();
    const query = { page: 2, limit: 12 };

    await expect(service.browseCatalogue(query)).resolves.toMatchObject({
      total: 25,
      page: 2,
      limit: 12,
      totalPages: 3,
    });
    expect(repository.listCatalogue).toHaveBeenCalledWith(query);
  });

  it('counts one page for an empty catalogue', async () => {
    const { service, repository } = setup();
    repository.listCatalogue.mockResolvedValue({
      items: [],
      total: 0,
      facets: {},
    });

    await expect(
      service.browseCatalogue({ page: 1, limit: 12 }),
    ).resolves.toMatchObject({ totalPages: 1 });
  });

  describe('getCourseProgram', () => {
    const user = (id: string) => ({ id }) as SessionUser;
    const draft = { ...course, status: 'DRAFT', visibility: 'PUBLIC' };
    const listed = { ...course, status: 'PUBLISHED', visibility: 'PUBLIC' };

    it('shows a published and public course to a visitor', async () => {
      const { service } = setup(listed);

      await expect(service.getCourseProgram(undefined, 'c1')).resolves.toBe(
        listed,
      );
    });

    it.each([
      ['a draft', draft],
      ['a private course', { ...listed, visibility: 'PRIVATE' }],
      ['an archived course', { ...listed, status: 'ARCHIVED' }],
    ])('hides %s from a visitor with 404', async (_label, found) => {
      const { service } = setup(found);

      await expect(
        service.getCourseProgram(undefined, 'c1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('shows a draft to its creator without reading the roles', async () => {
      const { service, findRoleLabels } = setup(draft);

      await expect(
        service.getCourseProgram(user('teacher-a'), 'c1'),
      ).resolves.toBe(draft);
      expect(findRoleLabels).not.toHaveBeenCalled();
    });

    it('shows a draft to an admin', async () => {
      const { service } = setup(draft, ['ADMIN']);

      await expect(service.getCourseProgram(user('admin'), 'c1')).resolves.toBe(
        draft,
      );
    });

    it('hides a draft from another teacher with 404', async () => {
      const { service } = setup(draft, ['TEACHER']);

      await expect(
        service.getCourseProgram(user('teacher-b'), 'c1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('answers 404 for a missing or deleted course', async () => {
      const { service } = setup(null);

      await expect(
        service.getCourseProgram(user('admin'), 'c1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
