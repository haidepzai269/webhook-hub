import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminAuditModule } from './admin-audit.module';
import { AdminAuditController } from './admin-audit.controller';
import { OperatorPromotionService } from './operator-promotion.service';

/** Admin console (SPEC-admin-console §4): `GET /api/v1/admin/audit`; lúc khởi động áp `OPERATOR_EMAILS` (ADR-0276). */
@Module({ imports: [AuthModule, AdminAuditModule], controllers: [AdminAuditController], providers: [OperatorPromotionService] })
export class AdminModule {}
