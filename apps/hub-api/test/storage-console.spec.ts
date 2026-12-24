import { GUARDS_METADATA } from '@nestjs/common/constants';
import { withoutReplayWhenTrimmed } from '../src/modules/flow/flow-lib';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { OperatorGuard } from '../src/modules/console/operator.guard';
import { getStorageOverview } from '../src/modules/storage/storage-api';
import { toErrorBody } from '../src/modules/errors/service-exception.filter';

/**
 * QT7 (SPEC-han-muc-dung-luong §5.1, §9, §10): phần server của console — event đã Dọn không hứa Replay, operator thấy mức
 * sử dụng + ghi đè hạn mức (OperatorGuard, audit cùng transaction), "N/20 nguồn" ở GET storage.
 */
const P = '11111111-1111-4111-8111-111111111111';
const MB = 1048576;

const errOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return toErrorBody(e, 'r');
  }
  throw new Error('không ném lỗi');
};

describe('QT7 console — server', () => {
  it('[QT:T20] (phần c) hành trình event đã Dọn: bỏ hành động replay_delivery khỏi mọi chặng/nhánh (server 409 event_trimmed — giao diện không hứa); chưa dọn giữ nguyên', () => {
    const flow = {
      stages: [{ key: 'x', actions: ['replay_delivery', 'open_dlq'] as any }],
      branches: [{ deliveryId: 'd1', stages: [{ actions: ['replay_delivery'] as any }, { actions: undefined }] }],
    };
    const trimmed = withoutReplayWhenTrimmed(flow, new Date());
    expect(trimmed.stages[0].actions).toEqual(['open_dlq']);
    expect(trimmed.branches[0].stages[0].actions).toEqual([]);
    expect(withoutReplayWhenTrimmed(flow, null)).toBe(flow);
  });

  it('operator: danh sách project có cột mức sử dụng (ước tính, %, nấc, hạn mức ghi đè); người thường không có', async () => {
    const prisma: any = {
      identity: () => ({ listMemberships: async () => [{ projectId: P, slug: 'a', name: 'A', environment: 'test', role: 'owner' }] }),
      listProjects: async () => [{ id: P, slug: 'a', name: 'A', environment: 'test', storageQuotaMb: 100 }],
      operatorProjectUsage: async () => [{ tenantId: P, usedBytes: 80 * MB, level: 'WARN_70' }],
    };
    const ctrl = new ProjectsController(prisma);
    const op = await ctrl.list({ principal: { kind: 'user', id: 'u', isOperator: true } } as any);
    expect(op[0]).toMatchObject({ usage: { estimated: true, usedBytes: 80 * MB, quotaBytes: 100 * MB, usedPct: 80, level: 'WARN_70', quotaOverrideMb: 100 } });
    const user = await ctrl.list({ principal: { kind: 'user', id: 'u', isOperator: false } } as any);
    expect(user[0]).not.toHaveProperty('usage');
  });

  it('operator ghi đè hạn mức: OperatorGuard; 1–102400 hoặc null; ghi + audit cùng transaction; body sai -> 422 validation', async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ProjectsController.prototype.setStorageQuota)).toEqual([OperatorGuard]);
    const writes: any[] = [];
    const adminRows: any[] = [];
    const txObj = { tx: true };
    const clients: Record<string, unknown[]> = { lock: [], quota: [], tenantAudit: [], adminAudit: [] };
    const adminReq: any = { method: 'PUT', path: '/q', headers: {}, ip: '1.2.3.4', principal: { kind: 'user', id: 'adm', isOperator: true } };
    const prisma: any = {
      adminAudit: (tx: any) => ({ insert: async (a: any) => (clients.adminAudit.push(tx), { id: String(adminRows.push({ ...a, tx: !!tx })) }) }),
      findProjectById: async () => ({ id: P, slug: 'a', storageQuotaMb: null }),
      tenantTx: async (_t: string, fn: any) => fn(txObj),
      setProjectStorageQuota: async (id: string, mb: number | null, tx: any) => (clients.quota.push(tx), writes.push({ id, mb, tx: !!tx })),
      forTenant: (_t: string, tx: any) => ({
        lockProjectStorageQuota: async () => (clients.lock.push(tx), null),
        createAuditLog: async (a: any) => (clients.tenantAudit.push(tx), writes.push({ audit: a.action, meta: a.metadata, actor: a.actor, tx: !!tx })),
      }),
    };
    const ctrl = new ProjectsController(prisma);
    expect(await ctrl.setStorageQuota(adminReq, P, { storageQuotaMb: 200 })).toEqual({ id: P, storageQuotaMb: 200, quotaBytes: 200 * MB });
    expect(writes).toEqual([
      { id: P, mb: 200, tx: true },
      { audit: 'project.storage_quota_changed', meta: { before: null, after: 200 }, actor: 'hub', tx: true }, // ADR-0277: không id admin ở audit tenant
    ]);
    expect((await ctrl.setStorageQuota(adminReq, P, { storageQuotaMb: null })).storageQuotaMb).toBeNull();
    // CÙNG một object transaction (so theo tham chiếu): truyền client gốc vào bất kỳ lệnh nào là đỏ
    for (const [name, seen] of Object.entries(clients)) {
      expect({ name, calls: seen.length }).toEqual({ name, calls: 2 });
      for (const c of seen) expect(c).toBe(txObj);
    }
    // ADR-0287: nhật ký admin cùng transaction, mang id admin (chỉ admin đọc)
    expect(adminRows[0]).toMatchObject({ actorId: 'adm', action: 'project.write', targetProjectId: P, targetLabel: 'a', tx: true });
    for (const bad of [{ storageQuotaMb: 0 }, { storageQuotaMb: 1.5 }, { storageQuotaMb: '50' }, { storageQuotaMb: 50, x: 1 }, null]) {
      expect((await errOf(ctrl.setStorageQuota(adminReq, P, bad))).status).toBe(422); // khuôn validation của controller (invalid())
    }
  });

  it('GET storage trả "N/20 nguồn": đếm source chưa lưu trữ + trần SOURCE_LIMIT_PER_PROJECT', async () => {
    const repo = {
      findProjectUsage: async () => null,
      findSources: async () => [{ id: 's1', name: 'a' }, { id: 's2', name: 'b', archivedAt: new Date() }, { id: 's3', name: 'c', archivedAt: null }],
      trafficBytesSince: async () => 0,
      listStorageCleanJobs: async () => [],
    };
    const s: any = { findProjectById: async () => ({ id: P }), forTenant: () => repo };
    const v = await getStorageOverview(s, P, { lockEnabled: false, autoCleanEnabled: false });
    expect(v.sources).toEqual({ count: 2, limit: 20 });
  });
});
