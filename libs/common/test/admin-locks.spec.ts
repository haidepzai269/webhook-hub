import { resolveAdminLocksEnabled } from '../src/admin-locks';

/** Admin S2: cờ mặc định BẬT (Admin đã chốt), chỉ 0/false tắt. */
describe('[AD:S2-2] ADMIN_LOCKS_ENABLED', () => {
  it.each([
    [undefined, true],
    ['', true],
    ['1', true],
    ['true', true],
    ['0', false],
    ['false', false],
    [' FALSE ', false],
  ])('%s -> %s', (value, expected) => {
    expect(resolveAdminLocksEnabled({ ADMIN_LOCKS_ENABLED: value })).toBe(expected);
  });
});
