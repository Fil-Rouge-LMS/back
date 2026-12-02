import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Actor } from '../../common/decorators/current-actor.decorator.js';
import type { CatalogueRepository } from '../catalogue.repository.js';
import type { ModulesRepository } from './modules.repository.js';
import { ModulesService } from './modules.service.js';

const course = { id: 'c1', creatorId: 'teacher-a' };
const owner: Actor = { id: 'teacher-a', roles: ['TEACHER'] };
const otherTeacher: Actor = { id: 'teacher-b', roles: ['TEACHER'] };
const admin: Actor = { id: 'admin', roles: ['ADMIN'] };

function setup(found: unknown = course) {
  const modulesRepository = {
    insertModuleAtEnd: vi
      .fn()
      .mockImplementation((courseId: string, title: string) => ({
        id: 'm1',
        courseId,
        title,
        position: 1,
      })),
  };
  const catalogueRepository = {
    findActiveCourseById: vi.fn().mockResolvedValue(found),
  };
  const service = new ModulesService(
    modulesRepository as unknown as ModulesRepository,
    catalogueRepository as unknown as CatalogueRepository,
  );
  return { service, modulesRepository };
}

describe('ModulesService.createModule', () => {
  it('adds the module to a course of the caller', async () => {
    const { service, modulesRepository } = setup();

    const created = await service.createModule(owner, 'c1', {
      title: 'Module 1',
    });

    expect(modulesRepository.insertModuleAtEnd).toHaveBeenCalledWith(
      'c1',
      'Module 1',
    );
    expect(created).toMatchObject({ courseId: 'c1', title: 'Module 1' });
  });

  it('lets an admin add a module to any course', async () => {
    const { service, modulesRepository } = setup();

    await service.createModule(admin, 'c1', { title: 'Module 1' });

    expect(modulesRepository.insertModuleAtEnd).toHaveBeenCalled();
  });

  it('answers 404 when the course does not exist or was deleted', async () => {
    // null, not undefined: undefined would trigger the default parameter
    const { service, modulesRepository } = setup(null);

    await expect(
      service.createModule(owner, 'c1', { title: 'Module 1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(modulesRepository.insertModuleAtEnd).not.toHaveBeenCalled();
  });

  it('refuses the course of another teacher', async () => {
    const { service, modulesRepository } = setup();

    await expect(
      service.createModule(otherTeacher, 'c1', { title: 'Module 1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modulesRepository.insertModuleAtEnd).not.toHaveBeenCalled();
  });

  it('answers 409 when another module took the same position', async () => {
    const { service, modulesRepository } = setup();
    // shape of the error thrown by Drizzle around the pg driver error
    modulesRepository.insertModuleAtEnd.mockRejectedValue(
      Object.assign(new Error('Failed query'), { cause: { code: '23505' } }),
    );

    await expect(
      service.createModule(owner, 'c1', { title: 'Module 1' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('lets any other database error through', async () => {
    const { service, modulesRepository } = setup();
    const failure = new Error('connection lost');
    modulesRepository.insertModuleAtEnd.mockRejectedValue(failure);

    await expect(
      service.createModule(owner, 'c1', { title: 'Module 1' }),
    ).rejects.toBe(failure);
  });
});
