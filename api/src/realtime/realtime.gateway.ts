import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service.js';

type JoinBoardPayload = {
  boardId: string;
  participantId: string;
};

type PreviewPayload = {
  action: 'upsert' | 'remove';
  elementId: string;
  type?: 'rectangle' | 'circle' | 'line' | 'text';
  data?: Record<string, unknown>;
};

type CursorPayload = {
  x: number;
  y: number;
  visible?: boolean;
};

type ParticipantPresence = {
  participantId: string;
  nickname: string;
  color: string;
};

type BoardChangeReason =
  | 'element:created'
  | 'element:updated'
  | 'element:deleted'
  | 'history:undo'
  | 'history:redo';

const ELEMENT_TYPES = new Set(['rectangle', 'circle', 'line', 'text']);

@WebSocketGateway({
  cors: {
    origin: process.env.WEB_ORIGIN?.split(',').map((origin) =>
      origin.trim(),
    ) ?? ['http://localhost:3000'],
    credentials: true,
  },
  transports: ['websocket', 'polling'],
})
export class RealtimeGateway implements OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(private readonly prisma: PrismaService) {}

  private getRoomName(boardId: string) {
    return `board:${boardId}`;
  }

  private getParticipantColor(participantId: string) {
    // Stable color for a participant across reconnects and board sessions.
    let hash = 0;
    for (let index = 0; index < participantId.length; index += 1) {
      hash = (hash * 31 + participantId.charCodeAt(index)) | 0;
    }
    const palette = [
      '#2563eb',
      '#db2777',
      '#059669',
      '#d97706',
      '#7c3aed',
      '#0891b2',
      '#dc2626',
      '#4f46e5',
    ];
    return palette[Math.abs(hash) % palette.length];
  }

  private toPresence(
    participantId: string,
    nickname: string,
  ): ParticipantPresence {
    return {
      participantId,
      nickname,
      color: this.getParticipantColor(participantId),
    };
  }

  /** Join a board room. Only existing board members may connect. */
  @SubscribeMessage('board:join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: JoinBoardPayload,
  ) {
    const boardId = payload?.boardId;
    const participantId = payload?.participantId;

    if (
      typeof boardId !== 'string' ||
      typeof participantId !== 'string' ||
      !isUUID(boardId) ||
      !isUUID(participantId)
    ) {
      client.emit('board:error', {
        message: 'Invalid board or participant ID.',
      });
      return { success: false };
    }

    const membership = await this.prisma.boardMember.findUnique({
      where: {
        boardId_participantId: { boardId, participantId },
      },
      include: {
        participant: { select: { nickname: true } },
      },
    });

    if (!membership) {
      client.emit('board:error', {
        message: 'You must join this board before connecting.',
      });
      return { success: false };
    }

    for (const room of client.rooms) {
      if (room.startsWith('board:')) {
        await client.leave(room);
      }
    }

    const roomName = this.getRoomName(boardId);
    const presence = this.toPresence(
      participantId,
      membership.participant.nickname,
    );

    await client.join(roomName);
    client.data.boardId = boardId;
    client.data.participantId = participantId;
    client.data.nickname = presence.nickname;
    client.data.color = presence.color;

    // Send the current room roster to the joining participant.
    const sockets = await this.server.in(roomName).fetchSockets();
    const roster = new Map<string, ParticipantPresence>();
    for (const roomSocket of sockets) {
      const id = roomSocket.data.participantId as string | undefined;
      const nickname = roomSocket.data.nickname as string | undefined;
      const color = roomSocket.data.color as string | undefined;
      if (id && nickname && color) {
        roster.set(id, { participantId: id, nickname, color });
      }
    }

    client.emit('presence:sync', [...roster.values()]);
    client.to(roomName).emit('presence:joined', presence);
    client.emit('board:joined', { boardId });

    this.logger.log(`Participant ${participantId} joined board ${boardId}`);
    return { success: true, boardId };
  }

  /** Forward an in-progress drawing/movement preview without persisting it. */
  @SubscribeMessage('board:preview')
  handlePreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: PreviewPayload,
  ) {
    const boardId = client.data.boardId as string | undefined;
    const participantId = client.data.participantId as string | undefined;
    const nickname = client.data.nickname as string | undefined;
    const color = client.data.color as string | undefined;

    if (!boardId || !participantId || !nickname || !color) {
      return { success: false };
    }

    if (
      !payload ||
      !isUUID(payload.elementId) ||
      !['upsert', 'remove'].includes(payload.action)
    ) {
      return { success: false };
    }

    const roomName = this.getRoomName(boardId);

    if (payload.action === 'remove') {
      client.to(roomName).emit('board:preview', {
        action: 'remove',
        boardId,
        actorId: participantId,
        nickname,
        color,
        elementId: payload.elementId,
      });
      return { success: true };
    }

    if (
      !payload.type ||
      !ELEMENT_TYPES.has(payload.type) ||
      !payload.data ||
      typeof payload.data !== 'object' ||
      Array.isArray(payload.data)
    ) {
      return { success: false };
    }

    // The actor identity comes from the authenticated room membership,
    // never from client-supplied actor fields.
    client.to(roomName).emit('board:preview', {
      action: 'upsert',
      boardId,
      actorId: participantId,
      nickname,
      color,
      elementId: payload.elementId,
      element: {
        id: payload.elementId,
        type: payload.type,
        data: payload.data,
      },
    });

    return { success: true };
  }

  /** Broadcast a participant's current pointer in board coordinates. */
  @SubscribeMessage('board:cursor')
  handleCursor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CursorPayload,
  ) {
    const boardId = client.data.boardId as string | undefined;
    const participantId = client.data.participantId as string | undefined;
    const nickname = client.data.nickname as string | undefined;
    const color = client.data.color as string | undefined;

    if (!boardId || !participantId || !nickname || !color) {
      return { success: false };
    }

    if (
      !payload ||
      typeof payload.x !== 'number' ||
      typeof payload.y !== 'number' ||
      !Number.isFinite(payload.x) ||
      !Number.isFinite(payload.y)
    ) {
      return { success: false };
    }

    client.to(this.getRoomName(boardId)).emit('board:cursor', {
      boardId,
      participantId,
      nickname,
      color,
      x: payload.x,
      y: payload.y,
      visible: payload.visible !== false,
    });

    return { success: true };
  }

  /** Leave the current board room. */
  @SubscribeMessage('board:leave')
  async handleLeave(@ConnectedSocket() client: Socket) {
    const boardId = client.data.boardId as string | undefined;
    const participantId = client.data.participantId as string | undefined;

    if (boardId) {
      const roomName = this.getRoomName(boardId);
      await client.leave(roomName);
      if (participantId) {
        client.to(roomName).emit('presence:left', { participantId });
      }
    }

    delete client.data.boardId;
    delete client.data.participantId;
    delete client.data.nickname;
    delete client.data.color;

    return { success: true };
  }

  /** Notify clients after a database transaction has committed. */
  broadcastBoardChanged(
    boardId: string,
    actorId: string,
    reason: BoardChangeReason,
  ) {
    if (!this.server) {
      this.logger.warn('Socket.IO server is not initialized.');
      return;
    }

    this.server.to(this.getRoomName(boardId)).emit('board:changed', {
      boardId,
      actorId,
      reason,
      changedAt: new Date().toISOString(),
    });
  }

  handleDisconnect(client: Socket) {
    const boardId = client.data.boardId as string | undefined;
    const participantId = client.data.participantId as string | undefined;

    if (boardId && participantId) {
      client.to(this.getRoomName(boardId)).emit('presence:left', {
        participantId,
      });
    }

    this.logger.log(
      `Socket disconnected: ${client.id}${boardId ? ` from board ${boardId}` : ''}`,
    );
  }
}
