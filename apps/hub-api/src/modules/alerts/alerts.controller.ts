import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { MAIL_SENDER, MailSender } from '@hub/common';
import { PrismaService } from '@hub/database';
import { SessionGuard } from '../auth/session.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { clientIp } from '../auth/client-ip';
import { OperatorGuard } from '../console/operator.guard';
import { NoProjectScope } from '../service-api/require-scope.decorator';
import { RequestWithPrincipal } from '../service-api/principal';
import {
  AlertListQuery,
  ackAlert,
  ackAllAlerts,
  alertSummaryFor,
  getAlertPreferences,
  listAlertsFor,
  putAlertPreferences,
  putUserLocale,
  sendTestAlertEmail,
} from './alerts-api';
import { AUTH_CONFIG, AuthConfig } from '../auth/auth-config';
import { adminRequestContext } from '../admin/admin-request-context';

const OPERATOR_SCOPE = 'chuông của operator nhìn MỌI project (SPEC-canh-bao §5.2) — OperatorGuard, đọc qua escape hatch có tên';
const VIEWER_SCOPE =
  'chuông theo quyền (QT6, E3): operator nhìn MỌI project; owner chỉ cảnh báo dung lượng của project mình là owner — lọc trong escape hatch có tên';

/**
 * CB3 (SPEC-canh-bao-nhan-dinh §5.2, ADR-169): API cảnh báo + tuỳ chọn cảnh báo. Không qua `ProjectScopeGuard`: chuông
 * là xuyên project. QT6 (E3, ADR-190): `GET /alerts`, `/alerts/summary` mở cho OWNER (chỉ cảnh báo dung lượng của project
 * mình, developer/viewer vẫn 403); ack, ack-all, tuỳ chọn, gửi thử giữ `OperatorGuard`.
 */
@Controller('api/v1')
@UseGuards(SessionGuard)
export class AlertsController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MAIL_SENDER) private readonly mail: MailSender,
    @Inject(AUTH_CONFIG) private readonly cfg: AuthConfig,
  ) {}

  @Get('alerts')
  @NoProjectScope(VIEWER_SCOPE)
  list(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string, @Query() q: AlertListQuery) {
    return listAlertsFor(this.prisma, { userId, isOperator: viewerIsOperator(req) }, q);
  }

  @Get('alerts/summary')
  @NoProjectScope(VIEWER_SCOPE)
  summary(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string) {
    return alertSummaryFor(this.prisma, { userId, isOperator: viewerIsOperator(req) });
  }

  @Post('alerts/ack-all')
  @UseGuards(OperatorGuard)
  @HttpCode(HttpStatus.OK)
  @NoProjectScope(OPERATOR_SCOPE)
  ackAll(@Req() req: RequestWithPrincipal, @Body() body: unknown, @Query() q: Record<string, unknown>, @CurrentUser() actor: string) {
    return ackAllAlerts(this.prisma, body, q, actor, new Date(), adminRequestContext(req));
  }

  @Post('alerts/:id/ack')
  @UseGuards(OperatorGuard)
  @HttpCode(HttpStatus.OK)
  @NoProjectScope(OPERATOR_SCOPE)
  ack(@Req() req: RequestWithPrincipal, @Param('id') id: string, @CurrentUser() actor: string) {
    return ackAlert(this.prisma, id, actor, new Date(), adminRequestContext(req));
  }

  @Get('me/alert-preferences')
  @UseGuards(OperatorGuard)
  @NoProjectScope('tuỳ chọn cảnh báo gắn NGƯỜI (IdentityRepository), chỉ operator')
  getPreferences(@CurrentUser() userId: string) {
    return getAlertPreferences(this.prisma, userId);
  }

  @Put('me/alert-preferences')
  @UseGuards(OperatorGuard)
  @NoProjectScope('tuỳ chọn cảnh báo gắn NGƯỜI (IdentityRepository), chỉ operator')
  putPreferences(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string, @Body() body: unknown) {
    return putAlertPreferences(this.prisma, userId, body, clientIp(req));
  }

  /** CB5 (§5.2, §8.5): thư mẫu tới email đã xác minh của CHÍNH người gọi — 3 lần/giờ (đếm ở Postgres, `auth_audit`). */
  @Post('me/alert-preferences/test-email')
  @UseGuards(OperatorGuard)
  @HttpCode(HttpStatus.OK)
  @NoProjectScope('email thử tới CHÍNH người gọi (IdentityRepository), chỉ operator')
  testEmail(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string) {
    return sendTestAlertEmail(this.prisma, this.mail, userId, clientIp(req), this.cfg.webPublicUrl);
  }
}

/** Cờ operator từ CHÍNH principal mà SessionGuard dựng (không tin client). */
function viewerIsOperator(req: RequestWithPrincipal): boolean {
  const p = req.principal;
  return !!p && p.kind === 'user' && p.isOperator === true;
}

/** DINH-CHINH D3: ngôn ngữ của CHÍNH người dùng (mọi người dùng — nút Ngôn ngữ của console gọi; worker đọc cho email). */
@Controller('api/v1/me')
@UseGuards(SessionGuard)
export class MeLocaleController {
  constructor(private readonly prisma: PrismaService) {}

  @Put('locale')
  @NoProjectScope('ngôn ngữ của CHÍNH người gọi — users.locale qua IdentityRepository')
  putLocale(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string, @Body() body: unknown) {
    return putUserLocale(this.prisma, userId, body, clientIp(req));
  }
}
