import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  MembershipRole,
  MembershipStatus,
} from '../../generated/prisma/client';

class MembershipUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  email: string;
}

export class MembershipDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty({
    enum: MembershipRole,
    description: 'Derived from the organization type',
  })
  role: MembershipRole;

  @ApiProperty({ enum: MembershipStatus })
  status: MembershipStatus;

  @ApiProperty()
  isPrimary: boolean;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  approvedById: string | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  approvedAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiProperty({ type: MembershipUserDto })
  user: MembershipUserDto;
}
