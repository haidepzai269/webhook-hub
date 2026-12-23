import { escapeLike } from '../src/sql-like';

/** Admin S2: một nguồn thoát ký tự đại diện cho mọi `ILIKE` từ ô tìm. */
describe('[AD:S2-1] escapeLike', () => {
  it.each([
    ['abc', 'abc'],
    ['100%', '100\\%'],
    ['a_b', 'a\\_b'],
    ['c:\\x', 'c:\\\\x'],
    ['%_\\', '\\%\\_\\\\'],
    ['', ''],
  ])('%s -> %s', (input, out) => {
    expect(escapeLike(input)).toBe(out);
  });
});
