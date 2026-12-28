import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBoardDto } from './dto/create-board.dto.js';
import { JoinBoardDto } from './dto/join-board.dto.js';

@Injectable()
export class BoardsService {
  constructor(private readonly prisma: PrismaService) {}

  private readonly boardInclude = {
    creator: {
      select: {
        id: true,
        nickname: true,
      },
    },
    _count: {
      select: {
        members: true,
      },
    },
  } as const;

  async create(dto: CreateBoardDto) {
    const participant = await this.prisma.participant.findUnique({
      where: { id: dto.participantId },
      select: { id: true },
    });

    if (!participant) {
      throw new NotFoundException('Participant not found');
    }

    return this.prisma.board.create({
      data: {
        name: dto.name,
        createdById: participant.id,
        members: {
          create: {
            participantId: participant.id,
          },
        },
      },
      include: this.boardInclude,
    });
  }

  async findAll() {
    return this.prisma.board.findMany({
      orderBy: {
        createdAt: 'desc',
      },
      include: this.boardInclude,
    });
  }

  async findOne(id: string) {
    const board = await this.prisma.board.findUnique({
      where: { id },
      include: this.boardInclude,
    });

    if (!board) {
      throw new NotFoundException('Board not found');
    }

    return board;
  }

  async join(id: string, dto: JoinBoardDto) {
    const [board, participant] = await Promise.all([
      this.prisma.board.findUnique({
        where: { id },
        select: { id: true },
      }),
      this.prisma.participant.findUnique({
        where: { id: dto.participantId },
        select: { id: true },
      }),
    ]);

    if (!board) {
      throw new NotFoundException('Board not found');
    }

    if (!participant) {
      throw new NotFoundException('Participant not found');
    }

    await this.prisma.boardMember.upsert({
      where: {
        boardId_participantId: {
          boardId: id,
          participantId: dto.participantId,
        },
      },
      create: {
        boardId: id,
        participantId: dto.participantId,
      },
      update: {
        lastSeenAt: new Date(),
      },
    });

    return this.findOne(id);
  }
}
