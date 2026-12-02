import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogueController } from './catalogue.controller.js';
import { CatalogueRepository } from './catalogue.repository.js';
import { CatalogueService } from './catalogue.service.js';
import { LessonsController } from './lessons/lessons.controller.js';
import { LessonsRepository } from './lessons/lessons.repository.js';
import { LessonsService } from './lessons/lessons.service.js';
import { ModulesController } from './modules/modules.controller.js';
import { ModulesRepository } from './modules/modules.repository.js';
import { ModulesService } from './modules/modules.service.js';

@Module({
  // AuthRepository: the roles of a signed-in reader of a course page
  imports: [AuthModule],
  controllers: [CatalogueController, ModulesController, LessonsController],
  providers: [
    CatalogueService,
    CatalogueRepository,
    ModulesService,
    ModulesRepository,
    LessonsService,
    LessonsRepository,
  ],
  exports: [CatalogueService],
})
export class CatalogueModule {}
