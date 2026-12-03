import { NotFoundException } from '@nestjs/common';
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

describe('UsersService.updateProfile', () => {
  // the user read from the session by SessionGuard
  const user = {
    id: 'u1',
    name: 'Ada Lovelace',
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    emailVerified: true,
    image: null,
    mustUpdatePassword: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as SessionUser;

  // Builds the service with fake repositories. By default, the fake
  // updateProfile returns the user with the changes applied.
  function setup() {
    const updateProfile = vi.fn((_id: string, changes: object) =>
      Promise.resolve({ ...user, ...changes }),
    );
    const findRoleLabels = vi.fn().mockResolvedValue(['STUDENT']);
    const service = new UsersService(
      { updateProfile } as unknown as UsersRepository,
      {} as MailService,
      { findRoleLabels } as unknown as AuthRepository,
    );
    return { service, updateProfile };
  }

  it('keeps the last name when only the first name is sent', async () => {
    const { service, updateProfile } = setup();

    const profile = await service.updateProfile(user, { firstName: 'Grace' });

    expect(updateProfile).toHaveBeenCalledWith('u1', {
      firstName: 'Grace',
      lastName: 'Lovelace',
      name: 'Grace Lovelace',
    });
    expect(profile).toMatchObject({
      firstName: 'Grace',
      lastName: 'Lovelace',
      name: 'Grace Lovelace',
      roles: ['STUDENT'],
    });
  });

  it('keeps the first name when only the last name is sent', async () => {
    const { service, updateProfile } = setup();

    const profile = await service.updateProfile(user, { lastName: 'Newlove' });

    expect(updateProfile).toHaveBeenCalledWith('u1', {
      firstName: 'Ada',
      lastName: 'Newlove',
      name: 'Ada Newlove',
    });
    expect(profile).toMatchObject({
      firstName: 'Ada',
      lastName: 'Newlove',
      name: 'Ada Newlove',
      roles: ['STUDENT'],
    });
  });

  it('changes the last name and first name when both are sent', async () => {
    const { service, updateProfile } = setup();

    const profile = await service.updateProfile(user, {
      firstName: 'Grace',
      lastName: 'Newlove',
    });

    expect(updateProfile).toHaveBeenCalledWith('u1', {
      firstName: 'Grace',
      lastName: 'Newlove',
      name: 'Grace Newlove',
    });
    expect(profile).toMatchObject({
      firstName: 'Grace',
      lastName: 'Newlove',
      name: 'Grace Newlove',
      roles: ['STUDENT'],
    });
  });

  it('throws a NotFoundException when the account no longer exists', async () => {
    const { service, updateProfile } = setup();

    // Only this call returns undefined (not required here: setup() creates a new mock per test).
    updateProfile.mockResolvedValueOnce(undefined as never);

    await expect(
      service.updateProfile(user, { firstName: 'Grace' }),
    ).rejects.toThrow(NotFoundException);
  });
});
