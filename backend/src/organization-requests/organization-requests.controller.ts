import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  MembershipRole,
  RegistrationDocumentKind,
} from '../generated/prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Paginated } from '../common/pagination/paginated';
import { ApiPaginatedResponse } from '../common/swagger/api-paginated-response.decorator';
import {
  ApproveOrganizationRequestDto,
  CreateOrganizationRequestDto,
  CreateOrganizationRequestFromUploadsDto,
  DeclineOrganizationRequestDto,
  ListOrganizationRequestsQueryDto,
  OrganizationRequestDto,
  OrganizationRequestSubmittedDto,
  RegistrationRequirementsDto,
  RequestStatusDto,
  RequestStatusQueryDto,
  UploadSlotDto,
} from './dto/organization-request.dto';
import {
  OrganizationRequestsService,
  type UploadedDocuments,
} from './organization-requests.service';
import { MAX_DOCUMENT_BYTES, MAX_FILES_PER_KIND } from './registration-rules';

const DOCUMENT_FIELDS = Object.values(RegistrationDocumentKind).map((name) => ({
  name,
  maxCount: MAX_FILES_PER_KIND[name],
}));

/** `inline; filename="..."` that is safe for any original file name. */
function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

@ApiTags('organization-requests')
@Controller('organization-requests')
export class OrganizationRequestsController {
  constructor(private readonly requests: OrganizationRequestsService) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileFieldsInterceptor(DOCUMENT_FIELDS, {
      limits: {
        fileSize: MAX_DOCUMENT_BYTES,
        files: 12,
        fields: 20,
        fieldSize: 10 * 1024,
      },
    }),
  )
  @ApiCreatedResponse({ type: OrganizationRequestSubmittedDto })
  @ApiBadRequestResponse({
    description: 'Invalid details, or documents missing or not PDF / JPG / PNG',
  })
  @ApiConflictResponse({
    description:
      'Email already has an account or an open request, or the code is taken',
  })
  @ApiPayloadTooLargeResponse({ description: 'A file is larger than 5 MB' })
  @ApiTooManyRequestsResponse()
  submit(
    @Body() dto: CreateOrganizationRequestDto,
    @UploadedFiles() files: UploadedDocuments = {},
  ): Promise<OrganizationRequestSubmittedDto> {
    return this.requests.submit(dto, files);
  }

  @Public()
  @Get('requirements')
  @ApiOkResponse({ type: RegistrationRequirementsDto })
  requirements(): RegistrationRequirementsDto {
    return this.requests.requirements();
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('upload-slots')
  @ApiCreatedResponse({
    type: UploadSlotDto,
    description: 'Direct upload mode: where and how to upload one document',
  })
  @ApiBadRequestResponse({
    description: 'This server uses multipart upload mode',
  })
  @ApiTooManyRequestsResponse()
  createUploadSlot(): Promise<UploadSlotDto> {
    return this.requests.createUploadSlot();
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('from-uploads')
  @ApiCreatedResponse({ type: OrganizationRequestSubmittedDto })
  @ApiBadRequestResponse({
    description:
      'Invalid details, or an upload missing, expired, too large or not PDF / JPG / PNG',
  })
  @ApiConflictResponse({
    description:
      'Email already has an account or an open request, or the code is taken',
  })
  @ApiTooManyRequestsResponse()
  submitUploaded(
    @Body() dto: CreateOrganizationRequestFromUploadsDto,
  ): Promise<OrganizationRequestSubmittedDto> {
    return this.requests.submitUploaded(dto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Get('status')
  @ApiOkResponse({ type: RequestStatusDto })
  @ApiNotFoundResponse({
    description: 'No request matches that reference and email',
  })
  @ApiTooManyRequestsResponse()
  status(@Query() query: RequestStatusQueryDto): Promise<RequestStatusDto> {
    return this.requests.status(query);
  }

  @Get()
  @Roles(MembershipRole.ADMIN)
  @ApiBearerAuth()
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  @ApiPaginatedResponse(OrganizationRequestDto)
  findAll(
    @Query() query: ListOrganizationRequestsQueryDto,
  ): Promise<Paginated<OrganizationRequestDto>> {
    return this.requests.findAll(query);
  }

  @Get(':id')
  @Roles(MembershipRole.ADMIN)
  @ApiBearerAuth()
  @ApiOkResponse({ type: OrganizationRequestDto })
  @ApiNotFoundResponse()
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrganizationRequestDto> {
    return this.requests.findOne(id);
  }

  @Get(':id/documents/:documentId')
  @Roles(MembershipRole.ADMIN)
  @ApiBearerAuth()
  @ApiProduces('application/pdf', 'image/jpeg', 'image/png')
  @ApiNotFoundResponse()
  async document(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const document = await this.requests.document(id, documentId);
    // Personal papers: never cached, never interpreted as anything but their type.
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(document.stream, {
      type: document.mimeType,
      disposition: disposition(document.originalName),
      length: document.sizeBytes,
    });
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @Roles(MembershipRole.ADMIN)
  @ApiBearerAuth()
  @ApiOkResponse({ type: OrganizationRequestDto })
  @ApiConflictResponse({
    description: 'Already decided, code taken, or email now in use',
  })
  approve(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveOrganizationRequestDto,
  ): Promise<OrganizationRequestDto> {
    return this.requests.approve(actor, id, dto);
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @Roles(MembershipRole.ADMIN)
  @ApiBearerAuth()
  @ApiOkResponse({ type: OrganizationRequestDto })
  @ApiConflictResponse({ description: 'Already decided' })
  decline(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeclineOrganizationRequestDto,
  ): Promise<OrganizationRequestDto> {
    return this.requests.decline(actor, id, dto);
  }
}
