import { ApiProperty } from '@nestjs/swagger';
import {
  MembershipRole,
  MembershipStatus,
  OrganizationType,
} from '../../generated/prisma/client';
import { UserDto } from '../../users/dto/user.dto';

export class LoginResponseDto {
  @ApiProperty({ description: 'Send as `Authorization: Bearer <token>`' })
  accessToken: string;

  @ApiProperty({ example: 'Bearer' })
  tokenType: 'Bearer';

  @ApiProperty({
    description: 'Seconds until the token expires',
    example: 3600,
  })
  expiresIn: number;

  @ApiProperty({ type: UserDto })
  user: UserDto;
}

class RequestedMembershipDto {
  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty({ enum: MembershipRole })
  role: MembershipRole;

  @ApiProperty({ enum: MembershipStatus, example: MembershipStatus.PENDING })
  status: MembershipStatus;
}

export class RegisterResponseDto {
  @ApiProperty({ type: UserDto })
  user: UserDto;

  @ApiProperty({ type: RequestedMembershipDto })
  membership: RequestedMembershipDto;

  @ApiProperty({
    example:
      'Registration received. You can sign in once an administrator approves your membership.',
  })
  message: string;
}

export class RegistrationOrganizationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;

  @ApiProperty({ enum: OrganizationType })
  type: OrganizationType;
}
