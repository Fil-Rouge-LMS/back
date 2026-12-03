import { Body, Controller, Get, Patch } from '@nestjs/common';
import type { SessionUser } from '../common/authenticated-request.js';
import { AllowPendingPasswordChange } from '../common/decorators/allow-pending-password-change.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { UsersService } from './users.service.js';
import { updateProfileSchema } from '../schemas/user.schema.js';
import type { UpdateProfileInput } from '../schemas/user.schema.js';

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

  // No @AllowPendingPasswordChange(): a temporary password must be replaced first.
  @Patch('me')
  async updateMe(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ) {
    return {
      status: 'success',
      data: await this.usersService.updateProfile(user, body),
    };
  }
}
