import { Module } from '@nestjs/common';
import { AdminAuditService } from './admin-audit.service';

/**
 * Admin S1: chỉ cung cấp `AdminAuditService` (MỘT instance cho cả `ProjectScopeGuard` lẫn `SocketTicketService` — cửa sổ
 * gộp dùng chung). Tách khỏi `AdminModule` (controller, cần AuthModule) để AuthModule import được mà không vòng tròn.
 * `PrismaService` lấy từ CoreModule (global).
 */
@Module({ providers: [AdminAuditService], exports: [AdminAuditService] })
export class AdminAuditModule {}
