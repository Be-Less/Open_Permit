import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class AddMemberDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId: string;

  @ApiPropertyOptional({
    description:
      "Make this the user's primary organization. Defaults to true if the user has no primary membership.",
  })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}
