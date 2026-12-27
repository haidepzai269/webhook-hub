import { MutationObserver, QueryClient } from "@tanstack/react-query";

import { createTokenMutation, revokeTokenMutation } from "./token-queries";

/** Server có thể đã làm xong mà phản hồi mất: lỗi cũng phải tải lại danh sách, không để token còn hiệu lực bị khuất. */
describe("token-queries: làm mới danh sách khi mutation lỗi", () => {
  const realFetch = global.fetch;
  beforeAll(() => {
    global.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  const invalidatedAfterFailure = async <V>(
    options: (qc: QueryClient) => ConstructorParameters<typeof MutationObserver<unknown, Error, V>>[1],
    variables: V,
  ) => {
    const qc = new QueryClient();
    qc.setQueryData(["personalTokens"], []);
    await expect(new MutationObserver(qc, options(qc)).mutate(variables)).rejects.toThrow("Failed to fetch");
    const invalidated = qc.getQueryState(["personalTokens"])?.isInvalidated;
    qc.clear();
    return invalidated;
  };

  it("tạo lỗi", async () => {
    await expect(invalidatedAfterFailure(createTokenMutation, { name: "ci", access: "read", expiresInDays: 30 })).resolves.toBe(true);
  });

  it("thu hồi lỗi", async () => {
    await expect(invalidatedAfterFailure(revokeTokenMutation, "t1")).resolves.toBe(true);
  });
});
