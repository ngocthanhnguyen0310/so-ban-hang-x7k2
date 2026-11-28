'use strict';
/* Sổ bán hàng đồ bộ v2 - app web offline (IndexedDB). Dữ liệu nằm trên điện thoại, tự sao lưu trong Chrome và (tùy chọn) lên Google Drive. */

// ---------- Cấu hình ----------
// Dán Google OAuth Client ID vào đây (hoặc nhập trong màn Sao lưu). Xem HUONG-DAN-GOOGLE-DRIVE.md
const DRIVE_CLIENT_ID = '';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEFAULT_PRICE = 100000;
const PRICES = [50000, 100000, 150000, 200000, 250000, 300000];
const BUY_PRICES = [30000, 40000, 50000, 60000, 80000, 100000];
const KEEP_SNAPSHOTS = 14;

// ---------- Tiện ích ----------
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const fmt = n => { n = Math.round(n || 0); return (n < 0 ? '-' : '') + Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
const k = n => (n % 1000 === 0 ? n / 1000 + 'k' : fmt(n));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const today = () => nowLocal().slice(0, 10);
const ymOf = day => day.slice(0, 7);
const dmy = day => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const hm = dt => dt.slice(11, 16);
const noAccent = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const num = v => parseInt(String(v).replace(/\D/g, ''), 10) || 0;
function shiftDay(day, delta) { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + delta); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function shiftMonth(ym, delta) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function daysInMonth(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); }
const timeStr = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };

const MATS = [['BON', 'Bông'], ['THU', 'Thun'], ['TOL', 'Tole'], ['LUA', 'Lụa'], ['KAT', 'Kate'], ['PHI', 'Phi']];
const TN = Object.fromEntries(MATS);
const TAY = ['tay ngắn', 'tay dài', 'tay lỡ', 'cánh tiên'];
const QUAN = ['đùi', 'lửng', 'quần dài'];
const PAY = { cash: 'Tiền mặt', transfer: 'Chuyển khoản' };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Lưu trữ IndexedDB ----------
let db;
const S = { sales: [], purchases: [], set: {}, snaps: [] };

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('so-ban-hang', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      const mk = (n, o) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, o); };
      mk('products', { keyPath: 'id', autoIncrement: true }); // giữ lại cho dữ liệu cũ, không dùng nữa
      mk('sales', { keyPath: 'id', autoIncrement: true });
      mk('settings', { keyPath: 'key' });
      mk('purchases', { keyPath: 'id', autoIncrement: true });
      mk('backups', { keyPath: 'key' });
    };
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbAll = store => reqP(db.transaction(store).objectStore(store).getAll());
const dbGet = (store, key) => reqP(db.transaction(store).objectStore(store).get(key));
function dbPut(store, obj) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    const r = t.objectStore(store).put(obj);
    t.oncomplete = () => res(r.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
function dbDel(store, id) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).delete(id);
    t.oncomplete = () => res();
    t.onerror = t.onabort = () => rej(t.error);
  });
}
async function loadAll() {
  S.sales = await dbAll('sales');
  S.purchases = await dbAll('purchases');
  S.set = {};
  (await dbAll('settings')).forEach(x => { S.set[x.key] = x.value; });
  S.snaps = (await dbAll('backups')).map(b => ({ key: b.key, at: b.at, sales: b.sales, purchases: b.purchases })).sort((a, b) => b.key.localeCompare(a.key));
}
async function setSet(key, value) { S.set[key] = value; await dbPut('settings', { key, value }); }
async function saveSaleRec(s) {
  const id = await dbPut('sales', s); s.id = id;
  const i = S.sales.findIndex(x => x.id === id);
  if (i >= 0) S.sales[i] = s; else S.sales.push(s);
  return s;
}
async function deleteSaleRec(id) { await dbDel('sales', id); S.sales = S.sales.filter(x => x.id !== id); }
async function savePurchaseRec(p) {
  const id = await dbPut('purchases', p); p.id = id;
  const i = S.purchases.findIndex(x => x.id === id);
  if (i >= 0) S.purchases[i] = p; else S.purchases.push(p);
  return p;
}
async function deletePurchaseRec(id) { await dbDel('purchases', id); S.purchases = S.purchases.filter(x => x.id !== id); }

// ---------- Nghiệp vụ ----------
function genCode(day) {
  const prefix = day.slice(2).replace(/-/g, '');
  let max = 0;
  S.sales.forEach(s => { if (s.code.startsWith(prefix + '-')) max = Math.max(max, parseInt(s.code.split('-')[1], 10) || 0); });
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}
const okSales = () => S.sales.filter(s => s.status === 'ok');
const itemsQty = s => (s.items || []).reduce((a, i) => a + i.qty, 0);
const itemsSum = items => items.reduce((a, i) => a + i.qty * i.price, 0);
const matLabel = t => TN[t] || t || 'Khác';

function summarize(list) {
  const sku = list.filter(s => s.mode === 'sku'), q = list.filter(s => s.mode === 'quick');
  return {
    total: list.reduce((a, s) => a + s.total, 0), count: list.length,
    skuTotal: sku.reduce((a, s) => a + s.total, 0), skuCount: sku.length,
    quickTotal: q.reduce((a, s) => a + s.total, 0), quickCount: q.length,
    qty: sku.reduce((a, s) => a + itemsQty(s), 0)
  };
}
function groupByType(list) {
  const m = {}, qty = {}; let discount = 0, quick = 0;
  list.forEach(s => {
    if (s.mode === 'quick') { quick += s.total; return; }
    discount += s.discount || 0;
    s.items.forEach(i => { const t = i.type || ''; m[t] = (m[t] || 0) + i.qty * i.price; qty[t] = (qty[t] || 0) + i.qty; });
  });
  return { m, discount, quick, qty };
}
function groupByName(list) {
  const m = {};
  list.filter(s => s.mode === 'sku').forEach(s => s.items.forEach(i => {
    const r = m[i.name] || (m[i.name] = { name: i.name, qty: 0, rev: 0 });
    r.qty += i.qty; r.rev += i.qty * i.price;
  }));
  return Object.values(m).sort((a, b) => b.rev - a.rev);
}
const buyTotal = ym => S.purchases.filter(p => ymOf(p.day) === ym).reduce((a, p) => a + p.cost, 0);

// Bộ chọn tên mặt hàng: Chất liệu + Tay + Quần -> tên ngắn gọn
function composeName(st) {
  return [st.mat ? TN[st.mat] : '', st.tay, st.quan].filter(Boolean).join(' ');
}
function kindOf(st) { return [st.tay, st.quan].filter(Boolean).join(' '); }

// ---------- Trạng thái giao diện ----------
const newPick = extra => Object.assign({ mat: '', tay: '', quan: '', name: '', price: DEFAULT_PRICE, qty: 1 }, extra || {});
const newCart = () => ({ items: [], discount: 0, pay: 'cash', note: '', dt: nowLocal(), editId: null });
const newQuick = () => ({ amount: 0, pay: 'cash', note: '', dt: nowLocal(), editId: null });
const ui = {
  cart: newCart(), quick: newQuick(), sell: newPick(), buy: newPick({ price: 0, day: nowLocal(), note: '', editId: null }),
  rep: { tab: 'day', day: today(), month: ymOf(today()) },
  hist: { day: today(), all: false, cancelled: true },
  buyMonth: ymOf(today()), restore: null, recent: []
};

// ---------- Thông báo / hộp thoại ----------
let toastTimer;
function toast(msg, undo, ms) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? `<b data-act="undo">${undo.label || 'HOÀN TÁC'}</b>` : '');
  t.hidden = false; toast.undo = undo && undo.fn;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; toast.undo = null; }, ms || (undo ? 9000 : 2500));
}
function showSheet(html) { const s = $('#sheet'); s.innerHTML = `<div class="box">${html}</div>`; s.hidden = false; }
function hideSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }
function confirmBox(title, msg, okLabel, okClass, fn) {
  confirmBox.fn = fn;
  showSheet(`<h3>${esc(title)}</h3><p>${msg}</p><div class="row2"><div class="btn gray sm" data-act="sheetClose">Không</div><div class="btn ${okClass} sm" data-act="confirmOk">${esc(okLabel)}</div></div>`);
}

// ---------- Thành phần giao diện ----------
const NAV = [['home', '⌂', 'Trang chủ'], ['report', '▦', 'Báo cáo'], null, ['buy', '☰', 'Nhập hàng'], ['history', '⏱', 'Lịch sử']];
function navHtml(cur) {
  return `<div class="nav">` + NAV.map(n => n
    ? `<div class="ni ${n[0] === cur ? 'on' : ''}" data-act="go" data-arg="${n[0]}"><b>${n[1]}</b>${n[2]}</div>`
    : `<div class="plus" data-act="newSell">+</div>`).join('') + `</div>`;
}
function page(o) {
  return `<div class="topbar">${o.back ? `<div class="back" data-act="back">&#8592;</div>` : ''}<span>${esc(o.title)}</span></div>
  <div class="body" id="body">${o.body}</div>${o.foot ? `<div class="sticky" id="foot">${o.foot}</div>` : ''}${o.nav ? navHtml(o.nav) : ''}`;
}
const seg = (items, cur, act, extra) => `<div class="seg">${items.map(([key, l]) => `<div class="${key === cur ? 'on' : ''}" data-act="${act}" data-arg="${key}" ${extra || ''}>${l}</div>`).join('')}</div>`;

// Bộ chọn mặt hàng dùng chung cho Bán hàng và Nhập hàng (t = 'sell' | 'buy')
function pickerHtml(t) {
  const st = ui[t];
  const chips = (list, cur, act, label) => `<div class="chips">${list.map(v => `<div class="chip ${cur === v ? 'on' : ''}" data-act="${act}" data-t="${t}" data-arg="${esc(v)}">${esc(label ? label(v) : cap(v))}</div>`).join('')}</div>`;
  return `${t === 'sell' && ui.recent.length ? `<div class="small muted" style="margin-bottom:6px">Bán gần đây</div><div class="chips">${ui.recent.map((r, i) => `<div class="chip" data-act="recent" data-arg="${i}">${esc(r.name)}</div>`).join('')}</div>` : ''}
  <div class="small muted" style="margin-bottom:6px">Chất liệu</div>${chips(MATS.map(m => m[0]), st.mat, 'pmat', c => TN[c])}
  <div class="small muted" style="margin-bottom:6px">Tay áo</div>${chips(TAY, st.tay, 'ptay')}
  <div class="small muted" style="margin-bottom:6px">Quần</div>${chips(QUAN, st.quan, 'pquan')}
  <input class="f" id="${t}-name" data-in="pname" data-t="${t}" placeholder="Tên mặt hàng (tự ghép, gõ để sửa)" value="${esc(st.name)}">`;
}
function priceHtml(t, list) {
  const st = ui[t];
  return `<div class="stepper"><div class="stp" data-act="pstep" data-t="${t}" data-arg="-10000">-10k</div>
    <input class="f pin" id="${t}-price" inputmode="numeric" data-in="pprice" data-t="${t}" value="${st.price || ''}" placeholder="0">
    <div class="stp" data-act="pstep" data-t="${t}" data-arg="10000">+10k</div></div>
    <div class="chips">${list.map(p => `<div class="chip ${st.price === p ? 'on' : ''}" data-act="pset" data-t="${t}" data-arg="${p}">${k(p)}</div>`).join('')}</div>`;
}
function qtyHtml(t) {
  return `<div class="stepper"><div class="stp" data-act="pqty" data-t="${t}" data-arg="-1">-</div><div class="qv" id="${t}-qty">${ui[t].qty}</div><div class="stp" data-act="pqty" data-t="${t}" data-arg="1">+</div></div>`;
}
function refreshPick(t) {
  const st = ui[t];
  const q = $(`#${t}-qty`); if (q) q.textContent = st.qty;
  const p = $(`#${t}-price`); if (p && document.activeElement !== p) p.value = st.price || '';
  const tot = $(`#${t}-total`); if (tot) tot.textContent = fmt(st.qty * st.price);
}

// ---------- Màn hình ----------
function backupStatus() {
  const auto = S.set.lastAuto ? `Chrome ${timeStr(S.set.lastAuto)}` : 'Chrome chưa có';
  const drv = !S.set.driveOn ? 'Drive chưa kết nối' : S.set.drivePending ? 'Drive đang chờ gửi' : `Drive ${timeStr(S.set.lastDrive)}`;
  return `Sao lưu: ${auto} - ${drv}`;
}
function vHome() {
  const d = today(), m = ymOf(d);
  const td = summarize(okSales().filter(s => s.day === d));
  const mo = summarize(okSales().filter(s => ymOf(s.day) === m));
  const warn = S.set.driveOn && S.set.drivePending ? `<div class="notice" data-act="driveNow">Chưa gửi được lên Drive. Bấm để gửi ngay.</div>` : '';
  return page({
    title: S.set.shopName || 'Sổ bán hàng đồ bộ', nav: 'home', body: `
    <div class="cards">
      <div class="card wide"><div class="k">Doanh thu hôm nay</div><div class="v big" style="color:var(--green)">${fmt(td.total)} đ</div></div>
      <div class="card"><div class="k">Giao dịch</div><div class="v">${td.count}</div></div>
      <div class="card"><div class="k">Số bộ đã bán</div><div class="v">${td.qty}</div><div class="n">Chỉ tính đơn có ghi số lượng</div></div>
      <div class="card wide"><div class="k">Doanh thu tháng này</div><div class="v">${fmt(mo.total)} đ</div><div class="n">Nhập hàng tháng này: ${fmt(buyTotal(m))} đ</div></div>
    </div>${warn}
    <div class="btn orange" data-act="newSell">BÁN HÀNG</div>
    <div class="row2"><div class="btn orange2 sm" data-act="newQuick">NHẬP NHANH TIỀN</div><div class="btn blue sm" data-act="newBuy">NHẬP HÀNG</div></div>
    <div class="row2"><div class="btn gray sm" data-act="go" data-arg="report">BÁO CÁO</div><div class="btn gray sm" data-act="go" data-arg="history">LỊCH SỬ</div></div>
    <div class="btn gray sm" data-act="go" data-arg="backup">SAO LƯU / CÀI ĐẶT</div>
    <div class="small muted" style="text-align:center;margin-top:4px">${backupStatus()}</div>`
  });
}

function formExtras(form, f) {
  return `<div class="h">Thanh toán</div>${seg(Object.entries(PAY), f.pay, 'pay', `data-form="${form}"`)}
  <details class="more"><summary>Ghi chú, ngày giờ</summary>
  <input class="f" data-in="note" data-form="${form}" placeholder="Ghi chú (không bắt buộc)" value="${esc(f.note)}">
  <input class="f" type="datetime-local" data-in="dt" data-form="${form}" value="${esc(f.dt)}"></details>`;
}
function vQuick() {
  const q = ui.quick;
  return page({
    title: q.editId ? 'Sửa nhập nhanh' : 'Nhập nhanh', back: true, body: `
    <div class="h" style="margin-top:0">Số tiền thu được</div>
    <div class="bigmoney" id="amt">${fmt(q.amount)} <span>đ</span></div>
    <div class="quick">${[50000, 100000, 200000, 500000].map(v => `<div data-act="qadd" data-arg="${v}">+${v / 1000}k</div>`).join('')}</div>
    <div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'del'].map(x => `<div data-act="key" data-arg="${x}">${x === 'del' ? '&#9003;' : x}</div>`).join('')}</div>
    ${formExtras('quick', q)}`,
    foot: `<div class="btn green" style="margin:0" data-act="quickSave">HOÀN THÀNH</div>`
  });
}

function cartLinesHtml() {
  const c = ui.cart;
  if (!c.items.length) return `<div class="empty" style="padding:12px">Chưa có mặt hàng trong đơn.</div>`;
  return c.items.map((i, idx) => `<div class="line"><div class="top"><span>${esc(i.name)}</span><span class="del" data-act="rm" data-arg="${idx}">Xóa</span></div>
    <div class="bot"><div class="qty"><b data-act="cqty" data-arg="${idx},-1">-</b><span>${i.qty}</span><b data-act="cqty" data-arg="${idx},1">+</b></div>
    <div style="text-align:right"><div class="small muted">${fmt(i.price)} x ${i.qty}</div><div style="font-weight:800">${fmt(i.qty * i.price)} đ</div></div></div></div>`).join('');
}
function cartTotalHtml() {
  const c = ui.cart, sum = itemsSum(c.items), n = c.items.reduce((a, i) => a + i.qty, 0);
  return `<div class="l">TỔNG CỘNG<br>${n} bộ${c.discount ? ` (đã giảm ${fmt(c.discount)})` : ''}</div><div class="v">${fmt(Math.max(0, sum - c.discount))}</div>`;
}
function vSell() {
  const c = ui.cart, st = ui.sell;
  ui.recent = recentItems();
  return page({
    title: c.editId ? 'Sửa đơn hàng' : 'Bán hàng', back: true, body: `
    <div class="h" style="margin-top:0">1. Tên mặt hàng</div>${pickerHtml('sell')}
    <div class="h">2. Đơn giá</div>${priceHtml('sell', PRICES)}
    <div class="h">3. Số lượng</div>${qtyHtml('sell')}
    <div class="total" style="border-color:var(--orange)"><div class="l">THÀNH TIỀN</div><div class="v" style="color:var(--orange-d)" id="sell-total">${fmt(st.qty * st.price)}</div></div>
    <div class="btn orange" data-act="addLine">THÊM VÀO ĐƠN</div>
    <div class="h">Đơn hiện tại</div><div id="cartlines">${cartLinesHtml()}</div>
    <div class="h">Giảm giá cả đơn</div>
    <div class="chips">${[5000, 10000, 20000, 50000].map(v => `<div class="chip" data-act="disc" data-arg="${v}">-${k(v)}</div>`).join('')}<div class="chip" data-act="disc" data-arg="0">Bỏ giảm</div></div>
    <input class="f" id="disc-in" inputmode="numeric" data-in="disc" value="${c.discount || ''}" placeholder="Hoặc nhập số tiền giảm">
    ${formExtras('cart', c)}
    <div class="total" id="ctot">${cartTotalHtml()}</div>`,
    foot: `<div class="btn green" style="margin:0" data-act="cartSave">HOÀN THÀNH GIAO DỊCH</div>`
  });
}
function recentItems() {
  const seen = new Set(), out = [];
  [...S.sales].sort((a, b) => b.dt.localeCompare(a.dt)).forEach(s => (s.items || []).forEach(i => {
    if (out.length < 8 && !seen.has(i.name)) { seen.add(i.name); out.push({ name: i.name, type: i.type || '', kind: i.kind || '' }); }
  }));
  return out;
}

function repDay() {
  const d = ui.rep.day, list = okSales().filter(s => s.day === d), sm = summarize(list), prods = groupByName(list);
  return `<div class="datenav"><div class="ar" data-act="rshift" data-arg="-1">&#8249;</div><input class="f" type="date" data-in="rday" value="${d}"><div class="ar" data-act="rshift" data-arg="1">&#8250;</div></div>
  <div class="total blue"><div class="l">TỔNG DOANH THU<br>${sm.count} giao dịch</div><div class="v">${fmt(sm.total)}</div></div>
  <div class="cards"><div class="card"><div class="k">Có mặt hàng</div><div class="v" style="font-size:1.1em">${fmt(sm.skuTotal)}</div><div class="n">${sm.skuCount} GD, ${sm.qty} bộ</div></div>
  <div class="card"><div class="k">Nhập nhanh</div><div class="v" style="font-size:1.1em">${fmt(sm.quickTotal)}</div><div class="n">${sm.quickCount} GD, chưa phân loại</div></div></div>
  <div class="h">Theo mặt hàng</div>${prods.length ? prods.map(p => `<div class="it nopointer"><div><div class="t">${esc(p.name)}</div><div class="s">SL ${p.qty}</div></div><div class="m">${fmt(p.rev)}</div></div>`).join('') : `<div class="empty">Chưa có đơn theo mặt hàng.</div>`}`;
}
function monthNav(ym) { return `<div class="datenav"><div class="ar" data-act="rmshift" data-arg="-1">&#8249;</div><div>Tháng ${ym.slice(5)}/${ym.slice(0, 4)}</div><div class="ar" data-act="rmshift" data-arg="1">&#8250;</div></div>`; }
function repMonth() {
  const ym = ui.rep.month, list = okSales().filter(s => ymOf(s.day) === ym), sm = summarize(list);
  const n = daysInMonth(ym), per = Array(n).fill(0);
  list.forEach(s => { per[parseInt(s.day.slice(8, 10), 10) - 1] += s.total; });
  const max = Math.max(1, ...per), td = today(), best = per.indexOf(Math.max(...per));
  const cost = buyTotal(ym);
  return `${monthNav(ym)}
  <div class="total blue"><div class="l">TỔNG DOANH THU<br>${sm.count} giao dịch</div><div class="v">${fmt(sm.total)}</div></div>
  <div class="cards"><div class="card"><div class="k">Chi nhập hàng</div><div class="v" style="font-size:1.1em;color:var(--red)">${fmt(cost)}</div></div>
  <div class="card"><div class="k">Doanh thu - nhập hàng</div><div class="v" style="font-size:1.1em">${fmt(sm.total - cost)}</div><div class="n">Chưa tính chi phí khác</div></div>
  <div class="card"><div class="k">Có mặt hàng</div><div class="v" style="font-size:1.1em">${fmt(sm.skuTotal)}</div><div class="n">${sm.qty} bộ</div></div>
  <div class="card"><div class="k">Nhập nhanh</div><div class="v" style="font-size:1.1em">${fmt(sm.quickTotal)}</div><div class="n">${sm.quickCount} GD</div></div></div>
  <div class="h">Doanh thu từng ngày</div>
  <div class="bars">${per.map((v, i) => `<i class="${`${ym}-${pad(i + 1)}` === td ? 't' : ''}" style="height:${Math.round(v / max * 100)}%"></i>`).join('')}</div>
  ${sm.total ? `<div class="small muted" style="margin:6px 0 10px">Ngày cao nhất: ${best + 1}/${ym.slice(5)} (${fmt(per[best])} đ)</div>` : ''}
  <div class="h">Chi tiết ngày</div>
  ${per.map((v, i) => v ? `<div class="it nopointer"><div class="t">Ngày ${i + 1}/${ym.slice(5)}</div><div class="m">${fmt(v)}</div></div>` : '').join('') || `<div class="empty">Chưa có giao dịch trong tháng.</div>`}`;
}
function repType() {
  const ym = ui.rep.month, list = okSales().filter(s => ymOf(s.day) === ym), g = groupByType(list), sm = summarize(list);
  const keys = MATS.map(m => m[0]).concat(Object.keys(g.m).filter(x => !TN[x]));
  const rows = keys.map(x => [matLabel(x), g.m[x] || 0, g.qty[x] || 0]);
  const max = Math.max(1, ...rows.map(r => r[1]), g.quick);
  const row = (l, v, extra, color) => `<div class="it nopointer" style="display:block"><div style="display:flex;justify-content:space-between"><span class="t">${esc(l)}${extra || ''}</span><span class="m">${fmt(v)}</span></div><div class="typebar"><i style="width:${Math.round(Math.abs(v) / max * 100)}%;${color ? 'background:' + color : ''}"></i></div></div>`;
  return `${monthNav(ym)}
  ${rows.map(r => row(r[0], r[1], r[2] ? ` <span class="small muted">(${r[2]} bộ)</span>` : '')).join('')}
  ${g.discount ? row('Giảm giá', -g.discount, '', 'var(--red)') : ''}
  ${row('Chưa phân loại (nhập nhanh)', g.quick, '', 'var(--orange)')}
  <div class="total blue"><div class="l">TỔNG (khớp báo cáo tháng)</div><div class="v">${fmt(sm.total)}</div></div>`;
}
function repName() {
  const ym = ui.rep.month, rows = groupByName(okSales().filter(s => ymOf(s.day) === ym));
  return `${monthNav(ym)}
  ${rows.length ? rows.map(r => `<div class="it nopointer"><div><div class="t">${esc(r.name)}</div><div class="s">SL ${r.qty} - TB ${fmt(r.rev / r.qty)}</div></div><div class="m">${fmt(r.rev)}</div></div>`).join('') : `<div class="empty">Chưa có đơn theo mặt hàng trong tháng.</div>`}
  <div class="small muted">Doanh thu dòng hàng, chưa trừ giảm giá cả đơn.</div>`;
}
function vReport() {
  const t = ui.rep.tab;
  return page({
    title: 'Báo cáo', nav: 'report', body: `${seg([['day', 'Ngày'], ['month', 'Tháng'], ['type', 'Chất liệu'], ['name', 'Mặt hàng']], t, 'rtab')}
    ${t === 'day' ? repDay() : t === 'month' ? repMonth() : t === 'type' ? repType() : repName()}`
  });
}

// --- Nhập hàng ---
function vBuy() {
  const ym = ui.buyMonth, list = S.purchases.filter(p => ymOf(p.day) === ym).sort((a, b) => b.dt.localeCompare(a.dt));
  const total = list.reduce((a, p) => a + p.cost, 0), qty = list.reduce((a, p) => a + p.qty, 0);
  const byMat = {}; list.forEach(p => { const m = matLabel(p.mat); byMat[m] = (byMat[m] || 0) + p.cost; });
  const rows = list.map(p => `<div class="it" data-act="buyEdit" data-arg="${p.id}"><div><div class="t">${esc(matLabel(p.mat))}${p.kind ? ' - ' + esc(p.kind) : ''}</div><div class="s">${dmy(p.day)} - SL ${p.qty} x ${fmt(p.price)}${p.note ? ' - ' + esc(p.note) : ''}</div></div><div class="m">${fmt(p.cost)}</div></div>`).join('');
  return page({
    title: 'Nhập hàng', nav: 'buy', body: `
    <div class="datenav"><div class="ar" data-act="bmshift" data-arg="-1">&#8249;</div><div>Tháng ${ym.slice(5)}/${ym.slice(0, 4)}</div><div class="ar" data-act="bmshift" data-arg="1">&#8250;</div></div>
    <div class="total" style="border-color:var(--red)"><div class="l">CHI PHÍ NHẬP HÀNG<br>${qty} bộ, ${list.length} lần nhập</div><div class="v" style="color:var(--red)">${fmt(total)}</div></div>
    ${Object.keys(byMat).length ? `<div class="chips">${Object.entries(byMat).map(([m, v]) => `<div class="chip" style="cursor:default">${esc(m)}: ${fmt(v)}</div>`).join('')}</div>` : ''}
    <div class="btn blue" data-act="newBuy">+ NHẬP HÀNG MỚI</div>
    ${rows || `<div class="empty">Chưa có lần nhập hàng trong tháng.</div>`}`
  });
}
function vBuyForm() {
  const b = ui.buy;
  return page({
    title: b.editId ? 'Sửa nhập hàng' : 'Nhập hàng mới', back: true, body: `
    <div class="h" style="margin-top:0">1. Mặt hàng, loại</div>${pickerHtml('buy')}
    <div class="h">2. Đơn giá nhập</div>${priceHtml('buy', BUY_PRICES)}
    <div class="h">3. Số lượng</div>${qtyHtml('buy')}
    <div class="total" style="border-color:var(--red)"><div class="l">CHI PHÍ</div><div class="v" style="color:var(--red)" id="buy-total">${fmt(b.qty * b.price)}</div></div>
    <details class="more"><summary>Ghi chú, ngày nhập</summary>
    <input class="f" data-in="bnote" placeholder="Ghi chú (nhà cung cấp...)" value="${esc(b.note)}">
    <input class="f" type="datetime-local" data-in="bdt" value="${esc(b.day)}"></details>
    ${b.editId ? `<div class="btn red sm" data-act="buyDel">XÓA LẦN NHẬP NÀY</div>` : ''}`,
    foot: `<div class="btn green" style="margin:0" data-act="buySave">LƯU NHẬP HÀNG</div>`
  });
}

function vHistory() {
  const h = ui.hist;
  let list = S.sales.filter(s => h.all || s.day === h.day);
  if (!h.cancelled) list = list.filter(s => s.status === 'ok');
  list.sort((a, b) => b.dt.localeCompare(a.dt));
  if (h.all) list = list.slice(0, 100);
  const rows = list.map(s => `<div class="it ${s.status === 'ok' ? '' : 'x'}" data-act="go" data-arg="sale/${s.id}"><div><div class="t">#${s.code} <span class="tag ${s.mode === 'quick' ? 'b' : 'o'}">${s.mode === 'quick' ? 'Nhập nhanh' : 'Có mặt hàng'}</span>${s.status === 'ok' ? '' : ' <span class="tag r">Đã hủy</span>'}</div><div class="s">${h.all ? dmy(s.day) + ' ' : ''}${hm(s.dt)} - ${PAY[s.pay]}${s.mode === 'sku' ? ' - ' + itemsQty(s) + ' bộ' : ''}${s.status === 'ok' || !s.cancelReason ? '' : ' - ' + esc(s.cancelReason)}</div></div><div class="m">${fmt(s.total)}</div></div>`).join('');
  return page({
    title: 'Lịch sử', nav: 'history', body: `
    ${h.all ? '' : `<div class="datenav"><div class="ar" data-act="hshift" data-arg="-1">&#8249;</div><input class="f" type="date" data-in="hday" value="${h.day}"><div class="ar" data-act="hshift" data-arg="1">&#8250;</div></div>`}
    <div class="chips"><div class="chip ${h.all ? 'on' : ''}" data-act="hall">Tất cả ngày (100 gần nhất)</div><div class="chip ${h.cancelled ? 'on' : ''}" data-act="hcanc">Hiện đơn đã hủy</div></div>
    ${rows || `<div class="empty">Không có giao dịch.</div>`}`
  });
}
function vSale(id) {
  const s = S.sales.find(x => x.id === id);
  if (!s) return page({ title: 'Giao dịch', back: true, body: `<div class="empty">Không tìm thấy giao dịch.</div>` });
  const lines = s.mode === 'sku' ? s.items.map(i => `<div class="it nopointer"><div><div class="t">${esc(i.name)}</div><div class="s">${i.qty} x ${fmt(i.price)}</div></div><div class="m">${fmt(i.qty * i.price)}</div></div>`).join('') : `<div class="it nopointer"><div class="t">Nhập nhanh doanh thu</div><div class="m">${fmt(s.total)}</div></div>`;
  return page({
    title: 'Giao dịch #' + s.code, back: true, body: `
    <div class="card" style="margin-bottom:10px"><div class="k">${dmy(s.day)} - ${hm(s.dt)}</div><div class="k">${PAY[s.pay]} - ${s.mode === 'quick' ? 'Nhập nhanh' : 'Có mặt hàng'}${s.status === 'ok' ? '' : ' - <b style="color:var(--red)">ĐÃ HỦY</b>'}</div>${s.cancelReason ? `<div class="k">Lý do hủy: ${esc(s.cancelReason)}</div>` : ''}</div>
    ${lines}${s.discount ? `<div class="it nopointer"><div class="t">Giảm giá</div><div class="m">-${fmt(s.discount)}</div></div>` : ''}
    <div class="total"><div class="l">TỔNG CỘNG${s.mode === 'sku' ? `<br>${itemsQty(s)} bộ` : ''}</div><div class="v" style="${s.status === 'ok' ? '' : 'text-decoration:line-through;color:var(--muted)'}">${fmt(s.total)}</div></div>
    ${s.note ? `<div class="card"><div class="k">Ghi chú</div><div>${esc(s.note)}</div></div>` : ''}`,
    foot: s.status === 'ok'
      ? `<div class="row2"><div class="btn blue sm" style="margin:0" data-act="saleEdit" data-arg="${s.id}">SỬA</div><div class="btn red sm" style="margin:0" data-act="saleCancel" data-arg="${s.id}">HỦY GIAO DỊCH</div></div>`
      : `<div class="btn green sm" style="margin:0" data-act="saleRestore" data-arg="${s.id}">KHÔI PHỤC GIAO DỊCH</div>`
  });
}

function vBackup() {
  const fs = S.set.fontSize || 'm', cid = clientId();
  const snaps = S.snaps.map(sn => `<div class="it nopointer"><div><div class="t">${dmy(sn.key.slice(2))}</div><div class="s">${timeStr(sn.at)} - ${sn.sales} giao dịch, ${sn.purchases} lần nhập</div></div><div class="btn gray sm" style="width:auto;margin:0;padding:0 14px;height:44px" data-act="snapRestore" data-arg="${esc(sn.key)}">Khôi phục</div></div>`).join('');
  const drive = !cid
    ? `<div class="notice" style="cursor:default">Chưa có Google Client ID. Làm theo file HUONG-DAN-GOOGLE-DRIVE.md rồi dán Client ID vào đây.</div>
       <input class="f" data-in="cid" placeholder="Dán Google Client ID" value="">`
    : !S.set.driveOn
      ? `<div class="btn green" data-act="driveConnect">KẾT NỐI GOOGLE DRIVE (CHỌN TÀI KHOẢN)</div>`
      : `<div class="card" style="margin-bottom:10px"><div class="k">Google Drive</div><div class="v" style="font-size:1.05em">${S.set.drivePending ? 'Đang chờ gửi' : 'Đã đồng bộ ' + (S.set.lastDrive ? timeStr(S.set.lastDrive) : '')}</div><div class="n">File: So-ban-hang-backup.json (Drive của tài khoản đã chọn)</div></div>
         <div class="btn green sm" data-act="driveNow">GỬI LÊN DRIVE NGAY</div>
         <div class="btn gray sm" data-act="driveRestore">KHÔI PHỤC TỪ DRIVE</div>
         <div class="btn gray sm" data-act="driveConnect">ĐỔI TÀI KHOẢN DRIVE</div>
         <div class="btn red sm" data-act="driveOff">NGẮT KẾT NỐI DRIVE</div>`;
  return page({
    title: 'Sao lưu & cài đặt', back: true, body: `
    <div class="card" style="margin-bottom:10px"><div class="k">Tự động sao lưu</div><div class="v" style="font-size:1.05em">${S.set.lastAuto ? 'Gần nhất ' + timeStr(S.set.lastAuto) : 'Chưa có'}</div><div class="n">Chạy mỗi khi bấm Hoàn thành giao dịch, nhập hàng, và mỗi ngày khi mở app. Giữ ${KEEP_SNAPSHOTS} ngày gần nhất trong Chrome.</div></div>
    <div class="notice" style="cursor:default">Bản sao trong Chrome sẽ mất nếu xóa dữ liệu Chrome hoặc mất máy. Nên kết nối Google Drive.</div>
    <div class="h">Google Drive</div>${drive}
    <div class="h">Bản sao tự động trong Chrome</div>${snaps || `<div class="empty">Chưa có bản sao.</div>`}
    <div class="h">Sao lưu thủ công</div>
    <div class="btn gray sm" data-act="bshare">GỬI FILE (ZALO / DRIVE KHÁC)</div>
    <div class="btn gray sm" data-act="bdownload">LƯU FILE VÀO MÁY</div>
    <label class="btn red sm" style="margin-bottom:10px">CHỌN FILE ĐỂ KHÔI PHỤC<input type="file" id="rfile" accept=".json,application/json" hidden></label>
    ${S.set.prerestore ? `<div class="btn gray sm" data-act="bundo">Quay lại bản trước lần khôi phục gần nhất</div>` : ''}
    <div class="small muted">Khôi phục thay toàn bộ dữ liệu hiện tại. App hỏi xác nhận và tự giữ bản hiện tại để quay lại.</div>
    <div class="h">Giao diện</div>${seg([['m', 'Vừa'], ['l', 'Lớn'], ['xl', 'Rất lớn']], fs, 'fontsize')}
    <div class="h">Tên cửa hàng</div><input class="f" data-in="shop" value="${esc(S.set.shopName || '')}" placeholder="Sổ bán hàng đồ bộ">`
  });
}

// ---------- Định tuyến ----------
function render() {
  const h = (location.hash || '#/home').slice(2);
  const [name, arg] = h.split('/');
  const views = { home: vHome, quick: vQuick, sell: vSell, cart: vSell, report: vReport, buy: vBuy, buyform: vBuyForm, history: vHistory, backup: vBackup, sale: () => vSale(parseInt(arg, 10)) };
  $('#app').innerHTML = (views[name] || vHome)();
  const rf = $('#rfile'); if (rf) rf.onchange = onRestoreFile;
}
const go = p => { location.hash = '#/' + p; };

// ---------- Sao lưu tự động ----------
function buildBackup() {
  return {
    app: 'so-ban-hang-do-bo', schema_version: 2, exported_at: new Date().toISOString(),
    note: 'Dòng hàng nằm trong trường items của từng giao dịch. purchases là danh sách nhập hàng.',
    products: [], sales: S.sales, purchases: S.purchases,
    settings: { shopName: S.set.shopName || '', fontSize: S.set.fontSize || 'm' }
  };
}
let snapBusy = Promise.resolve();
function snapshot() {
  snapBusy = snapBusy.then(async () => {
    try {
      const key = 'd-' + today(), at = Date.now();
      await dbPut('backups', { key, at, sales: S.sales.length, purchases: S.purchases.length, data: JSON.stringify(buildBackup()) });
      const all = (await dbAll('backups')).map(b => b.key).sort().reverse();
      for (const old of all.slice(KEEP_SNAPSHOTS)) await dbDel('backups', old);
      await setSet('lastAuto', at);
      S.snaps = (await dbAll('backups')).map(b => ({ key: b.key, at: b.at, sales: b.sales, purchases: b.purchases })).sort((a, b) => b.key.localeCompare(a.key));
    } catch (e) { /* bộ nhớ đầy hoặc bị chặn: bỏ qua, không làm hỏng giao dịch */ }
    driveSync(false);
  });
  return snapBusy;
}

// ---------- Google Drive ----------
let driveToken = null, driveExp = 0, driveBusy = false;
const clientId = () => S.set.driveClientId || DRIVE_CLIENT_ID;
function loadGIS() {
  return new Promise((res, rej) => {
    if (window.google && google.accounts && google.accounts.oauth2) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client';
    s.onload = res; s.onerror = () => rej(new Error('Không có Internet'));
    document.head.appendChild(s);
  });
}
async function getToken(interactive) {
  if (driveToken && Date.now() < driveExp - 60000) return driveToken;
  await loadGIS();
  return new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: clientId(), scope: DRIVE_SCOPE,
      callback: r => { if (r.error) return rej(new Error(r.error)); driveToken = r.access_token; driveExp = Date.now() + (r.expires_in || 3600) * 1000; res(driveToken); },
      error_callback: e => rej(new Error(e.type || 'Không đăng nhập được'))
    });
    tc.requestAccessToken({ prompt: interactive ? 'select_account' : 'none' });
  });
}
async function driveUpload(tok) {
  const body = JSON.stringify(buildBackup());
  if (S.set.driveFileId) {
    const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${S.set.driveFileId}?uploadType=media`, { method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body });
    if (r.ok) return;
    if (r.status !== 404) throw new Error('Drive lỗi ' + r.status);
  }
  const meta = { name: 'So-ban-hang-backup.json', mimeType: 'application/json' }, bd = 'sbh' + Date.now();
  const mp = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${bd}--`;
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'multipart/related; boundary=' + bd }, body: mp });
  if (!r.ok) throw new Error('Drive lỗi ' + r.status);
  await setSet('driveFileId', (await r.json()).id);
}
async function driveSync(manual) {
  if (!clientId() || !S.set.driveOn || driveBusy) return;
  driveBusy = true;
  try {
    const tok = await getToken(manual);
    await driveUpload(tok);
    await setSet('lastDrive', Date.now()); await setSet('drivePending', 0);
    if (manual) toast('Đã gửi lên Google Drive');
  } catch (e) {
    await setSet('drivePending', 1);
    if (manual) toast('Chưa gửi được lên Drive: ' + e.message, null, 4000);
  }
  driveBusy = false;
  if (/^#\/(home|backup)?$/.test(location.hash || '#/home')) render();
}

// ---------- Hành động ----------
const curForm = el => (el.dataset.form === 'cart' ? ui.cart : ui.quick);
function refreshAmt() { const a = $('#amt'); if (a) a.innerHTML = `${fmt(ui.quick.amount)} <span>đ</span>`; }
function recompose(st) { st.name = composeName(st); }
function pickSet(el, field, val) {
  const st = ui[el.dataset.t];
  st[field] = st[field] === val ? '' : val;
  recompose(st); render();
}

async function finishSave(sale, prev) {
  const isEdit = !!prev;
  await saveSaleRec(sale);
  ui.quick = newQuick(); ui.cart = newCart(); ui.sell = newPick();
  await snapshot();
  toast(`Đã lưu ${fmt(sale.total)} đ - đã sao lưu`, {
    fn: async () => { if (isEdit) await saveSaleRec(prev); else await deleteSaleRec(sale.id); await snapshot(); toast('Đã hoàn tác'); render(); }
  });
  go('home');
}
function pushLine() {
  const st = ui.sell, name = st.name.trim();
  if (!name) { toast('Chọn hoặc gõ tên mặt hàng'); return false; }
  if (!(st.price > 0)) { toast('Nhập đơn giá'); return false; }
  const kind = kindOf(st), ex = ui.cart.items.find(i => i.name === name && i.price === st.price);
  if (ex) ex.qty += st.qty; else ui.cart.items.push({ name, type: st.mat, kind, qty: st.qty, price: st.price });
  ui.sell = newPick();
  return true;
}

const A = {
  go: arg => go(arg),
  back: () => history.back(),
  sheetClose: () => hideSheet(),
  confirmOk: () => { const f = confirmBox.fn; hideSheet(); if (f) f(); },
  undo: () => { const f = toast.undo; $('#toast').hidden = true; toast.undo = null; if (f) f(); },
  newQuick: () => { hideSheet(); ui.quick = newQuick(); go('quick'); },
  newSell: () => { hideSheet(); ui.cart = newCart(); ui.sell = newPick(); go('sell'); },
  newBuy: () => { ui.buy = newPick({ price: 0, day: nowLocal(), note: '', editId: null }); go('buyform'); },
  key: arg => {
    const q = ui.quick;
    if (arg === 'del') q.amount = Math.floor(q.amount / 10);
    else if (arg === '000') q.amount = q.amount * 1000;
    else q.amount = q.amount * 10 + parseInt(arg, 10);
    if (q.amount > 999999999) q.amount = Math.floor(q.amount / 10);
    refreshAmt();
  },
  qadd: arg => { ui.quick.amount = Math.min(999999999, ui.quick.amount + parseInt(arg, 10)); refreshAmt(); },
  pay: (arg, el) => { curForm(el).pay = arg; render(); },
  quickSave: async () => {
    const q = ui.quick;
    if (q.amount <= 0) return toast('Nhập số tiền trước khi lưu');
    const prev = q.editId ? S.sales.find(s => s.id === q.editId) : null;
    const prevCopy = prev ? JSON.parse(JSON.stringify(prev)) : null;
    const day = q.dt.slice(0, 10), now = Date.now();
    const sale = prev ? Object.assign(prev, { dt: q.dt, day, total: q.amount, pay: q.pay, note: q.note.trim(), updated: now })
      : { code: genCode(day), dt: q.dt, day, mode: 'quick', total: q.amount, discount: 0, pay: q.pay, note: q.note.trim(), status: 'ok', cancelReason: '', items: [], created: now, updated: now };
    await finishSave(sale, prevCopy);
  },
  // bộ chọn mặt hàng
  pmat: (arg, el) => pickSet(el, 'mat', arg),
  ptay: (arg, el) => pickSet(el, 'tay', arg),
  pquan: (arg, el) => pickSet(el, 'quan', arg),
  recent: arg => {
    const r = ui.recent[parseInt(arg, 10)]; if (!r) return;
    const st = ui.sell; st.mat = r.type; st.name = r.name;
    st.tay = TAY.find(t => r.kind.includes(t)) || ''; st.quan = QUAN.find(q => r.kind.includes(q)) || '';
    render();
  },
  pset: (arg, el) => { const st = ui[el.dataset.t]; st.price = parseInt(arg, 10); render(); },
  pstep: (arg, el) => { const st = ui[el.dataset.t]; st.price = Math.max(0, st.price + parseInt(arg, 10)); refreshPick(el.dataset.t); document.querySelectorAll(`[data-act="pset"][data-t="${el.dataset.t}"]`).forEach(c => c.classList.toggle('on', parseInt(c.dataset.arg, 10) === st.price)); },
  pqty: (arg, el) => { const st = ui[el.dataset.t]; st.qty = Math.max(1, Math.min(999, st.qty + parseInt(arg, 10))); refreshPick(el.dataset.t); },
  addLine: () => { if (pushLine()) { render(); toast('Đã thêm vào đơn', null, 900); } },
  cqty: arg => { const [i, d] = arg.split(',').map(Number), it = ui.cart.items[i]; if (!it) return; it.qty = Math.max(1, it.qty + d); render(); },
  rm: arg => { ui.cart.items.splice(parseInt(arg, 10), 1); render(); },
  disc: arg => { ui.cart.discount = parseInt(arg, 10); const e = $('#disc-in'); if (e) e.value = ui.cart.discount || ''; $('#ctot').innerHTML = cartTotalHtml(); },
  cartSave: async () => {
    const c = ui.cart;
    if (ui.sell.name.trim() && !c.items.length && !pushLine()) return;   // gõ 1 món rồi bấm hoàn thành luôn
    else if (ui.sell.name.trim() && c.items.length) pushLine();          // món đang gõ dở cũng được thêm
    if (!c.items.length) return toast('Chưa có mặt hàng trong đơn');
    const sum = itemsSum(c.items);
    if (c.discount > sum) return toast('Giảm giá lớn hơn tổng tiền');
    const prev = c.editId ? S.sales.find(s => s.id === c.editId) : null;
    const prevCopy = prev ? JSON.parse(JSON.stringify(prev)) : null;
    const day = c.dt.slice(0, 10), now = Date.now(), items = c.items.map(i => ({ ...i }));
    const sale = prev ? Object.assign(prev, { dt: c.dt, day, total: sum - c.discount, discount: c.discount, pay: c.pay, note: c.note.trim(), items, updated: now })
      : { code: genCode(day), dt: c.dt, day, mode: 'sku', total: sum - c.discount, discount: c.discount, pay: c.pay, note: c.note.trim(), status: 'ok', cancelReason: '', items, created: now, updated: now };
    await finishSave(sale, prevCopy);
  },
  rtab: arg => { ui.rep.tab = arg; render(); },
  rshift: arg => { ui.rep.day = shiftDay(ui.rep.day, parseInt(arg, 10)); render(); },
  rmshift: arg => { ui.rep.month = shiftMonth(ui.rep.month, parseInt(arg, 10)); render(); },
  bmshift: arg => { ui.buyMonth = shiftMonth(ui.buyMonth, parseInt(arg, 10)); render(); },
  // nhập hàng
  buyEdit: arg => {
    const p = S.purchases.find(x => x.id === parseInt(arg, 10)); if (!p) return;
    ui.buy = newPick({ mat: p.mat, tay: TAY.find(t => (p.kind || '').includes(t)) || '', quan: QUAN.find(q => (p.kind || '').includes(q)) || '', name: p.name, price: p.price, qty: p.qty, day: p.dt, note: p.note || '', editId: p.id });
    go('buyform');
  },
  buySave: async () => {
    const b = ui.buy, name = b.name.trim();
    if (!name) return toast('Chọn hoặc gõ tên mặt hàng');
    if (!(b.price > 0)) return toast('Nhập đơn giá nhập');
    const prev = b.editId ? S.purchases.find(x => x.id === b.editId) : null;
    const rec = Object.assign(prev || { created: Date.now() }, { name, mat: b.mat, kind: kindOf(b), qty: b.qty, price: b.price, cost: b.qty * b.price, dt: b.day, day: b.day.slice(0, 10), note: b.note.trim(), updated: Date.now() });
    await savePurchaseRec(rec); await snapshot();
    ui.buyMonth = ymOf(rec.day); toast(`Đã lưu nhập hàng ${fmt(rec.cost)} đ`); go('buy');
  },
  buyDel: () => confirmBox('Xóa lần nhập này?', 'Chi phí nhập hàng sẽ bị trừ khỏi báo cáo.', 'Xóa', 'red', async () => {
    const id = ui.buy.editId, prev = JSON.parse(JSON.stringify(S.purchases.find(x => x.id === id)));
    await deletePurchaseRec(id); await snapshot();
    toast('Đã xóa', { fn: async () => { await savePurchaseRec(prev); await snapshot(); toast('Đã hoàn tác'); render(); } }); go('buy');
  }),
  hshift: arg => { ui.hist.day = shiftDay(ui.hist.day, parseInt(arg, 10)); render(); },
  hall: () => { ui.hist.all = !ui.hist.all; render(); },
  hcanc: () => { ui.hist.cancelled = !ui.hist.cancelled; render(); },
  saleEdit: arg => {
    const s = S.sales.find(x => x.id === parseInt(arg, 10)); if (!s) return;
    if (s.mode === 'quick') { ui.quick = { amount: s.total, pay: s.pay, note: s.note, dt: s.dt, editId: s.id }; go('quick'); }
    else { ui.cart = { items: s.items.map(i => ({ ...i })), discount: s.discount || 0, pay: s.pay, note: s.note, dt: s.dt, editId: s.id }; ui.sell = newPick(); go('sell'); }
  },
  saleCancel: arg => showSheet(`<h3>Hủy giao dịch?</h3><p>Giao dịch sẽ không tính vào doanh thu nhưng vẫn được giữ lại để kiểm tra.</p>
      <input class="f" id="creason" placeholder="Lý do (không bắt buộc)">
      <div class="row2"><div class="btn gray sm" data-act="sheetClose">Không</div><div class="btn red sm" data-act="cancelDo" data-arg="${arg}">Hủy giao dịch</div></div>`),
  cancelDo: async arg => {
    const s = S.sales.find(x => x.id === parseInt(arg, 10)); if (!s) return;
    const reason = ($('#creason') || {}).value || '';
    hideSheet(); s.status = 'cancelled'; s.cancelReason = reason.trim(); s.updated = Date.now();
    await saveSaleRec(s); await snapshot(); toast('Đã hủy giao dịch'); render();
  },
  saleRestore: async arg => {
    const s = S.sales.find(x => x.id === parseInt(arg, 10)); if (!s) return;
    s.status = 'ok'; s.cancelReason = ''; s.updated = Date.now(); await saveSaleRec(s); await snapshot(); toast('Đã khôi phục giao dịch'); render();
  },
  fontsize: arg => { setSet('fontSize', arg); applyFont(); render(); },
  // Drive
  driveConnect: async () => {
    if (!clientId()) return toast('Chưa có Client ID');
    try { await getToken(true); await setSet('driveOn', 1); await setSet('drivePending', 1); await driveSync(true); render(); }
    catch (e) { toast('Không kết nối được: ' + e.message, null, 4000); }
  },
  driveNow: () => driveSync(true),
  driveOff: () => confirmBox('Ngắt kết nối Drive?', 'App sẽ không tự gửi lên Drive nữa. File đã có trên Drive vẫn giữ nguyên.', 'Ngắt', 'red', async () => {
    try { if (driveToken && window.google) google.accounts.oauth2.revoke(driveToken); } catch (e) { /* bỏ qua */ }
    driveToken = null; await setSet('driveOn', 0); await setSet('driveFileId', ''); await setSet('drivePending', 0); render();
  }),
  driveRestore: async () => {
    try {
      const tok = await getToken(true);
      if (!S.set.driveFileId) return toast('Chưa có file trên Drive của tài khoản này', null, 3500);
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${S.set.driveFileId}?alt=media`, { headers: { Authorization: 'Bearer ' + tok } });
      if (!r.ok) throw new Error('Drive lỗi ' + r.status);
      askRestore(await r.json());
    } catch (e) { toast('Không tải được từ Drive: ' + e.message, null, 4000); }
  },
  snapRestore: async arg => {
    const rec = await dbGet('backups', arg); if (!rec) return toast('Không tìm thấy bản sao');
    askRestore(JSON.parse(rec.data));
  },
  bshare: async () => {
    const { blob, name } = backupFile();
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Sao lưu Sổ bán hàng' }); toast('Đã gửi file sao lưu'); }
      catch (e) { if (e.name !== 'AbortError') toast('Không gửi được, thử "Lưu file vào máy"', null, 3500); }
    } else { download(blob, name); toast('Máy không hỗ trợ chia sẻ, đã lưu file vào máy', null, 3500); }
  },
  bdownload: () => { const { blob, name } = backupFile(); download(blob, name); toast('Đã lưu file vào thư mục Tải xuống', null, 3500); },
  restoreOk: () => doRestore(ui.restore.data, true),
  bundo: () => confirmBox('Quay lại bản trước?', 'Dữ liệu hiện tại sẽ bị thay bằng bản lưu tự động ngay trước lần khôi phục gần nhất.', 'Quay lại', 'blue', () => {
    try { doRestore(JSON.parse(S.set.prerestore), false); } catch (e) { toast('Bản tự động bị lỗi'); }
  })
};

const I = {
  note: (v, el) => { curForm(el).note = v; },
  dt: (v, el) => { if (v) curForm(el).dt = v; },
  pname: (v, el) => { ui[el.dataset.t].name = v; },
  pprice: (v, el) => {
    const t = el.dataset.t, st = ui[t]; st.price = num(v); refreshPick(t);
    document.querySelectorAll(`[data-act="pset"][data-t="${t}"]`).forEach(c => c.classList.toggle('on', parseInt(c.dataset.arg, 10) === st.price));
  },
  disc: v => { ui.cart.discount = num(v); $('#ctot').innerHTML = cartTotalHtml(); },
  rday: v => { if (v) { ui.rep.day = v; render(); } },
  hday: v => { if (v) { ui.hist.day = v; render(); } },
  bnote: v => { ui.buy.note = v; },
  bdt: v => { if (v) ui.buy.day = v; },
  cid: v => { if (/\.apps\.googleusercontent\.com$/.test(v.trim())) { setSet('driveClientId', v.trim()).then(render); } },
  shop: v => { setSet('shopName', v.trim()); }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = A[el.dataset.act];
  if (fn) Promise.resolve().then(() => fn(el.dataset.arg, el)).catch(err => toast('Lỗi: ' + err.message, null, 4000));
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-in]'); if (!el) return;
  const fn = I[el.dataset.in]; if (fn) fn(el.value, el);
});
document.addEventListener('input', e => {
  if (e.target.inputMode === 'numeric') { const d = e.target.value.replace(/\D/g, ''); if (d !== e.target.value) e.target.value = d; }
}, true);

// ---------- Sao lưu thủ công / khôi phục ----------
function backupFile() {
  const d = new Date(), name = `so-ban-hang-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
  return { blob: new Blob([JSON.stringify(buildBackup())], { type: 'application/json' }), name };
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function validateBackup(o) {
  if (!o || o.app !== 'so-ban-hang-do-bo') return 'File không phải bản sao lưu của app này.';
  if (typeof o.schema_version !== 'number' || o.schema_version > 2) return 'File từ phiên bản app mới hơn, hãy cập nhật app trước.';
  if (!Array.isArray(o.sales)) return 'File thiếu dữ liệu.';
  for (const s of o.sales) {
    if (typeof s.total !== 'number' || !/^\d{4}-\d{2}-\d{2}$/.test(s.day || '') || !['quick', 'sku'].includes(s.mode) || !['ok', 'cancelled'].includes(s.status) || typeof s.dt !== 'string') return 'Có giao dịch bị lỗi trong file.';
    if (s.mode === 'sku' && !Array.isArray(s.items)) return 'Có giao dịch thiếu dòng hàng.';
  }
  for (const p of (o.purchases || [])) if (typeof p.cost !== 'number' || !/^\d{4}-\d{2}-\d{2}$/.test(p.day || '')) return 'Có lần nhập hàng bị lỗi trong file.';
  return null;
}
function askRestore(o) {
  const err = validateBackup(o); if (err) return toast(err, null, 4000);
  ui.restore = { data: o };
  const d = o.exported_at ? new Date(o.exported_at).toLocaleDateString('vi-VN') : '?';
  showSheet(`<h3>Khôi phục dữ liệu?</h3><p>File ngày ${d}: ${o.sales.length} giao dịch, ${(o.purchases || []).length} lần nhập hàng.<br><b>Dữ liệu hiện tại (${S.sales.length} giao dịch) sẽ bị thay thế.</b> App tự giữ lại bản hiện tại để quay lại nếu cần.</p>
    <div class="row2"><div class="btn gray sm" data-act="sheetClose">Không</div><div class="btn red sm" data-act="restoreOk">Khôi phục</div></div>`);
}
function onRestoreFile(e) {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => { let o; try { o = JSON.parse(r.result); } catch (x) { return toast('File không đọc được (không phải JSON)', null, 3500); } askRestore(o); };
  r.readAsText(f); e.target.value = '';
}
async function doRestore(o, keepPrev) {
  hideSheet();
  const before = JSON.stringify(buildBackup());
  try {
    await new Promise((res, rej) => {
      const t = db.transaction(['products', 'sales', 'purchases', 'settings'], 'readwrite');
      t.objectStore('products').clear(); t.objectStore('sales').clear(); t.objectStore('purchases').clear();
      (o.products || []).forEach(p => t.objectStore('products').put(p));
      o.sales.forEach(s => t.objectStore('sales').put(s));
      (o.purchases || []).forEach(p => t.objectStore('purchases').put(p));
      const st = t.objectStore('settings');
      if (o.settings) { st.put({ key: 'shopName', value: o.settings.shopName || '' }); st.put({ key: 'fontSize', value: o.settings.fontSize || 'm' }); }
      if (keepPrev) st.put({ key: 'prerestore', value: before });
      t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
    });
    await loadAll(); applyFont(); await snapshot(); toast('Đã khôi phục xong', null, 3500); go('home'); render();
  } catch (e) { toast('Khôi phục lỗi, dữ liệu cũ vẫn giữ nguyên', null, 4000); }
}

// ---------- Khởi động ----------
function applyFont() { const f = S.set.fontSize || 'm'; document.documentElement.classList.toggle('fs-l', f === 'l'); document.documentElement.classList.toggle('fs-xl', f === 'xl'); }
window.addEventListener('hashchange', render);
(async function init() {
  try {
    await openDB(); await loadAll();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    applyFont(); render();
    // Sao lưu hằng ngày: mở app lần đầu trong ngày thì tạo bản sao của ngày đó
    if ((S.sales.length || S.purchases.length) && !S.snaps.some(s => s.key === 'd-' + today())) snapshot();
    else if (S.set.driveOn && (S.set.drivePending || (S.set.lastDrive && new Date(S.set.lastDrive).toDateString() !== new Date().toDateString()))) driveSync(false);
  } catch (e) {
    $('#app').innerHTML = `<div class="body"><div class="notice" style="cursor:default">Không mở được bộ nhớ của trình duyệt. Hãy mở app bằng Chrome, không dùng chế độ ẩn danh.</div></div>`;
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) toast('Có bản mới của app', { label: 'CẬP NHẬT', fn: () => w.postMessage('SKIP') }, 20000);
        });
      });
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded) return; reloaded = true; if (navigator.serviceWorker.controller) location.reload(); });
  }
})();
