import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { ElementsService } from './elements.service.js';
import { CreateElementDto } from './dto/create-element.dto.js';
import { UpdateElementDto } from './dto/update-element.dto.js';

@Controller('boards/:boardId/elements')
export class ElementsController {
  constructor(private readonly elementsService: ElementsService) {}

  @Get()
  findAll(@Param('boardId', ParseUUIDPipe) boardId: string) {
    return this.elementsService.findAll(boardId);
  }

  @Post()
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Body() dto: CreateElementDto,
  ) {
    return this.elementsService.create(boardId, dto);
  }

  @Patch(':elementId')
  update(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('elementId', ParseUUIDPipe) elementId: string,
    @Body() dto: UpdateElementDto,
  ) {
    return this.elementsService.update(boardId, elementId, dto);
  }

  @Delete(':elementId')
  remove(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('elementId', ParseUUIDPipe) elementId: string,
    @Query('participantId', ParseUUIDPipe) participantId: string,
    @Query('revision', ParseIntPipe) revision: number,
  ) {
    return this.elementsService.remove(
      boardId,
      elementId,
      participantId,
      revision,
    );
  }
}
