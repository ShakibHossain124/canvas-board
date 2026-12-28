import { IsIn, IsObject, IsUUID } from 'class-validator';

export class CreateElementDto {
  @IsUUID()
  id: string;

  @IsUUID()
  participantId: string;

  @IsIn(['rectangle', 'circle', 'line', 'text'])
  type: string;

  @IsObject()
  data: Record<string, unknown>;
}
