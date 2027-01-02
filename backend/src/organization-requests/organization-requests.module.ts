import { Module } from '@nestjs/common';
import { PasswordService } from '../auth/password.service';
import { DocumentStorage } from './document-storage.service';
import { OrganizationRequestsController } from './organization-requests.controller';
import { OrganizationRequestsService } from './organization-requests.service';

@Module({
  controllers: [OrganizationRequestsController],
  providers: [OrganizationRequestsService, DocumentStorage, PasswordService],
})
export class OrganizationRequestsModule {}
