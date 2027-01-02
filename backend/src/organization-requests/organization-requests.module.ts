import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PasswordService } from '../auth/password.service';
import type { EnvironmentVariables } from '../config/env.validation';
import { OrganizationRequestsController } from './organization-requests.controller';
import { OrganizationRequestsService } from './organization-requests.service';
import { UploadTickets } from './upload-tickets';
import { DiskDocumentStorage } from './storage/disk-document-storage';
import { DocumentStorage } from './storage/document-storage';
import { VercelBlobDocumentStorage } from './storage/vercel-blob-document-storage';

@Module({
  controllers: [OrganizationRequestsController],
  providers: [
    OrganizationRequestsService,
    PasswordService,
    UploadTickets,
    {
      provide: DocumentStorage,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<EnvironmentVariables, true>,
      ): DocumentStorage =>
        config.get('STORAGE_DRIVER', { infer: true }) === 'vercel-blob'
          ? new VercelBlobDocumentStorage(
              config.get('BLOB_READ_WRITE_TOKEN', { infer: true })!,
            )
          : new DiskDocumentStorage(config.get('UPLOAD_DIR', { infer: true })),
    },
  ],
})
export class OrganizationRequestsModule {}
