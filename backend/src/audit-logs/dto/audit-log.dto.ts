import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

class AuditActorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  email: string;
}

export class AuditLogDto {
  @ApiProperty({
    description:
      'Sequential id (string: it may exceed JavaScript number precision)',
    example: '1024',
  })
  id: string;

  @ApiProperty({ example: 'membership.updated' })
  action: string;

  @ApiProperty({ example: 'membership' })
  entityType: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  entityId: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Null for anonymous or system actions',
  })
  actorId: string | null;

  @ApiPropertyOptional({
    type: AuditActorDto,
    nullable: true,
    description: 'Current details of the actor, if the account still exists',
  })
  actor: AuditActorDto | null;

  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description: 'Changed fields before the action',
  })
  before: unknown;

  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description: 'Changed fields after the action',
  })
  after: unknown;

  @ApiPropertyOptional({ type: Object, nullable: true })
  metadata: unknown;

  @ApiPropertyOptional({ type: String, nullable: true })
  ipAddress: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  userAgent: string | null;

  @ApiProperty()
  createdAt: Date;
}
