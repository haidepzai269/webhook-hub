import { randomUUID } from 'crypto';
import { Reflector } from '@nestjs/core';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { PrismaService } from '@hub/database';
import { logger } from '@hub/common';
import { describeDb, newTestPrisma, purgeAdminAuditForTestUsers } from '../../../libs/database/test/support/test-db';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { StorageController } from '../src/modules/storage/storage.controller';
import { AdminAuditService } from '../src/modules/admin/admin-audit.service';
import { AdminAuditController } from '../src/modules/admin/admin-audit.controller';
import { ackAlert, ackAllAlerts } from '../src/modules/alerts/alerts-api';
import { ConsoleEndpointsController } from '../src/modules/console/endpoints.controller';
import { SourceConnectionsController } from '../src/modules/console/source-connections.controller';
import { MembersService } from '../src/modules/auth/members.service';
import { REQUIRE_SCOPE_KEY } from '../src/modules/service-api/require-scope.decorator';

/**
 * Admin S1 (ADR-0277/0280) trên Postgres THẬT, code chạy bằng `hub_app` (RLS bật, REVOKE có hiệu lực):
 *   - `admin_audit_log` append-only: hub_app UPDATE/DELETE/TRUNCATE đều lỗi — REVOKE độc lập với trigger;
 *   - admin không-thành-viên vào project -> 1 dòng `project.view` / cửa sổ, KHÔNG ghi `operator.access` ở audit tenant;
 *   - owner không thấy `operator.access` cũ (audit-logs / page / facets); id admin không lọt vào audit/cột `*_by` của tenant.
 */
describeDb('[AD:S1] nhật ký admin append-only + owner không thấy admin (Postgres, hub_app)', () => {
  const owner = newTestPrisma('owner');
  const app = newTestPrisma('app');
  const svc = new PrismaService();
  const run = randomUUID().slice(0, 8);
  const X = randomUUID();
  const Y = randomUUID();
  let admin = '';
  let member = '';
  const users: string[] = [];

  const handlerWithScope = (scope: string) => {
    const h = () => undefined;
    Reflect.defineMetadata(REQUIRE_SCOPE_KEY, scope, h);
    return h;
  };
  const gctx = (req: any, scope = 'read:project') => ({ switchToHttp: () => ({ getRequest: () => req }), getHandler: () => handlerWithScope(scope), getClass: () => class {} }) as any;
  const principal = (id: string, isOperator: boolean) => ({ kind: 'user' as const, id, sessionId: randomUUID(), email: `${id}@t.vn`, name: 'T', isOperator, emailVerified: true }) as any;
  const reqFor = (p: any, projectId: string, method = 'GET', path = '/api/v1/overview') => ({ method, path, query: { projectId }, params: {}, principal: p }) as any;
  /** Giá trị của param `@AuditActor()` đúng như Nest sẽ truyền vào handler (đọc metadata thật của controller). */
  const auditActorOf = (ctrl: any, method: string, req: any) => {
    const meta = Reflect.getMetadata(ROUTE_ARGS_METADATA, ctrl.constructor, method) as Record<string, { index: number; factory: any }>;
    const entry = Object.values(meta).find((m) => typeof m.factory === 'function' && m.factory.toString().includes('auditActor'));
    if (!entry) throw new Error(`${method} không dùng @AuditActor()`);
    return entry.factory(undefined, { switchToHttp: () => ({ getRequest: () => req }) });
  };
  const viewRows = (projectId: string) => owner.adminAuditLog.findMany({ where: { actorId: admin, targetProjectId: projectId, action: 'project.view' } });

  beforeAll(async () => {
    for (const [id, slug] of [[X, `ad-x-${run}`], [Y, `ad-y-${run}`]]) await owner.project.create({ data: { id, slug, name: `Project ${slug}` } });
    admin = (await owner.user.create({ data: { email: `ad-op-${run}@t.vn`, name: 'Adm', isOperator: true } })).id;
    member = (await owner.user.create({ data: { email: `ad-mem-${run}@t.vn`, name: 'Mem', isOperator: true } })).id;
    users.push(admin, member);
    await owner.projectMember.create({ data: { tenantId: X, userId: member, role: 'owner' } });
  }, 60_000);

  afterAll(async () => {
    await purgeAdminAuditForTestUsers(owner, users); // dòng nhật ký của user fixture (append-only: chỉ test được tạm tắt trigger)
    await owner.storageCleanJob.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.alert.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.auditLog.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.emailToken.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.subscription.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.destination.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.apiKey.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.source.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.projectMember.deleteMany({ where: { tenantId: { in: [X, Y] } } });
    await owner.user.deleteMany({ where: { id: { in: users } } });
    await owner.project.deleteMany({ where: { id: { in: [X, Y] } } });
    await Promise.all([owner.$disconnect(), app.$disconnect(), svc.$disconnect()]);
  });

  it('tiền đề: code chạy bằng hub_app, không superuser, không BYPASSRLS', async () => {
    const [r] = await app.$queryRaw<{ u: string; su: boolean; by: boolean }[]>`SELECT current_user AS u, rolsuper AS su, rolbypassrls AS by FROM pg_roles WHERE rolname = current_user`;
    expect(r).toEqual({ u: 'hub_app', su: false, by: false });
  });

  it('append-only: hub_app UPDATE / DELETE / TRUNCATE đều lỗi; \\dp chỉ còn SELECT, INSERT; REVOKE có tác dụng ĐỘC LẬP với trigger', async () => {
    const [row] = await app.$queryRaw<{ id: bigint }[]>`
      INSERT INTO hub.admin_audit_log (actor_id, action, target_kind, target_label) VALUES (${admin}::uuid, 'project.view', 'project', ${'seed-' + run}) RETURNING id`;
    const privs = await owner.$queryRaw<{ p: string }[]>`SELECT privilege_type AS p FROM information_schema.role_table_grants WHERE grantee = 'hub_app' AND table_schema = 'hub' AND table_name = 'admin_audit_log' ORDER BY 1`;
    expect(privs.map((x) => x.p)).toEqual(['INSERT', 'SELECT']);
    const fails = async (sql: string) => {
      try {
        await app.$executeRawUnsafe(sql);
        return 'KHÔNG LỖI';
      } catch (e) {
        return String((e as Error).message);
      }
    };
    const updateSql = `UPDATE hub.admin_audit_log SET target_label = 'x' WHERE id = ${row.id}`;
    const deleteSql = `DELETE FROM hub.admin_audit_log WHERE id = ${row.id}`;
    const truncSql = `TRUNCATE hub.admin_audit_log`;
    // (1) lớp quyền: lỗi do THIẾU QUYỀN (permission denied), không phải do trigger
    for (const sql of [updateSql, deleteSql, truncSql]) expect(await fails(sql)).toMatch(/permission denied/i);
    // (2) lớp trigger, độc lập: owner (không bị REVOKE) vẫn bị trigger chặn
    for (const sql of [updateSql, deleteSql, truncSql]) {
      try {
        await owner.$executeRawUnsafe(sql);
        throw new Error('KHÔNG LỖI: ' + sql);
      } catch (e) {
        expect(String((e as Error).message)).toMatch(/chỉ ghi thêm/);
      }
    }
    // (3) vô hiệu trigger: hub_app VẪN lỗi permission denied -> REVOKE hoạt động độc lập trigger. Tất cả trong MỘT
    // transaction của owner rồi ROLLBACK: trạng thái "trigger tắt" không bao giờ được commit, worker khác không thấy.
    const rollback = new Error('rollback có chủ đích');
    await expect(
      owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`ALTER TABLE hub.admin_audit_log DISABLE TRIGGER USER`);
        await tx.$executeRawUnsafe(`SET LOCAL ROLE hub_app`);
        expect(await tx.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`).toEqual([{ u: 'hub_app' }]);
        for (const sql of [updateSql, deleteSql, truncSql]) {
          await tx.$executeRawUnsafe('SAVEPOINT s');
          let message = 'KHÔNG LỖI';
          try {
            await tx.$executeRawUnsafe(sql);
          } catch (e) {
            message = String((e as Error).message);
          }
          expect(message).toMatch(/permission denied/i);
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT s');
        }
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    expect(await owner.adminAuditLog.count({ where: { id: row.id } })).toBe(1);
  }, 30_000);

  it('admin (không là thành viên) gọi route console của X 3 lần liên tiếp -> đúng 1 project.view; project khác -> thêm 1; audit_logs của X KHÔNG có operator.access', async () => {
    const guard = new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc));
    const p = principal(admin, true);
    for (let i = 0; i < 3; i++) await guard.canActivate(gctx(reqFor(p, X)));
    expect(await viewRows(X)).toHaveLength(1);
    expect(await viewRows(X)).toEqual([expect.objectContaining({ targetKind: 'project', targetLabel: `ad-x-${run}`, meta: { path: '/api/v1/overview' } })]);
    await guard.canActivate(gctx(reqFor(p, Y)));
    expect(await viewRows(Y)).toHaveLength(1);
    expect(await owner.auditLog.count({ where: { tenantId: { in: [X, Y] }, action: 'operator.access' } })).toBe(0);
    // chạy song song 12 request MỚI cho một project chưa từng xem -> vẫn đúng 1 dòng
    const Z = randomUUID();
    await owner.project.create({ data: { id: Z, slug: `ad-z-${run}`, name: 'Z' } });
    try {
      const g2 = new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc));
      await Promise.all(Array.from({ length: 12 }, () => g2.canActivate(gctx(reqFor(p, Z)))));
      expect(await viewRows(Z)).toHaveLength(1);
    } finally {
      await owner.auditLog.deleteMany({ where: { tenantId: Z } });
      await owner.project.delete({ where: { id: Z } });
    }
  });

  it('thành viên thật (kể cả khi là operator) KHÔNG ghi project.view', async () => {
    const guard = new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc));
    const req = reqFor(principal(member, true), X);
    await guard.canActivate(gctx(req));
    expect(req.principal.viaOperator).toBe(false);
    expect(await owner.adminAuditLog.count({ where: { actorId: member } })).toBe(0);
  });

  it('dọn fixture là MỘT transaction: khi DELETE đang chờ khoá dòng, phiên khác KHÔNG thấy trigger bị tắt', async () => {
    const u = (await owner.user.create({ data: { email: `ad-purge-${run}@t.vn`, name: 'P' } })).id;
    users.push(u);
    await app.$executeRaw`INSERT INTO hub.admin_audit_log (actor_id, action, target_kind, target_label) VALUES (${u}::uuid, 'project.view', 'project', 'purge')`;
    const blocker = newTestPrisma('owner');
    const sleep = () => new Promise((r) => setTimeout(r, 50));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holding = blocker.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM hub.admin_audit_log WHERE actor_id = ${u}::uuid FOR UPDATE`;
        locked();
        await held;
      },
      { timeout: 20_000 },
    );
    try {
      await isLocked;
      const purge = purgeAdminAuditForTestUsers(owner, [u]);
      let waiting = 0n;
      for (let i = 0; i < 100 && waiting === 0n; i++) {
        await sleep();
        [{ n: waiting }] = await blocker.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'DELETE FROM hub.admin_audit_log WHERE actor_id%'`;
      }
      expect(Number(waiting)).toBeGreaterThan(0);
      const off = await blocker.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_trigger WHERE tgrelid = 'hub.admin_audit_log'::regclass AND NOT tgisinternal AND tgenabled = 'D'`;
      expect(Number(off[0].n)).toBe(0);
      release();
      await purge;
      await holding;
      expect(await owner.adminAuditLog.count({ where: { actorId: u } })).toBe(0);
    } finally {
      release();
      await holding.catch(() => undefined);
      await blocker.$disconnect();
    }
  }, 30_000);

  it('owner đọc audit-logs + page + facets với DB đã seed dòng operator.access CŨ -> không thấy dòng đó, không thấy giá trị chỉ sinh ra từ nó', async () => {
    const sentinelType = `zz_oa_type_${run}`;
    await owner.auditLog.createMany({
      data: [
        { tenantId: X, action: 'operator.access', entityType: sentinelType, entityId: X, actor: `zz-admin-${admin}`, metadata: { method: 'GET' } },
        { tenantId: X, action: 'source.create', entityType: 'source', entityId: randomUUID(), actor: member },
      ],
    });
    const repo = svc.forTenant(X);
    const list = await repo.findAuditLogs({ limit: 100 });
    expect(list.some((r: any) => r.action === 'operator.access')).toBe(false);
    expect(list.some((r: any) => r.action === 'source.create')).toBe(true);
    const page = await repo.findAuditLogPage({ limit: 100, dir: 'older' } as any);
    expect(page.some((r) => r.action === 'operator.access')).toBe(false);
    expect(page.some((r) => r.action === 'source.create')).toBe(true);
    const facets = await repo.findAuditFacets();
    expect(facets.actions).not.toContain('operator.access');
    expect(facets.entityTypes).not.toContain(sentinelType);
    expect(facets.actors).not.toContain(`zz-admin-${admin}`);
    expect(facets.actions).toContain('source.create');
    // lọc đúng theo action ẩn cũng không lộ
    const filtered = await repo.findAuditLogPage({ limit: 100, dir: 'older', action: 'operator.access' } as any);
    expect(filtered).toEqual([]);
  });

  it("actor='hub': quota, ack cảnh báo, storage clean job — audit_logs và cột *_by của tenant KHÔNG chứa id admin; owner đọc alert -> acknowledgedBy 'hub'", async () => {
    // quota (route chỉ admin): luôn 'hub'
    const projects = new ProjectsController(svc);
    await projects.setStorageQuota(reqFor(principal(admin, true), X, 'PUT', '/api/v1/projects/x/storage-quota'), X, { storageQuotaMb: 200 });
    // ack cảnh báo
    const alertId = randomUUID();
    await owner.alert.create({ data: { id: alertId, tenantId: X, rule: 'destination.failing', severity: 'warning', subjectType: 'destination', subjectId: randomUUID(), openedAt: new Date(), lastSeenAt: new Date(), facts: {} } });
    await ackAlert(svc, alertId, admin);
    // route ghi qua @AuditActor() với admin không-thành-viên: guard đặt cờ rồi decorator trả 'hub'
    const guard = new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc));
    const req = reqFor(principal(admin, true), X, 'POST', '/api/v1/projects/x/storage/clean');
    await guard.canActivate(gctx(req, 'storage:write'));
    const actor = auditActorOf(StorageController.prototype, 'clean', req);
    expect(actor).toBe('hub');
    await new StorageController(svc).clean(X, actor, { action: 'trim', importance: ['low'], olderThan: '30d' });
    await new StorageController(svc).putPolicies(X, actor, { policies: [{ importance: 'medium', action: 'trim', afterDays: 7, trigger: 'always' }] });

    const actors = await owner.$queryRaw<{ actor: string }[]>`SELECT DISTINCT actor FROM hub.audit_logs WHERE tenant_id = ${X}::uuid AND created_at > now() - interval '1 hour' AND action <> 'operator.access'`;
    expect(JSON.stringify(actors)).not.toContain(admin);
    const byAction = Object.fromEntries((await owner.auditLog.findMany({ where: { tenantId: X, action: { in: ['project.storage_quota_changed', 'alert.acknowledged', 'storage.clean.requested', 'storage.policies.update'] } } })).map((r) => [r.action, r.actor]));
    expect(byAction).toEqual({ 'project.storage_quota_changed': 'hub', 'alert.acknowledged': 'hub', 'storage.clean.requested': 'hub', 'storage.policies.update': 'hub' });
    const jobs = await owner.storageCleanJob.findMany({ where: { tenantId: X } });
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.every((j) => j.requestedBy === 'hub')).toBe(true);
    expect(await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM hub.storage_policies WHERE tenant_id = ${X}::uuid AND updated_by = ${admin}`).toEqual([{ n: 0n }]);
    // owner (thành viên) gọi GET alerts: acknowledgedBy là 'hub', không phải uuid admin
    const ownerSees = await svc.ownerAlertsAcrossTenants(member, ['destination.failing'], { limit: 10, dir: 'older' } as any);
    const mine = ownerSees.find((a) => a.id === alertId);
    expect(mine).toBeDefined();
    expect(mine!.acknowledgedBy).toBe('hub');
    expect(JSON.stringify(ownerSees)).not.toContain(admin);
    // chưa ack -> null
    const A2 = randomUUID();
    await owner.alert.create({ data: { id: A2, tenantId: X, rule: 'destination.failing', severity: 'warning', subjectType: 'destination', subjectId: randomUUID(), openedAt: new Date(), lastSeenAt: new Date(), facts: {} } });
    const again = await svc.ownerAlertsAcrossTenants(member, ['destination.failing'], { limit: 10, dir: 'older' } as any);
    expect(again.find((a) => a.id === A2)!.acknowledgedBy).toBeNull();
  });

  /** Admin không-thành-viên đi qua guard thật (đặt cờ viaOperator) rồi trả request cho test gọi controller. */
  const asOutsideAdmin = async (scope: string) => {
    const req = reqFor(principal(admin, true), X, 'POST', '/x');
    await new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc)).canActivate(gctx(req, scope));
    return req;
  };
  const actorsOf = async (actions: string[]) =>
    (await owner.auditLog.findMany({ where: { tenantId: X, action: { in: actions } }, select: { action: true, actor: true } })).map((r) => `${r.action}=${r.actor}`).sort();

  it("actor='hub' ở api_key.created/revoked, endpoint create/verify/rotate (không user:hub) và ack-all", async () => {
    const projects = new ProjectsController(svc);
    const kreq = await asOutsideAdmin('manage:keys');
    const key = await projects.createKey(kreq, auditActorOf(ProjectsController.prototype, 'createKey', kreq), X, { serviceName: `svc-${run}`, scopes: ['publish:events'] });
    await projects.revokeKey(auditActorOf(ProjectsController.prototype, 'revokeKey', kreq), X, key.id);

    const endpoints = new ConsoleEndpointsController(svc, { challenge: async () => ({ verification: 'VERIFIED', verificationError: null }) } as any);
    const ereq = await asOutsideAdmin('manage:endpoints');
    const made = await endpoints.create(X, auditActorOf(ConsoleEndpointsController.prototype, 'create', ereq), { name: `ep-${run}`, url: 'https://example.com/hook', eventTypes: ['payment.received'] });
    const epId = (made.endpoint as any).id;
    await endpoints.verify(X, auditActorOf(ConsoleEndpointsController.prototype, 'verify', ereq), epId);
    await endpoints.rotateSecret(X, auditActorOf(ConsoleEndpointsController.prototype, 'rotateSecret', ereq), epId);

    const alertId = randomUUID();
    await owner.alert.create({ data: { id: alertId, tenantId: X, rule: 'destination.failing', severity: 'warning', subjectType: 'destination', subjectId: randomUUID(), openedAt: new Date(), lastSeenAt: new Date(), facts: {} } });
    await ackAllAlerts(svc, { ids: [alertId] }, {}, admin);

    const got = await actorsOf(['api_key.created', 'api_key.revoked', 'endpoint.create', 'endpoint.verified', 'endpoint.secret_rotated', 'subscription.create', 'alert.acknowledged_all']);
    expect(got.length).toBeGreaterThanOrEqual(8);
    expect(got.filter((x) => !x.endsWith('=hub'))).toEqual([]);
    // mọi route kết nối provider đọc actor qua @AuditActor() (gọi thật cần PayOS/Stripe)
    const creq = await asOutsideAdmin('manage:sources');
    for (const m of ['connect', 'connectExisting', 'retry', 'disconnect', 'deleteCredentials']) {
      expect(auditActorOf(SourceConnectionsController.prototype, m, creq)).toBe('hub');
    }
  });

  it("lời mời do admin không-thành-viên gửi: owner thấy invitedBy 'hub', không thấy id admin; lời mời của thành viên giữ id; DB giữ id gốc", async () => {
    const members = new MembersService(svc, { send: async () => undefined } as any, { webPublicUrl: '' } as any);
    const areq = await asOutsideAdmin('manage:members');
    const byAdmin = await members.invite(areq.principal, X, { email: `inv-a-${run}@t.vn`, role: 'viewer' }, {} as any);
    const byMember = await members.invite({ ...principal(member, false), viaOperator: false }, X, { email: `inv-m-${run}@t.vn`, role: 'viewer' }, {} as any);
    const list = await members.listInvitations(X);
    expect(list.find((i) => i.id === byAdmin.id)!.invitedBy).toBe('hub');
    expect(list.find((i) => i.id === byMember.id)!.invitedBy).toBe(member);
    expect(JSON.stringify(list)).not.toContain(admin);
    expect((await owner.emailToken.findUnique({ where: { id: byAdmin.id } }))!.invitedBy).toBe(admin); // accept còn cần id thật
  });

  const writeRows = () => owner.adminAuditLog.findMany({ where: { actorId: admin, targetProjectId: X, action: 'project.write' }, orderBy: { id: 'asc' } });

  it('ADR-0287: mỗi request GHI của admin không-thành-viên -> một project.write (không gộp); GET/HEAD và thành viên thì không; owner không thấy', async () => {
    const before = (await writeRows()).length;
    const guard = new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc));
    for (const method of ['GET', 'HEAD', 'POST', 'POST', 'DELETE']) await guard.canActivate(gctx(reqFor(principal(admin, true), X, method, '/api/v1/sources'), 'storage:write'));
    await guard.canActivate(gctx(reqFor(principal(member, true), X, 'POST', '/x'), 'storage:write'));
    const rows = (await writeRows()).slice(before);
    expect(rows.map((r) => (r.meta as any).method)).toEqual(['POST', 'POST', 'DELETE']);
    expect(rows[0]).toMatchObject({ targetKind: 'project', targetLabel: `ad-x-${run}`, meta: { method: 'POST', path: '/api/v1/sources' } });
    expect(await owner.adminAuditLog.count({ where: { actorId: member } })).toBe(0);
    const ownerVisible = JSON.stringify(await svc.forTenant(X).findAuditLogs({ limit: 200 }), (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    expect(ownerVisible).not.toContain('project.write');
    expect(ownerVisible).not.toContain(admin);
  });

  it('ADR-0287: route chỉ-admin không qua ProjectScopeGuard (hạn mức, ack, ack-all) cũng để lại project.write; hạn mức thêm log operator.write đủ id/project/route/requestId', async () => {
    const before = (await writeRows()).length;
    const info = jest.spyOn(logger, 'info');
    try {
      const req = { ...reqFor(principal(admin, true), X, 'PUT', `/api/v1/projects/${X}/storage-quota`), requestId: `rq-${run}` };
      await new ProjectsController(svc).setStorageQuota(req, X, { storageQuotaMb: 300 });
      expect(info.mock.calls.filter((c: any[]) => c[1] === 'operator.write').map((c) => c[0])).toEqual([
        { operator: admin, projectId: X, method: 'PUT', route: `/api/v1/projects/${X}/storage-quota`, requestId: `rq-${run}` },
      ]);
    } finally {
      info.mockRestore();
    }
    const ids = [randomUUID(), randomUUID()];
    for (const id of ids) await owner.alert.create({ data: { id, tenantId: X, rule: 'destination.failing', severity: 'warning', subjectType: 'destination', subjectId: randomUUID(), openedAt: new Date(), lastSeenAt: new Date(), facts: {} } });
    await ackAlert(svc, ids[0], admin);
    await ackAlert(svc, ids[0], admin); // không đổi gì -> không thêm dòng
    await ackAllAlerts(svc, { ids }, {}, admin);
    const rows = (await writeRows()).slice(before);
    expect(rows.map((r) => r.meta)).toEqual([
      expect.objectContaining({ method: 'PUT', after: 300 }),
      expect.objectContaining({ method: 'POST', alertId: ids[0] }),
      expect.objectContaining({ method: 'POST', count: 1 }),
    ]);
    expect(rows[0].requestId).toBe(`rq-${run}`);
  });

  const mkAlert = async () => {
    const id = randomUUID();
    await owner.alert.create({ data: { id, tenantId: X, rule: 'destination.failing', severity: 'warning', subjectType: 'destination', subjectId: randomUUID(), openedAt: new Date(), lastSeenAt: new Date(), facts: {} } });
    return id;
  };

  it('pool MỘT kết nối (connection_limit=1 như deploy): ack, ack-all, đổi hạn mức không tự kẹt chờ kết nối', async () => {
    const before = process.env.DATABASE_URL!;
    process.env.DATABASE_URL = `${before}${before.includes('?') ? '&' : '?'}connection_limit=1&pool_timeout=3`;
    const one = new PrismaService();
    await one.$connect(); // Prisma đọc env LÚC KẾT NỐI — phải nối trước khi trả biến
    process.env.DATABASE_URL = before;
    try {
      const [a, b] = [await mkAlert(), await mkAlert()];
      expect(await ackAlert(one, a, admin)).toMatchObject({ changed: true });
      expect(await ackAllAlerts(one, { ids: [b] }, {}, admin)).toMatchObject({ acknowledged: 1 });
      await new ProjectsController(one).setStorageQuota(reqFor(principal(admin, true), X, 'PUT', '/q'), X, { storageQuotaMb: 250 });
    } finally {
      await one.$disconnect();
    }
  }, 40_000);

  it('đổi hạn mức đua với lượt ghi khác chưa commit: `before` ở cả hai nhật ký là giá trị thật bị ghi đè', async () => {
    await owner.project.update({ where: { id: X }, data: { storageQuotaMb: 100 } });
    const blocker = newTestPrisma('owner');
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holding = blocker.$transaction(
      async (tx) => {
        await tx.project.update({ where: { id: X }, data: { storageQuotaMb: 500 } });
        locked();
        await held;
      },
      { timeout: 20_000 },
    );
    try {
      await isLocked;
      let done = false;
      const setting = new ProjectsController(svc)
        .setStorageQuota(reqFor(principal(admin, true), X, 'PUT', '/q'), X, { storageQuotaMb: 600 })
        .finally(() => (done = true));
      for (let i = 0; i < 100 && !done; i++) {
        const [{ n }] = await owner.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%projects%'`;
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      release();
      await holding;
      await setting;
    } finally {
      release();
      await holding.catch(() => undefined);
      await blocker.$disconnect();
    }
    const tenant = await owner.auditLog.findFirst({ where: { tenantId: X, action: 'project.storage_quota_changed' }, orderBy: { createdAt: 'desc' } });
    expect(tenant!.metadata).toEqual({ before: 500, after: 600 });
    const [adminRow] = await owner.adminAuditLog.findMany({ where: { actorId: admin, targetProjectId: X, action: 'project.write' }, orderBy: { id: 'desc' }, take: 1 });
    expect(adminRow.meta).toMatchObject({ before: 500, after: 600 });
  }, 40_000);

  it('ADR-0288: thư mời do admin không-thành-viên gửi mang tên hub, không tên/email admin; thành viên mời giữ tên mình', async () => {
    const mails: any[] = [];
    const members = new MembersService(svc, { send: async (m: any) => void mails.push(m) } as any, { webPublicUrl: '' } as any);
    const areq = await asOutsideAdmin('manage:members');
    await members.invite({ ...areq.principal, name: 'Tên Riêng Admin' }, X, { email: `mail-a-${run}@t.vn`, role: 'viewer' }, {} as any);
    await members.invite({ ...principal(member, false), name: 'Chị Chủ', viaOperator: false }, X, { email: `mail-m-${run}@t.vn`, role: 'viewer' }, {} as any);
    expect(mails).toHaveLength(2);
    const byAdmin = JSON.stringify(mails[0]);
    expect(byAdmin).toContain('Webhook Hub mời bạn vào project');
    expect(byAdmin).not.toContain('Tên Riêng Admin');
    expect(byAdmin).not.toContain(admin);
    expect(JSON.stringify(mails[1])).toContain('Chị Chủ mời bạn vào project');
  });

  it('thành viên thật ghi audit tenant với id thật của mình (không đổi)', async () => {
    const guard = new ProjectScopeGuard(svc, new Reflector(), new AdminAuditService(svc));
    const req = reqFor(principal(member, false), X, 'POST', '/x');
    await guard.canActivate(gctx(req, 'storage:write'));
    expect(auditActorOf(StorageController.prototype, 'clean', req)).toBe(member);
  });

  it('GET /admin/audit: keyset mới -> cũ; chỉ trả dòng; lọc theo actorId; limit sai -> 400', async () => {
    const ctrl = new AdminAuditController(svc);
    const first = await ctrl.list({ actorId: admin, limit: '1' });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await ctrl.list({ actorId: admin, limit: '1', cursor: first.nextCursor! });
    expect(second.items[0].id).not.toBe(first.items[0].id);
    expect(BigInt(second.items[0].id) < BigInt(first.items[0].id)).toBe(true);
    // S2: đúng các cột của SPEC §4.1 — không id người, không IP, không requestId.
    expect(Object.keys(first.items[0]).sort()).toEqual(['action', 'actorEmail', 'at', 'id', 'meta', 'reason', 'targetKind', 'targetLabel']);
    expect(first.items[0]).toMatchObject({ actorEmail: `ad-op-${run}@t.vn` });
    await expect(ctrl.list({ limit: '0' })).rejects.toMatchObject({ status: 400 });
    await expect(ctrl.list({ limit: '101' })).rejects.toMatchObject({ status: 400 });
    await expect(ctrl.list({ cursor: 'rac' })).rejects.toMatchObject({ status: 400, response: { error: 'invalid_cursor' } });
  });

  it('[AD:S2-3] GET /admin/audit: lọc actor/action/target/from-to, ẩn project.view, ký tự đại diện là chữ thường', async () => {
    const ctrl = new AdminAuditController(svc);
    const mine = { actorId: admin };
    await svc.adminAudit().insert({ actorId: admin, action: 'account.lock', targetKind: 'account', targetLabel: `a_%${run}@t.vn`, reason: 'lý do đủ mười ký tự' });
    const labels = async (q: Record<string, string>) => (await ctrl.list({ ...mine, limit: '100', ...q })).items.map((i) => i.action);
    expect(await labels({ action: 'account.' })).toEqual(['account.lock']);
    expect(await labels({ target: `a_%${run}` })).toEqual(['account.lock']);
    expect(await labels({ target: `a__${run}` })).toEqual([]); // `_` không phải đại diện
    expect((await labels({ actor: `AD-OP-${run}` })).length).toBeGreaterThan(1);
    expect(await labels({ actor: '%' })).toEqual([]);
    const hidden = await labels({ hideViews: '1' });
    expect(hidden).toContain('account.lock');
    expect(hidden).not.toContain('project.view');
    expect(await labels({ hideViews: '1', action: 'project.view' })).toContain('project.view');
    expect(await labels({ from: '2999-01-01T00:00:00Z' })).toEqual([]);
    expect(await labels({ to: '2000-01-01T00:00:00Z' })).toEqual([]);
    await expect(ctrl.list({ action: "x'--" })).rejects.toMatchObject({ status: 400 });
    await expect(ctrl.list({ from: 'hom-qua' })).rejects.toMatchObject({ status: 400 });
    await expect(ctrl.list({ actor: ['a', 'b'] as any })).rejects.toMatchObject({ status: 400 });
    await expect(ctrl.list({ cursor: 'x', before: 'y' })).rejects.toMatchObject({ status: 400 });
  });

  it('[AD:S2-4] GET /admin/audit: after= quay lại trang mới hơn đúng dòng đã qua', async () => {
    for (const n of [1, 2, 3]) await svc.adminAudit().insert({ actorId: admin, action: 'signal.seen', targetKind: 'signal', targetLabel: `page-${n}` });
    const ctrl = new AdminAuditController(svc);
    const first = await ctrl.list({ actorId: admin, limit: '1' });
    expect(first.prevCursor).toBeNull();
    const second = await ctrl.list({ actorId: admin, limit: '1', before: first.nextCursor! });
    const third = await ctrl.list({ actorId: admin, limit: '1', before: second.nextCursor! });
    // từ trang 3 quay lại PHẢI ra trang 2 (liền kề), không phải trang mới nhất — bắt lỗi sắp sai chiều
    const back = await ctrl.list({ actorId: admin, limit: '1', after: third.prevCursor! });
    expect(back.items[0].id).toBe(second.items[0].id);
    const top = await ctrl.list({ actorId: admin, limit: '1', after: back.prevCursor! });
    expect(top.items[0].id).toBe(first.items[0].id);
    expect(top.prevCursor).toBeNull();
  });
});
