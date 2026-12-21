import { CanActivate, ExecutionContext, Injectable, Optional } from '@nestjs/common';
import { AdminAuditService } from '../admin/admin-audit.service';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ProjectScopeGuard } from '../console/project-scope.guard';
import { FlowService } from './flow.service';

/**
 * F7 (§6A, DINH-CHINH X2): phạm vi dữ liệu của route `flow` đi qua ĐÚNG `ProjectScopeGuard` của console —
 * chỗ duy nhất đọc `?projectId=` (kiểm project tồn tại, đặt `request.tenantId`). Module flow không có
 * PrismaService riêng nên bọc guard đó với PrismaService mượn từ AppModule (cùng instance, EF-3);
 * KHÔNG tự đọc query. AU3 thay ProjectScopeGuard thì chỗ này tự theo.
 */
@Injectable()
export class FlowProjectScopeGuard implements CanActivate {
  private inner?: ProjectScopeGuard;

  /**
   * Admin S1: guard bọc dựng MỘT lần (không mỗi request) và dùng CHUNG `AdminAuditService` của app — cửa sổ gộp
   * `project.view` ở trong Map của service; dựng lại mỗi request thì mỗi request của admin ghi một dòng.
   */
  constructor(
    private readonly flow: FlowService,
    @Optional() adminAudit?: AdminAuditService,
  ) {
    this.adminAudit = adminAudit;
  }

  private readonly adminAudit?: AdminAuditService;

  canActivate(context: ExecutionContext): Promise<boolean> {
    // Lười: PrismaService của flow được mượn qua ModuleRef lúc gọi đầu, không lúc dựng.
    this.inner ??= new ProjectScopeGuard(this.flow.prisma, undefined, this.adminAudit);
    return this.inner.canActivate(context);
  }
}

/** Tham số tenant sau khi FlowProjectScopeGuard đã chạy (= project đang xem). */
export const FlowScope = CurrentTenant;
