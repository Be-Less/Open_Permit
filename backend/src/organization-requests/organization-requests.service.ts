import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  MembershipRole,
  MembershipStatus,
  NotificationType,
  OrganizationRequestStatus,
  Prisma,
  RegistrationDocumentKind,
  UserStatus,
} from '../generated/prisma/client';
import { AuditAction } from '../audit-logs/audit-actions';
import { AuditLogService } from '../audit-logs/audit-log.service';
import type { AuthUser } from '../auth/auth-user';
import { PasswordService } from '../auth/password.service';
import {
  paginated,
  Paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { roleForOrganizationType } from '../memberships/membership-rules';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { DocumentStorage } from './document-storage.service';
import {
  ApproveOrganizationRequestDto,
  CreateOrganizationRequestDto,
  DeclineOrganizationRequestDto,
  ListOrganizationRequestsQueryDto,
  OrganizationRequestDto,
  OrganizationRequestSubmittedDto,
  RequestStatusDto,
  RequestStatusQueryDto,
} from './dto/organization-request.dto';
import {
  DOCUMENT_LABEL,
  detectDocumentType,
  documentProblems,
  PAN_REQUIRED,
} from './registration-rules';

/** One uploaded file, as the multipart parser hands it over. */
export interface UploadedDocument {
  originalname: string;
  size: number;
  buffer: Buffer;
}
export type UploadedDocuments = Partial<
  Record<RegistrationDocumentKind, UploadedDocument[]>
>;

const REQUEST_INCLUDE = {
  documents: { orderBy: { createdAt: 'asc' } },
  reviewedBy: { select: { id: true, name: true } },
} satisfies Prisma.OrganizationRequestInclude;
type RequestRow = Prisma.OrganizationRequestGetPayload<{
  include: typeof REQUEST_INCLUDE;
}>;

/** Letters and digits that cannot be confused with each other (no 0/O, 1/I/L). */
const REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newReference = () =>
  'OR-' +
  Array.from(
    { length: 6 },
    () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)],
  ).join('');

const TYPE_LABEL = {
  UTILITY_PROVIDER: 'a utility / service provider',
  AUTHORITY: 'a government office',
  CONTRACTOR: 'a contractor',
  PLATFORM: 'the platform',
} as const;

@Injectable()
export class OrganizationRequestsService {
  private readonly logger = new Logger(OrganizationRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: DocumentStorage,
    private readonly passwords: PasswordService,
    private readonly audit: AuditLogService,
    private readonly notifications: NotificationsService,
  ) {}

  // --- applying ----------------------------------------------------------------

  async submit(
    dto: CreateOrganizationRequestDto,
    files: UploadedDocuments,
  ): Promise<OrganizationRequestSubmittedDto> {
    const uploads = (
      Object.entries(files) as [RegistrationDocumentKind, UploadedDocument[]][]
    ).flatMap(([kind, list]) => list.map((file) => ({ kind, file })));

    const problems = [
      ...(PAN_REQUIRED[dto.type] && !dto.panNumber
        ? ['PAN number is required for this kind of organization']
        : []),
      ...documentProblems(
        dto.type,
        uploads.map((u) => u.kind),
      ),
    ];
    const checked = uploads.map(({ kind, file }) => {
      const mimeType = detectDocumentType(file.buffer);
      if (!mimeType || file.size === 0) {
        problems.push(
          `${DOCUMENT_LABEL[kind]} (${file.originalname}) is not a PDF, JPG or PNG file`,
        );
      }
      return { kind, file, mimeType: mimeType ?? 'application/pdf' };
    });
    if (problems.length > 0) throw new BadRequestException(problems);

    if (
      await this.prisma.user.findUnique({
        where: { email: dto.contactEmail },
        select: { id: true },
      })
    ) {
      throw new ConflictException(
        'An account with this contact email already exists. Sign in with it, or use a different email.',
      );
    }
    if (
      await this.prisma.organization.findUnique({
        where: { code: dto.code },
        select: { id: true },
      })
    ) {
      throw new ConflictException(
        `The short code ${dto.code} is already used by another organization. Choose another.`,
      );
    }

    const passwordHash = await this.passwords.hash(dto.contactPassword);
    const stored: string[] = [];
    try {
      const documents = [];
      for (const { kind, file, mimeType } of checked) {
        const { key, sha256 } = await this.storage.save(file.buffer);
        stored.push(key);
        documents.push({
          kind,
          originalName: file.originalname.slice(0, 255),
          mimeType,
          sizeBytes: file.size,
          storageKey: key,
          sha256,
        });
      }
      const request = await this.createWithUniqueReference(
        dto,
        passwordHash,
        documents,
      );
      return { reference: request.reference, status: request.status };
    } catch (error) {
      // Nothing was recorded: do not leave orphaned personal documents behind.
      await Promise.all(stored.map((key) => this.storage.remove(key)));
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'There is already an open registration request for this contact email. Check its status with your reference number.',
        );
      }
      throw error;
    }
  }

  private async createWithUniqueReference(
    dto: CreateOrganizationRequestDto,
    contactPasswordHash: string,
    documents: Prisma.RegistrationDocumentCreateWithoutRequestInput[],
  ) {
    for (let attempt = 1; ; attempt++) {
      const reference = newReference();
      try {
        return await this.prisma.$transaction(async (tx) => {
          const { contactPassword: _password, ...fields } = dto;
          const request = await tx.organizationRequest.create({
            data: {
              ...fields,
              reference,
              contactPasswordHash,
              documents: { create: documents },
            },
          });
          await this.audit.record(
            {
              action: AuditAction.OrganizationRequestSubmitted,
              entityType: 'organization_request',
              entityId: request.id,
              actorId: null,
              after: {
                reference,
                type: dto.type,
                name: dto.name,
                code: dto.code,
                contactEmail: dto.contactEmail,
                documents: documents.map((d) => d.kind),
              },
            },
            tx,
          );
          await this.notifications.notify(tx, {
            recipientIds: await this.notifications.usersWithRole(
              tx,
              MembershipRole.ADMIN,
            ),
            type: NotificationType.ORGANIZATION_REQUESTED,
            title: `${dto.name} asked to register as ${TYPE_LABEL[dto.type]}`,
            body: `${dto.contactName} (${dto.contactPosition}) sent ${documents.length} document${documents.length === 1 ? '' : 's'} for review. Reference ${reference}.`,
            payload: { organizationRequestId: request.id },
          });
          return request;
        });
      } catch (error) {
        const target = (error as Prisma.PrismaClientKnownRequestError).meta
          ?.target;
        const referenceClash =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002' &&
          JSON.stringify(target ?? '').includes('reference');
        if (!referenceClash || attempt >= 5) throw error;
      }
    }
  }

  /** Lets an applicant without an account follow their request. */
  async status(query: RequestStatusQueryDto): Promise<RequestStatusDto> {
    const request = await this.prisma.organizationRequest.findFirst({
      where: { reference: query.reference, contactEmail: query.email },
    });
    if (!request)
      throw new NotFoundException(
        'No request matches that reference and email.',
      );
    return {
      reference: request.reference,
      status: request.status,
      organizationName: request.name,
      submittedAt: request.createdAt,
      reviewedAt: request.reviewedAt,
      reviewNote:
        request.status === OrganizationRequestStatus.DECLINED
          ? request.reviewNote
          : null,
    };
  }

  // --- reviewing (administrators) ---------------------------------------------

  async findAll(
    query: ListOrganizationRequestsQueryDto,
  ): Promise<Paginated<OrganizationRequestDto>> {
    const where: Prisma.OrganizationRequestWhereInput = {
      status: query.status,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.organizationRequest.findMany({
        where,
        include: REQUEST_INCLUDE,
        orderBy: { createdAt: query.sortOrder },
        ...toPrismaPage(query),
      }),
      this.prisma.organizationRequest.count({ where }),
    ]);
    return paginated(rows.map(toDto), total, query);
  }

  async findOne(id: string): Promise<OrganizationRequestDto> {
    return toDto(await this.load(id));
  }

  async document(
    id: string,
    documentId: string,
  ): Promise<{
    mimeType: string;
    originalName: string;
    sizeBytes: number;
    stream: Readable;
  }> {
    const document = await this.prisma.registrationDocument.findFirst({
      where: { id: documentId, requestId: id },
    });
    if (!document) throw new NotFoundException('Document not found');
    return { ...document, stream: this.storage.read(document.storageKey) };
  }

  /** Creates the organization and the contact person's account, ready to sign in. */
  async approve(
    actor: AuthUser,
    id: string,
    dto: ApproveOrganizationRequestDto,
  ): Promise<OrganizationRequestDto> {
    await this.prisma.$transaction(async (tx) => {
      const request = await this.lockPending(tx, id);
      const code = dto.code ?? request.code;
      if (
        await tx.organization.findUnique({
          where: { code },
          select: { id: true },
        })
      ) {
        throw new ConflictException(
          `The short code ${code} is already in use. Approve with a different code.`,
        );
      }
      if (
        await tx.user.findUnique({
          where: { email: request.contactEmail },
          select: { id: true },
        })
      ) {
        throw new ConflictException(
          `An account with ${request.contactEmail} was created after this request was sent. Decline it and ask the applicant to use another email.`,
        );
      }

      const organization = await tx.organization.create({
        data: {
          name: request.name,
          code,
          type: request.type,
          contactEmail: request.officialEmail,
          contactPhone: request.phone,
        },
      });
      const user = await tx.user.create({
        data: {
          email: request.contactEmail,
          name: request.contactName,
          passwordHash: request.contactPasswordHash!,
          status: UserStatus.ACTIVE,
        },
      });
      const now = new Date();
      await tx.organizationMembership.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          role: roleForOrganizationType(request.type),
          status: MembershipStatus.ACTIVE,
          isPrimary: true,
          approvedById: actor.id,
          approvedAt: now,
        },
      });
      await tx.organizationRequest.update({
        where: { id },
        data: {
          status: OrganizationRequestStatus.APPROVED,
          reviewedById: actor.id,
          reviewedAt: now,
          organizationId: organization.id,
          contactPasswordHash: null,
        },
      });

      await this.audit.record(
        {
          action: AuditAction.OrganizationCreated,
          entityType: 'organization',
          entityId: organization.id,
          after: {
            name: organization.name,
            code,
            type: organization.type,
            fromRequest: request.reference,
          },
        },
        tx,
      );
      await this.audit.record(
        {
          action: AuditAction.OrganizationRequestApproved,
          entityType: 'organization_request',
          entityId: id,
          before: { status: OrganizationRequestStatus.PENDING },
          after: {
            status: OrganizationRequestStatus.APPROVED,
            organizationId: organization.id,
            userId: user.id,
          },
        },
        tx,
      );
    });
    this.logger.log(`Organization request ${id} approved by ${actor.id}`);
    return this.findOne(id);
  }

  async decline(
    actor: AuthUser,
    id: string,
    dto: DeclineOrganizationRequestDto,
  ): Promise<OrganizationRequestDto> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockPending(tx, id);
      await tx.organizationRequest.update({
        where: { id },
        data: {
          status: OrganizationRequestStatus.DECLINED,
          reviewNote: dto.reason,
          reviewedById: actor.id,
          reviewedAt: new Date(),
          contactPasswordHash: null,
        },
      });
      await this.audit.record(
        {
          action: AuditAction.OrganizationRequestDeclined,
          entityType: 'organization_request',
          entityId: id,
          before: { status: OrganizationRequestStatus.PENDING },
          after: {
            status: OrganizationRequestStatus.DECLINED,
            reason: dto.reason,
          },
        },
        tx,
      );
    });
    return this.findOne(id);
  }

  /** Locks the request row so two administrators cannot decide it at once. */
  private async lockPending(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM organization_requests WHERE id = ${id}::uuid FOR UPDATE`;
    const request = await tx.organizationRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Organization request not found');
    if (request.status !== OrganizationRequestStatus.PENDING) {
      throw new ConflictException(
        `This request has already been ${request.status.toLowerCase()}.`,
      );
    }
    return request;
  }

  private async load(id: string): Promise<RequestRow> {
    const request = await this.prisma.organizationRequest.findUnique({
      where: { id },
      include: REQUEST_INCLUDE,
    });
    if (!request) throw new NotFoundException('Organization request not found');
    return request;
  }
}

function toDto(row: RequestRow): OrganizationRequestDto {
  // The stored password hash is never sent anywhere.
  const {
    contactPasswordHash: _hash,
    reviewedById: _by,
    updatedAt: _updated,
    documents,
    ...fields
  } = row;
  return {
    ...fields,
    documents: documents.map((d) => ({
      id: d.id,
      kind: d.kind,
      label: DOCUMENT_LABEL[d.kind],
      originalName: d.originalName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      sha256: d.sha256,
    })),
  };
}
