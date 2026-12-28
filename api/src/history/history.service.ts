import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

import type { Prisma } from '../generated/prisma/client.js';

import { HistoryActionDto } from './dto/history-action.dto.js';

const DRAWING_ACTIONS = ['CREATE', 'UPDATE', 'DELETE'] as const;

@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private async ensureBoard(boardId: string) {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: { id: true },
    });

    if (!board) {
      throw new NotFoundException('Board not found.');
    }
  }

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
      throw new ForbiddenException('You must join this board first.');
    }
  }

  /**
   * Checks whether a later, applied drawing action
   * has modified the same element.
   */
  private async hasLaterAppliedDrawingAction(
    tx: Prisma.TransactionClient,
    boardId: string,
    elementId: string,
    sequence: number,
  ) {
    const laterAction = await tx.boardAction.findFirst({
      where: {
        boardId,
        elementId,
        sequence: {
          gt: sequence,
        },
        type: {
          in: [...DRAWING_ACTIONS],
        },
        status: 'APPLIED',
      },
      select: {
        id: true,
      },
    });

    return laterAction !== null;
  }

  // Get combined board activity.
  async findAll(boardId: string, participantId: string) {
    await this.ensureBoard(boardId);
    await this.ensureMembership(boardId, participantId);

    return this.prisma.boardAction.findMany({
      where: {
        boardId,
      },
      orderBy: {
        sequence: 'asc',
      },
      select: {
        id: true,
        sequence: true,
        actorId: true,
        elementId: true,
        type: true,
        title: true,
        status: true,
        redoAvailable: true,
        relatedActionId: true,
        createdAt: true,
        actor: {
          select: {
            nickname: true,
          },
        },
      },
    });
  }

  // Undo the most recent safe action belonging to this participant.
  async undo(boardId: string, dto: HistoryActionDto) {
    await this.ensureBoard(boardId);
    await this.ensureMembership(boardId, dto.participantId);

    const result = await this.prisma.$transaction(
      async (tx) => {
        const candidates = await tx.boardAction.findMany({
          where: {
            boardId,
            actorId: dto.participantId,
            type: {
              in: [...DRAWING_ACTIONS],
            },
            status: 'APPLIED',
          },
          orderBy: {
            sequence: 'desc',
          },
        });

        for (const action of candidates) {
          const blocked = await this.hasLaterAppliedDrawingAction(
            tx,
            boardId,
            action.elementId,
            action.sequence,
          );

          // Skip actions modified by another applied operation.
          if (blocked) continue;

          const element = await tx.boardElement.findFirst({
            where: {
              id: action.elementId,
              boardId,
            },
          });

          if (!element) continue;

          const targetData =
            action.beforeData == null
              ? (element.data as Prisma.InputJsonValue)
              : (action.beforeData as Prisma.InputJsonValue);

          const targetDeleted =
            action.beforeDeleted ?? action.type === 'CREATE';

          // Claim the action so it cannot be undone twice.
          const claimed = await tx.boardAction.updateMany({
            where: {
              id: action.id,
              status: 'APPLIED',
            },
            data: {
              status: 'UNDONE',
              redoAvailable: true,
            },
          });

          if (claimed.count === 0) continue;

          // Restore the previous element state.
          const updatedCount = await tx.boardElement.updateMany({
            where: {
              id: element.id,
              boardId,
              revision: element.revision,
            },
            data: {
              data: targetData,
              isDeleted: targetDeleted,
              revision: {
                increment: 1,
              },
            },
          });

          if (updatedCount.count === 0) {
            throw new ConflictException(
              'The drawing changed while undoing. Please retry.',
            );
          }

          const updated = await tx.boardElement.findUniqueOrThrow({
            where: { id: element.id },
          });

          await tx.boardAction.update({
            where: {
              id: action.id,
            },
            data: {
              undoRevision: updated.revision,
            },
          });

          const undoEvent = await tx.boardAction.create({
            data: {
              boardId,
              actorId: dto.participantId,
              elementId: element.id,

              type: 'UNDO',
              title: `Undo: ${action.title}`,

              beforeData: element.data as Prisma.InputJsonValue,
              afterData: targetData,

              beforeDeleted: element.isDeleted,
              afterDeleted: targetDeleted,

              beforeRevision: element.revision,
              afterRevision: updated.revision,

              relatedActionId: action.id,
            },
          });

          return {
            success: true,
            action: undoEvent,
            undoneAction: action,
          };
        }

        throw new ConflictException('No safe actions are available to undo.');
      },
      {
        isolationLevel: 'Serializable',
      },
    );

    // Notify collaborators only after the transaction commits.
    this.realtime.broadcastBoardChanged(
      boardId,
      dto.participantId,
      'history:undo',
    );

    return result;
  }

  // Redo the most recently undone safe action belonging to this participant.
  async redo(boardId: string, dto: HistoryActionDto) {
    await this.ensureBoard(boardId);
    await this.ensureMembership(boardId, dto.participantId);

    const result = await this.prisma.$transaction(
      async (tx) => {
        const undoEvents = await tx.boardAction.findMany({
          where: {
            boardId,
            actorId: dto.participantId,
            type: 'UNDO',
            relatedActionId: {
              not: null,
            },
          },
          include: {
            relatedAction: true,
          },
          orderBy: {
            sequence: 'desc',
          },
        });

        for (const undoEvent of undoEvents) {
          const action = undoEvent.relatedAction;

          if (
            !action ||
            action.actorId !== dto.participantId ||
            action.status !== 'UNDONE' ||
            !action.redoAvailable
          ) {
            continue;
          }

          const blocked = await this.hasLaterAppliedDrawingAction(
            tx,
            boardId,
            action.elementId,
            action.sequence,
          );

          if (blocked) continue;

          const element = await tx.boardElement.findFirst({
            where: {
              id: action.elementId,
              boardId,
            },
          });

          if (!element) continue;

          const targetData =
            action.afterData == null
              ? (element.data as Prisma.InputJsonValue)
              : (action.afterData as Prisma.InputJsonValue);

          const targetDeleted = action.afterDeleted ?? false;

          // Claim this Redo operation.
          const claimed = await tx.boardAction.updateMany({
            where: {
              id: action.id,
              status: 'UNDONE',
              redoAvailable: true,
            },
            data: {
              status: 'APPLIED',
              redoAvailable: false,
              undoRevision: null,
            },
          });

          if (claimed.count === 0) continue;

          const updatedCount = await tx.boardElement.updateMany({
            where: {
              id: element.id,
              boardId,
              revision: element.revision,
            },
            data: {
              data: targetData,
              isDeleted: targetDeleted,
              revision: {
                increment: 1,
              },
            },
          });

          if (updatedCount.count === 0) {
            throw new ConflictException(
              'The drawing changed while redoing. Please retry.',
            );
          }

          const updated = await tx.boardElement.findUniqueOrThrow({
            where: { id: element.id },
          });

          await tx.boardAction.update({
            where: {
              id: action.id,
            },
            data: {
              afterRevision: updated.revision,
            },
          });

          const redoEvent = await tx.boardAction.create({
            data: {
              boardId,
              actorId: dto.participantId,
              elementId: element.id,

              type: 'REDO',
              title: `Redo: ${action.title}`,

              beforeData: element.data as Prisma.InputJsonValue,
              afterData: targetData,

              beforeDeleted: element.isDeleted,
              afterDeleted: targetDeleted,

              beforeRevision: element.revision,
              afterRevision: updated.revision,

              relatedActionId: action.id,
            },
          });

          return {
            success: true,
            action: redoEvent,
            redoneAction: action,
          };
        }

        throw new ConflictException('No safe actions are available to redo.');
      },
      {
        isolationLevel: 'Serializable',
      },
    );

    // Notify collaborators only after the transaction commits.
    this.realtime.broadcastBoardChanged(
      boardId,
      dto.participantId,
      'history:redo',
    );

    return result;
  }
}
