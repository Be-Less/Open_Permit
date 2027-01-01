import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

export interface HealthStatus {
  status: 'ok';
  database: 'up';
  postgis: string;
}

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Liveness + readiness: the database is reachable and PostGIS is loaded. */
  @Get()
  @ApiOkResponse({ description: 'Database and PostGIS are available' })
  @ApiServiceUnavailableResponse({
    description: 'Database or PostGIS unavailable',
  })
  async check(): Promise<HealthStatus> {
    try {
      const [row] = await this.prisma.$queryRaw<{ version: string }[]>`
        SELECT postgis_lib_version() AS version
      `;
      return { status: 'ok', database: 'up', postgis: row.version };
    } catch (error) {
      this.logger.warn(`Health check failed: ${(error as Error).message}`);
      throw new ServiceUnavailableException('Database unavailable');
    }
  }
}
