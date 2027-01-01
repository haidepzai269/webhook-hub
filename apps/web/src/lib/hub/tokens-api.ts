// Token cá nhân gắn NGƯỜI (`/api/v1/me/*`) — hubFetch không gắn projectId, tự gắn CSRF cho POST/DELETE.
import { hubFetch } from "./client";
import type { CreatedToken, CreateTokenBody, PersonalToken } from "./tokens-logic";

const PATH = "/api/v1/me/tokens";

export const listTokens = () => hubFetch<{ items: PersonalToken[] }>(PATH).then((r) => r.items);

export const createToken = (body: CreateTokenBody) => hubFetch<CreatedToken>(PATH, { method: "POST", body: JSON.stringify(body) });

export const revokeToken = (id: string) =>
  hubFetch<{ id: string; revokedAt: string }>(`${PATH}/${encodeURIComponent(id)}`, { method: "DELETE" });
