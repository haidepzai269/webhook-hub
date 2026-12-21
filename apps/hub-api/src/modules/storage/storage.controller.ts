import { Body, Controller, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { PrismaService } from '@hub/database';
import { resolveStorageAutoCleanEnabled, resolveStorageLockEnabled } from '@hub/common';
import { SessionGuard } from '../auth/session.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuditActor } from '../auth/audit-actor';
import { ProjectScopeGuard } from '../console/project-scope.guard';
import { RequireScope } from '../service-api/require-scope.decorator';
import { StorageFlags, applySuggestion, createCleanJob, getCleanJob, getStorageEmail, getStorageOverview, getStoragePolicies, putStorageEmail, putStoragePolicies } from './storage-api';

/**
 * QT4 (SPEC-han-muc-dung-luong §5.5, ADR-184): trang "Dung lượng" của một project. Quyền = scope (`storage:read` cho
 * owner/developer/người vận hành; `storage:write` cho owner/người vận hành) — không có `if` theo vai trò trong controller.
 * Dọn = tạo LỆNH (202 + id), worker chạy theo lô; xem tiến độ ở `GET …/storage/clean/:jobId`.
 */
@Controller('api/v1/projects/:projectId')
@UseGuards(SessionGuard, ProjectScopeGuard)
export class StorageController {
  /** E5: đọc MỘT lần lúc khởi động — đổi cờ = đổi env + restart. */
  private readonly flags: StorageFlags = { lockEnabled: resolveStorageLockEnabled(), autoCleanEnabled: resolveStorageAutoCleanEnabled() };

  constructor(private readonly prisma: PrismaService) {}

  @Get('storage')
  @RequireScope('storage:read')
  overview(@Param('projectId') projectId: string) {
    return getStorageOverview(this.prisma, projectId, this.flags);
  }

  @Post('storage/clean')
  @HttpCode(202)
  @RequireScope('storage:write')
  clean(@Param('projectId') projectId: string, @AuditActor() actor: string, @Body() body: unknown) {
    return createCleanJob(this.prisma, projectId, body, actor);
  }

  /** QT4b (§5.6, ADR-187): áp dụng gợi ý — tính lại tại thời điểm gọi, 409 `suggestion_stale` kèm bộ mới, idempotent theo id. */
  @Post('storage/suggestions/:suggestionId/apply')
  @HttpCode(202)
  @RequireScope('storage:write')
  apply(@Param('projectId') projectId: string, @Param('suggestionId') suggestionId: string, @AuditActor() actor: string) {
    return applySuggestion(this.prisma, projectId, suggestionId, actor);
  }

  /** QT5 (§5.4, ADR-186): policy dọn tự động — luôn trả `autoCleanEnabled` + câu nói thật khi cờ tắt (E5). */
  @Get('storage/policies')
  @RequireScope('storage:read')
  policies(@Param('projectId') projectId: string) {
    return getStoragePolicies(this.prisma, projectId, this.flags);
  }

  @Put('storage/policies')
  @RequireScope('storage:write')
  putPolicies(@Param('projectId') projectId: string, @AuditActor() actor: string, @Body() body: unknown) {
    return putStoragePolicies(this.prisma, projectId, body, actor, this.flags);
  }

  /** QT6 (§8): công tắc email 70%/85% của CHÍNH người gọi (owner); 95%/LOCKED không tắt được. */
  @Get('storage/email')
  @RequireScope('storage:read')
  email(@Param('projectId') projectId: string, @CurrentUser() userId: string) {
    return getStorageEmail(this.prisma, projectId, userId);
  }

  @Put('storage/email')
  @RequireScope('storage:write')
  putEmail(@Param('projectId') projectId: string, @CurrentUser() userId: string, @Body() body: unknown) {
    return putStorageEmail(this.prisma, projectId, userId, body);
  }

  @Get('storage/clean/:jobId')
  @RequireScope('storage:read')
  cleanJob(@Param('projectId') projectId: string, @Param('jobId') jobId: string) {
    return getCleanJob(this.prisma, projectId, jobId);
  }
}
