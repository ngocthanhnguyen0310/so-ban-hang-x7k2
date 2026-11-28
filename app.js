'use strict';
/* Sổ bán hàng đồ bộ - app web offline (IndexedDB). Không có máy chủ, dữ liệu nằm trên điện thoại. */

// ---------- Tiện ích ----------
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const fmt = n => { n = Math.round(n || 0); return (n < 0 ? '-' : '') + Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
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

const TYPES = [['BON', 'Bông'], ['THU', 'Thun'], ['TOL', 'Tole'], ['LUA', 'Lụa'], ['KAT', 'Kate'], ['PHI', 'Phi']];
const TN = Object.fromEntries(TYPES);
const PAY = { cash: 'Tiền mặt', transfer: 'Chuyển khoản' };
const SEED = {
  BON: ['Bông cánh tiên', 'Bông xá', 'Bông kate', 'Bông thô', 'Bông hoa nhí', 'Bông caro'],
  THU: ['Thun lạnh', 'Thun 2 chiều', 'Thun 4 chiều', 'Thun gân', 'Thun lỡ', 'Thun tăm', 'Thun mè', 'Thun borip'],
  TOL: ['Tole 2 da', 'Tole hoa', 'Tole Nhật', 'Tole trơn', 'Tole sọc', 'Tole caro'],
  LUA: ['Lụa satin', 'Lụa Hàn', 'Lụa Latin', 'Lụa mango', 'Lụa hoa', 'Lụa trơn'],
  KAT: ['Kate Mỹ', 'Kate silk', 'Kate Ý', 'Kate sọc', 'Kate caro'],
  PHI: ['Phi bóng', 'Phi mờ', 'Phi nhung']
};

// ---------- Lưu trữ IndexedDB ----------
let db;
const S = { products: [], sales: [], set: {} };

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('so-ban-hang', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('products', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('settings', { keyPath: 'key' });
    };
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbAll = store => reqP(db.transaction(store).objectStore(store).getAll());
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
  S.products = await dbAll('products');
  S.sales = await dbAll('sales');
  S.set = {};
  (await dbAll('settings')).forEach(x => { S.set[x.key] = x.value; });
}
async function setSet(key, value) { S.set[key] = value; await dbPut('settings', { key, value }); }
async function saveProduct(p) {
  const id = await dbPut('products', p);
  p.id = id;
  const i = S.products.findIndex(x => x.id === id);
  if (i >= 0) S.products[i] = p; else S.products.push(p);
  return p;
}
async function saveSaleRec(s) {
  const id = await dbPut('sales', s);
  s.id = id;
  const i = S.sales.findIndex(x => x.id === id);
  if (i >= 0) S.sales[i] = s; else S.sales.push(s);
  return s;
}
async function deleteSaleRec(id) { await dbDel('sales', id); S.sales = S.sales.filter(x => x.id !== id); }

async function seedIfNeeded() {
  if (S.set.seeded) return;
  if (!S.products.length) {
    for (const [type, names] of Object.entries(SEED)) {
      for (const n of names) {
        const p = { sku: '', name: 'Bộ ' + n.charAt(0).toLowerCase() + n.slice(1), type, style: '', color: '', size: '', price: 0, status: 'on' };
        p.sku = makeSku(p);
        await saveProduct(p);
      }
    }
  }
  await setSet('seeded', 1);
}

// ---------- Nghiệp vụ ----------
function makeSku(p, ignoreId) {
  const words = noAccent(p.name).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(w => w && w !== 'BO');
  let core = words.map(w => /^\d+$/.test(w) ? w : w[0]).join('');
  if (!core) core = 'MAU';
  let sku = p.type + '-' + core;
  const c = noAccent(p.color).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  const z = noAccent(p.size).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (c) sku += '-' + c;
  if (z) sku += '-' + z;
  let out = sku, n = 2;
  while (S.products.some(x => x.sku === out && x.id !== ignoreId)) out = sku + n++;
  return out;
}
function genCode(day) {
  const prefix = day.slice(2).replace(/-/g, '');
  let max = 0;
  S.sales.forEach(s => { if (s.code.startsWith(prefix + '-')) max = Math.max(max, parseInt(s.code.split('-')[1], 10) || 0); });
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}
const okSales = () => S.sales.filter(s => s.status === 'ok');
const itemsQty = s => (s.items || []).reduce((a, i) => a + i.qty, 0);
const itemsSum = items => items.reduce((a, i) => a + i.qty * i.price, 0);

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
  const m = {}; let discount = 0, quick = 0, qty = {};
  list.forEach(s => {
    if (s.mode === 'quick') { quick += s.total; return; }
    discount += s.discount || 0;
    s.items.forEach(i => { m[i.type] = (m[i.type] || 0) + i.qty * i.price; qty[i.type] = (qty[i.type] || 0) + i.qty; });
  });
  return { m, discount, quick, qty };
}
function groupBySku(list) {
  const m = {};
  list.filter(s => s.mode === 'sku').forEach(s => s.items.forEach(i => {
    const k = i.pid || i.name;
    const r = m[k] || (m[k] = { name: i.name, sku: i.sku, qty: 0, rev: 0 });
    r.qty += i.qty; r.rev += i.qty * i.price;
  }));
  return Object.values(m).sort((a, b) => b.rev - a.rev);
}

// ---------- Trạng thái giao diện ----------
const newCart = () => ({ items: [], discount: 0, pay: 'cash', note: '', dt: nowLocal(), editId: null });
const newQuick = () => ({ amount: 0, pay: 'cash', note: '', dt: nowLocal(), editId: null });
const ui = {
  cart: newCart(), quick: newQuick(),
  rep: { tab: 'day', day: today(), month: ymOf(today()) },
  hist: { day: today(), all: false, cancelled: true },
  sell: { q: '', type: '' }, prod: { q: '', type: '' }, pf: null, ni: null, restore: null
};

// ---------- Thông báo / hộp thoại ----------
let toastTimer;
function toast(msg, undo, ms) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? `<b data-act="undo">${undo.label || 'HOÀN TÁC'}</b>` : '');
  t.hidden = false;
  toast.undo = undo && undo.fn;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; toast.undo = null; }, ms || (undo ? 9000 : 2500));
}
function showSheet(html) { const s = $('#sheet'); s.innerHTML = `<div class="box">${html}</div>`; s.hidden = false; }
function hideSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }
function confirmBox(title, msg, okLabel, okClass, fn) {
  confirmBox.fn = fn;
  showSheet(`<h3>${esc(title)}</h3><p>${msg}</p><div class="row2"><div class="btn gray sm" data-act="sheetClose">Không</div><div class="btn ${okClass} sm" data-act="confirmOk">${esc(okLabel)}</div></div>`);
}

// ---------- Màn hình ----------
const NAV = [['home', '⌂', 'Trang chủ'], ['report', '▦', 'Báo cáo'], null, ['products', '☰', 'Hàng'], ['history', '⏱', 'Lịch sử']];
function navHtml(cur) {
  return `<div class="nav">` + NAV.map(n => n
    ? `<div class="ni ${n[0] === cur ? 'on' : ''}" data-act="go" data-arg="${n[0]}"><b>${n[1]}</b>${n[2]}</div>`
    : `<div class="plus" data-act="plus">+</div>`).join('') + `</div>`;
}
function page(o) {
  return `<div class="topbar">${o.back ? `<div class="back" data-act="back">&#8592;</div>` : ''}<span>${esc(o.title)}</span></div>
  <div class="body" id="body">${o.body}</div>${o.foot ? `<div class="sticky" id="foot">${o.foot}</div>` : ''}${o.nav ? navHtml(o.nav) : ''}`;
}
const seg = (items, cur, act, extra) => `<div class="seg">${items.map(([k, l]) => `<div class="${k === cur ? 'on' : ''}" data-act="${act}" data-arg="${k}" ${extra || ''}>${l}</div>`).join('')}</div>`;
const typeChips = (cur, act, withAll) => `<div class="chips">${withAll ? `<div class="chip ${cur === '' ? 'on' : ''}" data-act="${act}" data-arg="">Tất cả</div>` : ''}${TYPES.map(([k, l]) => `<div class="chip ${cur === k ? 'on' : ''}" data-act="${act}" data-arg="${k}">${l}</div>`).join('')}</div>`;

function vHome() {
  const d = today(), m = ymOf(d);
  const td = summarize(okSales().filter(s => s.day === d));
  const mo = summarize(okSales().filter(s => ymOf(s.day) === m));
  const lb = S.set.lastBackup;
  const daysAgo = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
  const warn = S.sales.length && (lb == null || daysAgo >= 7)
    ? `<div class="notice" data-act="go" data-arg="backup">${lb == null ? 'Chưa sao lưu lần nào.' : `Đã ${daysAgo} ngày chưa sao lưu.`} Bấm để sao lưu ngay.</div>` : '';
  return page({
    title: S.set.shopName || 'Sổ bán hàng đồ bộ', nav: 'home', body: `
    <div class="cards">
      <div class="card wide"><div class="k">Doanh thu hôm nay</div><div class="v big" style="color:var(--green)">${fmt(td.total)} đ</div></div>
      <div class="card"><div class="k">Giao dịch</div><div class="v">${td.count}</div></div>
      <div class="card"><div class="k">Số bộ đã bán</div><div class="v">${td.qty}</div><div class="n">Chỉ tính đơn có ghi số lượng</div></div>
      <div class="card wide"><div class="k">Doanh thu tháng này</div><div class="v">${fmt(mo.total)} đ</div></div>
    </div>${warn}
    <div class="btn orange" data-act="newQuick">NHẬP NHANH DOANH THU</div>
    <div class="btn orange2" data-act="newSell">BÁN THEO MÃ HÀNG</div>
    <div class="row2"><div class="btn blue sm" data-act="go" data-arg="report">XEM BÁO CÁO</div><div class="btn gray sm" data-act="go" data-arg="products">DANH MỤC HÀNG</div></div>
    <div class="btn gray sm" data-act="go" data-arg="history">LỊCH SỬ BÁN HÀNG</div>
    <div class="btn gray sm" data-act="go" data-arg="backup">SAO LƯU / CÀI ĐẶT</div>`
  });
}

function formExtras(form, f) {
  return `<div class="h">Thanh toán</div>${seg(Object.entries(PAY), f.pay, 'pay', `data-form="${form}"`)}
  <input class="f" data-in="note" data-form="${form}" placeholder="Ghi chú (không bắt buộc)" value="${esc(f.note)}">
  <div class="h">Ngày giờ</div><input class="f" type="datetime-local" data-in="dt" data-form="${form}" value="${esc(f.dt)}">`;
}
function vQuick() {
  const q = ui.quick;
  return page({
    title: q.editId ? 'Sửa nhập nhanh' : 'Nhập nhanh', back: true, body: `
    <div class="h" style="margin-top:0">Số tiền thu được</div>
    <div class="bigmoney" id="amt">${fmt(q.amount)} <span>đ</span></div>
    <div class="quick">${[50000, 100000, 200000, 500000].map(v => `<div data-act="qadd" data-arg="${v}">+${v / 1000}k</div>`).join('')}</div>
    <div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'del'].map(k => `<div data-act="key" data-arg="${k}">${k === 'del' ? '&#9003;' : k}</div>`).join('')}</div>
    ${formExtras('quick', q)}`,
    foot: `<div class="btn green" style="margin:0" data-act="quickSave">LƯU DOANH THU</div>`
  });
}

function sellListHtml() {
  const q = noAccent(ui.sell.q).toLowerCase();
  const list = S.products.filter(p => p.status === 'on' && (!ui.sell.type || p.type === ui.sell.type) &&
    (!q || noAccent(p.name + ' ' + p.sku).toLowerCase().includes(q)));
  if (!list.length) return `<div class="empty">Không có mặt hàng phù hợp.</div>`;
  return list.slice(0, 80).map(p => `<div class="it" data-act="pick" data-arg="${p.id}"><div><div class="t">${esc(p.name)}</div><div class="s">${esc(p.sku)}${p.color ? ' - ' + esc(p.color) : ''}${p.size ? ' - ' + esc(p.size) : ''}</div></div><div class="m">${p.price ? fmt(p.price) : '<span class="muted small">Chưa có giá</span>'}</div></div>`).join('');
}
function cartFootHtml() {
  const c = ui.cart, n = c.items.reduce((a, i) => a + i.qty, 0);
  return `<div style="display:flex;justify-content:space-between;font-size:.85em;margin-bottom:6px"><span>Đơn hiện tại: ${n} bộ</span><b style="font-size:1.15em">${fmt(Math.max(0, itemsSum(c.items) - c.discount))} đ</b></div>
  <div class="btn orange" style="height:56px;margin:0" data-act="go" data-arg="cart">XEM ĐƠN VÀ LƯU</div>`;
}
function vSell() {
  return page({
    title: 'Bán hàng', back: true, body: `
    <input class="f" id="sq" data-in="sellq" placeholder="Tìm tên hoặc mã hàng..." value="${esc(ui.sell.q)}">
    ${typeChips(ui.sell.type, 'sellType', true)}
    <div class="h" style="margin-top:4px">Chạm để thêm vào đơn</div>
    <div id="list">${sellListHtml()}</div>
    <div class="btn gray sm" data-act="newItemSheet">+ Hàng chưa có trong danh mục</div>`,
    foot: cartFootHtml()
  });
}

function cartTotalsHtml() {
  const c = ui.cart, sum = itemsSum(c.items), n = c.items.reduce((a, i) => a + i.qty, 0);
  return `<div class="l">TỔNG CỘNG<br>${n} bộ${c.discount ? ` (đã giảm ${fmt(c.discount)})` : ''}</div><div class="v">${fmt(Math.max(0, sum - c.discount))}</div>`;
}
function vCart() {
  const c = ui.cart;
  const lines = c.items.length ? c.items.map((i, k) => `<div class="line">
    <div class="top"><span>${esc(i.name)}</span><span class="del" data-act="rm" data-arg="${k}">Xóa</span></div>
    <div class="bot"><div class="qty"><b data-act="qty" data-arg="${k},-1">-</b><span>${i.qty}</span><b data-act="qty" data-arg="${k},1">+</b></div>
    <div style="text-align:right"><div class="small muted">Đơn giá</div><input class="f pr" inputmode="numeric" data-in="price" data-idx="${k}" value="${i.price || ''}" placeholder="0"><div class="small" id="lt${k}" style="font-weight:800">${fmt(i.qty * i.price)} đ</div></div></div></div>`).join('')
    : `<div class="empty">Chưa có hàng trong đơn.</div>`;
  return page({
    title: c.editId ? 'Sửa đơn hàng' : 'Đơn hàng', back: true, body: `${lines}
    <div class="btn gray sm" data-act="go" data-arg="sell">+ Thêm hàng khác</div>
    <div class="h">Giảm giá (đồng)</div>
    <input class="f" inputmode="numeric" data-in="disc" value="${c.discount || ''}" placeholder="0">
    ${formExtras('cart', c)}
    <div class="total" id="ctot">${cartTotalsHtml()}</div>`,
    foot: `<div class="btn green" style="margin:0" data-act="cartSave">LƯU GIAO DỊCH</div>`
  });
}

function repDay() {
  const d = ui.rep.day, list = okSales().filter(s => s.day === d), sm = summarize(list), prods = groupBySku(list);
  return `<div class="datenav"><div class="ar" data-act="rshift" data-arg="-1">&#8249;</div><input class="f" type="date" data-in="rday" value="${d}"><div class="ar" data-act="rshift" data-arg="1">&#8250;</div></div>
  <div class="total blue"><div class="l">TỔNG DOANH THU<br>${sm.count} giao dịch</div><div class="v">${fmt(sm.total)}</div></div>
  <div class="cards"><div class="card"><div class="k">Có phân loại</div><div class="v" style="font-size:1.1em">${fmt(sm.skuTotal)}</div><div class="n">${sm.skuCount} GD, ${sm.qty} bộ</div></div>
  <div class="card"><div class="k">Nhập nhanh</div><div class="v" style="font-size:1.1em">${fmt(sm.quickTotal)}</div><div class="n">${sm.quickCount} GD, chưa phân loại</div></div></div>
  <div class="h">Theo mã hàng (có phân loại)</div>${prods.length ? prods.map(p => `<div class="it nopointer"><div><div class="t">${esc(p.name)}</div><div class="s">SL ${p.qty}</div></div><div class="m">${fmt(p.rev)}</div></div>`).join('') : `<div class="empty">Chưa có đơn theo mã hàng.</div>`}`;
}
function repMonth() {
  const ym = ui.rep.month, list = okSales().filter(s => ymOf(s.day) === ym), sm = summarize(list);
  const n = daysInMonth(ym), per = Array(n).fill(0);
  list.forEach(s => { per[parseInt(s.day.slice(8, 10), 10) - 1] += s.total; });
  const max = Math.max(1, ...per), td = today();
  const best = per.indexOf(Math.max(...per));
  return `<div class="datenav"><div class="ar" data-act="rmshift" data-arg="-1">&#8249;</div><div>Tháng ${ym.slice(5)}/${ym.slice(0, 4)}</div><div class="ar" data-act="rmshift" data-arg="1">&#8250;</div></div>
  <div class="total blue"><div class="l">TỔNG DOANH THU<br>${sm.count} giao dịch</div><div class="v">${fmt(sm.total)}</div></div>
  <div class="cards"><div class="card"><div class="k">Có phân loại</div><div class="v" style="font-size:1.1em">${fmt(sm.skuTotal)}</div><div class="n">${sm.qty} bộ</div></div>
  <div class="card"><div class="k">Nhập nhanh</div><div class="v" style="font-size:1.1em">${fmt(sm.quickTotal)}</div><div class="n">${sm.quickCount} GD</div></div></div>
  <div class="h">Doanh thu từng ngày</div>
  <div class="bars">${per.map((v, i) => `<i class="${`${ym}-${pad(i + 1)}` === td ? 't' : ''}" style="height:${Math.round(v / max * 100)}%" title="${i + 1}: ${fmt(v)}"></i>`).join('')}</div>
  ${sm.total ? `<div class="small muted" style="margin:6px 0 10px">Ngày cao nhất: ${best + 1}/${ym.slice(5)} (${fmt(per[best])} đ)</div>` : ''}
  <div class="h">Chi tiết ngày</div>
  ${per.map((v, i) => v ? `<div class="it nopointer"><div class="t">Ngày ${i + 1}/${ym.slice(5)}</div><div class="m">${fmt(v)}</div></div>` : '').join('') || `<div class="empty">Chưa có giao dịch trong tháng.</div>`}`;
}
function repType() {
  const ym = ui.rep.month, list = okSales().filter(s => ymOf(s.day) === ym), g = groupByType(list), sm = summarize(list);
  const rows = TYPES.map(([k, l]) => [l, g.m[k] || 0, g.qty[k] || 0]).concat(Object.keys(g.m).filter(k => !TN[k]).map(k => [k, g.m[k], g.qty[k]]));
  const max = Math.max(1, ...rows.map(r => r[1]), g.quick);
  const row = (l, v, extra, color) => `<div class="it nopointer" style="display:block"><div style="display:flex;justify-content:space-between"><span class="t">${esc(l)}${extra || ''}</span><span class="m">${fmt(v)}</span></div><div class="typebar"><i style="width:${Math.round(Math.abs(v) / max * 100)}%;${color ? 'background:' + color : ''}"></i></div></div>`;
  return `<div class="datenav"><div class="ar" data-act="rmshift" data-arg="-1">&#8249;</div><div>Tháng ${ym.slice(5)}/${ym.slice(0, 4)}</div><div class="ar" data-act="rmshift" data-arg="1">&#8250;</div></div>
  ${rows.map(r => row(r[0], r[1], r[2] ? ` <span class="small muted">(${r[2]} bộ)</span>` : '')).join('')}
  ${g.discount ? row('Giảm giá', -g.discount, '', 'var(--red)') : ''}
  ${row('Chưa phân loại (nhập nhanh)', g.quick, '', 'var(--orange)')}
  <div class="total blue"><div class="l">TỔNG (khớp báo cáo tháng)</div><div class="v">${fmt(sm.total)}</div></div>`;
}
function repSku() {
  const ym = ui.rep.month, list = okSales().filter(s => ymOf(s.day) === ym), rows = groupBySku(list);
  return `<div class="datenav"><div class="ar" data-act="rmshift" data-arg="-1">&#8249;</div><div>Tháng ${ym.slice(5)}/${ym.slice(0, 4)}</div><div class="ar" data-act="rmshift" data-arg="1">&#8250;</div></div>
  ${rows.length ? rows.map(r => `<div class="it nopointer"><div><div class="t">${esc(r.name)}</div><div class="s">${esc(r.sku)} - SL ${r.qty} - TB ${fmt(r.rev / r.qty)}</div></div><div class="m">${fmt(r.rev)}</div></div>`).join('') : `<div class="empty">Chưa có đơn theo mã hàng trong tháng.</div>`}
  <div class="small muted">Doanh thu dòng hàng, chưa trừ giảm giá cả đơn.</div>`;
}
function vReport() {
  const t = ui.rep.tab;
  return page({
    title: 'Báo cáo', nav: 'report', body: `${seg([['day', 'Ngày'], ['month', 'Tháng'], ['type', 'Nhóm'], ['sku', 'Mã hàng']], t, 'rtab')}
    ${t === 'day' ? repDay() : t === 'month' ? repMonth() : t === 'type' ? repType() : repSku()}`
  });
}

function productListHtml() {
  const q = noAccent(ui.prod.q).toLowerCase();
  const list = S.products.filter(p => (!ui.prod.type || p.type === ui.prod.type) && (!q || noAccent(p.name + ' ' + p.sku).toLowerCase().includes(q)));
  if (!list.length) return `<div class="empty">Không có mặt hàng.</div>`;
  return list.map(p => `<div class="it ${p.status === 'on' ? '' : 'x'}" data-act="go" data-arg="product/${p.id}"><div><div class="t">${esc(p.name)}</div><div class="s">${esc(p.sku)}${p.color ? ' - ' + esc(p.color) : ''}${p.size ? ' - ' + esc(p.size) : ''}</div></div><div style="text-align:right"><div class="m">${p.price ? fmt(p.price) : '<span class="muted small">Chưa có giá</span>'}</div><span class="tag ${p.status === 'on' ? 'g' : 'r'}">${p.status === 'on' ? 'Đang bán' : 'Ngừng bán'}</span></div></div>`).join('');
}
function vProducts() {
  return page({
    title: 'Danh mục hàng', nav: 'products', body: `
    <input class="f" data-in="prodq" placeholder="Tìm tên hoặc mã hàng..." value="${esc(ui.prod.q)}">
    ${typeChips(ui.prod.type, 'prodType', true)}
    <div id="plist">${productListHtml()}</div>
    <div class="btn blue" data-act="pnew">+ THÊM MẶT HÀNG</div>`
  });
}
function vProductForm() {
  const f = ui.pf;
  const sales = f.id ? groupBySku(okSales().filter(s => s.items && s.items.some(i => i.pid === f.id))) : [];
  const mine = f.id ? okSales().filter(s => s.mode === 'sku').reduce((a, s) => { s.items.forEach(i => { if (i.pid === f.id) { a.q += i.qty; a.r += i.qty * i.price; } }); return a; }, { q: 0, r: 0 }) : null;
  return page({
    title: f.id ? 'Sửa mặt hàng' : 'Thêm mặt hàng', back: true, body: `
    <div class="h" style="margin-top:0">Tên hàng</div><input class="f" data-in="pf" data-k="name" value="${esc(f.name)}" placeholder="Ví dụ: Bộ thun lạnh tay lỡ">
    <div class="h">Nhóm vải</div>${typeChips(f.type, 'pfType', false)}
    <div class="h">Kiểu dáng (không bắt buộc)</div><input class="f" data-in="pf" data-k="style" value="${esc(f.style)}" placeholder="Cánh tiên, tay ngắn...">
    <div class="row2"><div><div class="h">Màu</div><input class="f" data-in="pf" data-k="color" value="${esc(f.color)}"></div><div><div class="h">Size</div><input class="f" data-in="pf" data-k="size" value="${esc(f.size)}"></div></div>
    <div class="h">Giá bán mặc định (đồng)</div><input class="f" inputmode="numeric" data-in="pf" data-k="price" value="${f.price || ''}" placeholder="0">
    <div class="h">Mã hàng (tự gợi ý, sửa được)</div><input class="f" id="pf-sku" data-in="pf" data-k="sku" value="${esc(f.sku)}">
    ${seg([['on', 'Đang bán'], ['off', 'Ngừng bán']], f.status, 'pfStatus')}
    ${mine ? `<div class="card"><div class="k">Đã bán (có ghi nhận)</div><div class="v" style="font-size:1.1em">${mine.q} bộ - ${fmt(mine.r)} đ</div></div>` : ''}`,
    foot: `<div class="btn green" style="margin:0" data-act="psave">LƯU MẶT HÀNG</div>`
  });
}

function vHistory() {
  const h = ui.hist;
  let list = S.sales.filter(s => h.all || s.day === h.day);
  if (!h.cancelled) list = list.filter(s => s.status === 'ok');
  list.sort((a, b) => b.dt.localeCompare(a.dt));
  if (h.all) list = list.slice(0, 100);
  const rows = list.map(s => `<div class="it ${s.status === 'ok' ? '' : 'x'}" data-act="go" data-arg="sale/${s.id}"><div><div class="t">#${s.code} <span class="tag ${s.mode === 'quick' ? 'b' : 'o'}">${s.mode === 'quick' ? 'Nhập nhanh' : 'Theo mã hàng'}</span>${s.status === 'ok' ? '' : ' <span class="tag r">Đã hủy</span>'}</div><div class="s">${h.all ? dmy(s.day) + ' ' : ''}${hm(s.dt)} - ${PAY[s.pay]}${s.mode === 'sku' ? ' - ' + itemsQty(s) + ' bộ' : ''}${s.status === 'ok' || !s.cancelReason ? '' : ' - ' + esc(s.cancelReason)}</div></div><div class="m">${fmt(s.total)}</div></div>`).join('');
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
    <div class="card" style="margin-bottom:10px"><div class="k">${dmy(s.day)} - ${hm(s.dt)}</div><div class="k">${PAY[s.pay]} - ${s.mode === 'quick' ? 'Nhập nhanh' : 'Theo mã hàng'}${s.status === 'ok' ? '' : ' - <b style="color:var(--red)">ĐÃ HỦY</b>'}</div>${s.cancelReason ? `<div class="k">Lý do hủy: ${esc(s.cancelReason)}</div>` : ''}</div>
    ${lines}${s.discount ? `<div class="it nopointer"><div class="t">Giảm giá</div><div class="m">-${fmt(s.discount)}</div></div>` : ''}
    <div class="total"><div class="l">TỔNG CỘNG${s.mode === 'sku' ? `<br>${itemsQty(s)} bộ` : ''}</div><div class="v" style="${s.status === 'ok' ? '' : 'text-decoration:line-through;color:var(--muted)'}">${fmt(s.total)}</div></div>
    ${s.note ? `<div class="card"><div class="k">Ghi chú</div><div>${esc(s.note)}</div></div>` : ''}`,
    foot: s.status === 'ok'
      ? `<div class="row2"><div class="btn blue sm" style="margin:0" data-act="saleEdit" data-arg="${s.id}">SỬA</div><div class="btn red sm" style="margin:0" data-act="saleCancel" data-arg="${s.id}">HỦY GIAO DỊCH</div></div>`
      : `<div class="btn green sm" style="margin:0" data-act="saleRestore" data-arg="${s.id}">KHÔI PHỤC GIAO DỊCH</div>`
  });
}

function vBackup() {
  const lb = S.set.lastBackup, fs = S.set.fontSize || 'm';
  const ago = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
  return page({
    title: 'Sao lưu & cài đặt', back: true, body: `
    <div class="notice" style="cursor:default">Dữ liệu chỉ lưu trên điện thoại này. Nên sao lưu mỗi tuần và gửi qua Zalo hoặc Drive.</div>
    <div class="card" style="margin-bottom:12px"><div class="k">Lần sao lưu gần nhất</div><div class="v" style="font-size:1.1em">${lb ? new Date(lb).toLocaleDateString('vi-VN') : 'Chưa có'}</div>${ago != null ? `<div class="n">${ago} ngày trước</div>` : ''}<div class="n">${S.sales.length} giao dịch, ${S.products.length} mặt hàng</div></div>
    <div class="btn green" data-act="bshare">SAO LƯU VÀ GỬI (ZALO / DRIVE)</div>
    <div class="btn gray" data-act="bdownload">LƯU FILE VÀO MÁY</div>
    <div class="h">Khôi phục</div>
    <label class="btn red" style="margin-bottom:10px">CHỌN FILE ĐỂ KHÔI PHỤC<input type="file" id="rfile" accept=".json,application/json" hidden></label>
    ${S.set.prerestore ? `<div class="btn gray sm" data-act="bundo">Quay lại bản trước lần khôi phục gần nhất</div>` : ''}
    <div class="small muted">Khôi phục sẽ thay toàn bộ dữ liệu hiện tại. App hỏi xác nhận trước khi ghi đè.</div>
    <div class="h">Giao diện</div>${seg([['m', 'Vừa'], ['l', 'Lớn'], ['xl', 'Rất lớn']], fs, 'fontsize')}
    <div class="h">Tên cửa hàng</div><input class="f" data-in="shop" value="${esc(S.set.shopName || '')}" placeholder="Sổ bán hàng đồ bộ">`
  });
}

// ---------- Định tuyến ----------
function render() {
  const h = (location.hash || '#/home').slice(2);
  const [name, arg] = h.split('/');
  const views = {
    home: vHome, quick: vQuick, sell: vSell, cart: vCart, report: vReport, products: vProducts,
    history: vHistory, backup: vBackup, product: vProductForm, sale: () => vSale(parseInt(arg, 10))
  };
  if (name === 'product') {
    if (arg === 'new') { if (!ui.pf || ui.pf.id) startProductForm(null); }
    else {
      const p = S.products.find(x => x.id === parseInt(arg, 10));
      if (!p) { location.replace('#/products'); return; }
      if (!ui.pf || ui.pf.id !== p.id) startProductForm(p);
    }
  }
  const fn = views[name] || vHome;
  $('#app').innerHTML = fn();
  const rf = $('#rfile');
  if (rf) rf.onchange = onRestoreFile;
}
const go = p => { location.hash = '#/' + p; };

// ---------- Hành động ----------
function curForm(el) { return el.dataset.form === 'cart' ? ui.cart : ui.quick; }
function refreshAmt() { const a = $('#amt'); if (a) a.innerHTML = `${fmt(ui.quick.amount)} <span>đ</span>`; }
function refreshCart() {
  const t = $('#ctot'); if (t) t.innerHTML = cartTotalsHtml();
  ui.cart.items.forEach((i, k) => { const e = $('#lt' + k); if (e) e.textContent = fmt(i.qty * i.price) + ' đ'; });
}
function addToCart(p) {
  const ex = ui.cart.items.find(i => i.pid === p.id);
  if (ex) ex.qty++; else ui.cart.items.push({ pid: p.id, sku: p.sku, name: p.name, type: p.type, qty: 1, price: p.price || 0 });
}
function startProductForm(p) {
  ui.pf = p ? { ...p, skuTouched: true } : { id: null, name: '', type: 'THU', style: '', color: '', size: '', price: 0, sku: '', status: 'on', skuTouched: false };
  if (!p) ui.pf.sku = makeSku(ui.pf);
}

async function finishSave(sale, prev, label) {
  const isEdit = !!prev;
  await saveSaleRec(sale);
  ui.quick = newQuick(); ui.cart = newCart();
  toast(`Đã lưu ${fmt(sale.total)} đ`, {
    fn: async () => {
      if (isEdit) await saveSaleRec(prev); else await deleteSaleRec(sale.id);
      toast('Đã hoàn tác'); render();
    }
  });
  go('home');
}

const A = {
  go: arg => go(arg),
  back: () => history.back(),
  plus: () => showSheet(`<h3>Ghi bán hàng</h3><div class="btn orange" data-act="newQuick">NHẬP NHANH DOANH THU</div><div class="btn orange2" data-act="newSell">BÁN THEO MÃ HÀNG</div><div class="btn gray sm" data-act="sheetClose">Đóng</div>`),
  sheetClose: () => hideSheet(),
  confirmOk: () => { const f = confirmBox.fn; hideSheet(); if (f) f(); },
  undo: () => { const f = toast.undo; $('#toast').hidden = true; toast.undo = null; if (f) f(); },
  newQuick: () => { hideSheet(); ui.quick = newQuick(); go('quick'); },
  newSell: () => { hideSheet(); ui.cart = newCart(); ui.sell = { q: '', type: '' }; go('sell'); },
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
  sellType: arg => { ui.sell.type = arg; render(); },
  pick: arg => {
    const p = S.products.find(x => x.id === parseInt(arg, 10)); if (!p) return;
    addToCart(p); const f = $('#foot'); if (f) f.innerHTML = cartFootHtml();
    toast('Đã thêm: ' + p.name, null, 900);
  },
  qty: arg => {
    const [k, d] = arg.split(',').map(Number), it = ui.cart.items[k]; if (!it) return;
    it.qty += d; if (it.qty < 1) it.qty = 1; render();
  },
  rm: arg => { ui.cart.items.splice(parseInt(arg, 10), 1); render(); },
  newItemSheet: () => {
    ui.ni = { name: '', type: 'THU', price: 0 };
    showSheet(`<h3>Hàng chưa có trong danh mục</h3>
      <input class="f" data-in="ni" data-k="name" placeholder="Tên hàng">
      <div class="chips" id="ni-types">${TYPES.map(([k, l]) => `<div class="chip ${k === 'THU' ? 'on' : ''}" data-act="niType" data-arg="${k}">${l}</div>`).join('')}</div>
      <input class="f" inputmode="numeric" data-in="ni" data-k="price" placeholder="Giá bán (đồng)">
      <div class="row2"><div class="btn gray sm" data-act="sheetClose">Hủy</div><div class="btn green sm" data-act="niSave">Thêm vào đơn</div></div>`);
  },
  niType: arg => { ui.ni.type = arg; document.querySelectorAll('#ni-types .chip').forEach(c => c.classList.toggle('on', c.dataset.arg === arg)); },
  niSave: async () => {
    const n = ui.ni; if (!n.name.trim()) return toast('Nhập tên hàng');
    const p = { sku: '', name: n.name.trim(), type: n.type, style: '', color: '', size: '', price: n.price, status: 'on' };
    p.sku = makeSku(p); await saveProduct(p); addToCart(p); hideSheet(); render();
  },
  cartSave: async () => {
    const c = ui.cart;
    if (!c.items.length) return toast('Chưa có hàng trong đơn');
    const bad = c.items.find(i => !(i.price > 0));
    if (bad) return toast('Nhập giá cho: ' + bad.name, null, 3500);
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
  prodType: arg => { ui.prod.type = arg; render(); },
  pnew: () => { startProductForm(null); go('product/new'); },
  pfType: arg => { ui.pf.type = arg; autoSku(); render(); },
  pfStatus: arg => { ui.pf.status = arg; render(); },
  psave: async () => {
    const f = ui.pf;
    if (!f.name.trim()) return toast('Nhập tên hàng');
    if (!f.sku.trim()) f.sku = makeSku(f, f.id);
    if (S.products.some(p => p.sku === f.sku.trim() && p.id !== f.id)) return toast('Mã hàng bị trùng, hãy đổi mã khác', null, 3500);
    const p = { name: f.name.trim(), type: f.type, style: f.style.trim(), color: f.color.trim(), size: f.size.trim(), price: f.price, sku: f.sku.trim(), status: f.status };
    if (f.id) p.id = f.id;
    await saveProduct(p); ui.pf = null; toast('Đã lưu mặt hàng'); go('products');
  },
  hshift: arg => { ui.hist.day = shiftDay(ui.hist.day, parseInt(arg, 10)); render(); },
  hall: () => { ui.hist.all = !ui.hist.all; render(); },
  hcanc: () => { ui.hist.cancelled = !ui.hist.cancelled; render(); },
  saleEdit: arg => {
    const s = S.sales.find(x => x.id === parseInt(arg, 10)); if (!s) return;
    if (s.mode === 'quick') { ui.quick = { amount: s.total, pay: s.pay, note: s.note, dt: s.dt, editId: s.id }; go('quick'); }
    else { ui.cart = { items: s.items.map(i => ({ ...i })), discount: s.discount || 0, pay: s.pay, note: s.note, dt: s.dt, editId: s.id }; go('cart'); }
  },
  saleCancel: arg => {
    showSheet(`<h3>Hủy giao dịch?</h3><p>Giao dịch sẽ không tính vào doanh thu nhưng vẫn được giữ lại để kiểm tra.</p>
      <input class="f" id="creason" placeholder="Lý do (không bắt buộc)">
      <div class="row2"><div class="btn gray sm" data-act="sheetClose">Không</div><div class="btn red sm" data-act="cancelDo" data-arg="${arg}">Hủy giao dịch</div></div>`);
  },
  cancelDo: async arg => {
    const s = S.sales.find(x => x.id === parseInt(arg, 10)); if (!s) return;
    const reason = ($('#creason') || {}).value || '';
    hideSheet(); s.status = 'cancelled'; s.cancelReason = reason.trim(); s.updated = Date.now();
    await saveSaleRec(s); toast('Đã hủy giao dịch'); render();
  },
  saleRestore: async arg => {
    const s = S.sales.find(x => x.id === parseInt(arg, 10)); if (!s) return;
    s.status = 'ok'; s.cancelReason = ''; s.updated = Date.now(); await saveSaleRec(s); toast('Đã khôi phục giao dịch'); render();
  },
  fontsize: arg => { setSet('fontSize', arg); applyFont(); render(); },
  bshare: async () => {
    const { blob, name } = backupFile();
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Sao lưu Sổ bán hàng' }); await setSet('lastBackup', Date.now()); toast('Đã gửi file sao lưu'); render(); }
      catch (e) { if (e.name !== 'AbortError') toast('Không gửi được, thử "Lưu file vào máy"', null, 3500); }
    } else { download(blob, name); await setSet('lastBackup', Date.now()); toast('Máy không hỗ trợ chia sẻ, đã lưu file vào máy', null, 3500); render(); }
  },
  bdownload: async () => { const { blob, name } = backupFile(); download(blob, name); await setSet('lastBackup', Date.now()); toast('Đã lưu file vào thư mục Tải xuống', null, 3500); render(); },
  restoreOk: () => doRestore(ui.restore.data, true),
  bundo: () => confirmBox('Quay lại bản trước?', 'Dữ liệu hiện tại sẽ bị thay bằng bản lưu tự động ngay trước lần khôi phục gần nhất.', 'Quay lại', 'blue', () => {
    try { doRestore(JSON.parse(S.set.prerestore), false); } catch (e) { toast('Bản tự động bị lỗi'); }
  })
};

const I = {
  note: (v, el) => { curForm(el).note = v; },
  dt: (v, el) => { if (v) curForm(el).dt = v; },
  sellq: v => { ui.sell.q = v; $('#list').innerHTML = sellListHtml(); },
  price: (v, el) => { ui.cart.items[parseInt(el.dataset.idx, 10)].price = num(v); refreshCart(); },
  disc: v => { ui.cart.discount = num(v); refreshCart(); },
  rday: v => { if (v) { ui.rep.day = v; render(); } },
  hday: v => { if (v) { ui.hist.day = v; render(); } },
  prodq: v => { ui.prod.q = v; $('#plist').innerHTML = productListHtml(); },
  pf: (v, el) => {
    const k = el.dataset.k, f = ui.pf;
    f[k] = k === 'price' ? num(v) : v;
    if (k === 'sku') f.skuTouched = true;
    if (['name', 'color', 'size'].includes(k)) autoSku();
  },
  ni: (v, el) => { ui.ni[el.dataset.k] = el.dataset.k === 'price' ? num(v) : v; },
  shop: v => { setSet('shopName', v.trim()); }
};
function autoSku() {
  const f = ui.pf; if (f.skuTouched) return;
  f.sku = makeSku(f, f.id); const e = $('#pf-sku'); if (e) e.value = f.sku;
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = A[el.dataset.act]; if (fn) fn(el.dataset.arg, el);
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-in]'); if (!el) return;
  const fn = I[el.dataset.in]; if (fn) fn(el.value, el);
});
// Giá/giảm giá: chỉ giữ chữ số
document.addEventListener('input', e => {
  if (e.target.inputMode === 'numeric') { const d = e.target.value.replace(/\D/g, ''); if (d !== e.target.value) e.target.value = d; }
}, true);

// ---------- Sao lưu / khôi phục ----------
function buildBackup() {
  return {
    app: 'so-ban-hang-do-bo', schema_version: 1, exported_at: new Date().toISOString(),
    note: 'Chi tiết dòng hàng (sale_items) nằm trong trường items của từng giao dịch.',
    products: S.products, sales: S.sales,
    settings: { shopName: S.set.shopName || '', fontSize: S.set.fontSize || 'm' }
  };
}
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
  if (typeof o.schema_version !== 'number' || o.schema_version > 1) return 'File từ phiên bản app mới hơn, hãy cập nhật app trước.';
  if (!Array.isArray(o.products) || !Array.isArray(o.sales)) return 'File thiếu dữ liệu.';
  for (const s of o.sales) {
    if (typeof s.total !== 'number' || !/^\d{4}-\d{2}-\d{2}$/.test(s.day || '') || !['quick', 'sku'].includes(s.mode) || !['ok', 'cancelled'].includes(s.status) || typeof s.dt !== 'string') return 'Có giao dịch bị lỗi trong file.';
    if (s.mode === 'sku' && !Array.isArray(s.items)) return 'Có giao dịch thiếu dòng hàng.';
  }
  for (const p of o.products) if (typeof p.name !== 'string' || typeof p.id !== 'number') return 'Có mặt hàng bị lỗi trong file.';
  return null;
}
function onRestoreFile(e) {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let o; try { o = JSON.parse(r.result); } catch (x) { return toast('File không đọc được (không phải JSON)', null, 3500); }
    const err = validateBackup(o); if (err) return toast(err, null, 4000);
    ui.restore = { data: o };
    const d = o.exported_at ? new Date(o.exported_at).toLocaleDateString('vi-VN') : '?';
    showSheet(`<h3>Khôi phục dữ liệu?</h3><p>File ngày ${d}: ${o.sales.length} giao dịch, ${o.products.length} mặt hàng.<br><b>Dữ liệu hiện tại (${S.sales.length} giao dịch) sẽ bị thay thế.</b> App tự giữ lại bản hiện tại để quay lại nếu cần.</p>
      <div class="row2"><div class="btn gray sm" data-act="sheetClose">Không</div><div class="btn red sm" data-act="restoreOk">Khôi phục</div></div>`);
  };
  r.readAsText(f); e.target.value = '';
}
async function doRestore(o, keepPrev) {
  hideSheet();
  const before = JSON.stringify(buildBackup());
  try {
    await new Promise((res, rej) => {
      const t = db.transaction(['products', 'sales', 'settings'], 'readwrite');
      t.objectStore('products').clear(); t.objectStore('sales').clear();
      o.products.forEach(p => t.objectStore('products').put(p));
      o.sales.forEach(s => t.objectStore('sales').put(s));
      const st = t.objectStore('settings');
      st.put({ key: 'seeded', value: 1 });
      if (o.settings) { st.put({ key: 'shopName', value: o.settings.shopName || '' }); st.put({ key: 'fontSize', value: o.settings.fontSize || 'm' }); }
      if (keepPrev) st.put({ key: 'prerestore', value: before });
      t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
    });
    await loadAll(); applyFont(); toast('Đã khôi phục xong', null, 3500); go('home'); render();
  } catch (e) { toast('Khôi phục lỗi, dữ liệu cũ vẫn giữ nguyên', null, 4000); }
}

// ---------- Khởi động ----------
function applyFont() { const f = S.set.fontSize || 'm'; document.documentElement.classList.toggle('fs-l', f === 'l'); document.documentElement.classList.toggle('fs-xl', f === 'xl'); }
window.addEventListener('hashchange', render);
(async function init() {
  try {
    await openDB(); await loadAll(); await seedIfNeeded();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    applyFont(); render();
  } catch (e) {
    $('#app').innerHTML = `<div class="body"><div class="notice" style="cursor:default">Không mở được bộ nhớ của trình duyệt. Hãy mở app bằng Chrome, không dùng chế độ ẩn danh.</div></div>`;
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Có bản mới của app', { label: 'CẬP NHẬT', fn: () => w.postMessage('SKIP') }, 20000);
          }
        });
      });
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded) return; reloaded = true; if (navigator.serviceWorker.controller) location.reload(); });
  }
})();
