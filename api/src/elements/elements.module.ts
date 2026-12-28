import { Module } from '@nestjs/common';

import { ElementsController } from './elements.controller.js';
import { ElementsService } from './elements.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [RealtimeModule],
  controllers: [ElementsController],
  providers: [ElementsService],
})
export class ElementsModule {}
