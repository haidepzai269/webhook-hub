import 'reflect-metadata';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Controller, Get, Module, Post, RequestMethod, Type, UseGuards } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { NestFactory } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import { PrismaService } from '@hub/database';
import { issueCsrfToken } from '@hub/common';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { signAccessToken } from '../src/modules/auth/tokens';
import { ACCESS_COOKIE, CSRF_COOKIE, CSRF_HEADER } from '../src/modules/auth/cookies';
import { OperatorGuard } from '../src/modules/console/operator.guard';
import { AdminModule } from '../src/modules/admin/admin.module';

/**
 * Admin S2 (SPEC-admin-console §11.1): MỌI route khu admin bắt buộc `SessionGuard` + `OperatorGuard` ở cấp LỚP. Controller
 * được TÌM trên đĩa (không liệt kê tay) rồi gọi thật qua HTTP — thêm route quên guard là đỏ.
 */
const SRC = path.resolve(__dirname, '../src');
const ADMIN_DIR = path.join(SRC, 'modules', 'admin');

function files(dir: string, suffix: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, suffix) : p.endsWith(suffix) ? [p] : [];
  });
}
const controllersIn = (file: string): Type[] =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Object.values(require(file) as Record<string, unknown>).filter(
    (v): v is Type => typeof v === 'function' && Reflect.getMetadata(PATH_METADATA, v) !== undefined,
  );
const DISCOVERED = files(ADMIN_DIR, '.ts').flatMap(controllersIn);

const NORMAL = '11111111-1111-1111-1111-111111111111';
const ADMIN = '22222222-2222-2222-2222-222222222222';
const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });
const jwt = new JwtService();

/** Token TOÀN QUYỀN của chính admin — vẫn không được vào khu admin (ADR-302). */
const ADMIN_TOKEN = `whp_${'a'.repeat(43)}`;

const prisma = {
  identity: () => ({
    findPersonalTokenByHash: async (hash: string) =>
      hash === createHash('sha256').update(ADMIN_TOKEN).digest('hex')
        ? {
            id: 't-admin',
            tokenHash: hash,
            access: 'full',
            expiresAt: null,
            revokedAt: null,
            lastUsedAt: new Date(),
            user: { id: ADMIN, email: 'a@t.vn', name: 'A', emailVerifiedAt: new Date() },
          }
        : null,
    touchPersonalTokenLastUsed: async () => undefined,
    findLiveSessionWithUser: async (sid: string) => {
      const userId = sid.replace(/^s-/, '');
      return { id: sid, userId, user: { id: userId, email: 'u@t.vn', name: 'U', isOperator: userId === ADMIN, emailVerifiedAt: new Date() } };
    },
  }),
  adminAudit: () => ({ page: async () => [] }),
};

interface Route {
  method: string;
  url: string;
  name: string;
}

function routesOf(c: Type): Route[] {
  const base = String(Reflect.getMetadata(PATH_METADATA, c));
  return Object.getOwnPropertyNames(c.prototype).flatMap((key) => {
    const handler = c.prototype[key] as object;
    if (typeof handler !== 'function' || Reflect.getMetadata(METHOD_METADATA, handler) === undefined) return [];
    const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
    const sub = String(Reflect.getMetadata(PATH_METADATA, handler));
    const url = `/${base}/${sub}`.replace(/\/+/g, '/').replace(/\/$/, '').replace(/:\w+/g, NORMAL);
    return [{ method: method === 'ALL' ? 'POST' : method, url, name: `${c.name}.${key}` }];
  });
}

/** Trả danh sách vi phạm (rỗng = mọi route được chặn đúng). */
async function violations(controllers: Type[]): Promise<string[]> {
  const out: string[] = [];
  for (const c of controllers) {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, c) ?? []) as unknown[];
    if (guards[0] !== SessionGuard || !guards.includes(OperatorGuard)) out.push(`${c.name}: cấp lớp phải có @UseGuards(SessionGuard, OperatorGuard)`);
  }
  // Phụ thuộc khác của controller được thay bằng đối tượng rỗng — ở đây chỉ kiểm guard.
  const known = new Set<unknown>([PrismaService, JwtService]);
  const stubs = [...new Set(controllers.flatMap((c) => (Reflect.getMetadata('design:paramtypes', c) ?? []) as unknown[]))]
    .filter((d) => !known.has(d))
    .map((d) => ({ provide: d as Type, useValue: {} }));
  @Module({
    controllers,
    providers: [{ provide: PrismaService, useValue: prisma }, { provide: JwtService, useValue: jwt }, { provide: AUTH_CONFIG, useValue: cfg }, SessionGuard, OperatorGuard, ...stubs],
  })
  class ProbeModule {}
  const app = await NestFactory.create(ProbeModule, { logger: false });
  app.use(cookieParser());
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const cookie = (userId: string) => {
    const sid = `s-${userId}`;
    const csrf = issueCsrfToken(cfg.csrfSecret, sid);
    return { csrf, header: `${ACCESS_COOKIE}=${signAccessToken(jwt, cfg, { userId, sessionId: sid })}; ${CSRF_COOKIE}=${csrf}` };
  };
  const call = async (r: Route, userId: string | null, withCsrf: boolean) => {
    const headers: Record<string, string> = {};
    if (userId) {
      const c = cookie(userId);
      headers.cookie = c.header;
      if (withCsrf) headers[CSRF_HEADER] = c.csrf;
    }
    const res = await fetch(base + r.url, { method: r.method, headers });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return { status: res.status, error: body.error };
  };
  try {
    for (const r of controllers.flatMap(routesOf)) {
      const expectIt = (label: string, got: { status: number; error?: string }, status: number, error: string) => {
        if (got.status !== status || got.error !== error) out.push(`${r.name} ${r.method} ${r.url}: ${label} phải ${status} ${error}, nhận ${got.status} ${got.error}`);
      };
      expectIt('không phiên', await call(r, null, false), 401, 'unauthenticated');
      expectIt('người thường', await call(r, NORMAL, true), 403, 'operator_required');
      if (r.method !== 'GET') expectIt('admin thiếu CSRF', await call(r, ADMIN, false), 403, 'csrf_failed');
      const byToken = await fetch(base + r.url, { method: r.method, headers: { authorization: `Bearer ${ADMIN_TOKEN}` } });
      expectIt('token toàn quyền của admin', { status: byToken.status, error: ((await byToken.json().catch(() => ({}))) as { error?: string }).error }, 403, 'token_not_allowed');
      const ok = await call(r, ADMIN, true);
      if (ok.status === 401 || ok.status === 403) out.push(`${r.name}: admin hợp lệ bị chặn (${ok.status} ${ok.error})`);
    }
  } finally {
    await app.close();
  }
  return out;
}

describe('[AD:S2-12] mọi route khu admin có SessionGuard + OperatorGuard', () => {
  jest.setTimeout(60_000);
  it('tìm thấy controller; AdminModule không đăng ký controller nào ngoài thư mục; ngoài thư mục không ai dùng đường admin/', () => {
    expect(DISCOVERED.map((c) => c.name)).toContain('AdminAuditController');
    for (const c of Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AdminModule) as Type[]) expect(DISCOVERED).toContain(c);
    const outside = files(SRC, '.controller.ts')
      .filter((f) => !f.startsWith(ADMIN_DIR + path.sep))
      .flatMap(controllersIn)
      .flatMap(routesOf)
      .filter((r) => /(^|\/)admin(\/|$)/.test(r.url)); // path LỚP + method: `@Controller('api/v1')` + `@Get('admin/x')` cũng bị bắt
    expect(outside.map((r) => r.name)).toEqual([]);
  });

  it('gọi thật từng route: không phiên 401, người thường 403 operator_required, admin thiếu CSRF 403 csrf_failed, token whp_ của admin 403 token_not_allowed', async () => {
    expect(DISCOVERED.flatMap(routesOf).length).toBeGreaterThan(0);
    expect(await violations(DISCOVERED)).toEqual([]);
  });

  it('tự kiểm: route quên guard (hoặc thiếu OperatorGuard) thì bài kiểm ĐỎ', async () => {
    @Controller('api/v1/admin/probe-open')
    class OpenController {
      @Get()
      list() {
        return [];
      }
    }
    @Controller('api/v1/admin/probe-session-only')
    @UseGuards(SessionGuard)
    class SessionOnlyController {
      @Post()
      create() {
        return {};
      }
    }
    const found = await violations([OpenController, SessionOnlyController]);
    expect(found.some((v) => v.startsWith('OpenController.list') && v.includes('không phiên'))).toBe(true);
    expect(found.some((v) => v.startsWith('SessionOnlyController.create') && v.includes('người thường'))).toBe(true);
  });
});
