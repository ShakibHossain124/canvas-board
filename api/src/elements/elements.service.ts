import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

import { CreateElementDto } from './dto/create-element.dto.js';
import { UpdateElementDto } from './dto/update-element.dto.js';

@Injectable()
export class ElementsService {
  constructor(private readonly prisma: PrismaService) {}

  private getElementName(type: string) {
    const names: Record<string, string> = {
      rectangle: 'rectangle',
      circle: 'circle',
      line: 'line',
      text: 'text',
    };

    return names[type] ?? 'object';
  }

  private getUpdateTitle(
    type: string,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ) {
    const name = this.getElementName(type);

    if (before.x !== after.x || before.y !== after.y) {
      return `Move ${name}`;
    }

    if (before.fill !== after.fill || before.stroke !== after.stroke) {
      return `Change ${name} color`;
    }

    return `Edit ${name}`;
  }

  // Verify board membership before modifying anything.
  private async ensureMembership(boardId: string, participantId: string) {
    const membership = await this.prisma.boardMember.findUnique({
      where: {
        boardId_participantId: {
          boardId,
          participantId,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException(
        'You must join this board before modifying it.',
      );
    }
  }

  // Clear the participant's previous redo history
  // when they perform a new drawing operation.
  private async clearRedoStack(
    tx: Prisma.TransactionClient,
    boardId: string,
    participantId: string,
  ) {
    await tx.boardAction.updateMany({
      where: {
        boardId,
        actorId: participantId,
        type: {
          in: ['CREATE', 'UPDATE', 'DELETE'],
        },
        status: 'UNDONE',
        redoAvailable: true,
      },
      data: {
        redoAvailable: false,
      },
    });
  }

  // Return only active drawing objects.
  async findAll(boardId: string) {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: { id: true },
    });

    if (!board) {
      throw new NotFoundException('Board not found.');
    }

    return this.prisma.boardElement.findMany({
      where: {
        boardId,
        isDeleted: false,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  // Create an element and record its CREATE action.
  async create(boardId: string, dto: CreateElementDto) {
    await this.ensureMembership(boardId, dto.participantId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const element = await tx.boardElement.create({
          data: {
            id: dto.id,
            boardId,
            createdById: dto.participantId,
            type: dto.type,
            data: dto.data as Prisma.InputJsonValue,
          },
        });

        await this.clearRedoStack(tx, boardId, dto.participantId);

        await tx.boardAction.create({
          data: {
            boardId,
            actorId: dto.participantId,
            elementId: element.id,
            type: 'CREATE',
            title: `Add ${this.getElementName(dto.type)}`,
            beforeData: Prisma.DbNull,
            afterData: dto.data as Prisma.InputJsonValue,
            beforeDeleted: true,
            afterDeleted: false,
            beforeRevision: 0,
            afterRevision: element.revision,
          },
        });

        return element;
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2002') {
        throw new ConflictException(
          'A drawing object with this ID already exists. Use a new UUID.',
        );
      }

      throw error;
    }
  }

  // Update an element and record its before/after state.
  async update(boardId: string, elementId: string, dto: UpdateElementDto) {
    await this.ensureMembership(boardId, dto.participantId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.boardElement.findFirst({
        where: {
          id: elementId,
          boardId,
          isDeleted: false,
        },
      });

      if (!current) {
        throw new NotFoundException('Drawing object not found.');
      }

      if (current.revision !== dto.revision) {
        throw new ConflictException({
          message: 'This object was modified by another participant.',
          current,
        });
      }

      const result = await tx.boardElement.updateMany({
        where: {
          id: elementId,
          boardId,
          revision: dto.revision,
          isDeleted: false,
        },
        data: {
          data: dto.data as Prisma.InputJsonValue,
          revision: {
            increment: 1,
          },
        },
      });

      if (result.count === 0) {
        throw new ConflictException(
          'This object was modified by another participant.',
        );
      }

      const updated = await tx.boardElement.findUniqueOrThrow({
        where: {
          id: elementId,
        },
      });

      await this.clearRedoStack(tx, boardId, dto.participantId);

      const beforeData = current.data as Record<string, unknown>;

      await tx.boardAction.create({
        data: {
          boardId,
          actorId: dto.participantId,
          elementId,

          type: 'UPDATE',
          title: this.getUpdateTitle(current.type, beforeData, dto.data),

          beforeData: current.data as Prisma.InputJsonValue,
          afterData: dto.data as Prisma.InputJsonValue,

          beforeDeleted: false,
          afterDeleted: false,

          beforeRevision: current.revision,
          afterRevision: updated.revision,
        },
      });

      return updated;
    });
  }

  // Soft-delete an element and record its DELETE action.
  async remove(
    boardId: string,
    elementId: string,
    participantId: string,
    revision: number,
  ) {
    await this.ensureMembership(boardId, participantId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.boardElement.findFirst({
        where: {
          id: elementId,
          boardId,
          isDeleted: false,
        },
      });

      if (!current) {
        throw new NotFoundException('Drawing object not found.');
      }

      if (current.revision !== revision) {
        throw new ConflictException({
          message: 'This object was modified by another participant.',
          current,
        });
      }

      const result = await tx.boardElement.updateMany({
        where: {
          id: elementId,
          boardId,
          revision,
          isDeleted: false,
        },
        data: {
          isDeleted: true,
          revision: {
            increment: 1,
          },
        },
      });

      if (result.count === 0) {
        throw new ConflictException(
          'This object was modified by another participant.',
        );
      }

      const updated = await tx.boardElement.findUniqueOrThrow({
        where: {
          id: elementId,
        },
      });

      await this.clearRedoStack(tx, boardId, participantId);

      await tx.boardAction.create({
        data: {
          boardId,
          actorId: participantId,
          elementId,

          type: 'DELETE',
          title: `Erase ${this.getElementName(current.type)}`,

          beforeData: current.data as Prisma.InputJsonValue,
          afterData: current.data as Prisma.InputJsonValue,

          beforeDeleted: false,
          afterDeleted: true,

          beforeRevision: current.revision,
          afterRevision: updated.revision,
        },
      });

      return {
        success: true,
        id: elementId,
        revision: updated.revision,
      };
    });
  }
}
