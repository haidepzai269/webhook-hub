/**
 * VF7 (SPEC-verification §7.3, §3.4): grep gác cổng — chạy trong job CI `unit` và `npm run verify:gates`.
 *
 * Luật KHÔNG được tắt cho xanh. Chỗ code hiện tại vi phạm mà có lý do chính đáng thì vào `exceptions`
 * (file + chuỗi khớp + LÝ DO), được in ra mỗi lần chạy. Ngoại lệ mới phải qua review.
 * Các chuỗi mẫu dưới đây được ghép để chính file này không tự vi phạm khi quét repo.
 */

import { findSuspiciousNumbers } from '../../tools/hub-sim/src/scrub';

export interface GateException {
  file: string;
  /** Regex trên dòng vi phạm; bỏ trống = mọi dòng của file. */
  match?: string;
  reason: string;
}

export interface Gate {
  id: string;
  rule: string;
  source: string;
  /** File thuộc phạm vi luật (đường dẫn POSIX tương đối gốc repo). */
  include: (file: string) => boolean;
  /** Trả các dòng vi phạm (1-based) của một file. */
  check: (text: string, file: string) => { line: number; text: string }[];
  /** Luật trên TỔNG các file thuộc phạm vi (vd trần dòng của cả một thư mục). Chạy trước `check` từng file. */
  checkAll?: (files: { file: string; text: string }[]) => GateViolation[];
  exceptions?: GateException[];
}

export interface GateViolation {
  file: string;
  line: number;
  text: string;
  reason?: string;
}
export interface GateResult {
  gate: Gate;
  violations: GateViolation[];
  excepted: GateViolation[];
}

const isSrc = (f: string) => /^(apps\/[^/]+|libs\/[^/]+)\/src\//.test(f) && /\.(ts|tsx|js)$/.test(f) && !/\.spec\.tsx?$/.test(f);
const isSpec = (f: string) => /\.spec\.tsx?$/.test(f);
const isComment = (ln: string) => /^\s*(\/\/|\*|\/\*)/.test(ln);

function grepLines(re: RegExp, opts: { skipComments?: boolean; transform?: (ln: string) => string } = {}) {
  return (text: string) => {
    const out: { line: number; text: string }[] = [];
    text.split(/\r?\n/).forEach((ln, i) => {
      if (opts.skipComments && isComment(ln)) return;
      const probe = opts.transform ? opts.transform(ln) : ln;
      if (re.test(probe)) out.push({ line: i + 1, text: ln.trim().slice(0, 200) });
    });
    return out;
  };
}

/**
 * Review PK9-R2 T-R2-1: regex (cờ `g`) trên CẢ file — khớp được `import(` xuống dòng rồi mới tới chuỗi. Báo ở dòng chứa
 * đầu khớp; dòng chú thích (`//`, `*`, `/*`) bị bỏ như `grepLines` với `skipComments`.
 */
function grepAcrossLines(re: RegExp) {
  return (text: string) => {
    const lines = text.split('\n');
    const starts: number[] = [];
    let pos = 0;
    for (const ln of lines) {
      starts.push(pos);
      pos += ln.length + 1;
    }
    const out: { line: number; text: string }[] = [];
    const seen = new Set<number>();
    for (const m of text.matchAll(re)) {
      let i = 0;
      while (i + 1 < starts.length && starts[i + 1] <= m.index!) i++;
      if (seen.has(i) || isComment(lines[i])) continue;
      seen.add(i);
      out.push({ line: i + 1, text: lines[i].replace(/\r$/, '').trim().slice(0, 200) });
    }
    return out;
  };
}

/**
 * Review PK4 T-3: so chữ ký / khoá / token bằng `===`/`!==` (không constant-time). Một dòng vi phạm khi, SAU khi bỏ các phép
 * so với hằng (chuỗi literal, số, null/undefined/true/false — gồm `typeof x === 'string'`, `h.kind === 'hmac-echo'`), dòng
 * vẫn còn `===`/`!==` VÀ có một định danh "nhạy cảm": tách camelCase/snake_case, có một từ là signature|sig|hmac|digest|
 * token|secret|expected|presented (`validateSignedTemplate` không tính: "signed" không phải "sig"). Định danh là TÊN cấu
 * hình (đuôi Field/Param/Header/Parent/Kind/Re/Format/Name…, vd `tokenField`, `verifyTokenParam`) không tính: đó là so tên
 * trường của config, không phải giá trị bí mật. Nội dung chuỗi literal không tính.
 */
const SIG_WORDS = new Set(['signature', 'signatures', 'sig', 'sigs', 'hmac', 'digest', 'token', 'tokens', 'secret', 'secrets', 'expected', 'presented']);
const CONFIG_NAME_SUFFIX_RE = /(Field|Fields|Param|Header|Headers|Parent|Kind|Kinds|Re|RE|Format|Name|Names|Location|Encoding|Scheme|Schemes)$/;
const LITERAL = String.raw`(?:'[^']*'|"[^"]*"|\x60[^\x60]*\x60|-?\d[\d_.]*\b|null\b|undefined\b|true\b|false\b)`;
const CMP_LITERAL_RE = new RegExp(String.raw`(?:===|!==)\s*${LITERAL}|${LITERAL}\s*(?:===|!==)`, 'g');
const identWords = (id: string): string[] =>
  id
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_$]+/)
    .map((w) => w.toLowerCase())
    .filter(Boolean);
const isSensitiveIdent = (id: string): boolean => !CONFIG_NAME_SUFFIX_RE.test(id) && identWords(id).some((w) => SIG_WORDS.has(w));
export function sigCompareCheck(text: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  text.split(/\r?\n/).forEach((ln, i) => {
    if (isComment(ln)) return;
    const code = ln.replace(/\s\/\/.*$/, '').replace(CMP_LITERAL_RE, ' ');
    if (!/===|!==/.test(code)) return;
    const idents = code.replace(new RegExp(LITERAL, 'g'), ' ').match(/[A-Za-z_$][\w$]*/g) ?? [];
    if (idents.some(isSensitiveIdent)) out.push({ line: i + 1, text: ln.trim().slice(0, 200) });
  });
  return out;
}

const ACCOUNT_RE = /(?<![\d.])\d{9,14}(?![\d.])/;

/**
 * §14.3: dãy 9–14 chữ số trong fixture — quét text file VÀ body đã giải mã (`bodyBase64`), từng dòng body
 * (body viết JSON nhiều dòng để ngoại lệ theo dòng hẹp được). Body dùng CÙNG luật với hub-sim (`findSuspiciousNumbers`:
 * epoch sau `created`/`timestamp` và số giả đã scrub `90…` được giữ). Hit của body báo ở dòng `bodyBase64` của file.
 */
function fixtureAccountCheck(text: string): { line: number; text: string }[] {
  const out = grepLines(ACCOUNT_RE)(text);
  let body: string | undefined;
  try {
    const j = JSON.parse(text) as { bodyBase64?: unknown };
    if (typeof j?.bodyBase64 === 'string') body = Buffer.from(j.bodyBase64, 'base64').toString('utf8');
  } catch {
    return out;
  }
  if (body === undefined) return out;
  const at = Math.max(1, text.split(/\r?\n/).findIndex((ln) => ln.includes('"bodyBase64"')) + 1);
  body.split(/\r?\n/).forEach((ln, i) => {
    if (findSuspiciousNumbers(ln).length) out.push({ line: at, text: `body:${i + 1}: ${ln.trim().slice(0, 180)}` });
  });
  return out;
}

/** Bảng nghiệp vụ / bảng có lối thoát có tên — mọi truy vấn ngoài libs/database/src phải đi qua repo (BB-5). */
const MODELS = ['source', 'sourceSecret', 'rawEvent', 'event', 'destination', 'subscription', 'delivery', 'deliveryAttempt', 'outbox', 'processedMessage', 'auditLog', 'user', 'projectMember', 'authSession', 'emailToken', 'authAudit', 'alert', 'alertEmail', 'alertPreference', 'personalAccessToken', 'adminAuditLog'];

const ONLY = '\\.on' + 'ly\\(';
const SKIPS = ['it', 'test', 'describe'].map((k) => `\\b${k}\\.sk` + 'ip\\(').join('|');
const XS = '\\bx(it|describe|test)\\(';
const NEW_PRISMA = 'new ' + 'PrismaClient\\(';
const NO_VERIFY = '--no-' + 'verify|--passWith' + 'NoTests';
const RLS_SYSTEM = 'app\\.rls' + '_system';
/** R-7: migration bật RLS; migration sau mốc này chạy dưới FORCE RLS khi owner không phải superuser (Neon). */
const RLS_MIGRATION_TS = '20261011110000';
/** Bảng có RLS (migration 20261011110000_rls_hub_app; alerts/alert_emails: 20261012050000_alerts; ingest_duplicates: 20261012070000_ingest_duplicates). Thêm bảng RLS mới -> thêm vào đây. */
const RLS_TABLES = ['sources', 'events', 'destinations', 'subscriptions', 'deliveries', 'audit_logs', 'source_secrets', 'raw_events', 'delivery_attempts', 'alerts', 'alert_emails', 'ingest_duplicates'];
const DATA_DML_RLS = new RegExp(`\\b(UPDATE|INSERT\\s+INTO|DELETE\\s+FROM)\\s+("?hub"?\\s*\\.\\s*)?"?(${RLS_TABLES.join('|')})"?(\\s|;|\\(|$)`, 'i');
const OWNER_URL = 'VERIFY_DB_' + 'OWNER_URL|MAIL_DRIVER.*capt' + 'ure';

/**
 * R3-3: `class X extends <tên>` với <tên> là `TenantScopedRepository` HOẶC một bí danh trong cùng file
 * (`import { TenantScopedRepository as Base }`, `const|let B = TenantScopedRepository`).
 */
function repoSubclassCheck(text: string): { line: number; text: string }[] {
  const names = new Set(['TenantScopedRepository']);
  for (const m of text.matchAll(/\bTenantScopedRepository\s+as\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*TenantScopedRepository\b/g)) names.add(m[1]);
  const alt = [...names].map((n) => n.replace(/\$/g, '\\$')).join('|');
  return grepLines(new RegExp(`\\bclass\\s+[\\w$]+\\s+extends\\s+(?:${alt})\\b`), { skipComments: true })(text);
}

/** R2-5: lớp con được phép của TenantScopedRepository — mọi câu SQL của nó phải lọc tenant_id (review từng câu). */
export const REPO_SUBCLASS_ALLOWED: readonly string[] = [
  'apps/hub-api/src/modules/flow/flow.repository.ts', // FlowScopedRepository (ADR nháp EF-2, R-9): SQL đọc hành trình, lọc tenant_id
];

/** ADR-267: README đóng băng ở số này; ADR mới là file riêng `docs/adr/NNNN-<slug>.md`. */
export const ADR_FROZEN_MAX = 266;

/** Admin S2: thư mục của khu admin (web) và của các API khu admin / góp ý / thông báo. Thư mục mới nằm sẵn trong mẫu. */
const ADMIN_WEB_DIRS = /^apps\/web\/src\/(app\/\(admin\)\/\(hub-admin\)|components\/(hub-admin|hub-notices|feedback))\//;
const ADMIN_API_DIRS = /^apps\/hub-api\/src\/modules\/(admin|feedback|notices)\//;

/**
 * Luật `adr-unique` (ADR-267). Nhận README + mọi file `docs/adr/**.md`; trả vi phạm. Thuần để test không cần đĩa.
 * Thông báo nêu số lớn nhất hiện có và số kế tiếp nên dùng (nhánh vào sau đổi tên file + số trong file).
 */
export function adrUniqueCheck(files: { file: string; text: string }[]): GateViolation[] {
  const out: GateViolation[] = [];
  const owners = new Map<number, string[]>(); // số -> nơi khai báo (README hoặc đường dẫn file)
  const add = (n: number, where: string) => owners.set(n, [...(owners.get(n) ?? []), where]);
  const readme = files.find((f) => f.file === 'docs/adr/README.md');
  const readmeNums: { n: number; line: number }[] = [];
  readme?.text.split(/\r?\n/).forEach((ln, i) => {
    const m = /^## ADR-(\d+)/.exec(ln);
    if (m) readmeNums.push({ n: Number(m[1]), line: i + 1 });
  });
  readmeNums.forEach(({ n }) => add(n, 'docs/adr/README.md'));
  const adrFiles: { file: string; n: number }[] = [];
  const supplements: { file: string; n: number }[] = [];
  const bad: GateViolation[] = [];
  for (const { file, text } of files) {
    if (file === 'docs/adr/README.md') continue;
    const sup = /^docs\/adr\/bo-sung\/(\d{4})-\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md$/.exec(file);
    const one = /^docs\/adr\/(\d{4})-[a-z0-9-]+\.md$/.exec(file);
    if (sup) {
      supplements.push({ file, n: Number(sup[1]) });
      continue;
    }
    if (!one) {
      bad.push({ file, line: 1, text: 'tên file phải là docs/adr/NNNN-<slug-khong-dau>.md (ADR) hoặc docs/adr/bo-sung/NNNN-YYYY-MM-DD-<slug>.md (bổ sung)' });
      continue;
    }
    const n = Number(one[1]);
    const head = /^# ADR-(\d+)\b/m.exec(text);
    if (!head) bad.push({ file, line: 1, text: `thiếu tiêu đề "# ADR-${one[1]} — …"` });
    else if (Number(head[1]) !== n) bad.push({ file, line: 1, text: `tên file nói ADR-${n} nhưng tiêu đề nói ADR-${Number(head[1])}` });
    if (n <= ADR_FROZEN_MAX) bad.push({ file, line: 1, text: `ADR ≤ ${ADR_FROZEN_MAX} đã đóng băng trong README; ADR mới phải mang số > ${ADR_FROZEN_MAX}` });
    adrFiles.push({ file, n });
    add(n, file);
  }
  const max = Math.max(0, ...owners.keys());
  const hint = `Số lớn nhất hiện có: ADR-${max}; số kế tiếp nên dùng: ADR-${max + 1} (đổi tên file và số trong tiêu đề của nhánh vào sau, hoặc chạy npm run adr:new)`;
  for (const { n, line } of readmeNums) {
    if (n > ADR_FROZEN_MAX) out.push({ file: 'docs/adr/README.md', line, text: `README đã đóng băng ở ADR-${ADR_FROZEN_MAX}, không thêm "## ADR-${n}" vào đây — tạo file docs/adr/${String(n).padStart(4, '0')}-<slug>.md. ${hint}` });
  }
  for (const [n, where] of owners) {
    if (where.length > 1) out.push({ file: where.filter((w) => w !== 'docs/adr/README.md')[0] ?? where[0], line: 1, text: `trùng số ADR-${n}: ${where.join(' và ')}. ${hint}` });
  }
  out.push(...bad);
  for (const { file, n } of supplements) {
    if (!owners.has(n)) out.push({ file, line: 1, text: `bổ sung trỏ tới ADR-${n} không tồn tại (README hoặc docs/adr/${String(n).padStart(4, '0')}-*.md). Số lớn nhất hiện có: ADR-${max}` });
  }
  return out;
}

export const GATES: Gate[] = [
  {
    id: 'bb1',
    rule: 'BB-1: hub không biết "đơn hàng" — không `orderCode`, `DH\\d+`, `orders` trong apps/hub-* và libs/*/src',
    source: 'CLAUDE.md BB-1',
    include: (f) => isSrc(f) && (/^apps\/hub-/.test(f) || /^libs\//.test(f)),
    check: grepLines(new RegExp('order' + 'Code|DH\\\\d|\\bord' + 'ers\\b')),
    exceptions: [
      {
        file: 'libs/providers/src/payos.adapter.ts',
        reason: '`orderCode` là tên trường BẮT BUỘC trong payload của PayOS (từ vựng provider, không phải nghiệp vụ hub); adapter chỉ dùng nó làm một phần khoá chống trùng và để nó nằm trong `data.raw` (ADR-058, S3-2).',
      },
      {
        file: 'libs/common/src/canonical/payment.ts',
        match: '^\\s*/\\*\\*',
        reason: 'Chỉ là chú thích nói `orderCode` của PayOS nằm trong `raw` — không có code nào đọc nó.',
      },
    ],
  },
  {
    id: 'bb5',
    rule: 'BB-5: `prisma.<model>.` ngoài libs/database/src = 0 (đi qua TenantScopedRepository)',
    source: 'CLAUDE.md BB-5',
    include: (f) => isSrc(f) && !f.startsWith('libs/database/src/'),
    check: grepLines(new RegExp(`prisma\\.(${MODELS.join('|')})\\.`), { skipComments: true }),
    exceptions: [
      {
        file: 'apps/hub-worker/src/consumers/delivery.consumer.ts',
        match: 'prisma\\.processedMessage\\.',
        reason: '`processed_messages` là bảng hạ tầng (khoá consumer + AMQP message id), không mang dữ liệu tenant; lối thoát có tên `PrismaService.processedMessage`.',
      },
      {
        file: 'apps/hub-worker/src/consumers/normalize.consumer.ts',
        match: 'prisma\\.processedMessage\\.',
        reason: 'Như trên: dedupe theo AMQP message id, không có dữ liệu tenant.',
      },
    ],
  },
  {
    id: 'rls-system',
    rule: '`app.rls_system` chỉ ở PrismaService.systemTx',
    source: 'SPEC-auth §5.12',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts',
    check: grepLines(new RegExp(RLS_SYSTEM)),
  },
  {
    id: 'operator-alerts',
    rule: 'Escape hatch cảnh báo xuyên project `operator(Alerts|AlertSummary|FindAlert)…(` chỉ được gọi ở apps/hub-api/src/modules/alerts/ (sau OperatorGuard) và khai ở prisma.service.ts',
    source: 'SPEC-canh-bao-nhan-dinh §5.2, review CB3 L3, ADR-169',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts' && !f.startsWith('apps/hub-api/src/modules/alerts/'),
    check: grepLines(/\boperator(Alerts|AlertSummary|FindAlert)\w*\s*\(/),
  },
  {
    id: 'owner-alerts',
    rule: 'Escape hatch cảnh báo của OWNER `owner(Alerts|AlertSummary)AcrossTenants(` (xuyên project, lọc owner + luật audience trong SQL) chỉ được gọi ở apps/hub-api/src/modules/alerts/ và khai ở prisma.service.ts',
    source: 'SPEC-han-muc-dung-luong ĐÍNH CHÍNH E3, ADR-190',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts' && !f.startsWith('apps/hub-api/src/modules/alerts/'),
    check: grepLines(/\bowner(Alerts|AlertSummary)AcrossTenants\s*\(/),
  },
  {
    id: 'operator-project-usage',
    rule: 'Escape hatch dung lượng xuyên project `operatorProjectUsage(` (cột operator ở danh sách project) chỉ được gọi ở apps/hub-api/src/modules/console/projects.controller.ts (sau kiểm isOperator) và khai ở prisma.service.ts',
    source: 'SPEC-han-muc-dung-luong QT7, review QT-S3 L6, ADR-191',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts' && f !== 'apps/hub-api/src/modules/console/projects.controller.ts',
    check: grepLines(/\boperatorProjectUsage\s*\(/),
  },
  {
    id: 'project-stats-cross-tenant',
    rule:
      'Escape hatch số đếm xuyên dự án `(member|operator)ProjectStatsAcrossTenants(` (thẻ "Tất cả dự án"; member = JOIN project_members của chính user, operator = sau kiểm isOperator) chỉ được gọi ở apps/hub-api/src/modules/console/projects.controller.ts và khai ở prisma.service.ts',
    source: 'Trang Tất cả dự án, ADR-235',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts' && f !== 'apps/hub-api/src/modules/console/projects.controller.ts',
    check: grepLines(/\b(member|operator)ProjectStatsAcrossTenants\s*\(/),
  },
  {
    id: 'delivery-ignores-storage-lock',
    rule:
      'Khoá dung lượng chỉ chặn CHIỀU GHI ở ingest (hub-api): đường giao/retry/DLQ của hub-worker (consumers/, senders/, circuit/, outbox.relay, delivery.sweeper) không được đọc nấc/khoá dung lượng — delivery đã có vẫn được giao và retry khi LOCKED',
    source: 'SPEC-han-muc-dung-luong QT:T4, review QT-S3 M3, ADR-182',
    include: (f) =>
      isSrc(f) &&
      (/^apps\/hub-worker\/src\/(consumers|senders|circuit)\//.test(f) ||
        ['apps/hub-worker/src/scheduler/outbox.relay.ts', 'apps/hub-worker/src/scheduler/delivery.sweeper.ts'].includes(f)),
    check: grepLines(
      /\b(isWriteBlocked|parseStorageLevel|levelFor|resolveStorageLockEnabled|STORAGE_LOCK_ENABLED|project_storage_full|STORAGE_FULL|HARD_LOCKED|lockProjectUsage\w*|ProjectUsage|projectUsage|project_usage)\b/,
      { skipComments: true },
    ),
  },
  {
    id: 'alert-email-outbox',
    rule: 'Escape hatch vòng gửi email cảnh báo `alertEmailOutbox…(` (xuyên project, systemTx) chỉ được gọi ở apps/hub-worker/src/scheduler/alert-email.sender.ts và khai ở prisma.service.ts',
    source: 'SPEC-canh-bao-nhan-dinh §6, DINH-CHINH D2, ADR-173',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts' && f !== 'apps/hub-worker/src/scheduler/alert-email.sender.ts',
    check: grepLines(/\balertEmailOutbox\w*\s*\(/),
  },
  {
    id: 'storage-cross-tenant',
    rule:
      'Escape hatch dung lượng xuyên project `storage…AcrossTenants(` (systemTx) chỉ được gọi ở job của hub-worker (storage.job.ts — đo; storage-clean.runner.ts — nhận lệnh dọn; cleanup.job.ts — dọn tự động/retention) và khai ở prisma.service.ts',
    source: 'SPEC-han-muc-dung-luong ĐÍNH CHÍNH E2 + §5.4/§5.5, ADR-183/184',
    include: (f) =>
      isSrc(f) &&
      ![
        'libs/database/src/prisma.service.ts',
        'apps/hub-worker/src/scheduler/storage.job.ts',
        'apps/hub-worker/src/scheduler/storage-clean.runner.ts',
        'apps/hub-worker/src/scheduler/cleanup.job.ts',
      ].includes(f),
    check: grepLines(/\bstorage\w*AcrossTenants\s*\(/),
  },
  {
    id: 'data-migration-rls',
    rule:
      "Migration DỮ LIỆU (UPDATE/INSERT/DELETE trên bảng có RLS) tạo sau 20261011110000_rls_hub_app phải tự `SET LOCAL app.rls" +
      "_system = 'on';` ở đầu file — phòng thủ: nơi owner không có BYPASSRLS, FORCE RLS làm câu lệnh ảnh hưởng 0 dòng mà KHÔNG báo lỗi (Neon của đồ án: owner có BYPASSRLS, ADR-125)",
    source: 'REVIEW-AUTH R-7, ADR-111, ADR-125, DEPLOYMENT §9',
    include: (f) => {
      const m = /^libs\/database\/prisma\/migrations\/(\d{14})_[^/]+\/migration\.sql$/.exec(f);
      return !!m && m[1] > RLS_MIGRATION_TS;
    },
    check: (text) => {
      if (new RegExp(`set_config\\(\\s*'${RLS_SYSTEM}'\\s*,\\s*'on'|SET\\s+LOCAL\\s+${RLS_SYSTEM}\\s*(=|TO)\\s*'?on`, 'i').test(text)) return [];
      return grepLines(DATA_DML_RLS, { transform: (ln) => ln.replace(/--.*$/, '') })(text);
    },
  },
  {
    id: 'repo-subclass',
    rule: 'BB-5: `extends TenantScopedRepository` chỉ ở file trong danh sách cho phép (lớp con có client trần qua `prisma` protected)',
    source: 'Review vòng 2 R2-5, ADR-100',
    // Thêm lớp con = thêm file vào đây kèm lý do + review mọi truy vấn của nó đều lọc tenant_id.
    include: (f) => isSrc(f) && !REPO_SUBCLASS_ALLOWED.includes(f),
    // Chỉ khai báo lớp (không bắt ràng buộc generic `<T extends TenantScopedRepository>` của chính repo).
    // R3-3: cả bí danh — `import { TenantScopedRepository as Base }`, `const B = TenantScopedRepository`.
    check: repoSubclassCheck,
  },
  {
    id: 'sig-compare',
    rule:
      'Chữ ký/khoá: không `===`/`!==` trên dòng có biến tên signature|sig|hmac|digest|token|secret|expected|presented trong libs/providers/src + ingest hub-api (dùng timingSafeEqual; so với hằng / tên trường config không tính)',
    source: 'CLAUDE.md, ADR-058, review PK4 T-3',
    include: (f) => isSrc(f) && (f.startsWith('libs/providers/src/') || f.startsWith('apps/hub-api/src/modules/ingest/')),
    check: sigCompareCheck,
    exceptions: [
      {
        file: 'libs/providers/src/generic-config.ts',
        match: 'kv[.]timestamp === kv[.]sig[)]',
        reason: '`kv.sig` là TÊN khoá trong header khoá=giá trị (vd `v1`) của config, không phải giá trị chữ ký — so hai tên khoá cấu hình.',
      },
      {
        file: 'libs/providers/src/signed-template.ts',
        match: 'k === s[.]kv[.]sig[)]',
        reason: 'So TÊN khoá đọc từ header (`v1`, `h1`) với tên khoá khai trong config — giá trị chữ ký so riêng bằng timingSafeCompare.',
      },
    ],
  },
  {
    id: 'topology',
    rule: 'Topology RabbitMQ: `assertQueue`/`assertExchange` chỉ ở libs/messaging/src/topology.ts',
    source: 'CLAUDE.md',
    include: (f) => isSrc(f) && f !== 'libs/messaging/src/topology.ts',
    check: grepLines(/assert(Queue|Exchange)\b/, { skipComments: true }),
  },
  {
    id: 'test-focus-skip',
    rule: 'Test: không `.only(`, `it/test/describe.skip(`, `xit(`/`xdescribe(` (describeDb thì được — L1 bắt skip = 0)',
    source: 'SPEC-verification §3.4',
    include: isSpec,
    check: grepLines(new RegExp(`${ONLY}|${SKIPS}|${XS}`), { skipComments: true }),
  },
  {
    id: 'test-prisma-client',
    rule: 'Test: `new PrismaClient(` chỉ ở libs/database/test/support/test-db.ts',
    source: 'SPEC-verification §4.3',
    include: (f) => (isSpec(f) || /\/test\//.test(f)) && f !== 'libs/database/test/support/test-db.ts',
    check: grepLines(new RegExp(NEW_PRISMA), { skipComments: true }),
  },
  {
    id: 'sim-independent',
    rule: 'Giả lập/sink: tools/* không import gì từ apps/, libs/, @hub',
    source: 'SPEC-verification §5.1',
    include: (f) => f.startsWith('tools/') && /\.(ts|js|mjs|cjs)$/.test(f),
    check: grepLines(/(from\s+|require\(\s*|import\(\s*)['"](@hub\b|(\.\.\/)+(apps|libs)\b)/),
  },
  {
    id: 'test-only-config',
    rule: '`VERIFY_DB_OWNER_URL` / `MAIL_DRIVER=capture` trong src chỉ ở chỗ assert khởi động',
    source: 'SPEC-verification §4',
    include: (f) => isSrc(f) && f !== 'libs/common/src/test-only-config.ts',
    check: grepLines(new RegExp(OWNER_URL), { skipComments: true }),
    exceptions: [
      {
        file: 'libs/common/src/mail/index.ts',
        reason: 'Chính là nơi CÀI ĐẶT driver capture (SPEC-verification §4.2, AU2); production + capture bị chặn lúc khởi động ở test-only-config.ts. Không chỗ nào khác được chọn capture.',
      },
    ],
  },
  {
    id: 'verify-no-bypass',
    rule: 'Không `--no-' + 'verify` / `--passWith' + 'NoTests` trong script verify, package.json, workflow',
    source: 'SPEC-verification §3.4',
    include: (f) => f === 'package.json' || /^verify\/.*\.(ts|json)$/.test(f) || /^\.github\/workflows\//.test(f),
    check: grepLines(new RegExp(NO_VERIFY)),
  },
  {
    id: 'fixture-account',
    rule: 'Fixture không chứa số tài khoản thật (9–14 chữ số liền) trong tools/hub-sim/fixtures',
    source: 'SPEC-verification §14.3',
    include: (f) => f.startsWith('tools/hub-sim/fixtures/'),
    check: fixtureAccountCheck,
    exceptions: [
      {
        file: 'tools/hub-sim/fixtures/payos/confirm-probe.json',
        match: '"reference":\\s*"TF230204212323"',
        reason:
          'Hằng số CÔNG KHAI trong tài liệu PayOS (bộ mẫu confirm-webhook, payos.vn/docs), không phải số tài khoản thật; nhận diện request kiểm tra đòi đúng nguyên văn — ADR-159. Chỉ dòng `reference` của đúng file này; dãy số khác trong file vẫn đỏ.',
      },
    ],
  },
  {
    id: 'server-lib-subpath',
    rule: 'Src phía server (apps/* trừ web, libs/*): chỉ import barrel `@hub/<lib>`, không subpath `@hub/<lib>/…`',
    // tsconfig paths + jest moduleNameMapper resolve subpath, Node lúc chạy thì không: node_modules/@hub/<lib> trỏ gốc
    // package (không phải dist/), package không khai `exports` → MODULE_NOT_FOUND, hub-api không lên (CI e2e đỏ fa1874c).
    // apps/web dùng alias Next riêng (`@hub/providers/catalog`, E28) nên ngoài phạm vi.
    // Review PK9-R2 T-R2-1: bắt cả `require.resolve(…)`, chuỗi template literal, và `import(` / `require(` xuống dòng
    // trước chuỗi (quét cả file, `\s*` trải nhiều dòng). Vẫn chỉ chuỗi TĨNH — ghép chuỗi lúc chạy thì không thấy (ADR-210).
    source: 'ADR-210',
    include: (f) => isSrc(f) && !f.startsWith('apps/web/'),
    check: grepAcrossLines(new RegExp(`(\\bfrom\\s+|\\brequire(?:\\.resolve)?\\(\\s*|\\bimport\\s*\\(?\\s*)['"\`]${'@h' + 'ub'}/[\\w-]+/`, 'g')),
  },
  {
    id: 'web-no-provider-barrel',
    rule: 'Src apps/web (không phải spec) không import barrel `@hub/providers` — chỉ `@hub/providers/catalog`',
    // Review PK9-R2 T-R2-2 (E28): barrel kéo `crypto` của Node + dữ liệu danh mục vào bundle trình duyệt. Đối xứng với
    // `server-lib-subpath`: server chỉ barrel, web chỉ subpath catalog. Spec (jest) được dùng barrel để đối chiếu luật server.
    source: 'SPEC-provider-khac E28, ADR-210',
    include: (f) => /^apps\/web\/src\//.test(f) && /\.(ts|tsx|js)$/.test(f) && !isSpec(f),
    check: grepAcrossLines(new RegExp(`(\\bfrom\\s+|\\brequire(?:\\.resolve)?\\(\\s*|\\bimport\\s*\\(?\\s*)['"\`]${'@h' + 'ub'}/providers['"\`]`, 'g')),
  },
  {
    id: 'shop-size',
    rule: 'Tổng apps/shop/src/**/*.ts ≤ 600 dòng',
    source: 'CLAUDE.md, ADR-141, ADR-156',
    include: (f) => /^apps\/shop\/src\/.*\.ts$/.test(f),
    check: () => [],
    checkAll: (files) => {
      const n = files.reduce((sum, f) => sum + f.text.replace(/\r?\n$/, '').split(/\r?\n/).length, 0);
      return n > 600 ? [{ file: 'apps/shop/src', line: n, text: `${n} dòng > 600` }] : [];
    },
  },
  {
    id: 'admin-cross-tenant',
    rule: 'Escape hatch xuyên tenant của khu admin `admin…AcrossTenants(` chỉ được gọi ở apps/hub-api/src/modules/admin/ và khai ở prisma.service.ts',
    source: 'SPEC-admin-console §4.0/§11.6, ADR-0276 (job tín hiệu ở hub-worker: S6 mở rộng)',
    include: (f) => isSrc(f) && f !== 'libs/database/src/prisma.service.ts' && !f.startsWith('apps/hub-api/src/modules/admin/'),
    check: grepLines(/\badmin[A-Z]\w*AcrossTenants\s*\(/, { skipComments: true }),
  },
  {
    id: 'hubadmin-no-operator-word',
    rule: 'Khu admin không hiển thị chữ "operator" (tên biến isOperator / useIsOperator / OperatorGuard / operator_required được phép)',
    source: 'SPEC-admin-console §11.6, ADR-275',
    include: (f) => !isSpec(f) && (ADMIN_WEB_DIRS.test(f) || f === 'apps/web/src/lib/i18n/messages/hub-admin.ts'),
    check: grepLines(/operator/i, { skipComments: true, transform: (ln) => ln.replace(/\b(useIsOperator|isOperator|OperatorGuard|operator_required)\b/g, '') }),
  },
  {
    id: 'hubadmin-no-literal-color',
    rule: 'Khu admin chỉ dùng token màu (bg-background, var(--…)) — không #hex, rgb()/hsl()/oklch(), bg-white, text-gray-900…',
    source: 'SPEC-admin-console §9.1, ADR-0284',
    include: (f) => !isSpec(f) && ADMIN_WEB_DIRS.test(f),
    check: grepLines(
      /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab)\(|\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|decoration|divide|accent|caret)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b|\b(?:color|background(?:Color)?|borderColor)\s*:\s*['"](?!var\(|inherit|transparent|currentColor)[a-z]+['"]/,
      { skipComments: true },
    ),
  },
  {
    id: 'no-dangerous-html',
    rule: 'Khu admin / góp ý / thông báo không dùng dangerouslySetInnerHTML (nội dung người dùng chỉ hiện dạng chữ)',
    source: 'SPEC-admin-console §10.2',
    include: (f) => !isSpec(f) && (ADMIN_WEB_DIRS.test(f) || ADMIN_API_DIRS.test(f)),
    check: grepLines(new RegExp('dangerouslySet' + 'InnerHTML'), { skipComments: true }),
  },
  {
    id: 'no-redis-in-admin',
    rule: 'API admin / góp ý / thông báo không dùng Redis (ngân sách R1; rate limit đếm bằng Postgres)',
    source: 'SPEC-admin-console §4.4.2/§11.6',
    include: (f) => isSrc(f) && ADMIN_API_DIRS.test(f),
    check: grepLines(/redis/i, { skipComments: true }),
  },
  {
    id: 'adr-unique',
    rule: 'ADR: số duy nhất (README ≤ 266 + docs/adr/NNNN-*.md), tên file khớp tiêu đề, README đóng băng, bổ sung trỏ tới ADR có thật',
    source: 'ADR-267',
    include: (f) => /^docs\/adr\/(README|.+)\.md$/.test(f),
    check: () => [],
    checkAll: adrUniqueCheck,
  },
];

export function runGates(gates: Gate[], files: string[], read: (f: string) => string): GateResult[] {
  return gates.map((gate) => {
    const violations: GateViolation[] = [];
    const excepted: GateViolation[] = [];
    const scoped = files.filter((f) => gate.include(f));
    if (gate.checkAll) violations.push(...gate.checkAll(scoped.map((file) => ({ file, text: read(file) }))));
    for (const file of scoped) {
      for (const hit of gate.check(read(file), file)) {
        const ex = gate.exceptions?.find((e) => e.file === file && (!e.match || new RegExp(e.match).test(hit.text)));
        if (ex) excepted.push({ file, ...hit, reason: ex.reason });
        else violations.push({ file, ...hit });
      }
    }
    return { gate, violations, excepted };
  });
}
