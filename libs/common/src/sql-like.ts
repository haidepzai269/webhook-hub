/**
 * Thoát ký tự đại diện của `LIKE`/`ILIKE` (escape mặc định của Postgres là `\`): người dùng gõ `%`, `_`, `\` là tìm đúng
 * chữ đó. Dùng kèm tham số hoá (`Prisma.sql`), KHÔNG ghép chuỗi vào SQL. Một nguồn cho mọi ô tìm (console + khu admin).
 */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}
