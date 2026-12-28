import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ParticipantsModule } from './participants/participants.module.js';
import { BoardsModule } from './boards/boards.module.js';
import { ElementsModule } from './elements/elements.module.js';
import { HistoryModule } from './history/history.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';

@Module({
  imports: [PrismaModule, ParticipantsModule, BoardsModule, ElementsModule, HistoryModule, RealtimeModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
