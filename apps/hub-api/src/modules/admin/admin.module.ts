import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminAuditModule } from './admin-audit.module';
import { AdminAuditController } from './admin-audit.controller';

/** Admin console (SPEC-admin-console §4): S1 chỉ có `GET /api/v1/admin/audit`; trang web thuộc S2. */
@Module({ imports: [AuthModule, AdminAuditModule], controllers: [AdminAuditController] })
export class AdminModule {}
