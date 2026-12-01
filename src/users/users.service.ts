import { Injectable } from '@nestjs/common';
import { AuthRepository } from '../auth/auth.repository.js';
import type { SessionUser } from '../common/authenticated-request.js';
import { MailService } from '../mail/mail.service.js';
import { UsersRepository } from './users.repository.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly mailService: MailService,
    private readonly authRepository: AuthRepository,
  ) {}

  async getProfile(user: SessionUser) {
    return {
      id: user.id,
      name: user.name,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      image: user.image ?? null,
      mustUpdatePassword: user.mustUpdatePassword,
      roles: await this.authRepository.findRoleLabels(user.id),
    };
  }
}
