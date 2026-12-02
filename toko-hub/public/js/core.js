// Inti tampilan: utilitas, ikon, komponen dasar (kartu KPI, grafik), state bersama.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rp = n => (n < 0 ? '-' : '') + 'Rp ' + Math.round(Math.abs(n || 0)).toLocaleString('id-ID');
export const dec = (n, d = 1) => Number(n).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
export const rpS = n => { const a = Math.abs(n || 0), s = n < 0 ? '-' : ''; if (a >= 1e9) return `${s}Rp ${dec(a / 1e9, 2)} M`; if (a >= 1e6) return `${s}Rp ${dec(a / 1e6, a >= 1e8 ? 0 : 1)} jt`; if (a >= 1e4) return `${s}Rp ${dec(a / 1e3, 0)} rb`; return rp(n); };
export const num = n => Math.round(n || 0).toLocaleString('id-ID');
export const pctS = n => (n == null ? '-' : dec(n * 100, 1) + '%');
export const tgl = d => { if (!d) return '-'; const [y, m, dd] = d.slice(0, 10).split('-'); return `${dd}/${m}/${y}`; };
export const PF = { tiktok: 'TikTok Shop', shopee: 'Shopee' };
export const pfDot = p => `<span class="pf ${p}"></span>`;
export const dn = n => { const [b, v] = String(n || '').split(' · '); const w = b.trim().split(/\s+/); return (w.length > 3 ? w.slice(0, 3).join(' ') + '…' : b) + (v ? ' · ' + v : ''); };
export const empty = t => `<div class="empty">${t}</div>`;
export const loading = () => `<div class="loading"><span class="spin"></span>Memuat data...</div>`;

// ---------- State bersama ----------
export const S = { me: null, user: null, shops: [], simple: true, f: { platform: 'all', shop: 0, preset: '30', from: '', to: '' }, token: 0, refresh: () => {}, go: () => {} };
try { const v = JSON.parse(localStorage.getItem('th_state') || '{}'); if (v.f) Object.assign(S.f, v.f); if (v.simple === false) S.simple = false; } catch {}
export const saveState = () => { try { localStorage.setItem('th_state', JSON.stringify({ f: S.f, simple: S.simple })); } catch {} };
export const can = p => !!S.user && S.user.perms.includes(p);

// ---------- API ----------
export async function api(path, opt = {}) {
  const r = await fetch(path, { ...opt, headers: { 'content-type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.error === 'login') { document.dispatchEvent(new CustomEvent('th:login')); throw new Error('login'); }
  if (r.status === 403 && j.error === 'ganti-sandi') { document.dispatchEvent(new CustomEvent('th:mustchange')); throw new Error('ganti-sandi'); }
  if (!r.ok) { const e = new Error(j.error || 'Terjadi kesalahan'); e.data = j; e.status = r.status; throw e; }
  return j;
}
export function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 3400); }
export const fail = e => { if (!['login', 'ganti-sandi'].includes(e.message)) toast(e.message, true); };

// ---------- Modal ----------
export function openModal(html, wide) { $('#modalCard').className = 'modal-card' + (wide ? ' wide' : ''); $('#modalCard').innerHTML = html; $('#modal').classList.remove('hidden'); setTimeout(() => $('#modalCard').querySelector('input:not([type=hidden]),select,textarea')?.focus(), 30); }
export const closeModal = () => $('#modal').classList.add('hidden');

// ---------- Ikon (garis, satu keluarga) ----------
const ICON = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  chart: '<path d="M4 20V5M4 20h16"/><path d="M8 15l4-4 3 3 5-6"/>',
  bell: '<path d="M6 16v-5a6 6 0 1112 0v5l2 2H4z"/><path d="M10 21h4"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  megaphone: '<path d="M3 11v2a1 1 0 001 1h2l5 4V6L6 10H4a1 1 0 00-1 1z"/><path d="M15 9a4 4 0 010 6M18 6.5a8 8 0 010 11"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14a5 5 0 015 5"/>',
  store: '<path d="M4 9l2-5h12l2 5"/><path d="M5 9v11h14V9"/><path d="M4 9a3 3 0 006 0 3 3 0 006 0 3 3 0 004 0"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  wallet: '<path d="M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/><path d="M3 7l12-3v3"/><circle cx="17" cy="13.500" r="1"/>',
  up: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  down: '<path d="M3 7l6 6 4-4 8 8"/><path d="M15 17h6v-6"/>',
  cart: '<circle cx="9" cy="20" r="1.500"/><circle cx="18" cy="20" r="1.500"/><path d="M2 3h3l2.500 12h11l2-8H6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="8" cy="8" r="1.300"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6 10v4M18 10v4"/>',
  receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  link: '<path d="M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5"/><path d="M4 20h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.300 5.700"/><path d="M20 4v7h-7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  check: '<path d="M5 12l4 4 10-10"/>',
  warn: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500h.01"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0V8zM12 17v4"/>',
  gift: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 13h18M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-4 10.500c.700.700 1 1.500 1 2.500h6c0-1 .300-1.800 1-2.500A6 6 0 0012 3z"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.500 6.500l4 4"/>',
  logout: '<path d="M10 4H5v16h5"/><path d="M15 8l4 4-4 4M19 12H9"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  file: '<path d="M6 3h8l4 4v14H6V3z"/><path d="M14 3v4h4"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
export const ic = (k, size = 18) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ''}</svg>`;

// ---------- Komponen ----------
export const badge = (t, tone = '') => `<span class="badge ${tone}">${t}</span>`;
export function head(title, icon, desc = '', actions = '') {
  return `<div class="phead"><div class="pt">${ic(icon, 20)}<h1>${title}</h1></div><div class="pa">${actions}</div></div>${desc ? `<p class="pdesc">${desc}</p>` : ''}<!--FILTERS-->`;
}
export function deltaTxt(d, inv) {
  if (d == null || !isFinite(d)) return '';
  const up = d >= 0, good = inv ? !up : up;
  return `<span class="dl ${good ? 'up' : 'down'}" title="Dibanding periode sebelumnya"><i>${up ? '▲' : '▼'}</i>${dec(Math.abs(d) * 100, 1)}%</span>`;
}
// Atribut angka-menghitung-naik: o.to = nilai mentah, o.k = jenis format (rp | rpS | num | pct | x). Teks akhir tetap dari `val` yang dibuat server/halaman, jadi angka final selalu sama persis.
export const cnt = (v, k = 'rpS') => (v == null || !Number.isFinite(Number(v)) ? '' : ` data-to="${Number(v)}" data-k="${k}"`);
export const kpi = (label, val, sub, d, o = {}) => {
  const dt = deltaTxt(d, o.inv);
  return `<div class="card kpi"><div class="kl">${o.icon ? ic(o.icon, 15) : ''}<span>${label}</span></div><div class="kv ${o.cls || ''}"${cnt(o.to, o.k)} title="${esc(o.full || '')}">${val}</div><div class="kd">${dt}${dt && sub ? '<span class="dot">·</span>' : ''}<span class="mut">${sub || ''}</span></div>${o.spark || ''}</div>`;
};

function nice(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }
let gid = 0;
// Grafik area + garis, latar titik-titik, tooltip saat disorot (murni CSS)
export function chart(data, { area, line, areaLabel, lineLabel, lineOwnScale, fmt = rpS, w = 900, h = 270 }) {
  const n = data.length; if (!n) return empty('Belum ada data');
  const id = 'c' + (++gid), W = w, H = h, pl = 58, pr = 12, pt = 12, pb = 26, pw = W - pl - pr, ph = H - pt - pb;
  const av = data.map(d => d[area] || 0), lv = line ? data.map(d => d[line] ?? 0) : [];
  const both = line && !lineOwnScale ? [...av, ...lv] : av;
  const hi = Math.max(1, ...both), lo = Math.min(0, ...(line && !lineOwnScale ? lv : [0]));
  const step = nice((hi - lo) / 4), mn = Math.floor(lo / step) * step, mx = Math.max(Math.ceil(hi / step) * step, mn + step);
  const y = v => pt + ph * (1 - (v - mn) / (mx - mn)), x = i => pl + (n === 1 ? pw / 2 : pw * i / (n - 1));
  const base = y(Math.max(0, mn)), ticks = []; for (let t = mn; t <= mx + step / 2; t += step) ticks.push(t);
  const lmx = lineOwnScale ? nice(Math.max(1, ...lv)) : null, ly = v => lineOwnScale ? pt + ph * (1 - v / lmx) : y(v);
  const pts = av.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  let g = `<defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" style="stop-color:var(--acc);stop-opacity:.32"/><stop offset="100%" style="stop-color:var(--acc);stop-opacity:0"/></linearGradient><pattern id="${id}d" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".9" style="fill:var(--mut2);opacity:.45"/></pattern></defs>`;
  g += `<rect x="${pl}" y="${pt}" width="${pw}" height="${ph}" fill="url(#${id}d)"/>`;
  g += ticks.map(t => `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" class="gl"/><text x="${pl - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(t).replace('Rp ', '')}</text>`).join('');
  g += `<polygon points="${pts.join(' ')} ${x(n - 1)},${base} ${x(0)},${base}" fill="url(#${id}g)"/><polyline points="${pts.join(' ')}" fill="none" class="l1" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  if (line) g += `<polyline points="${lv.map((v, i) => `${x(i).toFixed(1)},${ly(v).toFixed(1)}`).join(' ')}" fill="none" class="l2" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${lineOwnScale ? '' : '5 4'}"/>`;
  const cw = n === 1 ? pw : pw / (n - 1), TW = 176, TH = line ? 62 : 46;
  g += data.map((d, i) => {
    const px = x(i), tx = px + 12 + TW > W - pr ? px - 12 - TW : px + 12;
    return `<g class="col"><rect x="${px - cw / 2}" y="${pt}" width="${cw}" height="${ph}" fill="transparent"/><line x1="${px}" x2="${px}" y1="${pt}" y2="${pt + ph}" class="vl"/><circle cx="${px}" cy="${y(av[i])}" r="4.5" class="dot"/>${line ? `<circle cx="${px}" cy="${ly(lv[i])}" r="3.5" class="dot2"/>` : ''}<g class="tipbox"><rect x="${tx}" y="${pt + 4}" width="${TW}" height="${TH}" rx="8"/><text x="${tx + 12}" y="${pt + 22}" class="t1">${tgl(d.day)}</text><text x="${tx + 12}" y="${pt + 40}" class="t2">${areaLabel}: ${fmt(av[i])}</text>${line ? `<text x="${tx + 12}" y="${pt + 56}" class="t2">${lineLabel}: ${lineOwnScale ? dec(lv[i], 1) + 'x' : fmt(lv[i])}</text>` : ''}</g></g>`;
  }).join('');
  const every = Math.ceil(n / 8);
  g += data.map((d, i) => i % every === 0 ? `<text x="${x(i)}" y="${H - 7}" text-anchor="middle">${tgl(d.day).slice(0, 5)}</text>` : '').join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik ${esc(areaLabel)}">${g}</svg><div class="legend"><span><i class="k1"></i>${areaLabel}</span>${line ? `<span><i class="k2"></i>${lineLabel}</span>` : ''}</div>`;
}

// Diagram batang kecil (jam/hari)
export const mini = (arr, labels, every = 1) => { const mx = Math.max(1, ...arr), top = [...arr].sort((a, b) => b - a)[2] ?? 0; return `<div class="mini">${arr.map((v, i) => `<div class="mb ${v >= top && v > 0 ? 'top' : ''}" title="${labels[i]}: ${num(v)} pesanan"><i style="height:${v / mx * 100}%"></i><span>${i % every === 0 ? labels[i] : ''}</span></div>`).join('')}</div>`; };

// ---------- Periode & filter ----------
export const addD = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export function range() {
  const to = S.me.today, f = S.f;
  if (f.preset === 'custom' && f.from && f.to) return { from: f.from, to: f.to };
  if (f.preset === 'month') return { from: to.slice(0, 8) + '01', to };
  return { from: addD(to, -((Number(f.preset) || 30) - 1)), to };
}
export const qs = () => { const r = range(); return `?from=${r.from}&to=${r.to}&platform=${S.f.platform}&shop=${S.f.shop || 0}`; };
export function filterHtml() {
  const shops = S.shops.filter(s => S.f.platform === 'all' || s.platform === S.f.platform);
  if (S.f.shop && !shops.some(s => s.id === S.f.shop)) S.f.shop = 0;
  const r = range(), seg = (g, items, cur) => `<div class="seg2" data-g="${g}">${items.map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  return `<div class="filters">${seg('platform', [['all', 'Semua'], ['tiktok', 'TikTok Shop'], ['shopee', 'Shopee']], S.f.platform)}
    ${shops.length > 1 ? `<select id="fShop" aria-label="Pilih toko"><option value="0">Semua toko</option>${shops.map(s => `<option value="${s.id}" ${S.f.shop === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
    <span class="grow"></span>${seg('preset', [['7', '7 hari'], ['30', '30 hari'], ['90', '90 hari'], ['month', 'Bulan ini']], S.f.preset)}
    <span class="adv dates"><input type="date" id="fFrom" value="${r.from}" aria-label="Dari tanggal"><span class="mut">s/d</span><input type="date" id="fTo" value="${r.to}" aria-label="Sampai tanggal"></span></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('.seg2 button'); if (!b) return; const g = b.parentElement.dataset.g;
  if (!g) return; S.f[g] = b.dataset.v; if (g === 'platform') S.f.shop = 0; saveState(); S.refresh();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'fShop') { S.f.shop = Number(t.value); saveState(); S.refresh(); }
  if (t.id === 'fFrom' || t.id === 'fTo') { S.f.preset = 'custom'; S.f.from = $('#fFrom').value; S.f.to = $('#fTo').value; saveState(); S.refresh(); }
});
