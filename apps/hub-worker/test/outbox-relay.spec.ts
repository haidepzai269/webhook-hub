import { OutboxRelay, routeForTopic } from '../src/scheduler/outbox.relay';
import { HEARTBEAT_MAX_AGE_MS, heartbeatAgeMs, resetHeartbeatForTest } from '../src/heartbeat';
import { outboxLag } from '../src/metrics';

/**
 * S1-4 phát hiện khi kiểm trên docker: lúc chưa có channel (đang thử kết nối AMQP lại),
 * nhánh `!channel` gọi scheduleNext() rồi `finally` gọi lần nữa -> số timer nhân đôi mỗi
 * 500ms -> worker OOM sau ~40s chờ broker. Relay phải giữ đúng MỘT vòng lặp.
 */
describe('OutboxRelay', () => {
  afterEach(() => jest.useRealTimers());

  it('chưa có channel: chờ 20 vòng vẫn chỉ có 1 timer, không nhân đôi', async () => {
    jest.useFakeTimers();
    const prisma: any = { $transaction: jest.fn() };
    const relay = new OutboxRelay(prisma);
    relay.start();
    for (let i = 0; i < 20; i++) {
      await jest.advanceTimersByTimeAsync(700);
    }
    expect(jest.getTimerCount()).toBe(1);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    relay.stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('TOPIC_ROUTES (S1-2): delivery.requested/replayed -> x.hub.delivery, event.received -> x.hub.events', () => {
    expect(routeForTopic('delivery.requested')).toEqual({ exchange: 'x.hub.delivery', routingKey: 'deliver' });
    expect(routeForTopic('delivery.replayed')).toEqual({ exchange: 'x.hub.delivery', routingKey: 'deliver' });
    expect(routeForTopic('event.received')).toEqual({ exchange: 'x.hub.events', routingKey: 'event.received' });
    expect(routeForTopic('la-lam')).toEqual({ exchange: 'x.hub.events', routingKey: 'event.received' });
  });
});

/** Review SPEC-3 #3: publish theo lô, chờ confirm theo lô, MỘT câu UPDATE, lô đầy thì chạy lượt kế ngay. */
describe('OutboxRelay — lô (review #3)', () => {
  const { RELAY_BATCH } = require('../src/scheduler/outbox.relay');

  function setup(n: number, opts: { failAt?: number } = {}) {
    const rows = Array.from({ length: n }, (_, i) => ({
      id: BigInt(i + 1), topic: i % 2 ? 'delivery.requested' : 'event.received', payload: { correlationId: `c${i}` }, age_s: 3 - i * 0.001,
    }));
    const order: string[] = [];
    const pending: Array<() => void> = [];
    const channel: any = {
      publish: jest.fn((_ex: string, _rk: string, _buf: Buffer, _o: any, cb: (e?: Error) => void) => {
        order.push('publish');
        const idx = channel.publish.mock.calls.length;
        // confirm đến SAU (bất đồng bộ) — relay không được chờ từng cái trước khi publish cái kế
        pending.push(() => cb(opts.failAt === idx ? new Error('nack') : undefined));
        return true;
      }),
    };
    const tx: any = {
      $queryRawUnsafe: jest.fn(async () => rows),
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...vals: any[]) => {
        order.push('update');
        return { sql: strings.join('?'), vals };
      }),
    };
    const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    const relay = new OutboxRelay(prisma);
    const flush = () => pending.splice(0).forEach((f) => f());
    return { relay, channel, tx, order, flush };
  }

  it('publish cả lô trước, confirm theo lô, rồi MỘT UPDATE id = ANY(...)', async () => {
    const { relay, channel, tx, order, flush } = setup(5);
    const p = relay.relayBatch(channel);
    await new Promise((r) => setImmediate(r));
    expect(channel.publish).toHaveBeenCalledTimes(5); // không đợi confirm từng cái
    expect(tx.$executeRaw).not.toHaveBeenCalled(); // chưa confirm thì chưa đánh dấu
    flush();
    expect(await p).toBe(5);
    expect(order).toEqual(['publish', 'publish', 'publish', 'publish', 'publish', 'update']);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ids] = tx.$executeRaw.mock.calls[0];
    expect(strings.join('?')).toContain('id = ANY(');
    expect(ids).toEqual(['1', '2', '3', '4', '5']);
  });

  it('một message bị nack -> ném (rollback cả lô), KHÔNG UPDATE', async () => {
    const { relay, channel, tx, flush } = setup(3, { failAt: 2 });
    const p = relay.relayBatch(channel);
    await new Promise((r) => setImmediate(r));
    flush();
    await expect(p).rejects.toThrow('nack');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('lô đầy -> lượt kế chạy NGAY (0ms); lô lẻ -> chờ ~500ms', async () => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0.5); // khoảng chờ = đúng 500ms -> test tất định
    const prisma: any = { $transaction: jest.fn() };
    const relay = new OutboxRelay(prisma);
    relay.setChannel({} as any);
    const spy = jest.spyOn(relay, 'relayBatch').mockResolvedValueOnce(RELAY_BATCH).mockResolvedValueOnce(3).mockResolvedValue(0);
    relay.start();
    // lượt 1 (đầy) sau ~500ms; lượt 2 chạy NGAY sau đó trong cùng khoảng (không chờ thêm ~500ms)
    await jest.advanceTimersByTimeAsync(601);
    expect(spy).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(100); // lô lẻ -> chưa chạy lượt 3
    expect(spy).toHaveBeenCalledTimes(2);
    // t=1301: lượt 3 ở t=1000 (500ms sau lô lẻ), lượt 3 rỗng nên lượt 4 mới tới t=2000
    await jest.advanceTimersByTimeAsync(600);
    expect(spy).toHaveBeenCalledTimes(3);
    relay.stop();
    jest.restoreAllMocks();
  });
});

/** Outbox rỗng thì giãn nhịp dần (băng thông Neon): 500 → 1000 → 2000 → 4000 → trần OUTBOX_IDLE_MAX_MS. */
describe('OutboxRelay — giãn nhịp khi rỗng', () => {
  const saved = process.env.OUTBOX_IDLE_MAX_MS;

  beforeEach(() => {
    delete process.env.OUTBOX_IDLE_MAX_MS;
    resetHeartbeatForTest();
    jest.useFakeTimers({ now: 0 });
    jest.spyOn(Math, 'random').mockReturnValue(0.5); // jitter = 0
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.OUTBOX_IDLE_MAX_MS;
    else process.env.OUTBOX_IDLE_MAX_MS = saved;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** Chạy relay với chuỗi kết quả cho trước (Error = lượt lỗi, hết chuỗi = rỗng); trả khoảng cách giữa các lượt. */
  async function gaps(results: Array<number | Error>, polls: number, channel: any = {}): Promise<number[]> {
    const relay = new OutboxRelay({} as any);
    if (channel) relay.setChannel(channel);
    const at: number[] = [0];
    jest.spyOn(relay, 'relayBatch').mockImplementation(async () => {
      at.push(Date.now());
      const r = results.shift() ?? 0;
      if (r instanceof Error) throw r;
      return r;
    });
    relay.start();
    while (at.length <= polls) {
      expect(jest.getTimerCount()).toBe(1); // đúng-một-timer ở mọi nhịp
      await jest.advanceTimersToNextTimerAsync();
    }
    relay.stop();
    expect(jest.getTimerCount()).toBe(0);
    return at.slice(1).map((t, i) => t - at[i]);
  }

  it('rỗng liên tiếp: giãn gấp đôi tới trần mặc định 5000ms', async () => {
    expect(await gaps([], 6)).toEqual([500, 1000, 2000, 4000, 5000, 5000]);
  });

  it('có dòng để publish -> về ngay 500ms, rỗng lại thì giãn từ đầu', async () => {
    expect(await gaps([0, 0, 0, 1, 0, 0], 7)).toEqual([500, 1000, 2000, 4000, 500, 1000, 2000]);
  });

  it('OUTBOX_IDLE_MAX_MS=500: hành vi y như cũ', async () => {
    process.env.OUTBOX_IDLE_MAX_MS = '500';
    expect(await gaps([], 5)).toEqual([500, 500, 500, 500, 500]);
  });

  it('trần lấy từ env và được kẹp trong [500, 10000]; giá trị rác -> mặc định', async () => {
    for (const [raw, cap] of [['3000', 3000], ['1', 500], ['999999', 10_000], ['abc', 5000], ['', 5000]] as const) {
      process.env.OUTBOX_IDLE_MAX_MS = raw;
      jest.setSystemTime(0);
      expect(Math.max(...(await gaps([], 7)))).toBe(cap);
    }
  });

  it('lượt lỗi: về nhịp 500ms (hồi phục nhanh, heartbeat không cũ thêm vì giãn nhịp)', async () => {
    const boom = new Error('pg rớt');
    expect(await gaps([0, 0, boom, boom, 0], 6)).toEqual([500, 1000, 2000, 500, 500, 1000]);
  });

  it('chưa có channel: giữ nhịp 500ms; có channel thì lượt đầu chạy ngay trong 500ms', async () => {
    const relay = new OutboxRelay({} as any);
    const spy = jest.spyOn(relay, 'relayBatch').mockResolvedValue(0);
    relay.start();
    await jest.advanceTimersByTimeAsync(30_000);
    relay.setChannel({} as any);
    await jest.advanceTimersByTimeAsync(500);
    expect(spy).toHaveBeenCalledTimes(1);
    relay.stop();
  });

  it('giữ jitter ±100ms cả ở nhịp đã giãn', async () => {
    (Math.random as jest.Mock).mockReturnValue(0);
    expect(await gaps([], 6)).toEqual([400, 900, 1900, 3900, 4900, 4900]);
  });

  it('lượt rỗng vẫn beat: ở trần, heartbeat còn xa ngưỡng cũ', async () => {
    process.env.OUTBOX_IDLE_MAX_MS = '999999';
    const relay = new OutboxRelay({} as any);
    relay.setChannel({} as any);
    jest.spyOn(relay, 'relayBatch').mockResolvedValue(0);
    relay.start();
    for (let i = 0; i < 100; i++) {
      await jest.advanceTimersByTimeAsync(1000);
      const age = heartbeatAgeMs();
      if (age !== null) expect(age).toBeLessThan(HEARTBEAT_MAX_AGE_MS / 3);
    }
    relay.stop();
  });

  it('header x-outbox-idle-ms = đúng phần lượt vừa rồi ngủ quá 500ms; không ngủ thêm thì không có header', async () => {
    let rows: any[] = [];
    const tx: any = { $queryRawUnsafe: jest.fn(async () => rows), $executeRaw: jest.fn() };
    const relay = new OutboxRelay({ $transaction: async (fn: any) => fn(tx) } as any);
    const sent: any[] = [];
    relay.setChannel({ publish: (_e: string, _r: string, _b: Buffer, o: any, cb: () => void) => { sent.push(o.headers); cb(); } } as any);
    const row = { id: 1n, topic: 'event.received', payload: {}, age_s: 1 };
    relay.start();
    await jest.advanceTimersByTimeAsync(1500); // lượt 500 rỗng, lượt 1500 rỗng -> nhịp kế 2000
    rows = [row];
    await jest.advanceTimersByTimeAsync(2000);
    expect(sent[0]['x-outbox-idle-ms']).toBe(1500);
    await jest.advanceTimersByTimeAsync(500); // vừa publish -> nhịp 500, không ngủ thêm
    expect(sent[1]).not.toHaveProperty('x-outbox-idle-ms');
    relay.stop();
  });

  it('hub_outbox_lag_seconds không tính phần chờ CỐ Ý khi rỗng', async () => {
    let rows: any[] = [];
    const tx: any = { $queryRawUnsafe: jest.fn(async () => rows), $executeRaw: jest.fn() };
    const relay = new OutboxRelay({ $transaction: async (fn: any) => fn(tx) } as any);
    relay.setChannel({ publish: (_e: string, _r: string, _b: Buffer, _o: any, cb: () => void) => cb() } as any);
    const set = jest.spyOn(outboxLag, 'set');
    relay.start();
    await jest.advanceTimersByTimeAsync(12_500); // đã giãn tới trần 5000
    rows = [{ id: 1n, topic: 'event.received', payload: {}, age_s: 5 }]; // tạo ngay sau lượt rỗng trước
    await jest.advanceTimersByTimeAsync(5000);
    expect(set.mock.calls.map((c) => c[0]).find((v) => v !== 0)).toBeCloseTo(0.5, 5); // 5s - 4.5s chờ cố ý
    set.mockClear();
    rows = [{ id: 2n, topic: 'event.received', payload: {}, age_s: 5 }]; // nhịp đã về 500ms: lag thật, giữ nguyên
    await jest.advanceTimersByTimeAsync(500);
    expect(set).toHaveBeenLastCalledWith(5);
    relay.stop();
  });
});
