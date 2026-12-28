import { IsInt, IsObject, IsUUID, Min } from 'class-validator';

export class UpdateElementDto {
  @IsUUID()
  participantId: string;

  @IsInt()
  @Min(1)
  revision: number;

  @IsObject()
  data: Record<string, unknown>;
}
