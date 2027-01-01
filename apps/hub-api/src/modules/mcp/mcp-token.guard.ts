import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PrismaService } from '@hub/database';
import { authenticatePersonalToken } from '../auth/personal-token';
import { RequestWithPrincipal } from '../service-api/principal';

/**
 * `/mcp` CHỈ nhận `Bearer whp_…` (ADR-303): không cookie, không CSRF, không API key. Quyền theo project và mức
 * đọc/ghi kiểm ở TỪNG công cụ (mcp-tools.ts). Xác thực lại ở mỗi request nên thu hồi có hiệu lực ngay.
 */
@Injectable()
export class McpTokenGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithPrincipal>();
    req.principal = await authenticatePersonalToken(this.prisma, req.headers.authorization);
    return true;
  }
}
