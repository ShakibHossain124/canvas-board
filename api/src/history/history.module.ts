import { Module } from '@nestjs/common';

import { HistoryController } from './history.controller.js';
import { HistoryService } from './history.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [RealtimeModule],
  controllers: [HistoryController],
  providers: [HistoryService],
})
export class HistoryModule {}
