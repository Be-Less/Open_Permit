import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateOrganizationDto } from './create-organization.dto';

// `type` is immutable: existing memberships' roles depend on it.
export class UpdateOrganizationDto extends PartialType(
  OmitType(CreateOrganizationDto, ['type'] as const),
) {
  @ApiPropertyOptional({
    description:
      'Deactivated organizations cannot gain members, and their members lose its permissions.',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
