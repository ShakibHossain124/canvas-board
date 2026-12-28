import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

import { CreateElementDto } from './dto/create-element.dto.js';
import { UpdateElementDto } from './dto/update-element.dto.js';

@Injectable()
export class ElementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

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

  // Verify that the participant has joined the board.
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

  // Clear the participant's old Redo history
  // after they perform a new drawing operation.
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

  // Load active drawing objects.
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

  // Create a drawing object.
  async create(boardId: string, dto: CreateElementDto) {
    await this.ensureMembership(boardId, dto.participantId);

    let element;

    try {
      element = await this.prisma.$transaction(async (tx) => {
        const created = await tx.boardElement.create({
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
            elementId: created.id,

            type: 'CREATE',
            title: `Add ${this.getElementName(dto.type)}`,

            beforeData: Prisma.DbNull,
            afterData: dto.data as Prisma.InputJsonValue,

            beforeDeleted: true,
            afterDeleted: false,

            beforeRevision: 0,
            afterRevision: created.revision,
          },
        });

        return created;
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A drawing object with this ID already exists. Use a new UUID.',
        );
      }

      throw error;
    }

    // Notify collaborators only after the transaction commits.
    this.realtime.broadcastBoardChanged(
      boardId,
      dto.participantId,
      'element:created',
    );

    return element;
  }

  // Update an existing drawing object.
  async update(boardId: string, elementId: string, dto: UpdateElementDto) {
    await this.ensureMembership(boardId, dto.participantId);

    const updated = await this.prisma.$transaction(async (tx) => {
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

      const saved = await tx.boardElement.findUniqueOrThrow({
        where: { id: elementId },
      });

      await this.clearRedoStack(tx, boardId, dto.participantId);

      await tx.boardAction.create({
        data: {
          boardId,
          actorId: dto.participantId,
          elementId,

          type: 'UPDATE',
          title: this.getUpdateTitle(
            current.type,
            current.data as Record<string, unknown>,
            dto.data,
          ),

          beforeData: current.data as Prisma.InputJsonValue,
          afterData: dto.data as Prisma.InputJsonValue,

          beforeDeleted: false,
          afterDeleted: false,

          beforeRevision: current.revision,
          afterRevision: saved.revision,
        },
      });

      return saved;
    });

    this.realtime.broadcastBoardChanged(
      boardId,
      dto.participantId,
      'element:updated',
    );

    return updated;
  }

  // Soft-delete an object so it can be restored by Undo.
  async remove(
    boardId: string,
    elementId: string,
    participantId: string,
    revision: number,
  ) {
    await this.ensureMembership(boardId, participantId);

    const result = await this.prisma.$transaction(async (tx) => {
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

      const deleted = await tx.boardElement.updateMany({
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

      if (deleted.count === 0) {
        throw new ConflictException(
          'This object was modified by another participant.',
        );
      }

      const updated = await tx.boardElement.findUniqueOrThrow({
        where: { id: elementId },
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

    this.realtime.broadcastBoardChanged(
      boardId,
      participantId,
      'element:deleted',
    );

    return result;
  }
}
