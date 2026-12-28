import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateParticipantDto } from './dto/create-participant.dto.js';
import { UpdateParticipantDto } from './dto/update-participant.dto.js';

@Injectable()
export class ParticipantsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateParticipantDto) {
    return this.prisma.participant.create({
      data: {
        nickname: dto.nickname,
      },
    });
  }

  async findOne(id: string) {
    const participant = await this.prisma.participant.findUnique({
      where: { id },
    });

    if (!participant) {
      throw new NotFoundException('Participant not found');
    }

    return participant;
  }

  async update(id: string, dto: UpdateParticipantDto) {
    await this.findOne(id);

    return this.prisma.participant.update({
      where: { id },
      data: {
        nickname: dto.nickname,
      },
    });
  }
}
