import { ApiProperty, OmitType, PartialType } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { CreatePermitDto } from './create-permit.dto';

// The applicant organization cannot change after creation. Status changes
// go through the approval workflow (submit, approve, ...), not PATCH.
export class UpdatePermitDto extends PartialType(
  OmitType(CreatePermitDto, ['applicantOrganizationId'] as const),
) {
  @ApiProperty({
    example: 1,
    description:
      "The version you loaded. If the permit changed since, the update is rejected with 409 so nobody overwrites someone else's edits.",
  })
  @IsInt()
  @Min(1)
  version: number;
}
