import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationType } from '../../generated/prisma/client';

export class NotificationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: NotificationType })
  type: NotificationType;

  @ApiProperty({ example: 'Permit OP-2027-000042 is now APPROVED' })
  title: string;

  @ApiProperty()
  body: string;

  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description:
      'Ids for linking to the subject, e.g. { "permitId": "...", "conflictId": "..." }',
  })
  payload: unknown;

  @ApiPropertyOptional({
    type: Date,
    nullable: true,
    description: 'Null while unread',
  })
  readAt: Date | null;

  @ApiProperty()
  createdAt: Date;
}

export class UnreadCountDto {
  @ApiProperty({ example: 3 })
  unreadCount: number;
}

export class MarkAllReadDto {
  @ApiProperty({ example: 3, description: 'Notifications marked as read' })
  updated: number;
}
