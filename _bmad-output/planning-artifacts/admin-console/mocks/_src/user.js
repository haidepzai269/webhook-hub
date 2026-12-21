/* ===== Console người dùng thường: bong bóng góp ý + thông báo từ admin ===== */
const MAXLEN = 1000, DEFAULT_TITLE = 'Không có tiêu đề feedback';
const MYFB = [
  { id: 1, t: 'Delivery báo 401 sau khi xoay secret', type: 'bug', st: 'wip', m: 95, unread: 1, p: 'cafe-prod', msgs: [['u', 'Mình vừa xoay whsec_ cho endpoint, từ đó delivery cứ báo 401 dù đã cập nhật phía mình.', 95], ['h', 'Chào bạn, Hub đã nhận. Bạn cho mình mã yêu cầu (x-request-id) của một delivery lỗi nhé, mình tra phía hub.', 60]] },
  { id: 2, t: 'Muốn lọc event theo nhiều nguồn', type: 'idea', st: 'new', m: 1500, unread: 0, p: 'cafe-prod', msgs: [['u', 'Trang Sự kiện nên cho chọn nhiều nguồn cùng lúc.', 1500]] },
  { id: 3, t: 'Hạn mức dung lượng tính thế nào?', type: 'question', st: 'done', m: 8600, unread: 0, p: '', msgs: [['u', 'Hạn mức tính cả delivery à?', 8700], ['h', 'Có: tính cả event và delivery còn trong thời gian lưu. Xem trang Dung lượng để biết chi tiết.', 8600]] },
];
const MYTYPE = { bug: ['Lỗi', 'bad'], idea: ['Góp ý', 'info'], question: ['Câu hỏi', 'warn'] };
const MYST = { new: ['Đã gửi', 'idle'], wip: ['Đang xử lý', 'warn'], done: ['Đã xử lý', 'ok'] };
const NOTICES = [
  { id: 'n1', lv: 'critical', t: 'Ngưng nhận chữ ký phiên bản cũ từ 01/01', b: 'Từ 01/01/2027 hub chỉ nhận chữ ký Standard Webhooks. Hãy cập nhật @hub/sdk lên phiên bản mới nhất.', m: 30, read: 0 },
  { id: 'n2', lv: 'warning', t: 'Bảo trì cơ sở dữ liệu 22:00–22:30', b: 'Trong 30 phút, event vẫn được nhận nhưng giao có thể chậm. Không mất dữ liệu.', m: 240, read: 0 },
  { id: 'n3', lv: 'info', t: 'Đã có bộ lọc theo nguồn trên trang Sự kiện', b: 'Cảm ơn góp ý của bạn — thử ngay ở mục Sự kiện.', m: 1500, read: 1 },
  { id: 'n4', lv: 'info', t: 'Chào mừng bạn đến Webhook Hub', b: 'Xem hướng dẫn nhanh để gửi event đầu tiên trong 5 phút.', m: 9000, read: 1 },
];
const U = { fbOpen: false, sel: 1, draft: null, scen: 'normal', side: 'popup', bell: 'tabs', bellOpen: false, tab: 'hub', listOpen: false, page: 'dash', closed: new Set(), sendState: 'idle', cd: 0, showBanners: true, wide: false };
try { JSON.parse(localStorage.getItem('mock-closed') || '[]').forEach(x => U.closed.add(x)); } catch (e) {}
const saveClosed = () => { try { localStorage.setItem('mock-closed', JSON.stringify([...U.closed])); } catch (e) {} };
const unreadFb = () => MYFB.filter(f => f.unread).length;
const unreadN = () => NOTICES.filter(n => !n.read).length;
const isDefTitle = t => !t.trim() || t.trim() === DEFAULT_TITLE;
let cdTimer = null;

/* ------------------ khung console ------------------ */
const NAV = [['Luồng', [['dash', 'Tổng quan', 'dash'], ['events', 'Sự kiện', 'activity', 12], ['deliv', 'Delivery', 'send'], ['dlq', 'DLQ', 'skull', 2]]], ['Dự án', [['keys', 'API keys', 'key'], ['store', 'Dung lượng', 'disk']]], ['Cấu hình', [['src', 'Nguồn', 'inb2'], ['dst', 'Đích', 'cable']]], ['Hỗ trợ', [['fb', 'Góp ý', 'msg']]]];
function uSidebar() {
  return `<aside class="sidebar" aria-label="Điều hướng"><div class="sb-head"><div class="sb-brand"><span class="sb-mark">W</span>Webhook Hub</div><div class="sb-scope">${ic('folder', 'sm')}<span class="grow fw5 trunc">cafe-prod</span>${ic('down', 'sm')}</div></div>
  <nav class="sb-body">${NAV.map(([g, it]) => `<div class="sb-label">${g}</div>${it.map(([id, l, i, n]) => `<button class="sb-item" data-act="unav" data-v="${id}" ${(id === 'fb' ? (U.side === 'page' && U.page === 'fb') : U.page === id) ? 'aria-current="page"' : ''}>${ic(i)}<span class="grow">${l}</span>${id === 'fb' && unreadFb() ? `<span class="sb-count hot">${unreadFb()}</span>` : n ? `<span class="sb-count">${n}</span>` : ''}</button>`).join('')}`).join('')}</nav>
  <div class="sb-foot"><button class="sb-item" data-act="toast" data-m="Mock: đăng xuất">${ic('logout')}<span class="grow">Đăng xuất</span></button></div></aside><div class="scrim" data-act="unav-menu"></div>`;
}
function bannerHTML() {
  if (!U.showBanners) return '';
  return NOTICES.filter(n => !U.closed.has(n.id) && !n.read || (!U.closed.has(n.id) && n.lv === 'critical')).slice(0, 3).map(n => `<div class="bn ${n.lv}" role="${n.lv === 'critical' ? 'alert' : 'status'}"><span class="lead">${ic(n.lv === 'info' ? 'info' : n.lv === 'warning' ? 'warn' : 'alert', 'lg lead')}</span><div class="grow"><div class="bt">${n.t}</div><div class="bb">${n.b}</div><div class="src">Từ Webhook Hub · ${ago(n.m)}</div></div><button class="btn ghost icon sm x" data-act="close-bn" data-v="${n.id}" aria-label="Đóng thông báo">${ic('x')}</button></div>`).join('');
}
function noticeItems(cls = '') {
  return NOTICES.map(n => `<div class="ni ${n.read ? '' : 'unread'}"><span class="sev ${n.lv}" style="margin-top:.45rem"></span><div class="col grow gap1"><span class="sm fw5">${n.t}</span><span class="xs muted">${n.b}</span><span class="x2 muted">Từ Webhook Hub · ${ago(n.m)}</span></div></div>`).join('');
}
const SYS_ALERTS = [['warning', 'Dung lượng bookstore dùng 93%', 'cafe-prod', 14], ['info', 'Nguồn github-main im lặng bất thường', 'cafe-prod', 190]];
function bellHTML() {
  const sep = U.bell === 'separate';
  const dotA = SYS_ALERTS.length, dotN = unreadN();
  const alertsPane = `${SYS_ALERTS.map(([s, t, p, m]) => `<div class="ni"><span class="sev ${s}" style="margin-top:.45rem"></span><div class="col grow gap1"><span class="sm">${t}</span><span class="xs muted">${p} · ${ago(m)}</span></div></div>`).join('')}`;
  const hubPane = noticeItems();
  let pop = '';
  if (U.bellOpen) {
    if (sep) pop = `<div class="pop" role="dialog" aria-label="Thông báo từ Hub"><div class="pop-h"><h2 class="fw6 sm">Thông báo từ Hub</h2><button class="btn ghost xs" data-act="read-all">Đánh dấu đã đọc</button></div><div class="pop-l">${hubPane}</div></div>`;
    else pop = `<div class="pop" role="dialog" aria-label="Chuông"><div class="pop-h" style="padding-bottom:0;border:0"><div class="tabs" style="margin:0;border:0;width:100%"><button role="tab" aria-selected="${U.tab === 'alerts'}" data-act="btab" data-v="alerts">Cảnh báo (${dotA})</button><button role="tab" aria-selected="${U.tab === 'hub'}" data-act="btab" data-v="hub">Từ Hub${dotN ? ` (${dotN})` : ''}</button></div></div><div style="border-top:1px solid var(--border)"></div><div class="pop-l">${U.tab === 'alerts' ? alertsPane : hubPane}</div><div class="row between" style="padding:.375rem .5rem;border-top:1px solid var(--border)">${U.tab === 'hub' ? '<button class="btn ghost xs" data-act="read-all">Đánh dấu đã đọc tất cả</button>' : '<button class="btn ghost xs" data-act="toast" data-m="Mock: tới /alerts">Xem tất cả</button>'}<span class="x2 muted">Đóng được, không ảnh hưởng người khác</span></div></div>`;
  }
  const alertBell = `<span class="bellw"><button class="btn ghost icon round" data-act="bell" aria-label="${sep ? 'Cảnh báo' : 'Cảnh báo và thông báo'}" aria-expanded="${U.bellOpen && !sep}">${ic('bell', 'lg')}</button>${(sep ? dotA : dotA + dotN) ? `<span class="bell-dot">${sep ? dotA : dotA + dotN}</span>` : ''}${!sep ? pop : ''}</span>`;
  const hubBell = sep ? `<span class="bellw"><button class="btn ghost icon round" data-act="bell" aria-label="Thông báo từ Hub" aria-expanded="${U.bellOpen}">${ic('mega', 'lg')}</button>${dotN ? `<span class="bell-dot">${dotN}</span>` : ''}${pop}</span>` : '';
  return alertBell + hubBell;
}
const dashBody = () => `${pageHead('Tổng quan', 'Trang minh hoạ nền để xem vị trí bong bóng và banner — không phải đối tượng thiết kế.', `<button class="btn outline sm">${ic('refresh', 'sm')} Làm mới</button>`)}
  <div class="grid g-stats" style="margin-bottom:.75rem">${[['Event 24h', '3.402'], ['Delivery thành công', '99,2%'], ['DLQ', '2'], ['Dung lượng', '0,41 / 1,00 GB']].map(([k, v]) => `<div class="card stat"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}</div>
  <div class="card"><div class="card-h"><h2>Event gần đây</h2></div><div class="tw-s"><table class="t"><thead><tr><th>Loại</th><th>Nguồn</th><th>Lúc</th></tr></thead><tbody>${[['payment.succeeded', 'payos-main', 2], ['repo.push', 'github-main', 6], ['payment.succeeded', 'payos-main', 11], ['repo.pr_opened', 'github-main', 19]].map(([a, b, m]) => `<tr><td class="pri mono">${a}</td><td data-l="Nguồn" class="mono">${b}</td><td data-l="Lúc">${ago(m)}</td></tr>`).join('')}</tbody></table></div></div>`;
function pageFeedback() {
  return pageHead('Góp ý', 'Lịch sử góp ý của bạn và phản hồi từ Hub. Phương án B: trang riêng thay vì popup.', `<button class="btn" data-act="fb-new">${ic('plus', 'sm')} Góp ý mới</button>`) + `<div class="card" style="height:min(40rem,calc(100dvh - 12rem));display:flex;overflow:hidden" id="fbpage">${fbInner('page')}</div>`;
}
function uShell() {
  const pageHTML = U.page === 'fb' ? pageFeedback() : dashBody();
  return `<div class="mockbar"><b>MOCK · USER</b><label>góp ý tại sidebar <span class="seg">${[['popup', 'A: mở popup'], ['page', 'B: trang lịch sử']].map(([v, l]) => `<button data-act="side" data-v="${v}" class="${U.side === v ? 'on' : ''}">${l}</button>`).join('')}</span></label>
  <label>chuông <span class="seg">${[['tabs', 'gộp (tab)'], ['separate', 'riêng']].map(([v, l]) => `<button data-act="bellmode" data-v="${v}" class="${U.bell === v ? 'on' : ''}">${l}</button>`).join('')}</span></label>
  <label>tình huống góp ý <select data-act="scen">${[['normal', 'Bình thường'], ['empty', 'Hội thoại trống (mới)'], ['sending', 'Đang gửi (kẹt)'], ['fail', 'Gửi lỗi'], ['rate', 'Rate limit'], ['unverified', 'Chưa xác minh email']].map(([v, l]) => `<option value="${v}" ${U.scen === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <button data-act="banners">${U.showBanners ? 'Ẩn' : 'Hiện'} banner</button><button data-act="reset-closed">Bỏ nhớ đã đóng</button>${themeControls()}<a href="admin.html">→ admin.html</a></div>
  <div class="app">${uSidebar()}<div class="main"><header class="header"><button class="btn ghost icon menu-btn" data-act="unav-menu" aria-label="Mở menu">${ic('menu', 'lg')}</button><div class="grow"><span class="fw5 sm hide-sm">Webhook Hub</span></div>
  <div class="right"><span class="hbadge hide-sm"><i class="dot tone t-ok" style="--tone:var(--flow-healthy);border:0;background:var(--tone)"></i>Thời gian thực</span><span id="bellslot">${bellHTML()}</span><button class="btn ghost icon round" data-act="mode" aria-label="Sáng/Tối">${ic(THEME.mode === 'dark' ? 'sun' : 'moon')}</button><span class="sb-mark" style="border-radius:9999px;width:2rem;height:2rem;font-size:.75rem">LT</span></div></header>
  <main class="content"><div id="banners">${bannerHTML()}</div><div id="upage">${pageHTML}</div></main></div></div>
  <div id="fbslot">${fabHTML()}</div>`;
}

/* ------------------ bong bóng + popup ------------------ */
const fabHTML = () => `<style>
.fab{position:fixed;right:1rem;bottom:1rem;z-index:200;width:3rem;height:3rem;border-radius:9999px;border:0;display:grid;place-items:center;background:var(--primary);color:var(--primary-foreground);box-shadow:var(--sh-lg);transition:transform .15s}
.fab:hover{transform:scale(1.06)}.fab .bell-dot{top:-.15rem;right:-.15rem;border-color:var(--background)}
.fbpop{position:fixed;right:1rem;bottom:5rem;z-index:210;width:min(45rem,calc(100vw - 2rem));height:min(34rem,calc(100dvh - 7rem));display:flex;flex-direction:column;background:var(--popover);color:var(--popover-foreground);border-radius:var(--r-xl);box-shadow:0 0 0 1px color-mix(in oklch,var(--foreground) 12%,transparent),var(--sh-lg);overflow:hidden;animation:pop .15s}
.fbtop{display:flex;align-items:center;gap:.5rem;padding:.5rem .5rem .5rem .75rem;border-bottom:1px solid var(--border);flex-shrink:0}
.fbtitle{flex:1;min-width:0;height:2rem;border:1px solid transparent;border-radius:var(--r-md);background:transparent;padding:0 .5rem;font-weight:600;font-size:.9375rem;text-overflow:ellipsis}
.fbtitle:hover{border-color:var(--border)}.fbtitle:focus{border-color:var(--ring);outline:none;box-shadow:0 0 0 3px color-mix(in oklch,var(--ring) 40%,transparent)}
.fbtitle.def{color:var(--muted-foreground);font-style:italic;font-weight:500}
.fbbody{flex:1;display:flex;min-height:0}
.fbhist{width:14.5rem;flex-shrink:0;border-right:1px solid var(--border);overflow-y:auto;display:flex;flex-direction:column}
.fbconv{flex:1;display:flex;flex-direction:column;min-width:0;min-height:0}
.fbmeta{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;padding:.5rem .75rem;border-bottom:1px solid var(--border)}
.fbmeta .select{width:auto;height:1.75rem;font-size:.8125rem}
.histbtn{display:none}
.sheetx{display:none}
@media(max-width:639px){
 .fbpop{right:0;left:0;bottom:0;width:100%;height:min(88dvh,100dvh - 2.25rem);border-radius:var(--r-xl) var(--r-xl) 0 0;animation:up .2s}
 .fbhist{position:absolute;inset:3.25rem 0 0 0;width:auto;z-index:2;background:var(--popover);display:none;border:0}
 .fbpop.hl .fbhist{display:flex}.histbtn{display:inline-grid}.sheetx{display:block;width:2.25rem;height:.25rem;border-radius:9999px;background:var(--border);margin:.375rem auto 0}
 .fab{bottom:.75rem;right:.75rem}}
@keyframes up{from{transform:translateY(2rem);opacity:0}}
body.pagemode .fab{display:none}
</style>
${U.fbOpen ? popupHTML() : ''}<button class="fab" data-act="fab" aria-label="Góp ý${unreadFb() ? `, ${unreadFb()} phản hồi chưa đọc` : ''}" aria-expanded="${U.fbOpen}">${U.fbOpen ? ic('x', 'xl') : ic('msg', 'xl')}${unreadFb() && !U.fbOpen ? `<span class="bell-dot" style="background:var(--destructive)">${unreadFb()}</span>` : ''}</button>`;

function histList(mode) {
  const rows = MYFB.map(f => `<button class="li ${f.unread ? 'unread' : ''}" data-act="fb-pick" data-i="${f.id}" aria-current="${!U.draft && U.sel === f.id}"><span class="ttl-l sm trunc" style="padding-left:.25rem">${esc(f.t)}</span><span class="row gap1 wrap" style="padding-left:.25rem">${badge(MYTYPE[f.type][0], MYTYPE[f.type][1])}${badge(MYST[f.st][0], MYST[f.st][1])}</span><span class="x2 muted" style="padding-left:.25rem">${ago(f.m)}</span></button>`).join('');
  return `<div style="padding:.5rem;border-bottom:1px solid var(--border)"><button class="btn outline sm" style="width:100%" data-act="fb-new">${ic('plus', 'sm')} Góp ý mới</button></div>${U.scen === 'empty' ? emptyBox('msg', 'Chưa có góp ý nào', 'Góp ý bạn gửi và phản hồi từ Hub sẽ hiện ở đây.', '', true) : rows}`;
}
function convHTML(mode) {
  const sc = U.scen;
  if (U.draft) return draftHTML(mode);
  if (sc === 'empty') return `<div class="msgs" style="justify-content:center">${emptyBox('msg', 'Bắt đầu một cuộc trò chuyện', 'Gửi lỗi, góp ý hoặc câu hỏi. Hub thường trả lời trong 1–2 ngày làm việc.', `<button class="btn" data-act="fb-new">${ic('plus', 'sm')} Góp ý mới</button>`, true)}</div>`;
  const f = MYFB.find(x => x.id === U.sel) || MYFB[0];
  return `<div class="fbmeta">${badge(MYTYPE[f.type][0], MYTYPE[f.type][1])}${badge(MYST[f.st][0], MYST[f.st][1], true)}${f.p ? `<span class="chip mono">${f.p}</span>` : ''}<span class="x2 muted" style="margin-left:auto">Gửi ${ago(f.m + 5)}</span></div>
  <div class="msgs" id="msgs">${f.msgs.map(([w, t, m]) => `<div class="msg ${w}"><div class="who">${w === 'h' ? `Hub ${badge('admin', 'idle')}` : 'Bạn'} · ${ago(m)}</div><div class="bub">${esc(t)}</div></div>`).join('')}${U.sendState === 'fail' ? `<div class="msg u fail"><div class="who tone-text t-bad">${ic('alert', 'sm')} Chưa gửi được</div><div class="bub">${esc(U.pending || '')}</div><div class="row gap2"><button class="btn outline xs" data-act="fb-retry">${ic('refresh', 'sm')} Gửi lại</button><button class="btn ghost xs" data-act="fb-discard">Bỏ</button></div></div>` : ''}${f.st === 'done' ? `<p class="xs muted" style="text-align:center">Góp ý này đã xử lý. Nhắn thêm sẽ mở lại.</p>` : ''}</div>${composer(false)}`;
}
function draftHTML() {
  const d = U.draft;
  return `<div class="fbmeta"><div class="field" style="flex-direction:row;align-items:center;gap:.5rem"><label class="xs muted" for="dtype">Loại</label><select class="select" id="dtype" data-act="dtype">${[['bug', 'Lỗi'], ['idea', 'Góp ý'], ['question', 'Câu hỏi']].map(([v, l]) => `<option value="${v}" ${d.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>${d.p ? `<span class="chip mono">${ic('folder', 'sm')} cafe-prod <button data-act="chip-x" aria-label="Bỏ gắn project">${ic('x', 'sm')}</button></span>` : `<button class="chip" data-act="chip-add" style="border-style:dashed">${ic('plus', 'sm')} Gắn project cafe-prod</button>`}</div>
  <div class="msgs" style="justify-content:center">${emptyBox('msg', 'Mô tả điều bạn gặp', d.type === 'bug' ? 'Nêu bước để lặp lại và mã yêu cầu (x-request-id) nếu có.' : d.type === 'idea' ? 'Bạn muốn hub làm được điều gì, để làm gì?' : 'Hỏi gì cũng được — Hub trả lời trong 1–2 ngày làm việc.', '', true)}</div>${composer(true)}`;
}
function composer(isDraft) {
  const sc = U.scen, d = U.draft, text = U.text || '';
  const titleBad = isDraft && isDefTitle(d.title);
  const rate = sc === 'rate' || U.cd > 0, unv = sc === 'unverified';
  const sending = U.sendState === 'sending' || sc === 'sending';
  const over = text.length > MAXLEN, empty = !text.trim();
  const dis = titleBad || rate || unv || over || empty || sending;
  const hintT = unv ? '' : rate ? '' : titleBad ? 'Đặt tên feedback trước khi gửi' : over ? `Quá giới hạn ${text.length - MAXLEN} ký tự` : '';
  return `<div class="composer">
  ${unv ? `<div class="alert warn" role="alert">${ic('mail', 'lg')}<div class="grow"><b>Hãy xác minh email trước khi gửi góp ý.</b><div>Chúng tôi đã gửi thư tới <span class="mono">lan.tran@example.com</span>. Mở liên kết trong thư để mở khoá gửi góp ý.</div><button class="btn outline xs" style="margin-top:.375rem" data-act="toast" data-m="Đã gửi lại email xác minh. Kiểm tra cả thư mục spam.">Gửi lại email xác minh</button></div></div>` : ''}
  ${rate ? `<div class="alert warn" role="status">${ic('clock', 'lg')}<div class="grow"><b>Bạn gửi hơi nhanh.</b> Thử lại sau <b class="tnum" id="cd">${U.cd || 42}s</b>. <span class="muted">Tối đa 5 góp ý mỗi 10 phút.</span></div></div>` : ''}
  <div class="warn-fixed">${ic('warn', 'sm')}<span>Đừng dán secret hay API key vào đây (<span class="mono">hk_…</span>, <span class="mono">whsec_…</span>).</span></div>
  <textarea class="textarea" id="ftext" placeholder="${U.draft ? 'Mô tả vấn đề hoặc ý tưởng…' : 'Nhắn tiếp trong hội thoại này…'}" aria-label="Nội dung" aria-invalid="${over}" ${unv || rate ? 'disabled' : ''}>${esc(text)}</textarea>
  <div class="row between gap2"><div class="col"><span class="hint tnum" id="fcount" style="${over ? 'color:var(--destructive)' : ''}">${text.length}/${MAXLEN}</span>${hintT ? `<span class="${titleBad ? 'hint' : 'err-t'}" id="fhint" style="${titleBad ? 'color:var(--warning-fg)' : ''}">${ic('info', 'sm')} ${hintT}</span>` : ''}</div>
  <button class="btn" id="fsend" data-act="fb-send" ${dis ? 'disabled' : ''} ${sending ? 'aria-busy="true"' : ''}>${sending ? '<span class="spin"></span> Đang gửi…' : `${ic('send', 'sm')} Gửi`}</button></div></div>`;
}
function fbInner(mode) {
  const d = U.draft, f = MYFB.find(x => x.id === U.sel);
  const title = d ? d.title : (U.scen === 'empty' ? DEFAULT_TITLE : f.t);
  const isDef = d && isDefTitle(d.title);
  return `<div class="fbtop-wrap" style="display:contents">${mode === 'popup' ? `<div class="sheetx"></div>` : ''}</div>
  <div style="display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;${mode === 'page' ? '' : ''}">
  <div class="fbtop"><button class="btn ghost icon sm histbtn" data-act="hist-toggle" aria-label="Lịch sử góp ý">${ic('menu')}</button>
  <input class="fbtitle ${isDef ? 'def' : ''}" id="ftitle" value="${esc(title)}" ${d ? '' : U.scen === 'empty' ? '' : ''} maxlength="80" aria-label="Tên feedback (sửa được)" placeholder="${DEFAULT_TITLE}" title="Bấm để sửa tên">${d ? '' : `<span class="hint hide-sm" style="white-space:nowrap">${ic('pencil', 'sm')} sửa được</span>`}
  <button class="btn outline icon sm" data-act="fb-new" aria-label="Tạo feedback mới" title="Feedback mới">${ic('plus')}</button>${mode === 'popup' ? `<button class="btn ghost icon sm" data-act="fab" aria-label="Đóng">${ic('x')}</button>` : ''}</div>
  <div class="fbbody"><div class="fbhist">${histList(mode)}</div><div class="fbconv">${convHTML(mode)}</div></div></div>`;
}
function popupHTML() {
  return `<section class="fbpop ${U.listOpen ? 'hl' : ''}" role="dialog" aria-label="Góp ý" aria-modal="false" style="${U.wide ? '' : ''}">${fbInner('popup')}</section>`;
}
function paintFb() {
  $('#fbslot').innerHTML = fabHTML();
  if (U.page === 'fb') $('#upage').innerHTML = pageFeedback();
  $('#bellslot').innerHTML = bellHTML();
  $('#banners').innerHTML = bannerHTML();
  $('.sidebar').outerHTML = uSidebar(); $('.scrim') && $$('.scrim').slice(1).forEach(s => s.remove());
  const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight;
  document.body.classList.toggle('pagemode', U.page === 'fb' && U.side === 'page');
}
function uRender() { document.body.innerHTML = uShell(); document.body.classList.toggle('pagemode', U.page === 'fb' && U.side === 'page'); const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; if (U.scen === 'rate') startCd(); }
function startCd() { clearInterval(cdTimer); U.cd = U.cd > 0 ? U.cd : 42; cdTimer = setInterval(() => { U.cd--; const c = $('#cd'); if (c) c.textContent = U.cd + 's'; if (U.cd <= 0) { clearInterval(cdTimer); U.scen = U.scen === 'rate' ? 'normal' : U.scen; U.cd = 0; paintFb(); const s = $('[data-act=scen]'); if (s) s.value = U.scen; toast('Bạn có thể gửi lại được rồi.', 'ok'); } }, 1000); }

/* ------------------ sự kiện ------------------ */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (U.bellOpen && !e.target.closest('.bellw')) { U.bellOpen = false; $('#bellslot').innerHTML = bellHTML(); } return; }
  const a = el.dataset.act, v = el.dataset.v, i = +el.dataset.i;
  const keepText = () => { const t = $('#ftext'); if (t) U.text = t.value; const ti = $('#ftitle'); if (ti && U.draft) U.draft.title = ti.value; };
  const acts = {
    toast: () => toast(el.dataset.m, 'info'),
    'unav-menu': () => document.body.classList.toggle('nav-open'),
    unav: () => { document.body.classList.remove('nav-open'); if (v === 'fb') { if (U.side === 'popup') { U.fbOpen = true; U.page = 'dash'; } else { U.page = 'fb'; U.fbOpen = false; } } else { U.page = 'dash'; } paintFbAll(); },
    side: () => { U.side = v; if (v === 'page' && U.page !== 'fb') { } if (v === 'popup' && U.page === 'fb') U.page = 'dash'; uRender(); },
    bellmode: () => { U.bell = v; U.bellOpen = false; uRender(); },
    scen: () => { },
    banners: () => { U.showBanners = !U.showBanners; uRender(); },
    'reset-closed': () => { U.closed.clear(); saveClosed(); paintFb(); toast('Đã bỏ nhớ "đã đóng" (localStorage).', 'info'); },
    mode: () => { THEME.mode = THEME.mode === 'dark' ? 'light' : 'dark'; applyTheme(THEME.mode, THEME.preset); uRender(); },
    'close-bn': () => { U.closed.add(v); saveClosed(); $('#banners').innerHTML = bannerHTML(); },
    bell: () => { U.bellOpen = !U.bellOpen; $('#bellslot').innerHTML = bellHTML(); },
    btab: () => { U.tab = v; $('#bellslot').innerHTML = bellHTML(); },
    'read-all': () => { NOTICES.forEach(n => n.read = 1); paintFb(); },
    fab: () => { keepText(); U.fbOpen = !U.fbOpen; U.listOpen = false; $('#fbslot').innerHTML = fabHTML(); const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; },
    'hist-toggle': () => { U.listOpen = !U.listOpen; const p = $('.fbpop'); if (p) p.classList.toggle('hl', U.listOpen); },
    'fb-pick': () => { U.sel = i; U.draft = null; U.text = ''; U.listOpen = false; U.sendState = 'idle'; MYFB.find(f => f.id === i).unread = 0; if (U.scen === 'empty') U.scen = 'normal'; paintFb(); },
    'fb-new': () => { U.draft = { title: DEFAULT_TITLE, type: 'bug', p: true }; U.text = ''; U.listOpen = false; U.sendState = 'idle'; if (U.page === 'fb' || U.fbOpen) { } if (!U.fbOpen && U.page !== 'fb') U.fbOpen = true; paintFb(); setTimeout(() => { const t = $('#ftitle'); if (t) { t.focus(); t.select(); } }, 30); },
    'chip-x': () => { keepText(); U.draft.p = false; paintFb(); },
    'chip-add': () => { keepText(); U.draft.p = true; paintFb(); },
    'fb-send': () => doSend(),
    'fb-retry': () => { U.sendState = 'idle'; U.text = U.pending; paintFb(); doSend(); },
    'fb-discard': () => { U.sendState = 'idle'; U.pending = ''; paintFb(); },
  };
  if (acts[a]) acts[a]();
});
function paintFbAll() { document.body.innerHTML = uShell(); document.body.classList.toggle('pagemode', U.page === 'fb' && U.side === 'page'); }
function doSend() {
  const t = $('#ftext'); if (!t) return; const text = t.value.trim(); if (!text) return;
  U.pending = text; U.text = text; U.sendState = 'sending'; paintFb();
  setTimeout(() => {
    if (U.scen === 'fail') { U.sendState = 'fail'; U.text = ''; paintFb(); return; }
    if (U.scen === 'rate') { U.sendState = 'idle'; U.cd = 0; startCd(); paintFb(); return; }
    if (U.draft) { const id = Date.now(); MYFB.unshift({ id, t: U.draft.title.trim(), type: U.draft.type, st: 'new', m: 0, unread: 0, p: U.draft.p ? 'cafe-prod' : '', msgs: [['u', text, 0]] }); U.sel = id; U.draft = null; }
    else { const f = MYFB.find(x => x.id === U.sel); f.msgs.push(['u', text, 0]); f.m = 0; if (f.st === 'done') f.st = 'wip'; }
    U.scen = U.scen === 'empty' ? 'normal' : U.scen; U.text = ''; U.sendState = 'idle'; paintFb(); toast('Đã gửi. Hub sẽ trả lời tại đây.');
  }, 900);
}
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'ftext') { U.text = t.value; const over = t.value.length > MAXLEN; const c = $('#fcount'); c.textContent = `${t.value.length}/${MAXLEN}`; c.style.color = over ? 'var(--destructive)' : ''; t.setAttribute('aria-invalid', over); updSend(); }
  if (t.id === 'ftitle' && U.draft) { U.draft.title = t.value; t.classList.toggle('def', isDefTitle(t.value)); updSend(); }
  else if (t.id === 'ftitle') { const f = MYFB.find(x => x.id === U.sel); if (f) f.t = t.value; }
});
function updSend() {
  const b = $('#fsend'); if (!b) return;
  const d = U.draft, titleBad = d && isDefTitle(d.title), text = U.text || '';
  const lock = U.scen === 'rate' || U.scen === 'unverified' || U.scen === 'sending';
  b.disabled = !!(titleBad || lock || !text.trim() || text.length > MAXLEN);
  let h = $('#fhint'); const msg = titleBad ? 'Đặt tên feedback trước khi gửi' : text.length > MAXLEN ? `Quá giới hạn ${text.length - MAXLEN} ký tự` : '';
  if (!msg) { if (h) h.remove(); return; }
  if (!h) { h = document.createElement('span'); h.id = 'fhint'; $('#fcount').after(h); }
  h.className = titleBad ? 'hint' : 'err-t'; h.style.color = titleBad ? 'var(--warning-fg)' : ''; h.innerHTML = ic('info', 'sm') + ' ' + msg;
}
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.act === 'theme-preset') { THEME.preset = t.value; applyTheme(THEME.mode, THEME.preset); }
  if (t.dataset.act === 'scen') { U.scen = t.value; U.sendState = 'idle'; clearInterval(cdTimer); U.cd = 0; if (U.scen === 'empty') U.draft = null; if (U.scen === 'fail') U.pending = U.pending || 'Mình vừa xoay secret nhưng delivery vẫn 401…'; if (U.scen !== 'normal' && !U.fbOpen && U.page !== 'fb') U.fbOpen = true; uRender(); }
  if (t.dataset.act === 'dtype') { U.draft.type = t.value; const x = $('#ftext'); if (x) U.text = x.value; paintFb(); }
});
uRender();
