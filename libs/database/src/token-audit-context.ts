import { AsyncLocalStorage } from 'async_hooks';

/**
 * SPEC-mcp-agent CAP-7: thao tác đang chạy bằng token cá nhân nào. `createAuditLog` đọc và gắn `metadata.tokenId` —
 * MỌI dòng audit ghi ra trong ngữ cảnh này đều mang id token (không bao giờ token/hash), handler không phải biết gì.
 */
export const tokenAuditContext = new AsyncLocalStorage<{ tokenId: string }>();
