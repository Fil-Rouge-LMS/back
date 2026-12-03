import { Injectable, NotFoundException } from '@nestjs/common';
import { buildFullName } from '../auth/auth.factory.js';
import { AuthRepository } from '../auth/auth.repository.js';
import type { SessionUser } from '../common/authenticated-request.js';
import { MailService } from '../mail/mail.service.js';
import type { UpdateProfileInput } from '../schemas/user.schema.js';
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

  // `input` is validated by updateProfileSchema (at least one field, names
  // trimmed and not empty).
  async updateProfile(user: SessionUser, input: UpdateProfileInput) {
    // Missing fields keep their current value; `name` is rebuilt from both
    // so that the three fields stay consistent (see auth.factory.ts).
    const { firstName, lastName, name } = buildFullName({
      firstName: input.firstName ?? user.firstName,
      lastName: input.lastName ?? user.lastName,
    });

    const updated = await this.usersRepository.updateProfile(user.id, {
      firstName,
      lastName,
      name,
    });
    if (!updated) {
      throw new NotFoundException({
        status: 'fail',
        data: { message: 'Utilisateur introuvable.' },
      });
    }

    return this.getProfile(updated);
  }
}
