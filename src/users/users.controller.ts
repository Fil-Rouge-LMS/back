import { Controller, Get } from '@nestjs/common';
import type { SessionUser } from '../common/authenticated-request.js';
import { AllowPendingPasswordChange } from '../common/decorators/allow-pending-password-change.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // Open during a pending password change: the front reads mustUpdatePassword
  // here to show the password screen.
  @Get('me')
  @AllowPendingPasswordChange()
  async getMe(@CurrentUser() user: SessionUser) {
    return {
      status: 'success',
      data: await this.usersService.getProfile(user),
    };
  }
}
