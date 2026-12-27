import { scrubSecrets } from '../src/auth/redact';

/** SPEC-mcp-agent: token cá nhân `whp_…` không bao giờ vào log, kể cả khi nằm giữa câu chữ. */
describe('scrubSecrets — token cá nhân', () => {
  it('che `whp_…` trong chuỗi tự do', () => {
    const token = 'whp_' + 'Ab9_-'.repeat(8);
    expect(scrubSecrets(`lỗi khi dùng ${token} ở đây`)).toBe('lỗi khi dùng whp_*** ở đây');
  });
});
