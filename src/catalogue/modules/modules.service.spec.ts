import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Actor } from '../../common/decorators/current-actor.decorator.js';
import type { CatalogueRepository } from '../catalogue.repository.js';
import type { ModulesRepository } from './modules.repository.js';
import { ModulesService } from './modules.service.js';

const course = { id: 'c1', courseId: 'c1', creatorId: 'teacher-a' };
const owner: Actor = { id: 'teacher-a', roles: ['TEACHER'] };
const otherTeacher: Actor = { id: 'teacher-b', roles: ['TEACHER'] };
const admin: Actor = { id: 'admin', roles: ['ADMIN'] };

function setup(found: unknown = course, moduleCourse: unknown = course) {
  const modulesRepository = {
    findModuleCourse: vi.fn().mockResolvedValue(moduleCourse),
    deleteModule: vi.fn().mockResolvedValue('deleted'),
    reorderModules: vi
      .fn()
      .mockImplementation((_courseId: string, ids: string[]) =>
        ids.map((id, index) => ({ id, position: index + 1 })),
      ),
    updateModule: vi.fn().mockImplementation((id: string, changes: object) => ({
      id,
      ...changes,
    })),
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

describe('ModulesService.updateModule', () => {
  it('renames a module of a course of the caller', async () => {
    const { service, modulesRepository } = setup();

    const updated = await service.updateModule(owner, 'm1', {
      title: 'Nouveau titre',
    });

    expect(modulesRepository.updateModule).toHaveBeenCalledWith('m1', {
      title: 'Nouveau titre',
    });
    expect(updated).toMatchObject({ id: 'm1', title: 'Nouveau titre' });
  });

  it('lets an admin rename a module of any course', async () => {
    const { service, modulesRepository } = setup();

    await service.updateModule(admin, 'm1', { title: 'Nouveau titre' });

    expect(modulesRepository.updateModule).toHaveBeenCalled();
  });

  it('answers 404 when the module or its course does not exist', async () => {
    const { service, modulesRepository } = setup(course, null);

    await expect(
      service.updateModule(owner, 'm1', { title: 'Nouveau titre' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(modulesRepository.updateModule).not.toHaveBeenCalled();
  });

  it('refuses a module of another teacher', async () => {
    const { service, modulesRepository } = setup();

    await expect(
      service.updateModule(otherTeacher, 'm1', { title: 'Nouveau titre' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modulesRepository.updateModule).not.toHaveBeenCalled();
  });

  it('answers 404 when the module is deleted before the update', async () => {
    const { service, modulesRepository } = setup();
    modulesRepository.updateModule.mockResolvedValue(undefined);

    await expect(
      service.updateModule(owner, 'm1', { title: 'Nouveau titre' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ModulesService.deleteModule', () => {
  it('deletes a module of a course of the caller', async () => {
    const { service, modulesRepository } = setup();

    await service.deleteModule(owner, 'm1');

    expect(modulesRepository.deleteModule).toHaveBeenCalledWith('m1', 'c1');
  });

  it('lets an admin delete a module of any course', async () => {
    const { service, modulesRepository } = setup();

    await service.deleteModule(admin, 'm1');

    expect(modulesRepository.deleteModule).toHaveBeenCalled();
  });

  it('answers 404 when the module or its course does not exist', async () => {
    const { service, modulesRepository } = setup(course, null);

    await expect(service.deleteModule(owner, 'm1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(modulesRepository.deleteModule).not.toHaveBeenCalled();
  });

  it('refuses a module of another teacher', async () => {
    const { service, modulesRepository } = setup();

    await expect(
      service.deleteModule(otherTeacher, 'm1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modulesRepository.deleteModule).not.toHaveBeenCalled();
  });

  it('answers 404 when the module is deleted in the meantime', async () => {
    const { service, modulesRepository } = setup();
    modulesRepository.deleteModule.mockResolvedValue('not-found');

    await expect(service.deleteModule(owner, 'm1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('answers 409 for the last module of a published course', async () => {
    const { service, modulesRepository } = setup();
    modulesRepository.deleteModule.mockResolvedValue('last-module');

    await expect(service.deleteModule(owner, 'm1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('ModulesService.reorderModules', () => {
  const input = { moduleIds: ['m2', 'm1'] };

  it('reorders the modules of a course of the caller', async () => {
    const { service, modulesRepository } = setup();

    const modules = await service.reorderModules(owner, 'c1', input);

    expect(modulesRepository.reorderModules).toHaveBeenCalledWith('c1', [
      'm2',
      'm1',
    ]);
    expect(modules).toEqual([
      { id: 'm2', position: 1 },
      { id: 'm1', position: 2 },
    ]);
  });

  it('lets an admin reorder the modules of any course', async () => {
    const { service, modulesRepository } = setup();

    await service.reorderModules(admin, 'c1', input);

    expect(modulesRepository.reorderModules).toHaveBeenCalled();
  });

  it('answers 404 when the course does not exist or was deleted', async () => {
    const { service, modulesRepository } = setup(null);

    await expect(
      service.reorderModules(owner, 'c1', input),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(modulesRepository.reorderModules).not.toHaveBeenCalled();
  });

  it('refuses the course of another teacher', async () => {
    const { service, modulesRepository } = setup();

    await expect(
      service.reorderModules(otherTeacher, 'c1', input),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modulesRepository.reorderModules).not.toHaveBeenCalled();
  });

  it('answers 409 when the list is not the modules of the course', async () => {
    const { service, modulesRepository } = setup();
    modulesRepository.reorderModules.mockResolvedValue('list-changed');

    await expect(
      service.reorderModules(owner, 'c1', input),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
