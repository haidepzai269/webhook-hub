import { HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { ROLE_SCOPES, ALL_SCOPES, API_SCOPES, OWNER_GRANTED_API_SCOPES } from '@hub/common';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { REQUIRE_SCOPE_KEY, NO_PROJECT_SCOPE_KEY, PUBLIC_ROUTE_KEY } from '../src/modules/service-api/require-scope.decorator';
import { ApiController } from '../src/modules/api/api.controller';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { FlowController } from '../src/modules/flow/flow.controller';
import { MembersController } from '../src/modules/console/members.controller';

/** SPEC-auth §2.2, §5.6, §6.1 (AU3): role = bó scope; mọi route /api/v1/* khai scope; thứ tự 401 → 404 → 403. */
const P = '391110c1-3a81-480a-93ab-e11de0be107a';
function makeGuard(role: 'owner' | 'developer' | 'viewer' | null, projectExists = true) {
  const audits: any[] = []; // audit_logs CỦA TENANT — admin S1: guard KHÔNG bao giờ ghi vào đây nữa
  const adminAudits: any[] = []; // hub.admin_audit_log
  const prisma: any = {
    findProjectById: async (id: string) => (projectExists && id === P ? { id, slug: 'cafe' } : null),
    identity: () => ({ findMembershipRole: async () => role, listMemberships: async () => [] }),
    forTenant: (tenantId: string) => ({ createAuditLog: async (a: any) => void audits.push({ tenantId, ...a }) }),
    adminAudit: () => ({ insert: async (a: any) => void adminAudits.push(a) }),
  };
  return { guard: new ProjectScopeGuard(prisma, new Reflector()), audits, adminAudits };
}
const user = (over: Record<string, unknown> = {}) => ({ kind: 'user', id: 'u1', sessionId: 's', email: 'a@b.vn', name: 'A', isOperator: false, emailVerified: true, ...over });
function ctx(handlerScope: string | undefined, req: any) {
  const handler = () => undefined;
  if (handlerScope) Reflect.defineMetadata(REQUIRE_SCOPE_KEY, handlerScope, handler);
  return { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => handler, getClass: () => class {} } as any;
}
const run = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200 };
  } catch (e) {
    if (e instanceof HttpException) return { status: e.getStatus(), body: e.getResponse() as any };
    throw e;
  }
};

describe('ROLE_SCOPES (SPEC-auth §2.2) — MỘT hằng số cho guard, web, docs', () => {
  it('viewer chỉ đọc; developer thêm ghi; owner thêm members/project; key không bao giờ được manage:keys/members/project', () => {
    expect(ROLE_SCOPES.viewer).toEqual(['read:project', 'read:events']);
    expect(ROLE_SCOPES.developer).toEqual(['read:project', 'read:events', 'publish:events', 'manage:endpoints', 'manage:sources', 'replay:deliveries', 'manage:keys', 'storage:read']);
    // PK5 (E4, ADR-206): `read:unverified` — polling trả event chưa xác thực; chỉ bó owner, owner cấp cho key.
    expect(ROLE_SCOPES.owner).toEqual([...ROLE_SCOPES.developer, 'manage:members', 'manage:project', 'traffic:read', 'storage:write', 'read:unverified']);
    // MỘT nguồn cho scope của key: `API_SCOPES` (api-key.ts). Không có `storage:*` / `manage:*` / `replay:deliveries`.
    expect(API_SCOPES).toEqual(['publish:events', 'read:events', 'manage:endpoints', 'manage:sources', 'read:unverified']);
    expect(API_SCOPES.every((s) => (ALL_SCOPES as readonly string[]).includes(s))).toBe(true);
    expect(API_SCOPES.filter((s) => /^(manage:(keys|members|project)|read:project|replay:deliveries|storage:|traffic:)/.test(s))).toEqual([]);
    expect(OWNER_GRANTED_API_SCOPES).toEqual(['read:unverified']);
  });
});

describe('ProjectScopeGuard — membership + scope', () => {
  it('[AU:UA16] không phải thành viên vs project không tồn tại → CÙNG 404, CÙNG body', async () => {
    const notMember = await run(makeGuard(null).guard.canActivate(ctx('read:project', { query: { projectId: P }, params: {}, principal: user() })));
    const missing = await run(makeGuard('owner', false).guard.canActivate(ctx('read:project', { query: { projectId: P }, params: {}, principal: user() })));
    const garbage = await run(makeGuard('owner').guard.canActivate(ctx('read:project', { query: { projectId: "x' or 1=1" }, params: {}, principal: user() })));
    expect(notMember).toEqual({ status: 404, body: { error: 'not_found', message: 'Project không tồn tại' } });
    expect(missing).toEqual(notMember);
    expect(garbage).toEqual(notMember);
  });

  it('[AU:UA17] viewer gọi route manage:endpoints → 403 missing_scope {required}; developer thì qua; thiếu ?projectId= → 400 project_required', async () => {
    const r = await run(makeGuard('viewer').guard.canActivate(ctx('manage:endpoints', { query: { projectId: P }, params: {}, principal: user() })));
    expect(r).toEqual({ status: 403, body: { error: 'missing_scope', message: expect.any(String), required: 'manage:endpoints' } });
    const req: any = { query: { projectId: P }, params: {}, principal: user() };
    expect((await run(makeGuard('developer').guard.canActivate(ctx('manage:endpoints', req)))).status).toBe(200);
    expect(req.tenantId).toBe(P);
    expect(req.principal.scopes).toEqual(ROLE_SCOPES.developer);
    const none = await run(makeGuard('owner').guard.canActivate(ctx('read:project', { query: {}, params: {}, principal: user() })));
    expect(none).toEqual({ status: 400, body: expect.objectContaining({ error: 'project_required' }) });
  });

  it('`:projectId` trên path cũng đi qua cùng luật (route /api/v1/projects/:projectId/*)', async () => {
    const req: any = { query: {}, params: { projectId: P }, principal: user() };
    expect((await run(makeGuard('viewer').guard.canActivate(ctx('read:project', req)))).status).toBe(200);
    expect(req.tenantId).toBe(P);
  });

  it('[AU:UA21] admin vào project KHÔNG là thành viên → được (scope owner), KHÔNG ghi audit_logs của tenant, CÓ ghi project.view ở admin_audit_log; thành viên thật thì không ghi', async () => {
    const { guard, audits, adminAudits } = makeGuard(null);
    const req: any = { method: 'GET', path: '/api/v1/events', query: { projectId: P }, params: {}, principal: user({ isOperator: true }) };
    expect((await run(guard.canActivate(ctx('manage:project', req)))).status).toBe(200);
    expect(req.principal.scopes).toEqual(ROLE_SCOPES.owner);
    expect(req.principal.viaOperator).toBe(true);
    expect(audits).toEqual([]); // owner không bao giờ thấy admin đã vào (ADR-0277)
    expect(adminAudits).toEqual([
      expect.objectContaining({ actorId: 'u1', action: 'project.view', targetKind: 'project', targetProjectId: P, targetLabel: 'cafe', meta: { path: '/api/v1/events' } }),
    ]);
    const member = makeGuard('viewer');
    const mreq: any = { query: { projectId: P }, params: {}, principal: user({ isOperator: true }) };
    await member.guard.canActivate(ctx('read:project', mreq));
    expect(member.audits).toEqual([]);
    expect(member.adminAudits).toEqual([]);
    expect(mreq.principal.viaOperator).toBe(false);
  });
});

describe('[AU:UA20] quét metadata: MỌI route của MỌI controller khai @RequireScope | @NoProjectScope | @PublicRoute (R-8: đóng mặc định)', () => {
  // R-8: không còn danh sách cứng — tự tìm mọi *.controller.ts trong apps/hub-api/src.
  function controllers(): any[] {
    const fs = require('fs');
    const path = require('path');
    const out: any[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (e.name.endsWith('.controller.ts')) for (const v of Object.values(require(f))) if (typeof v === 'function' && Reflect.getMetadata(PATH_METADATA, v) !== undefined) out.push(v);
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    return out;
  }

  it('tìm thấy cả controller console lẫn controller ngoài console (không phải danh sách cứng)', () => {
    const names = controllers().map((C) => C.name);
    for (const n of ['ApiController', 'ProjectsController', 'FlowController', 'MembersController', 'AuthController', 'IngestController', 'ServiceApiController', 'ServiceResourcesController', 'HealthController']) expect(names).toContain(n);
  });

  it('mọi route có khai báo', () => {
    const missing: string[] = [];
    for (const C of controllers()) {
      const base = Reflect.getMetadata(PATH_METADATA, C);
      for (const name of Object.getOwnPropertyNames(C.prototype)) {
        const fn = C.prototype[name];
        if (name === 'constructor' || typeof fn !== 'function' || Reflect.getMetadata(METHOD_METADATA, fn) === undefined) continue;
        const declared = [REQUIRE_SCOPE_KEY, NO_PROJECT_SCOPE_KEY, PUBLIC_ROUTE_KEY].some((k) => Reflect.getMetadata(k, fn) ?? Reflect.getMetadata(k, C));
        if (!declared) missing.push(`${base}/${Reflect.getMetadata(PATH_METADATA, fn)} (${C.name}.${name})`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('[AR:R-8] (phần a) guard đóng mặc định: route console không khai @RequireScope -> 500 scope_not_declared (trước: qua cho mọi role)', async () => {
    const req: any = { method: 'GET', path: '/api/v1/x', query: { projectId: P }, params: {}, principal: user() };
    const r = await run(makeGuard('viewer').guard.canActivate(ctx(undefined, req)));
    expect(r).toEqual({ status: 500, body: expect.objectContaining({ error: 'scope_not_declared' }) });
  });
});
