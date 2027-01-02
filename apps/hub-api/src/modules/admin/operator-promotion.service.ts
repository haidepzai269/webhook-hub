import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService, promoteOperatorsFromEnv } from '@hub/database';

/**
 * Admin S2 (ADR-0276): áp `OPERATOR_EMAILS` lúc khởi động — môi trường deployed không tự chạy seed. Lỗi DB chỉ cảnh báo,
 * không chặn API khởi động (quyền admin thiếu là tạm thời, ingest chết thì không).
 */
@Injectable()
export class OperatorPromotionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(OperatorPromotionService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await promoteOperatorsFromEnv(this.prisma.identity(), process.env, {
        info: (m) => this.logger.log(m),
        warn: (m) => this.logger.warn(m),
      });
    } catch (e) {
      this.logger.warn(`OPERATOR_EMAILS: chưa áp được (${(e as Error).name})`);
    }
  }
}
