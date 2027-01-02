/* ===== Khu Admin: dữ liệu giả + 8 trang ===== */
const ME = 'admin@example.com';
const GROUPS = [
  ['Giám sát', [['overview', 'Tổng quan', 'dash'], ['accounts', 'Tài khoản', 'users'], ['projects', 'Project & dung lượng', 'folder'], ['signals', 'Tín hiệu đáng ngờ', 'shield']]],
  ['Hỗ trợ', [['feedback', 'Góp ý', 'msg'], ['notices', 'Thông báo', 'mega']]],
  ['Hệ thống', [['audit', 'Nhật ký admin', 'scroll'], ['syslerts', 'Cảnh báo hệ thống', 'bellring']]],
];
const TITLES = Object.fromEntries(GROUPS.flatMap(g => g[1]).map(x => [x[0], x[1]]));

const ACC = [
  { e: ME, v: 1, c: 90, p: 3, lock: 0, admin: 1, self: 1 },
  { e: 'ops2@example.com', v: 1, c: 80, p: 0, lock: 0, admin: 1 },
  { e: 'linh.tran@example.com', v: 1, c: 76, p: 5, lock: 0 },
  { e: 'minh.nguyen@example.com', v: 1, c: 74, p: 2, lock: 0 },
  { e: 'shop.hoa@example.com', v: 0, c: 2, p: 0, lock: 0 },
  { e: 'dev.bao@example.com', v: 1, c: 57, p: 9, lock: 0 },
  { e: 'spam.test88@example.com', v: 0, c: 1, p: 7, lock: 1, reason: 'Tạo 7 project trong 10 phút, không xác minh email' },
  { e: 'cafe.owner@example.com', v: 1, c: 66, p: 1, lock: 0 },
  { e: 'an.le@example.com', v: 1, c: 44, p: 4, lock: 0 },
  { e: 'sach.viet@example.com', v: 1, c: 38, p: 2, lock: 0 },
  { e: 'thu.pham@example.com', v: 0, c: 7, p: 1, lock: 0 },
  { e: 'qa.bot@example.com', v: 1, c: 17, p: 12, lock: 0 },
];
const PRJ = [
  { s: 'cafe-prod', o: 'cafe.owner@example.com', env: 'production', u: 0.41, l: 1, lock: 0 },
  { s: 'cafe-staging', o: 'cafe.owner@example.com', env: 'staging', u: 0.05, l: 0.5, lock: 0 },
  { s: 'bookstore', o: 'sach.viet@example.com', env: 'production', u: 0.93, l: 1, lock: 0 },
  { s: 'linh-shop', o: 'linh.tran@example.com', env: 'production', u: 4.3, l: 5, lock: 0 },
  { s: 'minh-api', o: 'minh.nguyen@example.com', env: 'development', u: 0.12, l: 0.5, lock: 0 },
  { s: 'bao-ci', o: 'dev.bao@example.com', env: 'production', u: 2.1, l: 2, lock: 0 },
  { s: 'bao-lab-3', o: 'dev.bao@example.com', env: 'development', u: 0.02, l: 0.5, lock: 0 },
  { s: 'qa-load-07', o: 'qa.bot@example.com', env: 'staging', u: 1.7, l: 2, lock: 0 },
  { s: 'free-try-1', o: 'spam.test88@example.com', env: 'development', u: 0.0, l: 0.5, lock: 1, reason: 'Thuộc tài khoản bị khoá do tạo hàng loạt' },
  { s: 'an-notify', o: 'an.le@example.com', env: 'production', u: 0.62, l: 1, lock: 0 },
];
const SIG = [
  { id: 1, sev: 'critical', kind: 'Tỷ lệ sai chữ ký tăng vọt', sub: ['project', 'bookstore'], m: 14, st: 'new', sum: 'Phần lớn yêu cầu tới nguồn "stripe-main" bị từ chối vì chữ ký sai — có thể là bí mật bị đổi hoặc ai đó đang dò.', ev: [['Sai chữ ký (1h)', '63%'], ['Mức thường ngày', '0,4%'], ['Yêu cầu (1h)', '1.240'], ['IP khác nhau', '38']] },
  { id: 2, sev: 'warning', kind: 'Tạo nhiều project liên tiếp', sub: ['account', 'qa.bot@example.com'], m: 55, st: 'new', sum: 'Tài khoản tạo 9 project trong 20 phút; không có event nào vào các project đó.', ev: [['Project mới (20 phút)', '9'], ['Event vào project mới', '0'], ['Email đã xác minh', 'Có']] },
  { id: 3, sev: 'warning', kind: 'Spam góp ý', sub: ['account', 'shop.hoa@example.com'], m: 190, st: 'new', sum: 'Gửi 14 góp ý trong 1 giờ, nội dung gần giống nhau; đã chạm giới hạn tần suất 6 lần.', ev: [['Góp ý (1h)', '14'], ['Chạm rate limit', '6'], ['Độ giống nội dung', '92%']] },
  { id: 4, sev: 'info', kind: 'Key dùng bất thường', sub: ['project', 'bao-ci'], m: 410, st: 'seen', sum: 'Key "ci-prod" bỗng publish từ nhiều IP, ngoài khung giờ thường dùng. Admin chỉ thấy nhãn key, không thấy giá trị.', ev: [['Key', 'ci-prod'], ['IP mới (24h)', '11'], ['Lệch khung giờ', '+9 giờ']] },
  { id: 5, sev: 'warning', kind: 'Tạo nhiều project liên tiếp', sub: ['account', 'spam.test88@example.com'], m: 1320, st: 'dismissed', sum: 'Đã khoá tài khoản ở lần xử lý trước (xem Nhật ký admin).', ev: [['Project mới (10 phút)', '7'], ['Email đã xác minh', 'Không']] },
];
const FB = [
  { id: 1, t: 'Không thấy delivery sau khi đổi secret', type: 'bug', st: 'new', u: 'linh.tran@example.com', p: 'linh-shop', m: 12, unread: 1, msgs: [['u', 'Mình vừa xoay whsec_ cho endpoint, từ đó delivery cứ báo 401 dù đã cập nhật phía mình. Có bước nào bị sót không?', 95], ['u', 'Cập nhật: thử gửi lại thử vẫn lỗi.', 12]] },
  { id: 2, t: 'Muốn lọc event theo nhiều nguồn', type: 'idea', st: 'new', u: 'dev.bao@example.com', p: 'bao-ci', m: 180, unread: 1, msgs: [['u', 'Trang Sự kiện nên cho chọn nhiều nguồn cùng lúc, hiện chỉ chọn được một.', 180]] },
  { id: 3, t: 'Hạn mức dung lượng tính thế nào?', type: 'question', st: 'wip', u: 'sach.viet@example.com', p: 'bookstore', m: 300, unread: 0, msgs: [['u', 'Project mình báo 93% nhưng mình thấy ít event mà? Tính cả bản nháp à?', 420], ['h', 'Chào bạn, hạn mức tính cả event và delivery còn trong thời gian lưu. Mình đang kiểm tra số liệu của project bookstore.', 300]] },
  { id: 4, t: 'Trang Cài đặt bị trắng trên Safari', type: 'bug', st: 'new', u: 'an.le@example.com', p: 'an-notify', m: 1500, unread: 1, msgs: [['u', 'Mở /settings trên Safari 17 chỉ thấy trắng, Chrome thì bình thường.', 1500]] },
  { id: 5, t: 'Cảm ơn, đã chạy ổn', type: 'idea', st: 'done', u: 'minh.nguyen@example.com', p: 'minh-api', m: 4300, unread: 0, msgs: [['u', 'Hub chạy ổn rồi, cảm ơn team. Gợi ý: thêm ví dụ Python trong quickstart.', 4400], ['h', 'Cảm ơn bạn! Đã ghi nhận ví dụ Python.', 4300]] },
  { id: 6, t: 'Gửi lại email xác minh không tới', type: 'question', st: 'wip', u: 'thu.pham@example.com', p: '', m: 2900, unread: 0, msgs: [['u', 'Mình bấm gửi lại email xác minh 3 lần mà không thấy thư.', 2950], ['h', 'Mình đang kiểm tra nhật ký gửi thư. Bạn xem thư mục spam giúp nhé.', 2900]] },
];
const TYPE = { bug: ['Lỗi', 'bad', 'bug'], idea: ['Góp ý', 'info', 'bulb'], question: ['Câu hỏi', 'warn', 'help'] };
const FST = { new: ['Mới', 'info'], wip: ['Đang xử lý', 'warn'], done: ['Đã xử lý', 'ok'] };
const NOTES = [
  { id: 1, t: 'Bảo trì cơ sở dữ liệu 22:00–22:30', tgt: 'Toàn hub', ch: ['banner', 'email'], lv: 'warning', rc: 128, st: 'active', m: 240 },
  { id: 2, t: 'Dung lượng project của bạn sắp đầy', tgt: 'Project bookstore', ch: ['banner', 'email'], lv: 'warning', rc: 2, st: 'active', m: 620 },
  { id: 3, t: 'Chào mừng bạn đến Webhook Hub', tgt: 'Tài khoản thu.pham@example.com', ch: ['email'], lv: 'info', rc: 1, st: 'expired', m: 4400 },
  { id: 4, t: 'Sự cố gửi thư đã khắc phục', tgt: 'Toàn hub', ch: ['banner'], lv: 'info', rc: 124, st: 'expired', m: 9800 },
  { id: 5, t: 'Ngưng nhận chữ ký phiên bản cũ từ 01/01', tgt: 'Toàn hub', ch: ['banner', 'email'], lv: 'critical', rc: 121, st: 'revoked', m: 15000 },
];
const AUD = [
  { m: 35, a: ME, act: 'signal.seen', tg: 'Tín hiệu #4 · bao-ci', r: '' },
  { m: 120, a: 'ops2@example.com', act: 'feedback.reply', tg: 'Góp ý #6 · thu.pham@example.com', r: '' },
  { m: 240, a: ME, act: 'notice.send', tg: 'Toàn hub · "Bảo trì cơ sở dữ liệu…"', r: 'Báo trước giờ bảo trì định kỳ' },
  { m: 1330, a: ME, act: 'account.lock', tg: 'spam.test88@example.com', r: 'Tạo 7 project trong 10 phút, không xác minh email' },
  { m: 1331, a: ME, act: 'project.lock', tg: 'free-try-1', r: 'Thuộc tài khoản bị khoá do tạo hàng loạt' },
  { m: 2900, a: ME, act: 'project.quota', tg: 'linh-shop · 3 GB → 5 GB', r: 'Chủ project xin nâng hạn mức, đã xác minh qua góp ý #2' },
  { m: 4300, a: 'ops2@example.com', act: 'feedback.status', tg: 'Góp ý #5 · Đã xử lý', r: '' },
  { m: 5100, a: ME, act: 'signal.dismiss', tg: 'Tín hiệu #2 · cafe-staging', r: 'Đợt kiểm thử tải đã báo trước' },
  { m: 9800, a: 'ops2@example.com', act: 'notice.revoke', tg: '"Sự cố gửi thư đã khắc phục"', r: 'Hết sự cố, gỡ banner' },
  { m: 15000, a: ME, act: 'account.unlock', tg: 'cafe.owner@example.com', r: 'Khoá nhầm do tín hiệu giả, đã xác minh với chủ tài khoản' },
];
const ACT = { 'account.lock': ['Khoá tài khoản', 'bad'], 'account.unlock': ['Mở khoá tài khoản', 'ok'], 'project.lock': ['Khoá project', 'bad'], 'project.unlock': ['Mở khoá project', 'ok'], 'project.quota': ['Đổi hạn mức', 'warn'], 'notice.send': ['Gửi thông báo', 'info'], 'notice.revoke': ['Thu hồi thông báo', 'idle'], 'feedback.reply': ['Trả lời góp ý', 'info'], 'feedback.status': ['Đổi trạng thái góp ý', 'idle'], 'signal.seen': ['Đánh dấu đã xem', 'idle'], 'signal.dismiss': ['Bỏ qua tín hiệu', 'idle'] };
const SYS = [
  { id: 1, sev: 'critical', title: 'Đích "billing-hook" từ chối xác thực (401)', sub: 'Đích billing-hook', pr: 'linh-shop', m: 22, st: 'OPEN', ack: 0, what: 'Bên nhận trả 401/403 liên tiếp: sự kiện bị DEAD ngay vì lỗi này không được thử lại.', fix: 'Báo chủ project kiểm tra khoá/secret phía bên nhận.', facts: [['Lần 401 liên tiếp', '48'], ['Cửa sổ', '15 phút']] },
  { id: 2, sev: 'warning', title: 'Nhiều yêu cầu bị từ chối vì sai chữ ký', sub: 'Nguồn stripe-main', pr: 'bookstore', m: 14, st: 'OPEN', ack: 0, what: 'Nhiều yêu cầu tới một nguồn bị từ chối vì chữ ký sai.', fix: 'Kiểm tra secret tại nhà cung cấp; liên hệ chủ project nếu kéo dài.', facts: [['Sai chữ ký', '63%'], ['Yêu cầu (1h)', '1.240']] },
  { id: 3, sev: 'warning', title: 'Sự kiện thô chưa chuẩn hoá quá 10 phút', sub: 'Toàn hub', pr: 'qa-load-07', m: 95, st: 'OPEN', ack: 1, what: 'Có sự kiện thô đã nhận nhưng quá 10 phút chưa được chuẩn hoá.', fix: 'Kiểm tra hub-worker và hàng đợi normalize.', facts: [['Tồn đọng', '312'], ['Cũ nhất', '17 phút']] },
  { id: 4, sev: 'info', title: 'Nguồn "github-main" im lặng bất thường', sub: 'Nguồn github-main', pr: 'bao-ci', m: 1400, st: 'RESOLVED', ack: 1, what: 'Một nguồn vốn đều đặn bỗng không gửi gì lâu hơn bình thường nhiều lần.', fix: 'Không cần làm gì — đã tự ổn lại.', facts: [['Im lặng', '3 giờ']] },
];
const RULES = [['Đích từ chối xác thực (401/403)', 'critical'], ['Đích từ chối nội dung (4xx)', 'warning'], ['Đích lỗi từ một nửa số lần gửi', 'warning'], ['Hub tạm ngưng gửi tới một đích', 'critical'], ['Nhiều sự kiện ngừng thử trong một giờ', 'critical'], ['Nguồn sai chữ ký nhiều', 'warning'], ['Kết nối nhà cung cấp lỗi/bị gỡ', 'critical'], ['Nguồn im lặng bất thường', 'info'], ['Sự kiện thô chưa chuẩn hoá', 'warning']];

const S = { page: 'overview', st: 'normal', f: {}, fbSel: 1, nform: { tgt: 'all', who: '', banner: true, email: false, title: '', body: '', lv: 'info', exp: '7d' }, sysTab: 'open', rulesOn: RULES.map(([, s]) => s !== 'info') };
const logAudit = (act, tg, r = '') => AUD.unshift({ m: 0, a: ME, act, tg, r });
const prog = p => p >= .9 ? 'bad' : p >= .75 ? 'warn' : 'ok';
const fmtGB = n => n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const counts = () => ({ signals: SIG.filter(s => s.st === 'new').length, feedback: FB.filter(f => f.st === 'new').length, syslerts: SYS.filter(s => s.st === 'OPEN' && !s.ack).length });

/* ----- khung dùng chung của từng trang ----- */
function region(content, { loading, empty, error } = {}) {
  if (S.st === 'loading') return loading || `<div class="col gap2">${skel('100%', '2.5rem')}${skel('100%', '2.5rem')}${skel('100%', '2.5rem')}${skel('100%', '2.5rem')}${skel('70%', '2.5rem')}</div>`;
  if (S.st === 'error') return error || errorBox();
  if (S.st === 'empty' && empty) return empty;
  return content();
}
function tableSkel(cols) { return `<div class="tw"><table class="t"><tbody>${Array.from({ length: 6 }, () => `<tr>${Array.from({ length: cols }, () => `<td>${skel('80%', '1rem')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; }
const pager = () => `<div class="pager"><span>Mới nhất · 12 / 128 tài khoản</span><div class="row gap2"><button class="btn ghost sm" disabled>${ic('left', 'sm')} Mới nhất</button><button class="btn outline sm" disabled>${ic('left', 'sm')} Trước</button><button class="btn outline sm" data-act="toast" data-m="Mock: chuyển trang theo cursor">Sau ${ic('right', 'sm')}</button></div></div>`;

/* ======================== 1. TỔNG QUAN ======================== */
function pOverview() {
  const stats = [['Tài khoản', '128', '+6 trong 7 ngày · 3 chưa xác minh', 'users'], ['Project', '214', '+11 trong 7 ngày · 2 đang khoá', 'folder'], ['Event 7 ngày', '1.284.903', '+4,2% so với tuần trước', 'activity'], ['Delivery lỗi (24h)', '1.942', '0,15% tổng delivery', 'warn'], ['DLQ', '37', '5 mới trong 24h', 'skull'], ['Dung lượng toàn hub', '18,4 GB', 'trên 50 GB hạn mức đĩa', 'disk']];
  const bars = [168, 181, 175, 190, 203, 176, 192];
  const days = ['T5', 'T6', 'T7', 'CN', 'T2', 'T3', 'T4'];
  const max = 220;
  const chart1 = `<svg class="chart" viewBox="0 0 300 120" role="img" aria-label="Event theo ngày, nghìn">${[0, 1, 2].map(i => `<line x1="24" x2="296" y1="${12 + i * 40}" y2="${12 + i * 40}" stroke="var(--border)" stroke-dasharray="3 3"/>`).join('')}${bars.map((v, i) => { const h = v / max * 92; return `<rect x="${32 + i * 38}" y="${104 - h}" width="24" height="${h}" rx="3" fill="var(--chart-2)"/><text x="${44 + i * 38}" y="116" text-anchor="middle">${days[i]}</text><text x="${44 + i * 38}" y="${100 - h}" text-anchor="middle">${v}k</text>`; }).join('')}</svg>`;
  const err = [210, 260, 230, 310, 402, 290, 240]; const emax = 450;
  const pts = err.map((v, i) => `${44 + i * 38},${104 - v / emax * 92}`).join(' ');
  const chart2 = `<svg class="chart" viewBox="0 0 300 120" role="img" aria-label="Delivery lỗi theo ngày">${[0, 1, 2].map(i => `<line x1="24" x2="296" y1="${12 + i * 40}" y2="${12 + i * 40}" stroke="var(--border)" stroke-dasharray="3 3"/>`).join('')}<polyline points="${pts}" fill="none" stroke="var(--flow-crashed)" stroke-width="2" stroke-linejoin="round"/>${err.map((v, i) => `<circle cx="${44 + i * 38}" cy="${104 - v / emax * 92}" r="3" fill="var(--flow-crashed)"/><text x="${44 + i * 38}" y="116" text-anchor="middle">${days[i]}</text>`).join('')}</svg>`;
  const c = counts();
  const att = [
    ['critical', `${c.signals} tín hiệu đáng ngờ chưa xem`, 'Có 1 mức khẩn: sai chữ ký tăng vọt ở bookstore', 'signals'],
    ['warning', '2 project dùng trên 90% hạn mức', 'bookstore (93%), qa-load-07 (85%)', 'projects'],
    ['info', `${c.feedback} góp ý mới chưa trả lời`, 'Cũ nhất: 1 ngày trước', 'feedback'],
    ['critical', `${c.syslerts} cảnh báo hệ thống đang mở`, 'billing-hook trả 401 liên tiếp', 'syslerts'],
  ];
  return pageHead('Tổng quan', 'Số liệu gộp toàn hub. Admin chỉ thấy số liệu và siêu dữ liệu, không thấy payload hay secret.', `<button class="btn outline sm" data-act="retry">${ic('refresh', 'sm')} Làm mới</button>`) +
    region(() => `<div class="grid g-stats" style="margin-bottom:.75rem">${stats.map(([k, v, s, i]) => `<div class="card stat"><span class="k">${ic(i, 'sm')}${k}</span><span class="v">${v}</span><span class="s">${s}</span></div>`).join('')}</div>
    <div class="card" style="margin-bottom:.75rem"><div class="card-b col gap2"><div class="row between"><span class="sm fw5">Dung lượng toàn hub</span><span class="sm tnum">18,4 / 50 GB · 37%</span></div><div class="bar t-ok" style="--tone:var(--flow-healthy)"><i style="width:37%"></i></div></div></div>
    <div class="grid g-2e" style="margin-bottom:.75rem">
      <div class="card"><div class="card-h"><h2>Event mỗi ngày</h2><span class="xs muted">7 ngày qua</span></div><div class="card-b">${chart1}</div></div>
      <div class="card"><div class="card-h"><h2>Delivery lỗi mỗi ngày</h2><span class="xs muted">7 ngày qua</span></div><div class="card-b">${chart2}</div></div></div>
    <div class="card"><div class="card-h"><h2>Cần chú ý</h2><span class="xs muted">${att.length} mục</span></div>${att.map(([s, a, b, p]) => `<button class="att" data-go="${p}"><span class="sev ${s}"></span><span class="grow"><span class="fw5 sm">${a}</span><br><span class="xs muted">${b}</span></span>${ic('right', 'sm')}</button>`).join('')}</div>`,
      { loading: `<div class="grid g-stats">${Array.from({ length: 6 }, () => `<div class="card stat">${skel('50%', '.75rem')}${skel('70%', '1.5rem')}${skel('60%', '.75rem')}</div>`).join('')}</div><div class="grid g-2e" style="margin-top:.75rem"><div class="card card-b">${skel('100%', '9rem')}</div><div class="card card-b">${skel('100%', '9rem')}</div></div>`, empty: emptyBox('inbox', 'Hub chưa có dữ liệu', 'Khi có tài khoản đầu tiên tạo project và gửi event, số liệu sẽ hiện ở đây.') });
}

/* ======================== 2. TÀI KHOẢN ======================== */
function accRows() {
  const f = S.f.acc || {};
  return ACC.filter(a => (!f.q || a.e.includes(f.q.toLowerCase())) && (!f.s || (f.s === 'lock') === !!a.lock) && (!f.v || (f.v === 'yes') === !!a.v));
}
function accTable() {
  if (S.st === 'loading') return tableSkel(6);
  if (S.st === 'error') return errorBox();
  const rows = S.st === 'empty' ? [] : accRows();
  if (!rows.length) return emptyBox('users', S.st === 'empty' ? 'Chưa có tài khoản nào' : 'Không có tài khoản nào khớp bộ lọc', S.st === 'empty' ? 'Tài khoản sẽ hiện ở đây sau khi có người đăng ký.' : 'Thử bỏ bớt bộ lọc hoặc đổi từ khoá.');
  return `<div class="tw"><div class="tw-s"><table class="t"><thead><tr><th>Email</th><th>Xác minh</th><th>Ngày tạo</th><th class="r">Project</th><th>Trạng thái</th><th class="r">Hành động</th></tr></thead><tbody>
  ${rows.map(a => { const lockDis = a.admin; return `<tr><td class="pri"><div class="col"><span class="row gap2"><span class="trunc fw5">${a.e}</span>${a.admin ? '<span class="badge out">admin</span>' : ''}${a.self ? '<span class="x2 muted">(bạn)</span>' : ''}</span>${a.lock ? `<span class="x2 muted trunc" title="${esc(a.reason)}">Lý do khoá: ${esc(a.reason)}</span>` : ''}</div></td>
  <td data-l="Xác minh">${a.v ? badge('Đã xác minh', 'ok', true) : badge('Chưa xác minh', 'warn', true)}</td>
  <td data-l="Ngày tạo">${timeCell(a.c * 1440)}</td><td class="r tnum" data-l="Project">${a.p}</td>
  <td data-l="Trạng thái">${a.lock ? badge('Bị khoá', 'bad', true) : badge('Hoạt động', 'ok', true)}</td>
  <td><div class="acts"><button class="btn outline xs" data-act="notify-acc" data-i="${ACC.indexOf(a)}" ${a.lock ? 'disabled' : ''}>${ic('send', 'sm')} Thông báo</button>
  ${a.lock ? `<button class="btn outline xs" data-act="unlock-acc" data-i="${ACC.indexOf(a)}">${ic('unlock', 'sm')} Mở khoá</button>` : `<button class="btn destructive xs" data-act="lock-acc" data-i="${ACC.indexOf(a)}" ${lockDis ? 'disabled title="Admin không thể khoá admin (kể cả chính mình)"' : ''}>${ic('lock', 'sm')} Khoá</button>`}</div></td></tr>`; }).join('')}
  </tbody></table></div></div>${pager()}`;
}
function pAccounts() {
  const f = S.f.acc || {};
  return pageHead('Tài khoản', 'Khoá tài khoản thì người đó không đăng nhập được; project của họ không bị khoá theo.', '') +
    `<div class="toolbar"><div class="search">${ic('search', 'sm')}<input class="input sz-sm" placeholder="Tìm theo email…" data-f="acc.q" value="${esc(f.q || '')}" aria-label="Tìm theo email"></div>
    <select class="select sz-sm" data-f="acc.s" aria-label="Trạng thái"><option value="">Mọi trạng thái</option><option value="ok" ${f.s === 'ok' ? 'selected' : ''}>Hoạt động</option><option value="lock" ${f.s === 'lock' ? 'selected' : ''}>Bị khoá</option></select>
    <select class="select sz-sm" data-f="acc.v" aria-label="Xác minh"><option value="">Mọi xác minh</option><option value="yes" ${f.v === 'yes' ? 'selected' : ''}>Đã xác minh</option><option value="no" ${f.v === 'no' ? 'selected' : ''}>Chưa xác minh</option></select></div>
    <div id="tbl">${accTable()}</div>`;
}

/* ======================== 3. PROJECT & DUNG LƯỢNG ======================== */
function prjTable() {
  if (S.st === 'loading') return tableSkel(6);
  if (S.st === 'error') return errorBox();
  const f = S.f.prj || {};
  const rows = S.st === 'empty' ? [] : PRJ.filter(p => (!f.q || (p.s + p.o).includes(f.q.toLowerCase())) && (!f.e || p.env === f.e) && (!f.s || (f.s === 'lock') === !!p.lock));
  if (!rows.length) return emptyBox('folder', S.st === 'empty' ? 'Chưa có project nào' : 'Không có project nào khớp bộ lọc', S.st === 'empty' ? 'Project sẽ hiện ở đây khi có người tạo.' : 'Thử bỏ bớt bộ lọc.');
  const envT = { production: 'ok', staging: 'info', development: 'idle' };
  return `<div class="tw"><div class="tw-s"><table class="t"><thead><tr><th>Project</th><th>Owner</th><th>Môi trường</th><th style="min-width:11rem">Mức dùng / hạn mức</th><th>Trạng thái</th><th class="r">Hành động</th></tr></thead><tbody>
  ${rows.map(p => { const i = PRJ.indexOf(p), pc = p.u / p.l; return `<tr><td class="pri"><span class="mono fw5">${p.s}</span></td><td data-l="Owner"><span class="trunc sm">${p.o}</span></td><td data-l="Môi trường">${badge(p.env, envT[p.env])}</td>
  <td data-l="Mức dùng"><div class="col gap1" style="min-width:9rem"><span class="xs tnum"><b>${fmtGB(p.u)}</b> / ${fmtGB(p.l)} GB · <span class="tone-text t-${prog(pc)}">${Math.round(pc * 100)}%</span></span><div class="bar t-${prog(pc)}" style="--tone:var(--flow-${{ ok: 'healthy', warn: 'warning', bad: 'crashed' }[prog(pc)]})"><i style="width:${Math.min(100, pc * 100)}%"></i></div></div></td>
  <td data-l="Trạng thái">${p.lock ? badge('Bị khoá', 'bad', true) : badge('Hoạt động', 'ok', true)}</td>
  <td><div class="acts"><button class="btn outline xs" data-act="quota" data-i="${i}">${ic('disk', 'sm')} Hạn mức</button><button class="btn outline xs" data-act="notify-prj" data-i="${i}">${ic('send', 'sm')}<span class="sr-only">Thông báo</span></button>
  ${p.lock ? `<button class="btn outline xs" data-act="unlock-prj" data-i="${i}">${ic('unlock', 'sm')} Mở khoá</button>` : `<button class="btn destructive xs" data-act="lock-prj" data-i="${i}">${ic('lock', 'sm')} Khoá</button>`}</div></td></tr>`; }).join('')}
  </tbody></table></div></div>`;
}
function pProjects() {
  const f = S.f.prj || {};
  return pageHead('Project & dung lượng', 'Project bị khoá thì ingest bị từ chối (4xx); dữ liệu cũ vẫn được giữ.', '') +
    `<div class="toolbar"><div class="search">${ic('search', 'sm')}<input class="input sz-sm" placeholder="Tìm theo slug hoặc owner…" data-f="prj.q" value="${esc(f.q || '')}" aria-label="Tìm project"></div>
    <select class="select sz-sm" data-f="prj.e" aria-label="Môi trường"><option value="">Mọi môi trường</option><option value="production">production</option><option value="staging">staging</option><option value="development">development</option></select>
    <select class="select sz-sm" data-f="prj.s" aria-label="Trạng thái"><option value="">Mọi trạng thái</option><option value="ok">Hoạt động</option><option value="lock">Bị khoá</option></select></div>
    <div id="tbl">${prjTable()}</div>`;
}

/* ======================== 4. TÍN HIỆU ĐÁNG NGỜ ======================== */
function sigList() {
  if (S.st === 'loading') return `<div class="col gap2">${[1, 2, 3].map(() => `<div class="card sig">${skel('50%', '1rem')}${skel('90%', '.875rem')}${skel('70%', '1.5rem')}</div>`).join('')}</div>`;
  if (S.st === 'error') return errorBox();
  const f = S.f.sig || {};
  const rows = S.st === 'empty' ? [] : SIG.filter(s => (!f.sv || s.sev === f.sv) && (f.st ? s.st === f.st : s.st !== 'dismissed' || f.st === 'dismissed' || f.all));
  if (!rows.length) return emptyBox('shield', S.st === 'empty' ? 'Chưa có tín hiệu nào' : 'Không có tín hiệu khớp bộ lọc', S.st === 'empty' ? 'Hub tự phát hiện từ hành vi người dùng. Hiện mọi thứ bình thường.' : 'Thử đổi bộ lọc mức độ hoặc trạng thái.');
  const stn = { new: ['Mới', 'info'], seen: ['Đã xem', 'idle'], dismissed: ['Đã bỏ qua', 'idle'] };
  return rows.map(s => `<div class="card sig ${s.st === 'dismissed' ? 'done' : ''}">
    <div class="row between wrap gap2"><div class="row gap2 wrap"><span class="sev ${s.sev}"></span><span class="fw6 sm">${s.kind}</span>${badge(sevName[s.sev], s.sev === 'critical' ? 'bad' : s.sev === 'warning' ? 'warn' : 'info')}${badge(stn[s.st][0], stn[s.st][1])}</div><span class="xs muted" title="${abs(s.m)}">${ago(s.m)}</span></div>
    <div class="sm"><span class="muted">${s.sub[0] === 'project' ? 'Project' : 'Tài khoản'}:</span> <span class="${s.sub[0] === 'project' ? 'mono' : ''} fw5">${s.sub[1]}</span></div>
    <p class="sm muted">${s.sum}</p>
    <div class="ev">${s.ev.map(([k, v]) => `<span>${k}: <b>${v}</b></span>`).join('')}</div>
    <div class="row gap2 wrap">${s.st === 'new' ? `<button class="btn outline sm" data-act="sig-seen" data-i="${s.id}">${ic('eye', 'sm')} Đánh dấu đã xem</button>` : ''}${s.st !== 'dismissed' ? `<button class="btn ghost sm" data-act="sig-dismiss" data-i="${s.id}">Bỏ qua</button><button class="btn destructive sm" data-act="sig-lock" data-i="${s.id}">${ic('lock', 'sm')} Khoá ${s.sub[0] === 'project' ? 'project' : 'tài khoản'}</button>` : `<span class="xs muted">Đã xử lý — xem Nhật ký admin</span>`}</div>
  </div>`).join('');
}
function pSignals() {
  const f = S.f.sig || {};
  return pageHead('Tín hiệu đáng ngờ', 'Hub tự phát hiện từ hành vi người dùng. Bằng chứng chỉ là số liệu — không có payload hay secret.', '') +
    `<div class="toolbar"><select class="select sz-sm" data-f="sig.sv" aria-label="Mức độ"><option value="">Mọi mức độ</option><option value="critical">Khẩn</option><option value="warning">Cảnh báo</option><option value="info">Thông tin</option></select>
    <select class="select sz-sm" data-f="sig.st" aria-label="Trạng thái"><option value="">Chưa xử lý (mới + đã xem)</option><option value="new">Mới</option><option value="seen">Đã xem</option><option value="dismissed">Đã bỏ qua</option></select></div><div id="tbl">${sigList()}</div>`;
}

/* ======================== 5. GÓP Ý ======================== */
function fbList() {
  const f = S.f.fb || {};
  const rows = FB.filter(x => (!f.t || x.type === f.t) && (!f.s || x.st === f.s));
  if (!rows.length) return emptyBox('inbox', 'Không có góp ý nào khớp', 'Thử đổi bộ lọc loại hoặc trạng thái.', '', true);
  return rows.map(x => `<button class="li ${x.unread ? 'unread' : ''}" data-act="fb-open" data-i="${x.id}" aria-current="${S.fbSel === x.id}"><span class="ttl-l sm trunc" style="padding-left:.25rem">${esc(x.t)}</span><span class="row gap2 wrap" style="padding-left:.25rem">${badge(TYPE[x.type][0], TYPE[x.type][1])}${badge(FST[x.st][0], FST[x.st][1])}</span><span class="xs muted trunc" style="padding-left:.25rem">${x.u} · ${ago(x.m)}</span></button>`).join('');
}
function fbThread() {
  const x = FB.find(f => f.id === S.fbSel);
  if (!x) return `<div class="empty s" style="margin:auto">${emptyBox('msg', 'Chọn một hội thoại', 'Bấm một góp ý bên trái để xem và trả lời.', '', true)}</div>`;
  return `<div class="row between gap2 wrap" style="padding:.75rem 1rem;border-bottom:1px solid var(--border)"><div class="row gap2 grow"><button class="btn ghost icon sm hide-lg" data-act="fb-back" aria-label="Quay lại danh sách">${ic('back')}</button><div class="col grow"><span class="fw6 trunc">${esc(x.t)}</span><span class="xs muted trunc">${x.u}${x.p ? ' · project ' + x.p : ''} · ${TYPE[x.type][0]}</span></div></div>
    <select class="select sz-sm" style="width:auto" data-act="fb-status" aria-label="Trạng thái">${Object.entries(FST).map(([k, v]) => `<option value="${k}" ${k === x.st ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
    <div class="msgs">${x.msgs.map(([w, t, m]) => `<div class="msg ${w}"><div class="who">${w === 'h' ? 'Hub (admin)' : x.u} · ${ago(m)}</div><div class="bub">${esc(t)}</div></div>`).join('')}</div>
    <div class="composer"><div class="row gap1 wrap">${['Đã nhận, đang kiểm tra.', 'Đã khắc phục, bạn thử lại giúp.', 'Cần thêm thông tin: bạn gửi mã yêu cầu (x-request-id).'].map(q => `<button class="chip" data-act="fb-quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <textarea class="textarea" id="fbreply" placeholder="Trả lời với tư cách Hub…" aria-label="Trả lời"></textarea><div class="row between"><span class="hint">Người dùng thấy phản hồi này dưới nhãn "Hub", không thấy email admin.</span><button class="btn" data-act="fb-send">${ic('send', 'sm')} Gửi phản hồi</button></div></div>`;
}
function pFeedback() {
  const f = S.f.fb || {};
  const body = S.st === 'loading' ? `<div class="card card-b col gap3">${[1, 2, 3, 4].map(() => skel('100%', '3rem')).join('')}</div>` : S.st === 'error' ? errorBox() : S.st === 'empty' ? emptyBox('inbox', 'Hộp thư trống', 'Chưa ai gửi góp ý. Bong bóng góp ý hiện ở mọi trang console của người dùng.') :
    `<div class="card"><div class="split ${S.fbOpen ? 'open' : ''}" id="split"><div class="l"><div style="padding:.5rem;border-bottom:1px solid var(--border)" class="col gap2"><div class="tg" role="group" aria-label="Loại">${[['', 'Tất cả'], ['bug', 'Lỗi'], ['idea', 'Góp ý'], ['question', 'Câu hỏi']].map(([v, l]) => `<button aria-pressed="${(f.t || '') === v}" data-act="fb-type" data-v="${v}">${l}</button>`).join('')}</div>
    <select class="select sz-sm" data-f="fb.s" aria-label="Trạng thái"><option value="">Mọi trạng thái</option><option value="new" ${f.s === 'new' ? 'selected' : ''}>Mới</option><option value="wip" ${f.s === 'wip' ? 'selected' : ''}>Đang xử lý</option><option value="done" ${f.s === 'done' ? 'selected' : ''}>Đã xử lý</option></select></div><div id="fblist">${fbList()}</div></div><div class="r" id="fbthread">${fbThread()}</div></div></div>`;
  return pageHead('Góp ý', 'Hộp thư góp ý của người dùng. Trả lời ở khung phải; trạng thái đổi tại đó.', '') + body;
}

/* ======================== 6. THÔNG BÁO ======================== */
const estimate = n => n.tgt === 'all' ? [128, 121] : n.tgt === 'acc' ? [1, n.who && /unverified|shop\.hoa|thu\.pham/.test(n.who) ? 0 : 1] : [3, 3];
function noticePreview() {
  const n = S.nform, lv = n.lv, t = n.title.trim() || 'Tiêu đề thông báo', b = n.body.trim() || 'Nội dung sẽ hiện ở đây khi bạn gõ.';
  const [rc, em] = estimate(n);
  return `<div class="pv"><div class="cap">Xem trước · banner trong console</div>${n.banner ? `<div class="bn ${lv}" style="margin:0"><span class="lead">${ic(lv === 'info' ? 'info' : lv === 'warning' ? 'warn' : 'alert', 'lg lead')}</span><div class="grow"><div class="bt">${esc(t)}</div><div class="bb">${esc(b)}</div><div class="src">Từ Webhook Hub · hết hạn ${({ '1h': 'sau 1 giờ', '24h': 'sau 24 giờ', '7d': 'sau 7 ngày', '30d': 'sau 30 ngày' })[n.exp] || 'theo hẹn giờ'}</div></div><span class="x">${ic('x', 'sm')}</span></div>` : '<p class="xs muted">Không bật kênh banner.</p>'}</div>
  ${n.email ? `<div class="pv" style="margin-top:.75rem"><div class="cap">Xem trước · email</div><div class="mail"><div class="mh">Từ: Webhook Hub &lt;no-reply@example.com&gt;<br>Chủ đề: [${sevName[lv]}] ${esc(t)}</div><div class="mb">${esc(b).replace(/\n/g, '<br>')}<p class="xs muted" style="margin-top:.75rem">Bạn nhận email này vì có tài khoản Webhook Hub.</p></div></div></div>` : ''}
  <p class="xs muted" style="margin-top:.5rem">Người nhận ước tính: <b class="tnum">${rc}</b> tài khoản${n.email ? ` · gửi email tới <b class="tnum">${em}</b> (chỉ email đã xác minh)` : ''}.</p>`;
}
function noticeHist() {
  if (S.st === 'loading') return tableSkel(6);
  if (S.st === 'error') return errorBox();
  const rows = S.st === 'empty' ? [] : NOTES;
  if (!rows.length) return emptyBox('mega', 'Chưa gửi thông báo nào', 'Thông báo đã gửi sẽ hiện ở đây kèm trạng thái.', '', true);
  const stn = { active: ['Đang hiển thị', 'ok'], expired: ['Đã hết hạn', 'idle'], revoked: ['Đã thu hồi', 'warn'] };
  return `<div class="tw"><div class="tw-s"><table class="t"><thead><tr><th>Thông báo</th><th>Đích</th><th>Kênh</th><th class="r">Người nhận ~</th><th>Trạng thái</th><th>Gửi lúc</th><th></th></tr></thead><tbody>${rows.map(n => `<tr><td class="pri"><div class="row gap2"><span class="sev ${n.lv}"></span><span class="fw5 sm">${esc(n.t)}</span></div></td><td data-l="Đích"><span class="sm">${n.tgt}</span></td><td data-l="Kênh"><span class="row gap1">${n.ch.map(c => badge(c === 'banner' ? 'Banner' : 'Email', 'idle')).join('')}</span></td><td class="r tnum" data-l="Người nhận ~">${n.rc}</td><td data-l="Trạng thái">${badge(stn[n.st][0], stn[n.st][1], true)}</td><td data-l="Gửi lúc">${timeCell(n.m)}</td><td><div class="acts">${n.st === 'active' ? `<button class="btn outline xs" data-act="revoke" data-i="${n.id}">Thu hồi</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div></div>`;
}
function pNotices() {
  const n = S.nform;
  const form = `<div class="card"><div class="card-h"><h2>Soạn thông báo</h2></div><form class="card-b col gap4" id="nform" onsubmit="return false">
  <div class="field"><span class="lbl">Gửi tới</span><div class="radio-cards">${[['all', 'Toàn hub', 'Mọi tài khoản'], ['acc', 'Một tài khoản', 'Theo email'], ['prj', 'Một project', 'Owner + thành viên']].map(([v, l, d]) => `<label><input type="radio" name="tgt" value="${v}" ${n.tgt === v ? 'checked' : ''}><span><b class="fw5">${l}</b><br><span class="xs muted">${d}</span></span></label>`).join('')}</div>
  ${n.tgt !== 'all' ? `<input class="input" name="who" placeholder="${n.tgt === 'acc' ? 'Email tài khoản, vd linh.tran@example.com' : 'Slug project, vd bookstore'}" value="${esc(n.who)}" aria-label="Đối tượng nhận">` : ''}</div>
  <div class="field"><span class="lbl">Kênh</span><div class="row gap4 wrap"><label class="chk"><input type="checkbox" name="banner" ${n.banner ? 'checked' : ''}> Banner trong console</label><label class="chk"><input type="checkbox" name="email" ${n.email ? 'checked' : ''}> Email</label></div>${!n.banner && !n.email ? '<span class="err-t">Chọn ít nhất một kênh.</span>' : '<span class="hint">Email chỉ gửi tới địa chỉ đã xác minh.</span>'}</div>
  <div class="field"><label for="nt">Tiêu đề</label><input class="input" id="nt" name="title" maxlength="80" value="${esc(n.title)}" placeholder="Vd: Bảo trì lúc 22:00 tối nay"><span class="hint tnum">${n.title.length}/80</span></div>
  <div class="field"><label for="nb">Nội dung</label><textarea class="textarea" id="nb" name="body" maxlength="600" placeholder="Nội dung ngắn gọn. Đừng dán secret.">${esc(n.body)}</textarea><span class="hint tnum">${n.body.length}/600</span></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))"><div class="field"><span class="lbl">Mức độ</span><div class="tg" role="group" aria-label="Mức độ">${[['info', 'Thông tin'], ['warning', 'Cảnh báo'], ['critical', 'Khẩn']].map(([v, l]) => `<button type="button" data-act="nlv" data-v="${v}" aria-pressed="${n.lv === v}">${l}</button>`).join('')}</div></div>
  <div class="field"><label for="ne">Hết hạn</label><select class="select" id="ne" name="exp">${[['1h', 'Sau 1 giờ'], ['24h', 'Sau 24 giờ'], ['7d', 'Sau 7 ngày'], ['30d', 'Sau 30 ngày'], ['custom', 'Chọn ngày giờ…']].map(([v, l]) => `<option value="${v}" ${n.exp === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${n.exp === 'custom' ? '<input class="input" type="datetime-local" aria-label="Ngày giờ hết hạn" style="margin-top:.25rem">' : '<span class="hint">Banner tự biến mất khi hết hạn; email thì không thu hồi được.</span>'}</div></div>
  <div class="row between wrap gap2"><span class="hint">Mức "Khẩn" hiện toast ngay cả khi người dùng đang ở trang khác.</span><button class="btn" data-act="nsend" ${(!n.banner && !n.email) || !n.title.trim() || !n.body.trim() ? 'disabled' : ''}>${ic('send', 'sm')} Gửi thông báo</button></div></form></div>`;
  return pageHead('Thông báo', 'Gửi thông báo tới người dùng qua banner trong console và/hoặc email. Mọi lần gửi được ghi vào Nhật ký admin.', '') +
    `<div class="grid g-2" style="margin-bottom:1rem;align-items:start">${S.st === 'loading' ? `<div class="card card-b col gap3">${[1, 2, 3, 4, 5].map(() => skel('100%', '2.25rem')).join('')}</div>` : S.st === 'error' ? errorBox('Không tải được biểu mẫu.') : form}<div id="npv">${noticePreview()}</div></div>
    <h2 class="fw6" style="font-size:.875rem;margin-bottom:.5rem">Lịch sử đã gửi</h2><div id="tbl">${noticeHist()}</div>`;
}

/* ======================== 7. NHẬT KÝ ADMIN ======================== */
function audTable() {
  if (S.st === 'loading') return tableSkel(5);
  if (S.st === 'error') return errorBox();
  const f = S.f.aud || {};
  const rows = S.st === 'empty' ? [] : AUD.filter(a => (!f.a || a.a === f.a) && (!f.t || a.act === f.t) && (!f.q || (a.tg + a.r).toLowerCase().includes(f.q.toLowerCase())));
  if (!rows.length) return emptyBox('scroll', S.st === 'empty' ? 'Chưa có hành động admin nào' : 'Không có dòng nào khớp bộ lọc', S.st === 'empty' ? 'Mọi hành động của admin sẽ được ghi ở đây.' : 'Thử bỏ bớt bộ lọc.');
  return `<div class="tw"><div class="tw-s"><table class="t"><thead><tr><th>Thời điểm</th><th>Admin</th><th>Hành động</th><th>Đối tượng</th><th>Lý do</th></tr></thead><tbody>${rows.map(a => `<tr><td class="pri">${timeCell(a.m)}</td><td data-l="Admin"><span class="sm trunc">${a.a}</span></td><td data-l="Hành động">${badge(ACT[a.act][0], ACT[a.act][1])}</td><td data-l="Đối tượng"><span class="sm">${a.tg}</span></td><td data-l="Lý do"><span class="sm ${a.r ? '' : 'muted'}" style="max-width:22rem;display:inline-block" title="${esc(a.r)}">${a.r ? esc(a.r) : '—'}</span></td></tr>`).join('')}</tbody></table></div></div>${pager().replace('12 / 128 tài khoản', `${rows.length} dòng`)}`;
}
function pAudit() {
  const f = S.f.aud || {};
  return pageHead('Nhật ký admin', 'Chỉ ghi thêm, không sửa hay xoá. Chỉ admin xem được; người dùng không thấy admin đã vào.', '') +
    `<div class="toolbar"><div class="search">${ic('search', 'sm')}<input class="input sz-sm" placeholder="Tìm trong đối tượng, lý do…" data-f="aud.q" value="${esc(f.q || '')}" aria-label="Tìm"></div>
    <select class="select sz-sm" data-f="aud.a" aria-label="Admin"><option value="">Mọi admin</option><option>${ME}</option><option>ops2@example.com</option></select>
    <select class="select sz-sm" data-f="aud.t" aria-label="Loại hành động"><option value="">Mọi hành động</option>${Object.entries(ACT).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
    <input class="input sz-sm" type="date" style="width:auto" aria-label="Từ ngày"><input class="input sz-sm" type="date" style="width:auto" aria-label="Đến ngày"></div><div id="tbl">${audTable()}</div>`;
}

/* ======================== 8. CẢNH BÁO HỆ THỐNG ======================== */
function sysList() {
  if (S.st === 'loading') return tableSkel(5);
  if (S.st === 'error') return errorBox();
  const f = S.f.sys || {};
  const rows = S.st === 'empty' ? [] : SYS.filter(a => (!f.sv || a.sev === f.sv) && (!f.st || a.st === f.st) && (!f.p || a.pr === f.p));
  if (!rows.length) return emptyBox('bellring', S.st === 'empty' ? 'Chưa có cảnh báo nào' : 'Không có cảnh báo nào khớp bộ lọc', S.st === 'empty' ? 'Hub sẽ ghi ở đây khi có chuyện.' : 'Thử bỏ bớt bộ lọc.');
  return `<div class="tw"><div class="tw-s"><table class="t"><thead><tr><th>Mức</th><th>Cảnh báo</th><th>Project</th><th>Mở lúc</th><th>Trạng thái</th></tr></thead><tbody>${rows.map(a => `<tr class="click" data-act="sys-open" data-i="${a.id}"><td class="pri"><span class="row gap2 xs"><span class="sev ${a.sev}"></span>${sevName[a.sev]}</span></td><td data-l="Cảnh báo"><div class="col" style="max-width:32rem"><span class="fw5 sm trunc">${a.title}</span><span class="xs muted trunc">${a.sub}</span></div></td><td data-l="Project"><span class="chip mono">${a.pr}</span></td><td data-l="Mở lúc">${timeCell(a.m)}</td><td data-l="Trạng thái"><div class="col" style="align-items:flex-start"><span class="badge ${a.st === 'OPEN' ? 'out' : 'sec'}">${a.st === 'OPEN' ? 'Đang mở' : 'Đã ổn'}</span>${a.ack ? '<span class="x2 muted">đã xem</span>' : ''}</div></td></tr>`).join('')}</tbody></table></div></div>`;
}
function sysConfig() {
  if (S.st === 'loading') return `<div class="card card-b col gap3">${[1, 2, 3, 4].map(() => skel('100%', '2.25rem')).join('')}</div>`;
  if (S.st === 'error') return errorBox('Không tải được cấu hình.');
  const muted = ['qa-load-07', 'cafe-staging'];
  return `<div class="col gap3" style="max-width:48rem"><div class="card"><div class="card-b col gap3"><div class="row between gap3"><div class="col"><span class="fw5">Gửi cảnh báo về email của tôi</span><span class="hint">Gửi tới: ${ME} (email tài khoản, đổi ở hồ sơ đăng nhập)</span></div><input type="checkbox" class="sw" checked aria-label="Gửi email"></div><p class="hint">Chuông trong console luôn hiện mọi cảnh báo. Ở đây chọn cảnh báo nào được gửi thêm qua email.</p></div></div>
  <div class="card"><div class="card-h"><h2>Loại cảnh báo được gửi email</h2><div class="row gap2"><button class="btn outline xs" data-act="preset" data-v="crit">Chỉ nghiêm trọng</button><button class="btn outline xs" data-act="preset" data-v="all">Tất cả</button></div></div>
  <div class="tw-s"><table class="t"><thead><tr><th>Cảnh báo</th><th>Mức</th><th class="r">Gửi email</th></tr></thead><tbody>${RULES.map(([n, s], i) => `<tr><td class="pri sm">${n}</td><td data-l="Mức"><span class="row gap2 xs"><span class="sev ${s}"></span>${sevName[s]}</span></td><td class="r" data-l="Gửi email"><input type="checkbox" class="sw" data-rule="${i}" ${S.rulesOn[i] ? 'checked' : ''} aria-label="Gửi email: ${n}"></td></tr>`).join('')}</tbody></table></div></div>
  <div class="card"><div class="card-b col gap3"><div class="row between gap3"><div class="col"><span class="fw5">Gửi email khi đã ổn trở lại</span><span class="hint">Chỉ gửi cho cảnh báo đã từng gửi email lúc mở.</span></div><input type="checkbox" class="sw" aria-label="Gửi khi ổn lại"></div></div></div>
  <div class="card"><div class="card-h"><h2>Tắt email theo project</h2></div><div class="card-b col gap2"><p class="hint">Project được tắt vẫn hiện cảnh báo trong chuông, chỉ không gửi email.</p><div class="search" style="max-width:none">${ic('search', 'sm')}<input class="input sz-sm" placeholder="Tìm project theo tên…"></div>${PRJ.slice(0, 5).map(p => `<label class="row between" style="padding:.25rem 0"><span class="mono sm">${p.s}</span><input type="checkbox" class="sw" ${muted.includes(p.s) ? 'checked' : ''} aria-label="Tắt email cho ${p.s}"></label>`).join('')}<button class="btn ghost sm" style="align-self:flex-start">Hiện thêm 5 project</button></div></div>
  <div class="row gap3 wrap"><button class="btn outline" data-act="toast" data-m="Đã gửi email thử tới ${ME}. Còn 4 lần trong giờ này.">${ic('mail', 'sm')} Gửi email thử</button><span class="hint">Giới hạn 5 email thử mỗi giờ.</span></div></div>`;
}
function pSys() {
  const f = S.f.sys || {};
  const tabs = `<div class="tabs" role="tablist"><button role="tab" aria-selected="${S.sysTab === 'open'}" data-act="systab" data-v="open">Cảnh báo</button><button role="tab" aria-selected="${S.sysTab === 'cfg'}" data-act="systab" data-v="cfg">Cấu hình gửi email</button></div>`;
  const list = `<div class="toolbar"><select class="select sz-sm" data-f="sys.p" aria-label="Project"><option value="">Mọi project</option>${PRJ.slice(0, 5).map(p => `<option>${p.s}</option>`).join('')}</select><select class="select sz-sm" data-f="sys.sv" aria-label="Mức"><option value="">Mọi mức</option><option value="critical">Khẩn</option><option value="warning">Cảnh báo</option><option value="info">Thông tin</option></select><select class="select sz-sm" data-f="sys.st" aria-label="Trạng thái"><option value="">Mọi trạng thái</option><option value="OPEN">Đang mở</option><option value="RESOLVED">Đã ổn</option></select></div><div id="tbl">${sysList()}</div>`;
  return pageHead('Cảnh báo hệ thống', 'Mọi cảnh báo của hub trên tất cả project. "Đã xem" chỉ tắt banner; cảnh báo tự đóng khi điều kiện hết đúng.', '') + tabs + (S.sysTab === 'open' ? list : sysConfig());
}
function openSys(id) {
  const a = SYS.find(x => x.id === id);
  openSheet({ title: a.title, desc: `Project ${a.pr} · mở ${ago(a.m)}`, body: `<div class="row gap2">${badge(sevName[a.sev], a.sev === 'critical' ? 'bad' : a.sev === 'warning' ? 'warn' : 'info')}${badge(a.st === 'OPEN' ? 'Đang mở' : 'Đã ổn', a.st === 'OPEN' ? 'warn' : 'ok')}</div>
  <div class="col gap1"><span class="fw6 sm">Chuyện gì đang xảy ra</span><p class="sm muted">${a.what}</p></div><div class="col gap1"><span class="fw6 sm">Cách xử lý</span><p class="sm muted">${a.fix}</p></div>
  <div class="col gap1"><span class="fw6 sm">Dòng thời gian</span><dl class="kv"><dt>Mở</dt><dd>${abs(a.m)}</dd><dt>Lần cuối điều kiện còn đúng</dt><dd>${a.st === 'OPEN' ? 'vừa xong' : abs(a.m - 30)}</dd><dt>${a.st === 'OPEN' ? 'Trạng thái' : 'Đã ổn trở lại'}</dt><dd>${a.st === 'OPEN' ? 'Vẫn đang mở' : abs(a.m - 60)}</dd></dl></div>
  <div class="col gap1"><span class="fw6 sm">Số liệu</span><dl class="kv">${a.facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`, foot: `<button class="btn outline" data-close>Đóng</button>${a.ack ? '' : '<button class="btn" data-ackbtn>Đánh dấu đã xem</button>'}` });
  const b = $('[data-ackbtn]'); if (b) b.onclick = () => { a.ack = 1; closeOverlay(); toast('Đã đánh dấu đã xem.'); render(); };
}

/* ======================== Vỏ + điều khiển ======================== */
const PAGE_FN = { overview: pOverview, accounts: pAccounts, projects: pProjects, signals: pSignals, feedback: pFeedback, notices: pNotices, audit: pAudit, syslerts: pSys };
function sidebar() {
  const c = counts();
  const badgeN = { signals: c.signals, feedback: c.feedback, syslerts: c.syslerts };
  return `<aside class="sidebar" aria-label="Điều hướng admin"><div class="sb-head"><div class="sb-brand"><span class="sb-mark">W</span>Webhook Hub</div><div class="sb-scope">${ic('shield', 'sm')}<span class="grow fw5">Khu admin</span><span class="badge def">admin</span></div></div>
  <nav class="sb-body">${GROUPS.map(([g, items]) => `<div class="sb-label">${g}</div>${items.map(([id, l, i]) => `<button class="sb-item" data-go="${id}" ${S.page === id ? 'aria-current="page"' : ''}>${ic(i)}<span class="grow">${l}</span>${badgeN[id] ? `<span class="sb-count hot">${badgeN[id]}</span>` : ''}</button>`).join('')}`).join('')}</nav>
  <div class="sb-foot"><button class="sb-item" data-act="toast" data-m="Mock: về console người dùng (user.html)">${ic('back')}<span class="grow">Về console</span></button><button class="sb-item" data-act="toast" data-m="Mock: đăng xuất">${ic('logout')}<span class="grow">Đăng xuất</span></button></div></aside><div class="scrim" data-act="nav"></div>`;
}
function shell() {
  return `<div class="mockbar"><b>MOCK · ADMIN</b><label>trang <select data-act="page">${GROUPS.flatMap(g => g[1]).map(([id, l]) => `<option value="${id}" ${S.page === id ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <span class="seg" role="group" aria-label="Trạng thái dữ liệu">${[['normal', 'Bình thường'], ['loading', 'Đang tải'], ['empty', 'Rỗng'], ['error', 'Lỗi']].map(([v, l]) => `<button data-act="st" data-v="${v}" class="${S.st === v ? 'on' : ''}">${l}</button>`).join('')}</span>${themeControls()}<a href="user.html">→ user.html</a></div>
  <div class="app">${sidebar()}<div class="main"><header class="header"><button class="btn ghost icon menu-btn" data-act="nav" aria-label="Mở menu">${ic('menu', 'lg')}</button><div class="grow"><span class="fw5 sm hide-sm">Webhook Hub</span><span class="badge def">admin</span><span class="muted xs hide-sm">/ ${TITLES[S.page]}</span></div>
  <div class="right"><button class="btn ghost icon round" data-act="mode" aria-label="Sáng/Tối">${ic(THEME.mode === 'dark' ? 'sun' : 'moon')}</button><span class="sb-mark" style="border-radius:9999px;width:2rem;height:2rem;font-size:.75rem" title="${ME}">AD</span></div></header>
  <main class="content" id="page"></main></div></div>`;
}
function render() {
  const sc = document.scrollingElement.scrollTop;
  document.body.classList.remove('nav-open');
  if (!$('.app')) document.body.innerHTML = shell();
  else { $('.scrim').remove(); $('.sidebar').outerHTML = sidebar(); $$('.mockbar [data-act=st]').forEach(b => b.classList.toggle('on', b.dataset.v === S.st)); $('.mockbar [data-act=page]').value = S.page; $('.header .muted.xs').textContent = '/ ' + TITLES[S.page]; }
  $('#page').innerHTML = PAGE_FN[S.page]();
  document.scrollingElement.scrollTop = sc;
}
const TBL = { accounts: accTable, projects: prjTable, signals: sigList, audit: audTable, notices: noticeHist, syslerts: sysList, feedback: null };
function refreshTbl() { if (S.page === 'feedback') { $('#fblist').innerHTML = fbList(); return; } const t = $('#tbl'); if (t && TBL[S.page]) t.innerHTML = TBL[S.page](); }
function go(p) { S.page = p; S.st = 'normal'; S.fbOpen = false; S.f = {}; render(); window.scrollTo(0, 0); }

document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, i = +el.dataset.i, v = el.dataset.v;
  const acts = {
    nav: () => document.body.classList.toggle('nav-open'),
    mode: () => { THEME.mode = THEME.mode === 'dark' ? 'light' : 'dark'; applyTheme(THEME.mode, THEME.preset); document.body.innerHTML = ''; render(); },
    st: () => { S.st = v; render(); },
    retry: () => { S.st = 'loading'; render(); setTimeout(() => { S.st = 'normal'; render(); }, 900); },
    toast: () => toast(el.dataset.m, 'info'),
    'lock-acc': () => { const x = ACC[i]; openDialog({ title: `Khoá tài khoản ${x.e}?`, desc: 'Người này sẽ không đăng nhập được; phiên đang mở bị thu hồi. Project của họ không bị khoá theo — khoá riêng nếu cần. Có thể mở khoá lại.', danger: true, confirm: 'Khoá tài khoản', reason: { placeholder: 'Vd: Tạo hàng loạt project, nghi lạm dụng' }, onConfirm: r => { x.lock = 1; x.reason = r; logAudit('account.lock', x.e, r); toast(`Đã khoá <b>${x.e}</b>.`); refreshTbl(); render(); } }); },
    'unlock-acc': () => { const x = ACC[i]; openDialog({ title: `Mở khoá ${x.e}?`, desc: 'Người này đăng nhập lại được ngay.', confirm: 'Mở khoá', reason: { placeholder: 'Vd: Đã xác minh với chủ tài khoản' }, onConfirm: r => { x.lock = 0; logAudit('account.unlock', x.e, r); toast(`Đã mở khoá <b>${x.e}</b>.`); render(); } }); },
    'notify-acc': () => notifyDlg('acc', ACC[i].e),
    'lock-prj': () => { const x = PRJ[i]; openDialog({ title: `Khoá project ${x.s}?`, desc: 'Ingest vào project này bị từ chối (4xx); owner vẫn đăng nhập và xem dữ liệu cũ. Có thể mở khoá lại.', danger: true, confirm: 'Khoá project', reason: { placeholder: 'Vd: Dùng làm điểm phát tán spam' }, onConfirm: r => { x.lock = 1; x.reason = r; logAudit('project.lock', x.s, r); toast(`Đã khoá project <b>${x.s}</b>.`); render(); } }); },
    'unlock-prj': () => { const x = PRJ[i]; openDialog({ title: `Mở khoá project ${x.s}?`, desc: 'Ingest được nhận lại ngay.', confirm: 'Mở khoá', reason: { placeholder: 'Vd: Owner đã khắc phục' }, onConfirm: r => { x.lock = 0; logAudit('project.unlock', x.s, r); toast(`Đã mở khoá <b>${x.s}</b>.`); render(); } }); },
    'notify-prj': () => notifyDlg('prj', PRJ[i].s),
    quota: () => { const x = PRJ[i]; const o = openDialog({ title: `Đổi hạn mức · ${x.s}`, desc: `Mức dùng hiện tại ${fmtGB(x.u)} GB trên hạn mức ${fmtGB(x.l)} GB.`, confirm: 'Lưu hạn mức', reason: { placeholder: 'Vd: Chủ project xin nâng, đã xác minh qua góp ý #2' }, body: `<div class="field"><label for="ql">Hạn mức mới</label><div class="row gap2"><input id="ql" class="input" type="number" min="0.1" step="0.1" value="${x.l}" style="max-width:8rem"><span class="muted">GB</span><div class="row gap1 wrap">${[0.5, 1, 2, 5, 10].map(n => `<button type="button" class="chip" data-q="${n}">${n} GB</button>`).join('')}</div></div><span class="hint" id="qh">Không thấp hơn mức dùng hiện tại (${fmtGB(x.u)} GB).</span></div>`, onConfirm: r => { const n = parseFloat($('#ql').value); logAudit('project.quota', `${x.s} · ${x.l} GB → ${n} GB`, r); x.l = n; toast(`Đã đổi hạn mức <b>${x.s}</b> thành ${n} GB.`); render(); } });
      const inp = $('#ql', o), ok = $('[data-ok]', o), ta = $('[data-reason]', o);
      const chk = () => { const n = parseFloat(inp.value), bad = !(n >= x.u && n > 0); inp.setAttribute('aria-invalid', bad); $('#qh', o).className = bad ? 'err-t' : 'hint'; $('#qh', o).textContent = bad ? `Phải ≥ mức dùng hiện tại (${fmtGB(x.u)} GB).` : `Không thấp hơn mức dùng hiện tại (${fmtGB(x.u)} GB).`; ok.disabled = bad || ta.value.trim().length < 10; };
      inp.oninput = chk; ta.addEventListener('input', chk); $$('[data-q]', o).forEach(b => b.onclick = () => { inp.value = b.dataset.q; chk(); }); },
    'sig-seen': () => { const s = SIG.find(x => x.id === i); s.st = 'seen'; logAudit('signal.seen', `Tín hiệu #${s.id} · ${s.sub[1]}`); render(); },
    'sig-dismiss': () => { const s = SIG.find(x => x.id === i); openDialog({ title: 'Bỏ qua tín hiệu này?', desc: `"${s.kind}" · ${s.sub[1]}. Tín hiệu giống vậy có thể xuất hiện lại nếu hành vi tiếp diễn.`, confirm: 'Bỏ qua', reason: { placeholder: 'Vd: Đợt kiểm thử tải đã báo trước' }, onConfirm: r => { s.st = 'dismissed'; logAudit('signal.dismiss', `Tín hiệu #${s.id} · ${s.sub[1]}`, r); render(); } }); },
    'sig-lock': () => { const s = SIG.find(x => x.id === i); const isP = s.sub[0] === 'project'; openDialog({ title: `Khoá ${isP ? 'project' : 'tài khoản'} ${s.sub[1]}?`, desc: isP ? 'Ingest bị từ chối (4xx). Có thể mở khoá lại.' : 'Người này không đăng nhập được. Có thể mở khoá lại.', danger: true, confirm: 'Khoá', reason: { placeholder: `Vd: ${s.kind}` }, onConfirm: r => { s.st = 'dismissed'; logAudit(isP ? 'project.lock' : 'account.lock', s.sub[1], r); toast(`Đã khoá <b>${s.sub[1]}</b>.`); render(); } }); },
    'fb-open': () => { S.fbSel = i; S.fbOpen = true; const x = FB.find(f => f.id === i); x.unread = 0; render(); },
    'fb-back': () => { S.fbOpen = false; render(); },
    'fb-type': () => { (S.f.fb = S.f.fb || {}).t = v; render(); },
    'fb-quick': () => { $('#fbreply').value = el.dataset.q; $('#fbreply').focus(); },
    'fb-send': () => { const ta = $('#fbreply'), t = ta.value.trim(); if (!t) return ta.focus(); const x = FB.find(f => f.id === S.fbSel); x.msgs.push(['h', t, 0]); x.m = 0; if (x.st === 'new') x.st = 'wip'; logAudit('feedback.reply', `Góp ý #${x.id} · ${x.u}`); toast('Đã gửi phản hồi.'); render(); },
    nlv: () => { S.nform.lv = v; $$('[data-act=nlv]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); $('#npv').innerHTML = noticePreview(); },
    nsend: () => { const n = S.nform, [rc, em] = estimate(n); const tg = n.tgt === 'all' ? 'Toàn hub' : n.tgt === 'acc' ? `Tài khoản ${n.who || '(chưa nhập)'}` : `Project ${n.who || '(chưa nhập)'}`;
      openDialog({ title: n.tgt === 'all' ? 'Gửi thông báo tới TOÀN HUB?' : 'Gửi thông báo?', desc: `Tới <b>${esc(tg)}</b> · khoảng <b>${rc}</b> tài khoản${n.email ? `, email tới ${em}` : ''}. Email đã gửi không thu hồi được; banner thì thu hồi được.`, danger: n.tgt === 'all', confirm: 'Gửi ngay', body: `<div class="bn ${n.lv}" style="margin:0"><div class="grow"><div class="bt">${esc(n.title)}</div><div class="bb">${esc(n.body)}</div></div></div>`, onConfirm: () => { NOTES.unshift({ id: Date.now(), t: n.title, tgt, ch: [n.banner && 'banner', n.email && 'email'].filter(Boolean), lv: n.lv, rc, st: 'active', m: 0 }); logAudit('notice.send', `${tg} · "${n.title.slice(0, 30)}"`, 'Thông báo gửi tay'); S.nform.title = S.nform.body = ''; toast('Đã gửi thông báo.'); render(); } }); },
    revoke: () => { const n = NOTES.find(x => x.id === i); openDialog({ title: 'Thu hồi thông báo?', desc: `"${esc(n.t)}" sẽ biến mất khỏi banner của người dùng. Email (nếu đã gửi) không thu hồi được.`, danger: true, confirm: 'Thu hồi', reason: { placeholder: 'Vd: Gửi nhầm đối tượng' }, onConfirm: r => { n.st = 'revoked'; logAudit('notice.revoke', `"${n.t}"`, r); render(); } }); },
    'sys-open': () => openSys(i),
    systab: () => { S.sysTab = v; render(); },
    preset: () => { S.rulesOn = RULES.map(([, s]) => v === 'all' || s === 'critical'); render(); },
  };
  if (acts[a]) acts[a]();
});
function notifyDlg(kind, who) {
  const o = openDialog({ title: `Gửi thông báo cho ${kind === 'acc' ? 'tài khoản' : 'project'}`, desc: `<b>${who}</b>`, confirm: 'Gửi', body: `<div class="field"><label>Tiêu đề</label><input class="input" id="dt" maxlength="80" placeholder="Tiêu đề ngắn"></div><div class="field"><label>Nội dung</label><textarea class="textarea" id="db" maxlength="600" placeholder="Nội dung. Đừng dán secret."></textarea></div>
  <div class="row gap4 wrap"><label class="chk"><input type="checkbox" checked> Banner</label><label class="chk"><input type="checkbox"> Email</label></div><div class="field"><label>Mức độ</label><select class="select"><option>Thông tin</option><option>Cảnh báo</option><option>Khẩn</option></select></div><span class="hint">Soạn đầy đủ (hẹn hết hạn…) ở trang Thông báo.</span>`, onConfirm: () => { logAudit('notice.send', `${kind === 'acc' ? 'Tài khoản' : 'Project'} ${who}`, 'Thông báo nhanh'); toast(`Đã gửi thông báo cho <b>${who}</b>.`); render(); } });
  const ok = $('[data-ok]', o), chk = () => ok.disabled = !($('#dt', o).value.trim() && $('#db', o).value.trim()); ok.disabled = true; $('#dt', o).oninput = chk; $('#db', o).oninput = chk;
}
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.act === 'page') return go(t.value);
  if (t.dataset.act === 'theme-preset') { THEME.preset = t.value; applyTheme(THEME.mode, THEME.preset); return; }
  if (t.dataset.act === 'fb-status') { const x = FB.find(f => f.id === S.fbSel); x.st = t.value; logAudit('feedback.status', `Góp ý #${x.id} · ${FST[x.st][0]}`); toast('Đã đổi trạng thái.', 'info'); render(); return; }
  if (t.dataset.f) { const [ns, k] = t.dataset.f.split('.'); (S.f[ns] = S.f[ns] || {})[k] = t.value; if (S.page === 'feedback') { render(); } else refreshTbl(); }
  if (t.dataset.rule !== undefined) S.rulesOn[+t.dataset.rule] = t.checked;
  if (t.closest('#nform')) syncNotice(t);
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.f && t.type !== 'date') { const [ns, k] = t.dataset.f.split('.'); (S.f[ns] = S.f[ns] || {})[k] = t.value; refreshTbl(); }
  if (t.closest('#nform')) syncNotice(t, true);
});
function syncNotice(t, live) {
  const n = S.nform, name = t.name;
  if (name === 'tgt') { n.tgt = t.value; return render(); }
  if (name === 'banner' || name === 'email') { n[name] = t.checked; return render(); }
  if (name === 'exp') { n.exp = t.value; return render(); }
  if (name === 'who' || name === 'title' || name === 'body') { n[name] = t.value; $('#npv').innerHTML = noticePreview(); const b = $('[data-act=nsend]'); b.disabled = (!n.banner && !n.email) || !n.title.trim() || !n.body.trim(); $$('#nform .hint.tnum').forEach(h => { const inp = h.previousElementSibling; if (inp && inp.name) h.textContent = `${inp.value.length}/${inp.maxLength}`; }); }
}
render();
