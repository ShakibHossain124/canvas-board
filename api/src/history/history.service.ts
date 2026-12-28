import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

import { HistoryActionDto } from './dto/history-action.dto.js';

const DRAWING_ACTIONS = ['CREATE', 'UPDATE', 'DELETE'];

@Injectable()
export class HistoryService {
  constructor(private readonly prisma: PrismaService) {}

  // Verify that the board exists.
  private async ensureBoard(boardId: string) {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: { id: true },
    });

    if (!board) {
      throw new NotFoundException('Board not found.');
    }
  }

  // Verify participant membership.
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
   * Detect whether a later, currently applied drawing operation
   * affects the same element.
   *
   * Operations on different elements never block each other.
   * Undone operations do not block Undo/Redo.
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
          in: DRAWING_ACTIONS,
        },
        status: 'APPLIED',
      },
      select: {
        id: true,
      },
    });

    return laterAction !== null;
  }

  // Return the combined activity history for a board.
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
        relatedActionId: true,
        createdAt: true,
        actor: {
          select: {
            nickname: true,
          },
        },
        redoAvailable: true,
      },
    });
  }

  /**
   * Undo the most recent safe drawing action belonging
   * to the requesting participant.
   *
   * If another participant has subsequently modified the
   * same element, skip that action and inspect older ones.
   */
  async undo(boardId: string, dto: HistoryActionDto) {
    await this.ensureBoard(boardId);
    await this.ensureMembership(boardId, dto.participantId);

    return this.prisma.$transaction(
      async (tx) => {
        const candidates = await tx.boardAction.findMany({
          where: {
            boardId,
            actorId: dto.participantId,
            type: {
              in: DRAWING_ACTIONS,
            },
            status: 'APPLIED',
          },
          orderBy: {
            sequence: 'desc',
          },
        });

        for (const action of candidates) {
          // Skip an action if a later applied operation
          // has affected the same drawing element.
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

          // CREATE has no previous JSON value.
          // We preserve its data and mark it as deleted instead.
          const targetData =
            action.beforeData === null
              ? (element.data as Prisma.InputJsonValue)
              : (action.beforeData as Prisma.InputJsonValue);

          const targetDeleted =
            action.beforeDeleted ?? action.type === 'CREATE';

          // Claim the original action.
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
          const result = await tx.boardElement.updateMany({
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

          if (result.count === 0) {
            throw new ConflictException(
              'The drawing changed while undoing. Please retry.',
            );
          }

          const updated = await tx.boardElement.findUniqueOrThrow({
            where: {
              id: element.id,
            },
          });

          // Record the revision resulting from Undo.
          await tx.boardAction.update({
            where: {
              id: action.id,
            },
            data: {
              undoRevision: updated.revision,
            },
          });

          // Record Undo as a separate permanent history event.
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
  }

  /**
   * Redo the most recently undone safe action belonging
   * to the requesting participant.
   */
  async redo(boardId: string, dto: HistoryActionDto) {
    await this.ensureBoard(boardId);
    await this.ensureMembership(boardId, dto.participantId);

    return this.prisma.$transaction(
      async (tx) => {
        // Undo events are ordered newest first.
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

          // Compare against the original operation sequence.
          // This prevents restoring an outdated state over
          // a later applied operation on the same element.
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
            action.afterData === null
              ? (element.data as Prisma.InputJsonValue)
              : (action.afterData as Prisma.InputJsonValue);

          const targetDeleted = action.afterDeleted ?? false;

          // Claim the redo operation.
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

          // Restore the original operation's after-state.
          const result = await tx.boardElement.updateMany({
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

          if (result.count === 0) {
            throw new ConflictException(
              'The drawing changed while redoing. Please retry.',
            );
          }

          const updated = await tx.boardElement.findUniqueOrThrow({
            where: {
              id: element.id,
            },
          });

          // Update the revision stored on the original action.
          await tx.boardAction.update({
            where: {
              id: action.id,
            },
            data: {
              afterRevision: updated.revision,
            },
          });

          // Record Redo as its own permanent history event.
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
  }
}
