import { Reflector } from '@nestjs/core';
import { HttpException } from '@nestjs/common';
import { AdminAuditService, PROJECT_VIEW_MAX_KEYS, PROJECT_VIEW_WINDOW_MS } from '../src/modules/admin/admin-audit.service';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { OperatorGuard } from '../src/modules/console/operator.guard';
import { AuditActor, HUB_ACTOR, auditActor, prefixedActor } from '../src/modules/auth/audit-actor';
import { REQUIRE_SCOPE_KEY } from '../src/modules/service-api/require-scope.decorator';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';

/**
 * Admin S1 (ADR-0277): `AdminAuditService.recordProjectView` — gộp 1 dòng / (admin, project) / cửa sổ, chống đua bằng
 * marker Promise, lỗi INSERT xoá marker, Map có trần. Store giả: đếm số INSERT, KHÔNG chạm DB/Redis.
 */
function setup(opts: { windowMs?: number; maxKeys?: number } = {}) {
  const inserts: any[] = [];
  let clock = 1_000_000;
  let fail: Error | null = null;
  let gate: Promise<void> | null = null;
  const prisma: any = {
    adminAudit: () => ({
      insert: async (a: any) => {
        inserts.push(a);
        if (gate) await gate;
        if (fail) throw fail;
        return { id: String(inserts.length) };
      },
    }),
  };
  const svc = new AdminAuditService(prisma, { ...opts, now: () => clock });
  return {
    svc,
    inserts,
    advance: (ms: number) => void (clock += ms),
    failWith: (e: Error | null) => void (fail = e),
    holdInsert: () => {
      let release!: () => void;
      gate = new Promise<void>((r) => (release = r));
      return () => {
        gate = null;
        release();
      };
    },
  };
}
const ADMIN = '11111111-1111-4111-8111-111111111111';
const P1 = '22222222-2222-4222-8222-222222222222';
const P2 = '33333333-3333-4333-8333-333333333333';

describe('AdminAuditService.recordProjectView — cửa sổ gộp (ADR-0277)', () => {
  it('trong cửa sổ không ghi thêm; sau cửa sổ ghi lại; project khác thì ghi riêng; meta chỉ có path của lần đầu', async () => {
    const t = setup();
    await t.svc.recordProjectView(ADMIN, P1, 'cafe', { path: '/api/v1/events' });
    await t.svc.recordProjectView(ADMIN, P1, 'cafe', { path: '/api/v1/overview' });
    t.advance(PROJECT_VIEW_WINDOW_MS - 1);
    await t.svc.recordProjectView(ADMIN, P1, 'cafe', { path: '/x' });
    expect(t.inserts).toHaveLength(1);
    expect(t.inserts[0]).toMatchObject({ actorId: ADMIN, action: 'project.view', targetKind: 'project', targetProjectId: P1, targetLabel: 'cafe', meta: { path: '/api/v1/events' } });
    await t.svc.recordProjectView(ADMIN, P2, 'book', { path: '/y' });
    expect(t.inserts).toHaveLength(2);
    t.advance(1);
    await t.svc.recordProjectView(ADMIN, P1, 'cafe', { path: '/z' });
    expect(t.inserts).toHaveLength(3);
    expect(t.inserts[2].meta).toEqual({ path: '/z' });
  });

  it('chống đua: ≥10 request SONG SONG cùng (admin, project) -> đúng 1 INSERT (marker Promise đặt trước khi chạm DB)', async () => {
    const t = setup();
    const release = t.holdInsert();
    const calls = Array.from({ length: 12 }, () => t.svc.recordProjectView(ADMIN, P1, 'cafe', { path: '/a' }));
    expect(t.inserts).toHaveLength(1); // đã chặn ngay, trước khi INSERT xong
    release();
    await Promise.all(calls);
    expect(t.inserts).toHaveLength(1);
    await t.svc.recordProjectView(ADMIN, P1, 'cafe'); // và vẫn trong cửa sổ sau khi xong
    expect(t.inserts).toHaveLength(1);
  });

  it('INSERT lỗi: lỗi lan cho CẢ request đang chờ (fail-đóng), marker bị xoá -> lần sau ghi được; không mất dấu vết cả cửa sổ', async () => {
    const t = setup();
    t.failWith(new Error('db down'));
    const release = t.holdInsert();
    const calls = [1, 2, 3].map(() => t.svc.recordProjectView(ADMIN, P1, 'cafe').then(() => 'ok', (e: Error) => e.message));
    release();
    expect(await Promise.all(calls)).toEqual(['db down', 'db down', 'db down']);
    expect(t.inserts).toHaveLength(1);
    expect(t.svc.size).toBe(0);
    t.failWith(null);
    await t.svc.recordProjectView(ADMIN, P1, 'cafe');
    expect(t.inserts).toHaveLength(2);
  });

  it('Map có trần: vượt maxKeys -> dọn khoá quá TTL rồi xoá khoá cũ nhất; kích thước không vượt trần', async () => {
    const t = setup({ maxKeys: 5 });
    for (let i = 0; i < 20; i++) {
      await t.svc.recordProjectView(ADMIN, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `p${i}`);
      expect(t.svc.size).toBeLessThanOrEqual(5);
    }
    expect(t.inserts).toHaveLength(20);
    // khoá mới nhất còn nhớ (trong cửa sổ -> không ghi lại), khoá cũ nhất đã bị cắt (ghi lại)
    await t.svc.recordProjectView(ADMIN, '00000000-0000-4000-8000-000000000019', 'p19');
    expect(t.inserts).toHaveLength(20);
    await t.svc.recordProjectView(ADMIN, '00000000-0000-4000-8000-000000000000', 'p0');
    expect(t.inserts).toHaveLength(21);
  });

  it('trần mặc định 5 000 khoá, cửa sổ mặc định 30 phút (đề xuất — chờ Admin duyệt)', () => {
    expect(PROJECT_VIEW_MAX_KEYS).toBe(5000);
    expect(PROJECT_VIEW_WINDOW_MS).toBe(30 * 60_000);
  });
});

describe('ProjectScopeGuard + cờ viaOperator (ADR-0277)', () => {
  const P = '391110c1-3a81-480a-93ab-e11de0be107a';
  function guardFor(role: 'owner' | null, adminAudit: AdminAuditService) {
    const prisma: any = {
      findProjectById: async (id: string) => ({ id, slug: 'cafe' }),
      identity: () => ({ findMembershipRole: async () => role }),
      forTenant: () => {
        throw new Error('guard KHÔNG được ghi audit_logs của tenant');
      },
    };
    return new ProjectScopeGuard(prisma, new Reflector(), adminAudit);
  }
  const ctx = (req: any) => {
    const handler = () => undefined;
    Reflect.defineMetadata(REQUIRE_SCOPE_KEY, 'read:project', handler);
    return { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => handler, getClass: () => class {} } as any;
  };
  const principal = (over: any = {}) => ({ kind: 'user', id: ADMIN, sessionId: 's', email: 'a@b.vn', name: 'A', isOperator: true, emailVerified: true, ...over });

  it('admin không-thành-viên: gọi liên tiếp 3 lần -> đúng 1 project.view; viaOperator=true; không động tới audit tenant', async () => {
    const t = setup();
    const guard = guardFor(null, t.svc);
    for (let i = 0; i < 3; i++) {
      const req: any = { method: 'GET', path: '/api/v1/overview', query: { projectId: P }, params: {}, principal: principal() };
      expect(await guard.canActivate(ctx(req))).toBe(true);
      expect(req.principal.viaOperator).toBe(true);
    }
    expect(t.inserts).toHaveLength(1);
  });

  it('admin LÀ thành viên: không ghi project.view, viaOperator=false', async () => {
    const t = setup();
    const req: any = { method: 'GET', path: '/x', query: { projectId: P }, params: {}, principal: principal() };
    await guardFor('owner', t.svc).canActivate(ctx(req));
    expect(t.inserts).toHaveLength(0);
    expect(req.principal.viaOperator).toBe(false);
  });

  it('ghi project.view lỗi -> request lỗi (fail-đóng: không có chuyện vào mà không để lại dấu vết)', async () => {
    const t = setup();
    t.failWith(new Error('db down'));
    const req: any = { method: 'GET', path: '/x', query: { projectId: P }, params: {}, principal: principal() };
    await expect(guardFor(null, t.svc).canActivate(ctx(req))).rejects.toThrow('db down');
  });
});

describe('auditActor / prefixedActor / @AuditActor (ADR-0277)', () => {
  it("viaOperator -> 'hub'; thành viên thật -> id thật", () => {
    expect(auditActor({ id: ADMIN, viaOperator: true })).toBe('hub');
    expect(auditActor({ id: ADMIN, viaOperator: false })).toBe(ADMIN);
    expect(auditActor({ id: ADMIN })).toBe(ADMIN);
    expect(HUB_ACTOR).toBe('hub');
  });

  it("dạng `user:<id>`: người thật -> user:<id>; 'hub' giữ nguyên, KHÔNG BAO GIỜ user:hub", () => {
    expect(prefixedActor(auditActor({ id: 'u1', viaOperator: false }))).toBe('user:u1');
    expect(prefixedActor(auditActor({ id: 'u1', viaOperator: true }))).toBe('hub');
  });

  it('@AuditActor() đọc principal của request: không principal -> 401', () => {
    class C {
      m(@AuditActor() _a: string) {}
    }
    const meta = Reflect.getMetadata(ROUTE_ARGS_METADATA, C, 'm');
    const factory = Object.values<any>(meta)[0].factory;
    const run = (principal: any) => factory(undefined, { switchToHttp: () => ({ getRequest: () => ({ principal }) }) });
    expect(run({ kind: 'user', id: 'u1', viaOperator: true })).toBe('hub');
    expect(run({ kind: 'user', id: 'u1' })).toBe('u1');
    expect(() => run(undefined)).toThrow();
  });
});

describe('OperatorGuard — chữ detail mới (ADR-0277)', () => {
  it('không phải admin -> 403 operator_required + message "Chỉ admin của hub mới dùng được chức năng này"; không phiên -> 401', () => {
    const run = (principal: any) => new OperatorGuard().canActivate({ switchToHttp: () => ({ getRequest: () => ({ principal }) }) } as any);
    try {
      run({ kind: 'user', id: 'u', isOperator: false });
      throw new Error('phải ném');
    } catch (e) {
      expect(e).toBeInstanceOf(HttpException);
      expect((e as HttpException).getStatus()).toBe(403);
      expect((e as HttpException).getResponse()).toMatchObject({ error: 'operator_required', message: 'Chỉ admin của hub mới dùng được chức năng này' });
    }
    expect(() => run(undefined)).toThrow(expect.objectContaining({ status: 401 }));
    expect(run({ kind: 'user', id: 'u', isOperator: true })).toBe(true);
  });
});
