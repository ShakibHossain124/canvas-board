import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';

import { HistoryService } from './history.service.js';
import { HistoryActionDto } from './dto/history-action.dto.js';

@Controller('boards/:boardId/history')
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Get()
  findAll(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Query('participantId', ParseUUIDPipe)
    participantId: string,
  ) {
    return this.historyService.findAll(boardId, participantId);
  }

  @Post('undo')
  undo(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Body() dto: HistoryActionDto,
  ) {
    return this.historyService.undo(boardId, dto);
  }

  @Post('redo')
  redo(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Body() dto: HistoryActionDto,
  ) {
    return this.historyService.redo(boardId, dto);
  }
}
