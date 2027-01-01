import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PrismaService } from '@hub/database';
import { configuredOrigins } from '../../cors';
import { authenticatePersonalToken } from '../auth/personal-token';
import { hubError } from '../errors/hub-error';
import { RequestWithPrincipal } from '../service-api/principal';

/**
 * MCP Streamable HTTP bắt buộc kiểm `Origin` (chống DNS rebinding). Không có header = client không phải trình duyệt
 * (Claude Code…) -> qua. Có header thì phải đúng một origin đã cấu hình cho CORS (`WEB_PUBLIC_URL`, `CORS_ORIGINS`);
 * chưa cấu hình gì -> mọi trình duyệt bị từ chối.
 */
export function assertAllowedOrigin(origin: string | undefined, env: Record<string, string | undefined> = process.env): void {
  if (origin === undefined) return;
  const allowed = configuredOrigins(env).map((o) => URL.canParse(o) && new URL(o).origin);
  if (!allowed.includes(origin)) throw hubError('forbidden', {}, 'Origin này không được gọi /mcp — thêm vào CORS_ORIGINS nếu là công cụ của bạn');
}

/**
 * `/mcp` CHỈ nhận `Bearer whp_…` (ADR-303): không cookie, không CSRF, không API key. Quyền theo project và mức
 * đọc/ghi kiểm ở TỪNG công cụ (mcp-tools.ts). Xác thực lại ở mỗi request nên thu hồi có hiệu lực ngay.
 */
@Injectable()
export class McpTokenGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithPrincipal>();
    assertAllowedOrigin(req.headers.origin);
    req.principal = await authenticatePersonalToken(this.prisma, req.headers.authorization);
    return true;
  }
}
