import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Actor } from '../../common/decorators/current-actor.decorator.js';
import type { ModulesRepository } from '../modules/modules.repository.js';
import type { LessonsRepository } from './lessons.repository.js';
import { LessonsService } from './lessons.service.js';

const IMAGE_ID = '11111111-1111-4111-8111-111111111111';
const moduleCourse = {
  courseId: 'c1',
  creatorId: 'teacher-a',
  status: 'DRAFT',
};
const owner: Actor = { id: 'teacher-a', roles: ['TEACHER'] };
const otherTeacher: Actor = { id: 'teacher-b', roles: ['TEACHER'] };
const admin: Actor = { id: 'admin', roles: ['ADMIN'] };

const input = {
  title: 'Leçon 1',
  content: {
    type: 'doc',
    content: [{ type: 'image', attrs: { imageId: IMAGE_ID } }],
  },
};

function setup(found: unknown = moduleCourse) {
  const lessonsRepository = {
    reorderLessons: vi
      .fn()
      .mockImplementation((_c: string, _m: string, ids: string[]) =>
        ids.map((id, index) => ({ id, position: index + 1 })),
      ),
    deleteLesson: vi.fn().mockResolvedValue('deleted'),
    updateLesson: vi.fn().mockImplementation((id: string, changes: object) => ({
      id,
      moduleId: 'm1',
      ...changes,
    })),
    findLessonWithCourse: vi.fn().mockResolvedValue(
      found && {
        id: 'l1',
        title: 'Leçon 1',
        moduleId: 'm1',
        courseId: 'c1',
        creatorId: 'teacher-a',
      },
    ),
    insertLessonAtEnd: vi.fn().mockImplementation((values: object) => ({
      id: 'l1',
      position: 1,
      ...values,
    })),
  };
  const modulesRepository = {
    findModuleCourse: vi.fn().mockResolvedValue(found),
  };
  const service = new LessonsService(
    lessonsRepository as unknown as LessonsRepository,
    modulesRepository as unknown as ModulesRepository,
  );
  return { service, lessonsRepository };
}

describe('LessonsService.createLesson', () => {
  it('adds the lesson with its images to a module of the caller', async () => {
    const { service, lessonsRepository } = setup();

    const created = await service.createLesson(owner, 'm1', input);

    expect(lessonsRepository.insertLessonAtEnd).toHaveBeenCalledWith(
      {
        moduleId: 'm1',
        title: 'Leçon 1',
        content: input.content,
        estimatedMinutes: null,
      },
      [IMAGE_ID],
    );
    expect(created).toMatchObject({ id: 'l1', moduleId: 'm1' });
  });

  it('lets an admin add a lesson to any module', async () => {
    const { service, lessonsRepository } = setup();

    await service.createLesson(admin, 'm1', input);

    expect(lessonsRepository.insertLessonAtEnd).toHaveBeenCalled();
  });

  it('answers 404 when the module or its course does not exist', async () => {
    const { service, lessonsRepository } = setup(null);

    await expect(
      service.createLesson(owner, 'm1', input),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(lessonsRepository.insertLessonAtEnd).not.toHaveBeenCalled();
  });

  it('refuses a module of another teacher', async () => {
    const { service, lessonsRepository } = setup();

    await expect(
      service.createLesson(otherTeacher, 'm1', input),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(lessonsRepository.insertLessonAtEnd).not.toHaveBeenCalled();
  });

  it('answers 409 when another lesson took the same position', async () => {
    const { service, lessonsRepository } = setup();
    lessonsRepository.insertLessonAtEnd.mockRejectedValue(
      Object.assign(new Error('Failed query'), { cause: { code: '23505' } }),
    );

    await expect(
      service.createLesson(owner, 'm1', input),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('lets any other database error through', async () => {
    const { service, lessonsRepository } = setup();
    const failure = new Error('connection lost');
    lessonsRepository.insertLessonAtEnd.mockRejectedValue(failure);

    await expect(service.createLesson(owner, 'm1', input)).rejects.toBe(
      failure,
    );
  });
});

describe('LessonsService.getLesson', () => {
  it('returns the lesson with its course, without the creator', async () => {
    const { service } = setup();

    const lesson = await service.getLesson(owner, 'l1');

    expect(lesson).toEqual({
      id: 'l1',
      title: 'Leçon 1',
      moduleId: 'm1',
      courseId: 'c1',
    });
  });

  it('lets an admin read a lesson of any course', async () => {
    const { service } = setup();

    await expect(service.getLesson(admin, 'l1')).resolves.toBeDefined();
  });

  it('answers 404 when the lesson or its course does not exist', async () => {
    const { service } = setup(null);

    await expect(service.getLesson(owner, 'l1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses a lesson of another teacher', async () => {
    const { service } = setup();

    await expect(service.getLesson(otherTeacher, 'l1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('LessonsService.updateLesson', () => {
  it('syncs the images when the content changes', async () => {
    const { service, lessonsRepository } = setup();

    const updated = await service.updateLesson(owner, 'l1', {
      content: input.content,
    });

    expect(lessonsRepository.updateLesson).toHaveBeenCalledWith(
      'l1',
      { title: undefined, content: input.content, estimatedMinutes: undefined },
      [IMAGE_ID],
    );
    expect(updated).toMatchObject({ id: 'l1', courseId: 'c1' });
  });

  it('leaves the images alone when the content is not sent', async () => {
    const { service, lessonsRepository } = setup();

    await service.updateLesson(owner, 'l1', { title: 'Nouveau' });

    expect(lessonsRepository.updateLesson).toHaveBeenCalledWith(
      'l1',
      expect.objectContaining({ title: 'Nouveau' }),
      undefined,
    );
  });

  it('answers 404 when the lesson does not exist', async () => {
    const { service, lessonsRepository } = setup(null);

    await expect(
      service.updateLesson(owner, 'l1', { title: 'Nouveau' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(lessonsRepository.updateLesson).not.toHaveBeenCalled();
  });

  it('refuses a lesson of another teacher', async () => {
    const { service, lessonsRepository } = setup();

    await expect(
      service.updateLesson(otherTeacher, 'l1', { title: 'Nouveau' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(lessonsRepository.updateLesson).not.toHaveBeenCalled();
  });

  it('answers 404 when the lesson is deleted before the update', async () => {
    const { service, lessonsRepository } = setup();
    lessonsRepository.updateLesson.mockResolvedValue(undefined);

    await expect(
      service.updateLesson(owner, 'l1', { title: 'Nouveau' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('LessonsService.deleteLesson', () => {
  it('deletes a lesson of a course of the caller', async () => {
    const { service, lessonsRepository } = setup();

    await service.deleteLesson(owner, 'l1');

    expect(lessonsRepository.deleteLesson).toHaveBeenCalledWith(
      'l1',
      'm1',
      'c1',
    );
  });

  it('answers 404 when the lesson does not exist', async () => {
    const { service, lessonsRepository } = setup(null);

    await expect(service.deleteLesson(owner, 'l1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(lessonsRepository.deleteLesson).not.toHaveBeenCalled();
  });

  it('refuses a lesson of another teacher', async () => {
    const { service, lessonsRepository } = setup();

    await expect(
      service.deleteLesson(otherTeacher, 'l1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(lessonsRepository.deleteLesson).not.toHaveBeenCalled();
  });

  it('answers 404 when the lesson is deleted in the meantime', async () => {
    const { service, lessonsRepository } = setup();
    lessonsRepository.deleteLesson.mockResolvedValue('not-found');

    await expect(service.deleteLesson(owner, 'l1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('answers 409 for the last lesson of a module of a published course', async () => {
    const { service, lessonsRepository } = setup();
    lessonsRepository.deleteLesson.mockResolvedValue('last-lesson');

    await expect(service.deleteLesson(owner, 'l1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('LessonsService.reorderLessons', () => {
  const order = { lessonIds: ['l2', 'l1'] };

  it('reorders the lessons of a module of the caller', async () => {
    const { service, lessonsRepository } = setup();

    const lessons = await service.reorderLessons(owner, 'm1', order);

    expect(lessonsRepository.reorderLessons).toHaveBeenCalledWith('c1', 'm1', [
      'l2',
      'l1',
    ]);
    expect(lessons).toEqual([
      { id: 'l2', position: 1 },
      { id: 'l1', position: 2 },
    ]);
  });

  it('answers 404 when the module does not exist', async () => {
    const { service, lessonsRepository } = setup(null);

    await expect(
      service.reorderLessons(owner, 'm1', order),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(lessonsRepository.reorderLessons).not.toHaveBeenCalled();
  });

  it('refuses a module of another teacher', async () => {
    const { service, lessonsRepository } = setup();

    await expect(
      service.reorderLessons(otherTeacher, 'm1', order),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(lessonsRepository.reorderLessons).not.toHaveBeenCalled();
  });

  it('answers 409 when the list is not the lessons of the module', async () => {
    const { service, lessonsRepository } = setup();
    lessonsRepository.reorderLessons.mockResolvedValue('list-changed');

    await expect(
      service.reorderLessons(owner, 'm1', order),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
