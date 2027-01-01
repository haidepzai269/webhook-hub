/**
 * Admin S2: khu `/admin/*` chỉ dựng nội dung khi ĐÃ biết người dùng là admin. `wait` (phiên còn đang kiểm) và `deny`
 * đều KHÔNG render trang con — nên không request admin nào được bắn. Server vẫn là chốt thật (`OperatorGuard`).
 * TS thuần để jest test thẳng.
 */
export type AdminGateState = "wait" | "allow" | "deny";

export function adminGateState(booting: boolean, me: { user: { isOperator?: boolean } } | null): AdminGateState {
  if (booting || !me) return "wait";
  return me.user.isOperator === true ? "allow" : "deny";
}
