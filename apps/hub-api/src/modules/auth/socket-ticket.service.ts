import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '@hub/database';
import { AUTH_CONFIG, AuthConfig } from './auth-config';
import { signSocketTicket } from './tokens';
import { resolveProjectScope } from '../console/project-scope.guard';
import { UserPrincipal } from '../service-api/principal';
import { AdminAuditService } from '../admin/admin-audit.service';

/**
 * SPEC-auth §5.7: `GET /auth/socket-ticket?projectId=` -> `{ticket}`. Quyền vào project kiểm bằng ĐÚNG luật của
 * console (`resolveProjectScope`) để HTTP và socket không bao giờ lệch nhau. Socket.IO không đi qua rewrites của
 * web (khác site ở deployed) nên dùng vé thay cookie.
 */
@Injectable()
export class SocketTicketService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Inject(AUTH_CONFIG) private readonly cfg: AuthConfig,
    private readonly adminAudit: AdminAuditService,
  ) {}

  async issue(principal: UserPrincipal, projectId: unknown): Promise<{ ticket: string; projectId: string }> {
    const scoped = await resolveProjectScope(this.prisma, projectId, principal);
    // §5.7: vé chỉ cho người có read:project (mọi role hiện có đều có — kiểm tường minh để role mới không lọt).
    if (!scoped.scopes.includes('read:project')) {
      throw new HttpException({ error: 'missing_scope', message: 'Role hiện tại không có quyền read:project', required: 'read:project' }, HttpStatus.FORBIDDEN);
    }
    // R-13 (review AU): admin xin vé cho project không phải của mình -> dấu vết như HTTP (UA21): `project.view` gộp cửa sổ ở
    // `admin_audit_log` (CÙNG cửa sổ với ProjectScopeGuard), KHÔNG ghi audit_logs của tenant (ADR-0277).
    if (scoped.viaOperator) {
      await this.adminAudit.recordProjectView(principal.id, scoped.projectId, scoped.projectSlug, { path: '/auth/socket-ticket' });
    }
    return { ticket: signSocketTicket(this.jwt, this.cfg, { userId: principal.id, sessionId: principal.sessionId, projectId: scoped.projectId }), projectId: scoped.projectId };
  }
}
