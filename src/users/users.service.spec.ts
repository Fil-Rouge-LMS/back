import type { AuthRepository } from '../auth/auth.repository.js';
import type { SessionUser } from '../common/authenticated-request.js';
import type { MailService } from '../mail/mail.service.js';
import type { UsersRepository } from './users.repository.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  it('getProfile returns the public fields and the roles', async () => {
    const findRoleLabels = vi.fn().mockResolvedValue(['TEACHER']);
    const service = new UsersService(
      {} as UsersRepository,
      {} as MailService,
      { findRoleLabels } as unknown as AuthRepository,
    );

    const profile = await service.getProfile({
      id: 'u1',
      name: 'Ada Lovelace',
      firstName: 'Ada',
      lastName: 'Lovelace',
      mustUpdatePassword: false,
      email: 'ada@example.com',
      emailVerified: true,
      image: undefined,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as SessionUser);

    expect(profile).toEqual({
      id: 'u1',
      name: 'Ada Lovelace',
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      image: null,
      mustUpdatePassword: false,
      roles: ['TEACHER'],
    });
    expect(findRoleLabels).toHaveBeenCalledWith('u1');
  });
});
