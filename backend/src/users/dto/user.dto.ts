import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  MembershipRole,
  MembershipStatus,
  OrganizationType,
  UserStatus,
} from '../../generated/prisma/client';

export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'engineer@kukl.example' })
  email: string;

  @ApiProperty({ example: 'Sita Sharma' })
  name: string;

  @ApiProperty({ enum: UserStatus })
  status: UserStatus;

  @ApiPropertyOptional({ type: Date, nullable: true })
  lastLoginAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

class MembershipOrganizationDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;

  @ApiProperty({ enum: OrganizationType })
  type: OrganizationType;
}

export class UserMembershipDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty({ enum: MembershipRole })
  role: MembershipRole;

  @ApiProperty({ enum: MembershipStatus })
  status: MembershipStatus;

  @ApiProperty()
  isPrimary: boolean;

  @ApiProperty({ type: MembershipOrganizationDto })
  organization: MembershipOrganizationDto;
}

export class UserDetailDto extends UserDto {
  @ApiProperty({ type: [UserMembershipDto] })
  memberships: UserMembershipDto[];
}
