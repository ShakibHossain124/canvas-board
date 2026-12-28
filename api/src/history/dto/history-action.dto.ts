import { IsUUID } from 'class-validator';

export class HistoryActionDto {
  @IsUUID()
  participantId!: string;
}
