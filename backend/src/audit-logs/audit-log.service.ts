import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { currentRequestMetadata } from '../common/request-context/request-context';
import { AuditAction, AuditEntityType } from './audit-actions';
import { JsonSnapshot } from './audit-diff';

export interface AuditEntry {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string | null;
  before?: JsonSnapshot | null;
  after?: JsonSnapshot | null;
  metadata?: JsonSnapshot | null;
  /** Defaults to the authenticated caller of the current request. */
  actorId?: string | null;
}

const MAX_USER_AGENT_LENGTH = 500;

const json = (value: JsonSnapshot | null | undefined) =>
  value ? (value as Prisma.InputJsonObject) : Prisma.DbNull;

@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends an audit entry. Pass the transaction client of the change being
   * audited so both commit or roll back together: an action that cannot be
   * recorded does not happen.
   */
  async record(
    entry: AuditEntry,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const request = currentRequestMetadata();

    await tx.auditLog.create({
      data: {
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        actorId:
          entry.actorId !== undefined
            ? entry.actorId
            : (request.actorId ?? null),
        before: json(entry.before),
        after: json(entry.after),
        metadata: json(entry.metadata),
        ipAddress: request.ipAddress ?? null,
        userAgent: request.userAgent?.slice(0, MAX_USER_AGENT_LENGTH) ?? null,
      },
    });
  }
}
