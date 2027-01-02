import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  OrganizationRequestStatus,
  OrganizationType,
  RegistrationDocumentKind,
} from '../../generated/prisma/client';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../../auth/password.service';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';
import { REQUESTABLE_TYPES, type RequestableType } from '../registration-rules';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
/** Form fields left empty arrive as "": treat them as not given. */
const optional = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,49}$/;
const CODE_MESSAGE =
  'code must be 2-50 characters: letters, digits and hyphens, starting with a letter or digit';

/**
 * The text fields of a registration request. Sent as multipart/form-data
 * together with the documents, one file field per document kind.
 */
export class CreateOrganizationRequestDto {
  @ApiProperty({ enum: REQUESTABLE_TYPES })
  @IsIn(REQUESTABLE_TYPES)
  type: RequestableType;

  @ApiProperty({ example: 'Nepal Water Supply Corporation', maxLength: 150 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @ApiProperty({
    example: 'NWSC',
    description: 'Proposed short code; stored upper-case.',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(CODE_PATTERN, { message: CODE_MESSAGE })
  code: string;

  @ApiPropertyOptional({
    example: '123456789',
    description: 'Nine digits. Required for companies.',
  })
  @Transform(optional)
  @IsOptional()
  @Matches(/^\d{9}$/, { message: 'PAN number must be 9 digits' })
  panNumber?: string;

  @ApiPropertyOptional({ maxLength: 60 })
  @Transform(optional)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  registrationNumber?: string;

  @ApiProperty({ maxLength: 300 })
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address: string;

  @ApiProperty({ example: '+977-1-4412345' })
  @Transform(trim)
  @Matches(/^\+?[0-9][0-9 ()-]{5,28}$/, {
    message: 'phone must be a valid phone number',
  })
  phone: string;

  @ApiProperty({ example: 'info@nwsc.example' })
  @Transform(lower)
  @IsEmail({}, { message: 'officialEmail must be a valid email address' })
  @MaxLength(255)
  officialEmail: string;

  @ApiProperty({ maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  contactName: string;

  @ApiProperty({ example: 'IT Officer', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  contactPosition: string;

  @ApiProperty({
    description: "The contact person's sign-in email once approved.",
  })
  @Transform(lower)
  @IsEmail({}, { message: 'contactEmail must be a valid email address' })
  @MaxLength(255)
  contactEmail: string;

  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  contactPassword: string;
}

/** A document already uploaded straight to storage (direct upload mode). */
export class UploadedDocumentDto {
  @ApiProperty({ enum: RegistrationDocumentKind })
  @IsEnum(RegistrationDocumentKind)
  kind: RegistrationDocumentKind;

  @ApiProperty({ example: 'registration.pdf', maxLength: 255 })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  originalName: string;

  @ApiProperty({
    description:
      'The ticket returned with the upload slot the file was uploaded to.',
  })
  @IsString()
  @MaxLength(1000)
  ticket: string;
}

/** The same details as the multipart form, with documents already in storage. */
export class CreateOrganizationRequestFromUploadsDto extends CreateOrganizationRequestDto {
  @ApiProperty({ type: [UploadedDocumentDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => UploadedDocumentDto)
  documents: UploadedDocumentDto[];
}

export class UploadSlotDto {
  @ApiProperty({
    example: 'incoming/7f1c…',
    description: 'Where to upload the file.',
  })
  pathname: string;

  @ApiProperty({ description: 'One-file credential for the storage service.' })
  clientToken: string;

  @ApiProperty({
    description: 'Send this with the request to use the uploaded file.',
  })
  ticket: string;

  @ApiProperty({ description: 'When the credential expires (ms since epoch).' })
  expiresAt: number;
}

export class OrganizationRequestSubmittedDto {
  @ApiProperty({ example: 'OR-7KQ2XM' })
  reference: string;

  @ApiProperty({ enum: OrganizationRequestStatus })
  status: OrganizationRequestStatus;
}

export class RegistrationDocumentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: RegistrationDocumentKind })
  kind: RegistrationDocumentKind;

  @ApiProperty({ example: 'Registration certificate' })
  label: string;

  @ApiProperty()
  originalName: string;

  @ApiProperty({ enum: ['application/pdf', 'image/jpeg', 'image/png'] })
  mimeType: string;

  @ApiProperty()
  sizeBytes: number;

  @ApiProperty({
    description: 'SHA-256 of the file, to confirm it is unchanged.',
  })
  sha256: string;
}

class ReviewerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

export class OrganizationRequestDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  reference: string;

  @ApiProperty({ enum: OrganizationRequestStatus })
  status: OrganizationRequestStatus;

  @ApiProperty({ enum: OrganizationType })
  type: OrganizationType;

  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;

  @ApiProperty({ nullable: true, type: String })
  panNumber: string | null;

  @ApiProperty({ nullable: true, type: String })
  registrationNumber: string | null;

  @ApiProperty()
  address: string;

  @ApiProperty()
  phone: string;

  @ApiProperty()
  officialEmail: string;

  @ApiProperty()
  contactName: string;

  @ApiProperty()
  contactPosition: string;

  @ApiProperty()
  contactEmail: string;

  @ApiProperty({ nullable: true, type: String })
  reviewNote: string | null;

  @ApiProperty({ nullable: true, type: ReviewerDto })
  reviewedBy: ReviewerDto | null;

  @ApiProperty({ nullable: true, type: Date })
  reviewedAt: Date | null;

  @ApiProperty({ nullable: true, type: String, format: 'uuid' })
  organizationId: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty({ type: [RegistrationDocumentDto] })
  documents: RegistrationDocumentDto[];
}

export class ListOrganizationRequestsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrganizationRequestStatus })
  @IsOptional()
  @IsEnum(OrganizationRequestStatus)
  status?: OrganizationRequestStatus;
}

export class ApproveOrganizationRequestDto {
  @ApiPropertyOptional({
    description: 'Use a different short code if the proposed one is taken.',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @IsOptional()
  @Matches(CODE_PATTERN, { message: CODE_MESSAGE })
  code?: string;
}

export class DeclineOrganizationRequestDto {
  @ApiProperty({
    minLength: 10,
    maxLength: 1000,
    description: 'Shown to the applicant.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason: string;
}

export class RequestStatusQueryDto {
  @ApiProperty({ example: 'OR-7KQ2XM' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @MaxLength(20)
  reference: string;

  @ApiProperty()
  @Transform(lower)
  @IsEmail()
  @MaxLength(255)
  email: string;
}

class RequirementDocumentDto {
  @ApiProperty({ enum: RegistrationDocumentKind })
  kind: RegistrationDocumentKind;

  @ApiProperty()
  label: string;

  @ApiProperty({ description: 'How many files of this kind may be sent' })
  maxFiles: number;
}

class TypeRequirementsDto {
  @ApiProperty({ type: [RequirementDocumentDto] })
  required: RequirementDocumentDto[];

  @ApiProperty({ type: [RequirementDocumentDto] })
  optional: RequirementDocumentDto[];

  @ApiProperty()
  panRequired: boolean;
}

export class RegistrationRequirementsDto {
  @ApiProperty({ description: 'Per organization type' })
  types: Record<RequestableType, TypeRequirementsDto>;

  @ApiProperty({ example: 5242880 })
  maxFileBytes: number;

  @ApiProperty({ example: ['application/pdf', 'image/jpeg', 'image/png'] })
  acceptedTypes: string[];

  @ApiProperty({
    enum: ['multipart', 'direct'],
    description:
      'multipart: send the files with the form. direct: upload each file to an upload slot first, then send the tickets.',
  })
  uploadMode: 'multipart' | 'direct';
}

export class RequestStatusDto {
  @ApiProperty()
  reference: string;

  @ApiProperty({ enum: OrganizationRequestStatus })
  status: OrganizationRequestStatus;

  @ApiProperty()
  organizationName: string;

  @ApiProperty()
  submittedAt: Date;

  @ApiProperty({ nullable: true, type: Date })
  reviewedAt: Date | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Why it was declined.',
  })
  reviewNote: string | null;
}
