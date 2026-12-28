import { IsUUID } from 'class-validator';

export class JoinBoardDto {
  @IsUUID()
  participantId: string;
}
