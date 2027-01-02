import { createToken, listTokens, revokeToken } from "./tokens-api";

/** Hợp đồng `/api/v1/me/tokens`: đường, method, CSRF, không gắn project đang chọn. */
describe("tokens-api", () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const realFetch = global.fetch;
  let reply: unknown;

  beforeEach(() => {
    calls.length = 0;
    (global as { document?: unknown }).document = { cookie: "hub_csrf=c1", documentElement: { lang: "vi" } };
    global.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
    delete (global as { document?: unknown }).document;
  });

  const csrf = (i: number) => new Headers(calls[i].init.headers).get("x-csrf-token");

  it("GET trả mảng items", async () => {
    reply = { items: [{ id: "t1" }] };
    await expect(listTokens()).resolves.toEqual([{ id: "t1" }]);
    expect(calls[0].url).toBe("/api/v1/me/tokens");
  });

  it("POST gửi đúng thân kèm CSRF", async () => {
    reply = { id: "t1", token: "whp_x" };
    await createToken({ name: "ci", access: "read", expiresInDays: null });
    expect(calls[0].url).toBe("/api/v1/me/tokens");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: "ci", access: "read", expiresInDays: null });
    expect(csrf(0)).toBe("c1");
  });

  it("DELETE theo id (mã hoá trên đường) kèm CSRF", async () => {
    reply = { id: "a/b", revokedAt: "2026-12-27T00:00:00Z" };
    await revokeToken("a/b");
    expect(calls[0].url).toBe("/api/v1/me/tokens/a%2Fb");
    expect(calls[0].init.method).toBe("DELETE");
    expect(csrf(0)).toBe("c1");
  });
});
