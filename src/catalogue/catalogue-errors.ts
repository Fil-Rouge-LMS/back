import { ForbiddenException, NotFoundException } from '@nestjs/common';

// Answers shared by the module and lesson routes. The messages are shown to
// users: in French.
export function moduleNotFound() {
  return new NotFoundException({
    status: 'fail',
    data: { message: 'Module introuvable.' },
  });
}

export function lessonNotFound() {
  return new NotFoundException({
    status: 'fail',
    data: { message: 'Leçon introuvable.' },
  });
}

export function notYourCourse() {
  return new ForbiddenException({
    status: 'fail',
    data: { message: 'Vous ne pouvez gérer que vos propres cours.' },
  });
}
