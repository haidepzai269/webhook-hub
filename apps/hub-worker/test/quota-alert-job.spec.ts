import { UPSTASH_API_NOTE } from '@hub/common';
import { QuotaAlertJob, QUOTA_STATE_KEY } from '../src/scheduler/quota-alert.job';

const MB = 1024 * 1024;
const TOKEN = '123456:SECRET-token_value';
const UPSTASH_ENV = {
  UPSTASH_EMAIL: 'ops@example.com',
  UPSTASH_API_KEY: 'upstash-secret-api-key-999',
  UPSTASH_DATABASE_ID: 'db-uuid-123',
};

function makeRedis(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const r: any = {
    store,
    info: jest.fn(async () => ''),
    get: jest.fn(async (k: string) => store.get(k) ?? null),
    set: jest.fn(async (k: string, v: string, ...rest: any[]) => {
      if (rest.includes('NX') && store.has(k)) return null;
      store.set(k, v);
      return 'OK';
    }),
  };
  return r;
}

function make(
  opts: {
    redis?: any;
    size?: number;
    env?: Record<string, string | undefined>;
    upstashHandler?: (url: string, init?: RequestInit) => Promise<any>;
    telegramHandler?: (url: string, init?: RequestInit) => Promise<any>;
  } = {},
) {
  const env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100', ...opts.env };
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) {
    saved[k] = process.env[k];
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  const prisma: any = { databaseSizeBytes: jest.fn(async () => opts.size ?? 100 * MB) };
  const redis = opts.redis ?? makeRedis();
  const job = new QuotaAlertJob(prisma, redis);
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  let now = Date.parse('2026-10-19T00:00:00Z');
  job.clock = () => now;
  const telegramCalls: any[][] = [];
  const upstashCalls: any[][] = [];
  const fetchMock = jest.fn(async (url: any, init?: any) => {
    const s = String(url);
    if (s.includes('api.upstash.com/v2/redis/stats/')) {
      upstashCalls.push([s, init]);
      if (opts.upstashHandler) return opts.upstashHandler(s, init);
      return { ok: true, status: 200, json: async () => ({ total_monthly_requests: 1000, current_storage: 1 * MB }) } as any;
    }
    if (s.includes('api.telegram.org/')) {
      telegramCalls.push([s, init]);
      if (opts.telegramHandler) return opts.telegramHandler(s, init);
      return { ok: true, status: 200, text: async () => '' } as any;
    }
    throw new Error(`Unexpected fetch URL: ${s}`);
  });
  job.fetchImpl = fetchMock as any;
  return { job, prisma, redis, fetchMock, telegramCalls, upstashCalls, advance: (ms: number) => (now += ms) };
}

describe('QuotaAlertJob (ADR-263)', () => {
  it('thiếu token hoặc chat: no-op hoàn toàn, không gọi gì', async () => {
    for (const env of [{ TELEGRAM_BOT_TOKEN: undefined }, { TELEGRAM_CHAT_ID: undefined }]) {
      const { job, prisma, redis, fetchMock } = make({ env });
      expect(job.enabled).toBe(false);
      job.start();
      const r = await job.runOnce();
      expect(r.skipped).toBe(true);
      expect(prisma.databaseSizeBytes).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it('dưới ngưỡng: không gửi; vượt 80%: gửi một tin kèm số liệu; lần sau cùng mức: im', async () => {
    const { job, prisma, fetchMock, advance } = make({ size: 100 * MB });
    await job.tick();
    expect(fetchMock).not.toHaveBeenCalled();
    prisma.databaseSizeBytes.mockResolvedValue(450 * MB);
    const r = await job.tick();
    expect(r.sent).toEqual([{ id: 'neon_storage', kind: 'up', ok: true }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as any[];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    const body = JSON.parse(init.body);
    expect(body.chat_id).toBe('-100');
    expect(body.text).toContain('Neon');
    expect(body.text).toContain('87.9%');
    advance(15 * 60_000);
    await job.tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // lên critical = báo; nhắc lại sau 24h
    prisma.databaseSizeBytes.mockResolvedValue(500 * MB);
    await job.tick();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    advance(24 * 3_600_000);
    await job.tick();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse((fetchMock.mock.calls[2] as any[])[1].body).text).toContain('nhắc lại');
    // hạ mức
    prisma.databaseSizeBytes.mockResolvedValue(10 * MB);
    const d = await job.tick();
    expect(d.sent[0]).toMatchObject({ kind: 'down' });
  });

  it('trạng thái sống qua khởi động lại: instance mới đọc key Redis, không báo lại', async () => {
    const redis = makeRedis();
    const a = make({ redis, size: 450 * MB });
    await a.job.tick();
    expect(a.fetchMock).toHaveBeenCalledTimes(1);
    expect(redis.store.has(QUOTA_STATE_KEY)).toBe(true);
    const b = make({ redis, size: 450 * MB }); // "sáng hôm sau": tiến trình mới, cùng Redis
    await b.job.tick();
    expect(b.fetchMock).not.toHaveBeenCalled();
  });

  it('Redis mất key: báo lại đúng một lần (đánh đổi đã chốt), không sai', async () => {
    const b = make({ size: 450 * MB, redis: makeRedis() });
    await b.job.tick();
    expect(b.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lỗi gửi (mạng / 5xx / 4xx): không ném, không ghi "đã báo", lượt sau thử lại; không lộ token', async () => {
    const { job, fetchMock } = make({ size: 450 * MB });
    const logs: string[] = [];
    const orig = process.stdout.write.bind(process.stdout);
    (process.stdout as any).write = (c: any, ...a: any[]) => (logs.push(String(c)), true);
    try {
      fetchMock.mockRejectedValueOnce(new Error(`connect ECONNRESET https://api.telegram.org/bot${TOKEN}/sendMessage`));
      const r1 = await job.tick();
      expect(r1.sent[0].ok).toBe(false);
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: async () => `oops ${TOKEN}` } as any);
      const r2 = await job.tick();
      expect(r2.sent[0].ok).toBe(false);
      fetchMock.mockResolvedValueOnce({ ok: false, status: 400, text: async () => 'bad chat' } as any);
      await job.tick();
      const r4 = await job.tick(); // thành công
      expect(r4.sent[0]).toMatchObject({ kind: 'up', ok: true });
      expect((await job.tick()).sent).toEqual([]);
    } finally {
      (process.stdout as any).write = orig;
    }
    expect(logs.join('')).not.toContain('SECRET-token_value');
  });

  it('chưa cấu hình 3 biến Upstash API: không gọi redis.info, không gọi api.upstash.com, vẫn đo Neon', async () => {
    const redis = makeRedis();
    const { job, upstashCalls } = make({ redis, size: 100 * MB });
    const r = await job.tick();
    expect(redis.info).not.toHaveBeenCalled();
    expect(upstashCalls).toHaveLength(0);
    expect(r.readings.map((x) => x.id)).toEqual(['neon_storage']);
  });

  it('đã cấu hình 3 biến Upstash API: gọi đúng URL + Basic Auth, đọc total_monthly_requests và current_storage, vượt 80%/95% gửi Telegram kèm UPSTASH_API_NOTE', async () => {
    const redis = makeRedis();
    let monthly = 420_000;
    let storage = 250 * MB;
    const { job, upstashCalls, telegramCalls } = make({
      redis,
      env: { ...UPSTASH_ENV, QUOTA_UPSTASH_MEMORY_BYTES: String(256 * MB) },
      upstashHandler: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ total_monthly_requests: monthly, current_storage: storage }),
      }),
    });

    const r = await job.tick();
    expect(redis.info).not.toHaveBeenCalled();
    expect(upstashCalls).toHaveLength(1);
    const [url, init] = upstashCalls[0];
    expect(url).toBe(`https://api.upstash.com/v2/redis/stats/${UPSTASH_ENV.UPSTASH_DATABASE_ID}`);
    const expectedBasic = Buffer.from(`${UPSTASH_ENV.UPSTASH_EMAIL}:${UPSTASH_ENV.UPSTASH_API_KEY}`).toString('base64');
    expect(init.headers.Authorization).toBe(`Basic ${expectedBasic}`);

    expect(r.readings.find((x) => x.id === 'upstash_commands')).toMatchObject({ used: 420_000, level: 'warning' });
    expect(r.readings.find((x) => x.id === 'upstash_memory')).toMatchObject({ used: 250 * MB, level: 'critical' });
    expect(telegramCalls).toHaveLength(2);
    const cmdText = JSON.parse(telegramCalls[0][1].body).text;
    expect(cmdText).toContain('Upstash');
    expect(cmdText).toContain('420,000');
    expect(cmdText).toContain(UPSTASH_API_NOTE);

    // Không đặt QUOTA_UPSTASH_MEMORY_BYTES -> không đo upstash_memory
    const noMem = make({ env: UPSTASH_ENV });
    expect((await noMem.job.tick()).readings.find((x) => x.id === 'upstash_memory')).toBeUndefined();
  });

  it('state cũ trong Redis là critical (từ INFO cũ), Upstash API trả 10_000 (2%): hạ mức về ok, gửi tin ĐÃ HẠ, cập nhật state', async () => {
    const oldState = {
      v: 1,
      resources: { upstash_commands: { level: 'critical', notifiedAt: 1000 } },
      upstash: { period: '2026-10', last: 11_000_000, acc: 500_000 },
      persistedAt: 1000,
    };
    const redis = makeRedis({ [QUOTA_STATE_KEY]: JSON.stringify(oldState) });
    const { job, telegramCalls } = make({
      redis,
      env: UPSTASH_ENV,
      upstashHandler: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ total_monthly_requests: 10_000, current_storage: 0 }),
      }),
    });
    const r = await job.tick();
    expect(r.readings.find((x) => x.id === 'upstash_commands')).toMatchObject({ used: 10_000, level: 'ok' });
    expect(r.sent).toEqual([{ id: 'upstash_commands', kind: 'down', ok: true }]);
    expect(JSON.parse(telegramCalls[0][1].body).text).toContain('ĐÃ HẠ');
    const saved = JSON.parse(redis.store.get(QUOTA_STATE_KEY)!);
    expect(saved.resources.upstash_commands.level).toBe('ok');
  });

  it('lỗi Upstash API (401, 429, 500, timeout/network, JSON hỏng): không ném, vẫn đo Neon, không lộ API key hay Basic Auth', async () => {
    const basicAuth = Buffer.from(`${UPSTASH_ENV.UPSTASH_EMAIL}:${UPSTASH_ENV.UPSTASH_API_KEY}`).toString('base64');
    const logs: string[] = [];
    const orig = process.stdout.write.bind(process.stdout);
    (process.stdout as any).write = (c: any) => (logs.push(String(c)), true);
    try {
      const responses = [
        async () => ({ ok: false, status: 401, text: async () => `unauthorized ${UPSTASH_ENV.UPSTASH_API_KEY} Basic ${basicAuth}` }),
        async () => ({ ok: false, status: 429, text: async () => 'rate limit' }),
        async () => ({ ok: false, status: 500, text: async () => 'server error' }),
        async () => {
          throw new Error(`network fail ${UPSTASH_ENV.UPSTASH_API_KEY} ${basicAuth}`);
        },
        async () => ({ ok: true, status: 200, json: async () => ({ bad: 'payload' }) }),
      ];
      for (const handler of responses) {
        const { job } = make({ env: UPSTASH_ENV, size: 100 * MB, upstashHandler: handler });
        const r = await job.tick();
        expect(r.skipped).toBe(false);
        expect(r.readings.map((x) => x.id)).toEqual(['neon_storage']);
      }
    } finally {
      (process.stdout as any).write = orig;
    }
    const output = logs.join('');
    expect(output).not.toContain(UPSTASH_ENV.UPSTASH_API_KEY);
    expect(output).not.toContain(basicAuth);
  });

  it('L2: Redis lỗi hoàn toàn: vẫn đo Neon, báo kèm dòng "trạng thái tạm", chống spam trong phiên', async () => {
    const redis = makeRedis();
    redis.get.mockRejectedValue(new Error('quota exceeded'));
    redis.set.mockRejectedValue(new Error('quota exceeded'));
    redis.info.mockRejectedValue(new Error('quota exceeded'));
    const { job, fetchMock } = make({ redis, size: 450 * MB });
    const r = await job.runOnce();
    expect(r.skipped).toBe(false);
    expect(r.sent).toEqual([{ id: 'neon_storage', kind: 'up', ok: true }]);
    expect(JSON.parse((fetchMock.mock.calls[0] as any[])[1].body).text).toContain('trạng thái tạm');
    await job.runOnce();
    expect(fetchMock).toHaveBeenCalledTimes(1); // không spam
    // Redis sống lại: nhập state, không báo lại mức đã báo
    redis.get.mockResolvedValue(null);
    redis.set.mockImplementation(async () => 'OK');
    await job.runOnce();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('L4: sau stop() không dựng kết nối Redis mới', async () => {
    const { job, prisma, fetchMock } = make({ size: 450 * MB });
    job.stop();
    expect((await job.runOnce()).skipped).toBe(true);
    expect(prisma.databaseSizeBytes).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('khoá nhịp: instance thứ hai không chạy cùng lượt', async () => {
    const redis = makeRedis();
    const a = make({ redis, size: 450 * MB });
    const b = make({ redis, size: 450 * MB });
    expect((await a.job.runOnce()).skipped).toBe(false);
    expect((await b.job.runOnce()).skipped).toBe(true);
  });

  it('lỗi đọc Neon: bỏ Neon, vẫn đo Upstash, không ném', async () => {
    const { job, prisma } = make({ env: UPSTASH_ENV });
    prisma.databaseSizeBytes.mockRejectedValue(new Error('neon asleep'));
    const r = await job.tick();
    expect(r.readings.map((x) => x.id)).toEqual(['upstash_commands']);
  });

  it('degraded: không ghi đè state tốt trong Redis; hồi phục thì gộp rồi mới ghi', async () => {
    const good = { v: 1, resources: { neon_storage: { level: 'warning', notifiedAt: 5 } }, persistedAt: 1 };
    const redis = makeRedis({ [QUOTA_STATE_KEY]: JSON.stringify(good) });
    const realGet = redis.get.getMockImplementation()!;
    redis.get.mockRejectedValueOnce(new Error('blip'));
    const { job, prisma, fetchMock } = make({ redis, size: 450 * MB });
    await job.tick(); // degraded: state tạm trống -> báo up (kèm dòng tạm)
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(redis.store.get(QUOTA_STATE_KEY)!)).toEqual(good); // KHÔNG bị ghi đè
    prisma.databaseSizeBytes.mockResolvedValue(500 * MB); // critical
    redis.get.mockImplementation(realGet);
    await job.tick(); // hồi phục: gộp (bản tạm notifiedAt mới hơn thắng) rồi ghi
    const saved = JSON.parse(redis.store.get(QUOTA_STATE_KEY)!);
    expect(saved.resources.neon_storage.level).toBe('critical');
    expect(saved.resources.neon_storage.notifiedAt).toBeGreaterThan(5);
  });

  it('stop() rồi start() lại vẫn chạy được', async () => {
    const { job, fetchMock } = make({ size: 450 * MB });
    job.start();
    job.stop();
    expect((await job.runOnce()).skipped).toBe(true);
    job.start();
    expect((await job.runOnce()).skipped).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    job.stop();
  });
});
