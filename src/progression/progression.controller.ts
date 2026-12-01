import { Controller } from '@nestjs/common';
import { ProgressionService } from './progression.service.js';

@Controller('progression')
export class ProgressionController {
  constructor(private readonly progressionService: ProgressionService) {}
}
