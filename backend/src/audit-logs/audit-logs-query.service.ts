import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { AuditLogDto } from './dto/audit-log.dto';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

@Injectable()
export class AuditLogsQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: ListAuditLogsQueryDto): Promise<Paginated<AuditLogDto>> {
    const where: Prisma.AuditLogWhereInput = {
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      ...(query.action &&
        (query.action.endsWith('.')
          ? { action: { startsWith: query.action } }
          : { action: query.action })),
      ...((query.from || query.to) && {
        createdAt: {
          ...(query.from && { gte: new Date(query.from) }),
          ...(query.to && { lt: new Date(query.to) }),
        },
      }),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        // id is monotonic, so it breaks ties between equal timestamps.
        orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
        ...toPrismaPage(query),
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    // actor_id has no foreign key (audit rows must outlive users), so actor
    // details are looked up separately and may be missing.
    const actorIds = [
      ...new Set(rows.map((r) => r.actorId).filter((id): id is string => !!id)),
    ];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const actorById = new Map(actors.map((a) => [a.id, a]));

    const data: AuditLogDto[] = rows.map((row) => ({
      ...row,
      id: row.id.toString(),
      actor: row.actorId ? (actorById.get(row.actorId) ?? null) : null,
    }));

    return paginated(data, total, query);
  }
}
