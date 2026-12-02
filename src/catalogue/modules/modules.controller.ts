import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  type Actor,
  CurrentActor,
} from '../../common/decorators/current-actor.decorator.js';
import { RequireRoles } from '../../common/decorators/require-roles.decorator.js';
import { parseUuid } from '../../common/pipes/parse-uuid.pipe.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  createModuleSchema,
  type CreateModuleInput,
  reorderModulesSchema,
  type ReorderModulesInput,
  updateModuleSchema,
  type UpdateModuleInput,
} from './module.schemas.js';
import { ModulesService } from './modules.service.js';

// Modules of a course. The role is checked by @RequireRoles, the ownership of
// the course by ModulesService.
@Controller('catalogue')
@RequireRoles('ADMIN', 'TEACHER')
export class ModulesController {
  constructor(private readonly modulesService: ModulesService) {}

  @Post('courses/:courseId/modules')
  async createModule(
    @CurrentActor() actor: Actor,
    @Param('courseId', parseUuid('courseId')) courseId: string,
    @Body(new ZodValidationPipe(createModuleSchema)) input: CreateModuleInput,
  ) {
    return {
      status: 'success',
      data: await this.modulesService.createModule(actor, courseId, input),
    };
  }

  // Static segment "order": no conflict with a module id, which is under
  // /catalogue/modules/:moduleId, not under /courses/:courseId/modules.
  @Put('courses/:courseId/modules/order')
  async reorderModules(
    @CurrentActor() actor: Actor,
    @Param('courseId', parseUuid('courseId')) courseId: string,
    @Body(new ZodValidationPipe(reorderModulesSchema))
    input: ReorderModulesInput,
  ) {
    return {
      status: 'success',
      data: await this.modulesService.reorderModules(actor, courseId, input),
    };
  }

  @Patch('modules/:moduleId')
  async updateModule(
    @CurrentActor() actor: Actor,
    @Param('moduleId', parseUuid('moduleId')) moduleId: string,
    @Body(new ZodValidationPipe(updateModuleSchema)) input: UpdateModuleInput,
  ) {
    return {
      status: 'success',
      data: await this.modulesService.updateModule(actor, moduleId, input),
    };
  }

  @Delete('modules/:moduleId')
  @HttpCode(200)
  async deleteModule(
    @CurrentActor() actor: Actor,
    @Param('moduleId', parseUuid('moduleId')) moduleId: string,
  ) {
    await this.modulesService.deleteModule(actor, moduleId);
    return { status: 'success', data: null };
  }
}
