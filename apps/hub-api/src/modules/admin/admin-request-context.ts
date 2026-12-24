import { clientIp } from '../auth/client-ip';
import { RequestWithId } from '../errors/request-id';
import { RequestWithPrincipal } from '../service-api/principal';

/** Ngữ cảnh request cho một dòng nhật ký admin / log `operator.write`: method, path (cắt 200), requestId, IP. */
export function adminRequestContext(req: RequestWithPrincipal) {
  return {
    method: String(req.method ?? '').toUpperCase(),
    path: (req.path ?? '').slice(0, 200),
    requestId: (req as RequestWithId).requestId ?? null,
    ip: clientIp(req),
  };
}
