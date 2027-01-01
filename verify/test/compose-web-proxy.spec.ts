import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(__dirname, '../..', f), 'utf8');

/**
 * Next tính rewrites /api, /auth LÚC BUILD. Trong compose, `localhost` là chính container web -> đăng nhập 500
 * ECONNREFUSED. `.env` ở gốc chỉ compose đọc (next dev đọc apps/web, Vercel đặt biến riêng) nên compose không được
 * lấy giá trị này từ `.env` — kể cả `.env` cũ đã chép dòng `HUB_API_INTERNAL_URL=http://localhost:4000`.
 */
describe('docker compose: web proxy sang hub-api', () => {
  it('build arg HUB_API_INTERNAL_URL trỏ service hub-api, không nội suy từ .env', () => {
    expect(/^\s+HUB_API_INTERNAL_URL:\s*(\S+)\s*$/m.exec(read('docker-compose.yml'))?.[1]).toBe('http://hub-api:4000');
  });

  it('hub-api nhận CORS_ORIGINS từ .env (Origin của /mcp, ADR-303)', () => {
    const hubApi = /^  hub-api:\r?\n[\s\S]*?(?=^  [a-z][\w-]*:\r?$)/m.exec(read('docker-compose.yml'))?.[0];
    expect(hubApi).toMatch(/^\s+- CORS_ORIGINS=\$\{CORS_ORIGINS:-\}\s*$/m);
  });

  it('.env.example không đặt HUB_API_INTERNAL_URL', () => {
    expect(read('.env.example')).not.toMatch(/^\s*HUB_API_INTERNAL_URL=/m);
  });
});
