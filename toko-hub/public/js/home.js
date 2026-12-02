import { $, esc, ic, api, S, can, rp, rpS, num, pctS, tgl, dec, dn, pfDot, PF, range, qs, kpi, chart, head, badge, empty, cnt } from './core.js';

export const labaBelumBisa = t => t.hppKosong > 0 && t.hpp === 0;   // modal belum diisi: laba tidak boleh tampil seolah akurat

// ---------- Pesanan realtime ----------
// Server mengisi data dari webhook TikTok (instan) atau, sebagai cadangan, dari penyegaran yang dipicu halaman ini (±1 menit).
// Halaman hanya membaca database tiap 8 detik; pesanan baru disorot sebentar.
const WIB_MS = 7 * 3600e3, jam = iso => (iso ? new Date(Date.parse(iso) + WIB_MS).toISOString().slice(11, 16) : '');
const PS = { UNPAID: ['Belum dibayar', 'warn'], AWAITING_SHIPMENT: ['Perlu dikirim', 'warn'], ON_HOLD: ['Ditahan', 'warn'], PARTIALLY_SHIPPING: ['Dikirim sebagian', 'info'], AWAITING_COLLECTION: ['Menunggu kurir', 'info'],
  IN_TRANSIT: ['Dalam pengiriman', 'info'], DELIVERED: ['Terkirim', 'ok'], COMPLETED: ['Selesai', 'ok'], CANCELLED: ['Dibatalkan', 'bad'] };
const LEG = { batal: 'CANCELLED', selesai: 'COMPLETED', dikirim: 'IN_TRANSIT', proses: 'AWAITING_SHIPMENT' };   // untuk data lama tanpa status asli
let liveTimer = null, liveSeen = new Set(), liveFirst = true;
export const stopLive = () => { if (liveTimer) clearInterval(liveTimer); liveTimer = null; };
function liveCard() {
  return `<div class="card" id="live"><div class="ch"><h3><span class="livedot off" id="liveDot"></span>Pesanan hari ini</h3><span class="mut small" id="liveStamp">memuat…</span></div>
    <div class="grid g3 stack"><div><div class="kl"><span>Pesanan terjual</span></div><div class="big" id="liveN">-</div><div class="mut small" id="liveAll"></div></div>
      <div><div class="kl"><span>Omzet</span></div><div class="big" id="liveRp">-</div></div>
      <div><div class="kl"><span>Status di TikTok</span></div><div class="lchips" id="liveSt"></div></div></div>
    <div class="rows" id="liveRows" style="margin-top:12px"></div><p class="small mut" id="liveNote" style="margin:8px 0 0"></p></div>`;
}
function paintLive(d) {
  const rows = d.latest || [], ps = Object.entries(d.perStatus || {}).sort((a, b) => b[1] - a[1]);
  $('#liveN').textContent = num(d.count); $('#liveRp').textContent = rp(d.omzet);
  $('#liveAll').textContent = d.semua != null ? `dari ${num(d.semua)} pesanan di TikTok${d.batal ? ` (${num(d.batal)} batal` : ''}${d.sampel ? `${d.batal ? ', ' : ' ('}${num(d.sampel)} sampel` : ''}${d.batal || d.sampel ? ')' : ''}` : '';
  $('#liveSt').innerHTML = ps.map(([k, v]) => `<span class="badge ${(PS[k] || ['', ''])[1]}">${(PS[k] || [k])[0]} ${num(v)}</span>`).join(' ') || '<span class="mut small">belum ada</span>';
  $('#liveRows').innerHTML = rows.length ? rows.slice(0, 6).map(o => {
    const it = o.items || [], first = it[0], more = it.length - 1, qty = it.reduce((a, i) => a + Number(i.qty || 0), 0), st = PS[o.pstatus || LEG[o.status]] || [o.status, ''];
    const fresh = !liveFirst && !liveSeen.has(o.order_no);
    return `<div class="row3 lrow${fresh ? ' flash' : ''}"><div class="rn"><b>${pfDot(o.platform)}${esc(first ? first.name : 'Pesanan ' + o.order_no)}${more > 0 ? ` <span class="mut">+${more} lainnya</span>` : ''}</b><span class="sub">${esc(o.shop)} · ${o.ordered_at ? jam(o.ordered_at) + ' WIB' : tgl(o.day)}${o.is_sample ? ' · sampel' : ''}</span></div><div class="rv"><span>${num(qty)} barang</span><b>${rp(o.gross)}</b></div><div class="rv"><span>&nbsp;</span>${badge(st[0], st[1])}</div></div>`;
  }).join('') : empty('Belum ada pesanan hari ini atau kemarin.');
  rows.forEach(o => liveSeen.add(o.order_no)); liveFirst = false;
  const upd = d.refreshedAt || d.webhookAt, wh = d.webhookAt && Date.now() - Date.parse(d.webhookAt) < 24 * 3600e3;
  $('#liveStamp').textContent = 'diperbarui ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
  $('#liveDot').className = 'livedot' + (upd && Date.now() - Date.parse(upd) < 5 * 60e3 ? '' : ' off');
  $('#liveNote').textContent = wh ? `Webhook TikTok aktif (terakhir ${jam(d.webhookAt)} WIB): pesanan baru muncul dalam hitungan detik.` : 'Pesanan baru terlihat dalam ±1 menit selama halaman ini terbuka.';
}
export function startLive() {
  stopLive(); liveSeen = new Set(); liveFirst = true;
  const tick = async () => {
    if (!$('#live')) return stopLive();   // halaman sudah berganti
    if (document.hidden) return;
    try { paintLive(await api(`/api/live?platform=${S.f.platform}&shop=${S.f.shop || 0}`)); }
    catch { const el = $('#liveStamp'); if (el) el.textContent = 'terputus, mencoba lagi…'; }
  };
  tick(); liveTimer = setInterval(tick, 8000);
}

function checklist(steps) {
  if (!steps.length || steps.every(s => s.done)) return '';
  const done = steps.filter(s => s.done).length;
  const next = steps.find(s => !s.done);
  return `<details class="card fold" ${done < 2 ? 'open' : ''}><summary><b>Panduan mulai</b> <span class="mut small">${done} dari ${steps.length} selesai${next ? ' · berikutnya: ' + esc(next.label) : ''}</span></summary><div style="padding:0 16px 14px"><div class="bar"><i style="width:${done / steps.length * 100}%"></i></div>
    <ul class="steps">${steps.map(s => `<li class="${s.done ? 'done' : ''}"><span class="sk">${s.done ? ic('check', 14) : ''}</span><span class="sl">${esc(s.label)}${s.hint ? `<span class="mut small"> · ${esc(s.hint)}</span>` : ''}</span>${s.done ? '' : `<a class="btn sm" href="${s.link}">Buka</a>`}</li>`).join('')}</ul></div></details>`;
}

// Yang perlu dikerjakan SEKARANG (tidak bergantung pada rentang tanggal di bawah): pesanan yang belum dikirim menurut umurnya, dan stok yang diperkirakan habis.
function opsCards(o) {
  if (!o || (!o.kirim.total && !o.stok.length)) return '';
  const k = o.kirim, tone = h => (h == null ? 'info' : h <= 3 ? 'bad' : h <= 7 ? 'warn' : 'info');
  const kirim = k.total ? `<div class="card"><div class="ch"><h3>Belum dikirim</h3><a class="btn sm" href="#/pesanan">Buka Pesanan</a></div>
      <div class="opsn"${cnt(k.total, 'num')}>${num(k.total)}</div><p class="small mut" style="margin:2px 0 10px">pesanan menunggu diserahkan ke kurir${k.tertuaJam >= 24 ? ` · yang tertua ${num(k.tertuaJam)} jam` : ''}</p>
      <div class="lchips">${[['Kurang dari 12 jam', k.kurang12, ''], ['12–24 jam', k.jam12_24, 'info'], ['24–48 jam', k.jam24_48, 'warn'], ['Lebih dari 48 jam', k.lebih48, 'bad']].filter(x => x[1]).map(([l, n, t]) => badge(`${l}: ${num(n)}`, t)).join(' ')}</div>
      ${k.jam24_48 + k.lebih48 ? '<p class="small mut" style="margin:10px 0 0">Pesanan yang terlalu lama belum dikirim berisiko dibatalkan otomatis atau mengurangi skor toko. Utamakan yang tertua.</p>' : ''}</div>` : '';
  const stok = o.stok.length ? `<div class="card"><div class="ch"><h3>Stok diperkirakan habis</h3><a class="btn sm" href="#/produk">Buka Produk</a></div>
      <div class="rows">${o.stok.slice(0, 5).map(s => `<div class="row3"><div class="rn"><b title="${esc(s.nama)}">${esc(dn(s.nama))}</b><span class="sub">sisa ${num(s.stok)} pcs${s.perHari ? ` · terjual ±${dec(s.perHari, 1)}/hari` : ''}</span></div><div class="rv"><span>Perkiraan habis</span><b>${s.stok <= 0 ? 'sudah habis' : s.hariHabis == null ? 'di bawah batas' : '±' + num(Math.max(1, Math.round(s.hariHabis))) + ' hari'}</b></div><div>${badge(s.stok <= 0 ? 'Restok' : s.hariHabis != null && s.hariHabis <= 7 ? 'Segera' : 'Pantau', s.stok <= 0 ? 'bad' : tone(s.hariHabis))}</div></div>`).join('')}</div>
      <p class="small mut" style="margin:8px 0 0">Perkiraan = stok ÷ rata-rata terjual per hari (14 hari terakhir). Ini estimasi; promo atau lonjakan penjualan bisa mempercepat.</p></div>` : '';
  return `<div class="grid ${kirim && stok ? 'g2' : ''}">${kirim}${stok}</div>`;
}

export async function pageHome() {
  const [d, st, ops] = await Promise.all([api('/api/home' + qs()), api('/api/setup-status').catch(() => ({ steps: [] })), api(`/api/operasi?platform=${S.f.platform}&shop=${S.f.shop || 0}`).catch(() => null)]);
  const t = d.totals, dl = d.delta, a = d.advice, r = range();
  const shops = [...d.byShop].sort((x, y) => y.cair - x.cair).slice(0, 5), belum = labaBelumBisa(t);
  const lv = { bahaya: ['Segera', 'bad'], perhatian: ['Perlu dicek', 'warn'], info: ['Info', 'info'] };
  const sIcon = { sehat: 'check', waspada: 'warn', bahaya: 'warn' }[a.status];
  return head('Ringkasan', 'grid', `${tgl(r.from)} s/d ${tgl(r.to)}`) + `
  ${liveCard()}
  ${checklist(st.steps)}
  ${opsCards(ops)}
  <div class="status s-${a.status}"><span class="si">${ic(sIcon, 18)}</span><div><b>${esc(a.headline)}</b><ul>${a.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div></div>
  <div class="grid g4">
    ${kpi('Omzet pesanan', rpS(t.omzet), `${num(t.pesanan)} pesanan terjual`, dl.omzet, { icon: 'cart', full: rp(t.omzet), to: t.omzet, k: 'rpS' })}
    ${kpi('Uang sudah cair', rpS(t.cair), 'masuk ke saldo', dl.cair, { icon: 'wallet', full: rp(t.cair), to: t.cair, k: 'rpS' })}
    ${belum ? kpi('Laba bersih', '—', 'isi modal produk dulu', null, { icon: 'up' }) : kpi('Laba bersih', rpS(t.laba), t.hppKosong ? 'sebagian modal masih kosong' : `${pctS(t.margin)} dari uang cair`, dl.laba, { icon: 'up', cls: t.laba < 0 ? 'down' : '', full: rp(t.laba) })}
    ${kpi('Biaya iklan', rpS(t.iklan), t.roas != null ? `ROAS ${dec(t.roas)}x` : t.iklanDipotong ? 'baru terbaca sebagian' : 'belum ada data', dl.iklan, { icon: 'megaphone', inv: true, full: rp(t.iklan) })}
  </div>
  <details class="card fold"><summary>Angka lain</summary><div class="grid g3" style="padding:0 16px 16px">
    ${kpi('Modal barang (HPP)', rpS(t.hpp), t.hppKosong ? `${num(t.hppKosong)} barang belum ada modal` : 'barang yang terjual', null, { icon: 'box', full: rp(t.hpp) })}
    ${kpi('Perkiraan belum cair', t.belumCair == null ? '—' : rpS(t.belumCair), t.belumCair == null ? 'butuh ≥ 20 pesanan yang sudah cair' : `${num(t.belumCairPesanan)} pesanan · rasio cair ${pctS(t.rasioCair)}`, null, { icon: 'clock', full: t.belumCair == null ? '' : rp(t.belumCair) })}
    ${kpi('Sampel kreator', rpS(t.sampel), `${num(t.sampelJumlah)} sampel dikirim`, null, { icon: 'gift', full: rp(t.sampel) })}
  </div></details>
  <div class="card chartcard"><div class="ch"><div><div class="kl"><span>Uang cair</span></div><div class="big">${rp(t.cair)}</div><div class="kd">${deltaLine(dl.cair)}<span class="mut">${tgl(r.from)} – ${tgl(r.to)}</span></div></div></div>
    ${chart(d.series, belum ? { area: 'cair', areaLabel: 'Uang cair' } : { area: 'cair', line: 'laba', areaLabel: 'Uang cair', lineLabel: 'Laba bersih' })}
    <p class="small mut" style="margin:6px 0 0">${belum ? 'Garis laba muncul setelah modal produk diisi.' : 'Hari-hari terakhir bisa terlihat rendah karena uangnya belum cair.'}</p></div>
  <div class="grid g2">
    <div class="card"><div class="ch"><h3>Produk teratas</h3><a class="btn sm" href="#/produk">Semua</a></div>
      <div class="rows">${d.topProducts.map((p, i) => `<a class="row3 lnk" href="#/produk"><div class="rn"><span class="rank">${i + 1}</span><b title="${esc(p.name)}">${esc(dn(p.name))}</b><span class="sub">Terjual ${num(p.qty)}</span></div><div class="rv"><span>Uang cair</span><b>${rpS(p.cair)}</b></div><div class="rv"><span>Laba</span><b class="${!p.tanpaHpp && p.laba < 0 ? 'down' : ''}">${p.tanpaHpp ? '—' : rpS(p.laba)}</b></div></a>`).join('') || empty('Belum ada penjualan.')}</div></div>
    <div class="card"><div class="ch"><h3>Perlu ditindaklanjuti</h3>${a.alertCount > a.todo.length ? `<a class="btn sm" href="#/peringatan">Semua (${a.alertCount})</a>` : ''}</div>
      <div class="rows">${a.todo.map(x => { const L = lv[x.level]; return `<a class="todo" href="${esc(x.link)}"><span class="ti ${L[1]}">${ic(x.icon, 16)}</span><div><b>${esc(x.title)}</b><span class="sub">${esc(x.action)}</span></div>${badge(L[0], L[1])}</a>`; }).join('') || empty('Tidak ada. Semua aman.')}</div></div>
  </div>
  ${shops.length > 1 ? `<div class="card"><div class="ch"><h3>Toko</h3>${can('toko:kelola') || can('data:ubah') ? `<a class="btn sm" href="#/toko">Kelola</a>` : ''}</div>
      <div class="rows">${shops.map(s => `<div class="row3"><div class="rn"><b>${pfDot(s.platform)}${esc(s.name)}</b><span class="sub">${PF[s.platform]}</span></div><div class="rv"><span>Uang cair</span><b>${rpS(s.cair)}</b></div><div class="rv"><span>Laba</span><b>${labaBelumBisa(s) ? '—' : rpS(s.laba)}</b></div></div>`).join('')}</div></div>` : ''}`;
}
const deltaLine = d => d == null || !isFinite(d) ? '' : `<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '-'}${dec(Math.abs(d) * 100, 1)}%</span><span class="dot">·</span>`;
