/* ===== Core helpers dùng chung cho admin.html + user.html ===== */
const ICONS = {
  msg:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  msgs:'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  dash:'<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  folder:'<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M8 10v4"/><path d="M12 10v2"/><path d="M16 10v6"/>',
  shield:'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  mega:'<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  scroll:'<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
  bellring:'<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M22 8c0-2.3-.8-4.3-2-6"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/>',
  bell:'<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  lock:'<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlock:'<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  send:'<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
  more:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  warn:'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  alert:'<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  plus:'<path d="M5 12h14"/><path d="M12 5v14"/>',
  back:'<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  menu:'<path d="M4 12h16"/><path d="M4 6h16"/><path d="M4 18h16"/>',
  disk:'<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
  mail:'<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  left:'<path d="m15 18-6-6 6-6"/>',
  right:'<path d="m9 18 6-6-6-6"/>',
  pencil:'<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  eye:'<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  ban:'<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  ext:'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  inbox:'<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  clock:'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  activity:'<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  flow:'<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>',
  skull:'<path d="m12.5 17-.5-1-.5 1h1z"/><path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="12" r="1"/>',
  key:'<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  inb2:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  cable:'<path d="M17 21v-2a1 1 0 0 1-1-1v-1a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1"/><path d="M19 15V6.5a1 1 0 0 0-7 0v11a1 1 0 0 1-7 0V9"/><path d="M21 21v-2h-4"/><path d="M3 5h4V3"/><path d="M7 5a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1V3"/>',
  flask:'<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"/><path d="M6.453 15h11.094"/><path d="M8.5 2h7"/>',
  paperplane:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  help:'<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  bug:'<path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
  bulb:'<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  stack:'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
};
const ic = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf = n => n.toLocaleString('vi-VN');

/* ===== Giao diện: sáng/tối + preset (dùng đúng token của app) ===== */
const PRESETS = [['default', 'Mặc định'], ['brutalist', 'Brutalist'], ['soft-pop', 'Soft pop'], ['tangerine', 'Tangerine']];
function applyTheme(mode, preset) {
  const r = document.documentElement;
  r.classList.toggle('dark', mode === 'dark');
  r.dataset.themePreset = preset;
  try { localStorage.setItem('mock-theme', JSON.stringify({ mode, preset })); } catch (e) {}
}
function loadTheme() {
  let t = { mode: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', preset: 'default' };
  try { const s = JSON.parse(localStorage.getItem('mock-theme')); if (s) t = s; } catch (e) {}
  return t;
}
const THEME = loadTheme();
applyTheme(THEME.mode, THEME.preset);
const themeControls = () => `
  <label>giao diện <select data-act="theme-preset">${PRESETS.map(([v, l]) => `<option value="${v}" ${v === THEME.preset ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <button data-act="mode">${THEME.mode === 'dark' ? 'Sáng' : 'Tối'}</button>`;

/* ===== Toast ===== */
function toast(msg, kind = 'ok') {
  let h = $('.toast-host'); if (!h) { h = document.createElement('div'); h.className = 'toast-host'; document.body.append(h); }
  const e = document.createElement('div'); e.className = 'toast';
  const tone = kind === 'ok' ? 't-ok' : kind === 'bad' ? 't-bad' : 't-info';
  e.innerHTML = `<span class="tone-text ${tone}">${ic(kind === 'ok' ? 'check' : kind === 'bad' ? 'alert' : 'info')}</span><div>${msg}</div>`;
  h.append(e); setTimeout(() => e.remove(), 3800);
}

/* ===== Dialog / Sheet ===== */
let CUR_OVERLAY = null;
function closeOverlay() { if (CUR_OVERLAY) { CUR_OVERLAY.remove(); CUR_OVERLAY = null; } }
function openDialog({ title, desc, body = '', confirm = 'Xác nhận', cancel = 'Huỷ', danger = false, size = '', onConfirm, noFooter = false, reason = null }) {
  closeOverlay();
  const o = document.createElement('div'); o.className = 'overlay'; o.setAttribute('role', 'presentation');
  o.innerHTML = `<div class="dlg ${size}" role="${danger ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-label="${esc(title)}">
    <div class="dlg-h"><h2>${title}</h2>${desc ? `<p>${desc}</p>` : ''}<button class="btn ghost icon sm dlg-x" data-close aria-label="Đóng">${ic('x')}</button></div>
    <div class="dlg-b">${body}${reason ? reasonField(reason) : ''}</div>
    ${noFooter ? '' : `<div class="dlg-f"><button class="btn outline" data-close>${cancel}</button><button class="btn ${danger ? 'danger-solid' : ''}" data-ok ${reason ? 'disabled' : ''}>${confirm}</button></div>`}
  </div>`;
  document.body.append(o); CUR_OVERLAY = o;
  o.addEventListener('mousedown', e => { if (e.target === o) closeOverlay(); });
  $$('[data-close]', o).forEach(b => b.onclick = closeOverlay);
  const ok = $('[data-ok]', o);
  if (reason) {
    const ta = $('[data-reason]', o), cnt = $('[data-rcount]', o), min = reason.min || 10;
    const upd = () => { const n = ta.value.trim().length; cnt.textContent = `${n}/${min} ký tự tối thiểu`; ok.disabled = n < min; ta.setAttribute('aria-invalid', n > 0 && n < min ? 'true' : 'false'); };
    ta.oninput = upd; upd(); setTimeout(() => ta.focus(), 30);
  }
  if (ok) ok.onclick = async () => {
    ok.disabled = true; ok.innerHTML = `<span class="spin"></span> Đang xử lý…`;
    await new Promise(r => setTimeout(r, 600));
    const val = reason ? $('[data-reason]', o).value.trim() : undefined;
    const keep = onConfirm && onConfirm(val, o);
    if (keep !== false) closeOverlay();
  };
  return o;
}
const reasonField = r => `<div class="field"><label for="rs">Lý do <span class="muted fw5">(bắt buộc)</span></label>
  <textarea id="rs" class="textarea" data-reason placeholder="${esc(r.placeholder || 'Vì sao thực hiện hành động này?')}"></textarea>
  <div class="row between"><span class="hint">${r.hint || 'Lý do được ghi vào Nhật ký admin (chỉ admin xem).'}</span><span class="hint tnum" data-rcount></span></div></div>`;
function openSheet({ title, desc, body, foot = '' }) {
  closeOverlay();
  const o = document.createElement('div'); o.className = 'overlay right';
  o.innerHTML = `<aside class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="dlg-h"><h2>${title}</h2>${desc ? `<p>${desc}</p>` : ''}<button class="btn ghost icon sm dlg-x" data-close aria-label="Đóng">${ic('x')}</button></div>
    <div class="sh-b">${body}</div>${foot ? `<div class="dlg-f">${foot}</div>` : ''}</aside>`;
  document.body.append(o); CUR_OVERLAY = o;
  o.addEventListener('mousedown', e => { if (e.target === o) closeOverlay(); });
  $$('[data-close]', o).forEach(b => b.onclick = closeOverlay);
  return o;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeOverlay(); });

/* ===== Mảnh UI nhỏ ===== */
const badge = (txt, tone = 'idle', dot = false) => `<span class="badge tone t-${tone}">${dot ? '<i class="dot"></i>' : ''}${txt}</span>`;
const skel = (w = '100%', h = '1rem') => `<span class="sk" style="width:${w};height:${h}"></span>`;
const emptyBox = (icon, title, desc, action = '', small = false) => `<div class="empty ${small ? 's' : ''}"><span class="ico">${ic(icon, 'lg')}</span><h3>${title}</h3><p>${desc}</p>${action}</div>`;
const errorBox = (msg = 'Không tải được dữ liệu.', detail = 'Máy chủ hub trả lỗi 503. Thử lại sau vài giây.') => `<div class="alert bad" role="alert">${ic('alert', 'lg')}<div class="grow"><b>${msg}</b><div class="muted">${detail}</div><div style="margin-top:.5rem"><button class="btn outline sm" data-act="retry">${ic('refresh', 'sm')} Thử lại</button></div></div></div>`;
const pageHead = (title, desc = '', acts = '', adorn = '') => `<div class="ph"><div><div class="ttl"><h1>${title}</h1>${adorn}</div>${desc ? `<p>${desc}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
const sevName = { critical: 'Khẩn', warning: 'Cảnh báo', info: 'Thông tin' };
/* Mốc thời gian giả cố định: "bây giờ" = 17/12/2026 14:30 */
const NOW = new Date('2026-12-17T14:30:00+07:00').getTime();
const ago = m => { if (m < 1) return 'vừa xong'; if (m < 60) return `${Math.round(m)} phút trước`; if (m < 1440) return `${Math.round(m / 60)} giờ trước`; return `${Math.round(m / 1440)} ngày trước`; };
const abs = m => { const d = new Date(NOW - m * 60000); const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const timeCell = m => `<div class="col" title="${abs(m)}"><span class="sm">${ago(m)}</span><span class="x2 muted tnum">${abs(m)}</span></div>`;
const MOCKBAR_FONT = 'Inter';
