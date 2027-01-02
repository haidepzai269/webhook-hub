import { createT } from "../i18n/dictionary";
import {
  accessKey,
  DEFAULT_TOKEN_FORM,
  EXPIRY_CHOICES,
  mcpAddCommand,
  type PersonalToken,
  tokenBody,
  tokenStatus,
  toTokenSummary,
  validTokenName,
} from "./tokens-logic";

/** Story 3 spec MCP (CAP-1/CAP-2): trang token cá nhân trong console — phần logic thuần. */
describe("console token cá nhân", () => {
  const NOW = Date.parse("2026-12-27T00:00:00Z");
  const item: PersonalToken = {
    id: "t1",
    name: "laptop",
    prefix: "whp_ab12",
    access: "read",
    expiresAt: "2027-01-26T00:00:00Z",
    lastUsedAt: null,
    createdAt: "2026-12-27T00:00:00Z",
    revokedAt: null,
  };

  it("mặc định: hạn 30 ngày, chỉ đọc; chọn được 30 / 90 / vĩnh viễn", () => {
    expect(DEFAULT_TOKEN_FORM).toEqual({ name: "", access: "read", expiry: "30" });
    expect(EXPIRY_CHOICES.map((c) => c.value)).toEqual(["30", "90", "never"]);
  });

  it("thân POST đúng hợp đồng: tên đã cắt khoảng trắng, vĩnh viễn -> expiresInDays null", () => {
    expect(tokenBody({ name: "  ci  ", access: "read", expiry: "30" })).toEqual({ name: "ci", access: "read", expiresInDays: 30 });
    expect(tokenBody({ name: "a", access: "full", expiry: "90" })).toEqual({ name: "a", access: "full", expiresInDays: 90 });
    expect(tokenBody({ name: "a", access: "full", expiry: "never" }).expiresInDays).toBeNull();
  });

  it("tên 1..100 ký tự sau khi cắt khoảng trắng", () => {
    expect(validTokenName("   ")).toBe(false);
    expect(validTokenName("a")).toBe(true);
    expect(validTokenName("a".repeat(100))).toBe(true);
    expect(validTokenName("a".repeat(101))).toBe(false);
  });

  it("trạng thái: đã thu hồi thắng hết hạn; đúng mốc hạn là hết hạn; không hạn thì còn hạn", () => {
    expect(tokenStatus(item, NOW)).toBe("active");
    expect(tokenStatus({ ...item, expiresAt: null }, NOW)).toBe("active");
    expect(tokenStatus({ ...item, expiresAt: "2026-12-27T00:00:00Z" }, NOW)).toBe("expired");
    expect(tokenStatus({ ...item, expiresAt: "2026-01-01T00:00:00Z", revokedAt: "2026-02-01T00:00:00Z" }, NOW)).toBe("revoked");
  });

  it("nhãn mức quyền", () => {
    const vi = createT("vi");
    expect(vi(accessKey("read"))).toBe("Chỉ đọc");
    expect(vi(accessKey("full"))).toBe("Toàn quyền");
    expect(createT("en")(accessKey("read"))).toBe("Read-only");
  });

  it("bản giữ trong danh sách/cache không còn token thô", () => {
    const s = toTokenSummary({ ...item, token: "whp_SECRET" });
    expect(s).toEqual(item);
    expect(JSON.stringify(s)).not.toContain("SECRET");
  });

  it("lệnh mẫu claude mcp add trỏ vào <URL hub>/mcp, mang header Bearer", () => {
    expect(mcpAddCommand("https://hub.example", "whp_x")).toBe(
      'claude mcp add --transport http webhook-hub https://hub.example/mcp --header "Authorization: Bearer whp_x"',
    );
  });
});
