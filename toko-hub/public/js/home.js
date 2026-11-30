import { $, esc, ic, api, S, can, rp, rpS, num, pctS, tgl, dec, dn, pfDot, PF, range, qs, kpi, chart, head, badge, empty } from './core.js';

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const labaBelumBisa = t => t.hppKosong > 0 && t.hpp === 0;   // modal belum diisi: laba tidak boleh tampil seolah akurat

// ---------- Pesanan realtime ----------
// Server mengisi data dari webhook TikTok (instan) atau, sebagai cadangan, dari penyegaran yang dipicu halaman ini (±1 menit).
// Halaman hanya membaca database tiap 8 detik; pesanan baru disorot sebentar.
const WIB_MS = 7 * 3600e3, jam = iso => (iso ? new Date(Date.parse(iso) + WIB_MS).toISOString().slice(11, 16) : '');
const LST = { proses: ['Diproses', 'warn'], dikirim: ['Dikirim', 'info'], selesai: ['Selesai', 'ok'], batal: ['Batal', 'bad'] };
let liveTimer = null, liveSeen = new Set(), liveFirst = true;
export const stopLive = () => { if (liveTimer) clearInterval(liveTimer); liveTimer = null; };
function liveCard() {
  return `<div class="card" id="live"><div class="ch"><h3><span class="livedot off" id="liveDot"></span>Pesanan realtime</h3><span class="mut small" id="liveStamp">memuat…</span></div>
    <div class="grid g3"><div><div class="kl"><span>Pesanan hari ini</span></div><div class="big" id="liveN">-</div></div>
      <div><div class="kl"><span>Omzet hari ini</span></div><div class="big" id="liveRp">-</div></div>
      <div><div class="kl"><span>Status pesanan</span></div><div class="lchips" id="liveSt"></div></div></div>
    <div class="rows" id="liveRows" style="margin-top:12px"></div><p class="small mut" id="liveNote" style="margin:8px 0 0"></p></div>`;
}
function paintLive(d) {
  const by = d.byStatus || {}, rows = d.latest || [];
  $('#liveN').textContent = num(d.count); $('#liveRp').textContent = rp(d.omzet);
  $('#liveSt').innerHTML = ['proses', 'dikirim', 'selesai', 'batal'].map(k => `<span class="badge ${LST[k][1]}">${LST[k][0]} ${num(by[k] || 0)}</span>`).join(' ');
  $('#liveRows').innerHTML = rows.length ? rows.map(o => {
    const it = o.items || [], first = it[0], more = it.length - 1, qty = it.reduce((a, i) => a + Number(i.qty || 0), 0), st = LST[o.status] || [o.status, ''];
    const fresh = !liveFirst && !liveSeen.has(o.order_no);
    return `<div class="row3 lrow${fresh ? ' flash' : ''}"><div class="rn"><b>${pfDot(o.platform)}${esc(first ? first.name : 'Pesanan ' + o.order_no)}${more > 0 ? ` <span class="mut">+${more} lainnya</span>` : ''}</b><span class="sub">${esc(o.shop)} · ${o.ordered_at ? jam(o.ordered_at) + ' WIB' : tgl(o.day)} · #${esc(String(o.order_no).slice(-6))}</span></div><div class="rv"><span>${num(qty)} barang</span><b>${rp(o.gross)}</b></div><div class="rv"><span>&nbsp;</span>${badge(st[0], st[1])}</div></div>`;
  }).join('') : empty('Belum ada pesanan hari ini atau kemarin.');
  rows.forEach(o => liveSeen.add(o.order_no)); liveFirst = false;
  const upd = d.refreshedAt || d.webhookAt, wh = d.webhookAt && Date.now() - Date.parse(d.webhookAt) < 24 * 3600e3;
  $('#liveStamp').textContent = 'diperbarui ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
  $('#liveDot').className = 'livedot' + (upd && Date.now() - Date.parse(upd) < 5 * 60e3 ? '' : ' off');
  $('#liveNote').textContent = wh ? `Webhook TikTok aktif (terakhir ${jam(d.webhookAt)} WIB): pesanan baru muncul dalam hitungan detik.` : 'Webhook TikTok belum menerima kabar: pesanan baru terlihat dalam ±1 menit selama halaman ini terbuka.';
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

function calendar(series, today, netral) {
  const [y, m] = today.split('-').map(Number), lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const by = Object.fromEntries(series.map(d => [d.day, d]));
  let cells = ['S', 'S', 'R', 'K', 'J', 'S', 'M'].map(x => `<span class="h">${x}</span>`).join('') + '<span></span>'.repeat(lead);
  for (let d = 1; d <= n; d++) {
    const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, s = by[key];
    const cls = key === today ? 'today' : key > today ? 'fut' : s && s.cair > 0 ? (netral ? 'up' : s.laba >= 0 ? 'up' : 'dn') : '';
    cells += `<span class="d ${cls}" ${s && s.cair > 0 ? `title="${tgl(key)}&#10;Uang cair ${rp(s.cair)}${netral ? '' : '&#10;Laba ' + rp(s.laba)}"` : ''}>${d}</span>`;
  }
  return `<div class="card cal"><h3>${BULAN[m - 1]} ${y}</h3><div class="calg">${cells}</div><div class="legend2">${netral ? '<span><i class="g"></i>Ada uang cair</span>' : '<span><i class="g"></i>Untung</span><span><i class="r"></i>Rugi</span>'}<span><i class="t"></i>Hari ini</span></div></div>`;
}

function checklist(steps) {
  if (!steps.length || steps.every(s => s.done)) return '';
  const done = steps.filter(s => s.done).length;
  return `<div class="card"><div class="ch"><h3>Panduan mulai</h3><span class="mut small">${done} dari ${steps.length} selesai</span></div><div class="bar"><i style="width:${done / steps.length * 100}%"></i></div>
    <ul class="steps">${steps.map(s => `<li class="${s.done ? 'done' : ''}"><span class="sk">${s.done ? ic('check', 14) : ''}</span><span class="sl">${esc(s.label)}${s.hint ? `<span class="mut small"> · ${esc(s.hint)}</span>` : ''}</span>${s.done ? '' : `<a class="btn sm" href="${s.link}">Buka</a>`}</li>`).join('')}</ul></div>`;
}

export async function pageHome() {
  const t0 = S.me.today, mq = `?from=${t0.slice(0, 8)}01&to=${t0}&platform=${S.f.platform}&shop=${S.f.shop || 0}`;
  const [d, cal, st] = await Promise.all([api('/api/home' + qs()), api('/api/daily' + mq), api('/api/setup-status').catch(() => ({ steps: [] }))]);
  const t = d.totals, dl = d.delta, a = d.advice, r = range();
  const shops = [...d.byShop].sort((x, y) => y.cair - x.cair).slice(0, 5), belum = labaBelumBisa(t);
  const lv = { bahaya: ['Segera', 'bad'], perhatian: ['Perlu dicek', 'warn'], info: ['Info', 'info'] };
  const sIcon = { sehat: 'check', waspada: 'warn', bahaya: 'warn' }[a.status];
  return head('Ringkasan', 'grid', `${tgl(r.from)} s/d ${tgl(r.to)}`) + `
  ${liveCard()}
  ${checklist(st.steps)}
  <div class="status s-${a.status}"><span class="si">${ic(sIcon, 18)}</span><div><b>${esc(a.headline)}</b><ul>${a.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div></div>
  <div class="grid g3">
    ${kpi('Uang sudah cair', rpS(t.cair), 'masuk ke saldo', dl.cair, { icon: 'wallet', full: rp(t.cair) })}
    ${belum ? kpi('Laba bersih', '—', 'isi modal produk dulu', null, { icon: 'up' }) : kpi('Laba bersih', rpS(t.laba), t.hppKosong ? 'masih terlalu tinggi: sebagian modal kosong' : `${pctS(t.margin)} dari uang cair`, dl.laba, { icon: 'up', cls: t.laba < 0 ? 'down' : '', full: rp(t.laba) })}
    ${kpi('Omzet pesanan', rpS(t.omzet), `${num(t.pesanan)} pesanan`, dl.omzet, { icon: 'cart', full: rp(t.omzet) })}
    ${kpi('Biaya iklan', rpS(t.iklan), t.roas != null ? `ROAS ${dec(t.roas)}x` : t.iklanDipotong ? 'baru terbaca sebagian' : 'belum ada data', dl.iklan, { icon: 'megaphone', inv: true, full: rp(t.iklan) })}
    ${kpi('Modal barang (HPP)', rpS(t.hpp), t.hppKosong ? `${num(t.hppKosong)} barang belum ada modal` : 'barang yang terjual', null, { icon: 'box', full: rp(t.hpp) })}
    ${kpi('Perkiraan belum cair', rpS(t.belumCair), `${num(t.belumCairPesanan)} pesanan diproses`, null, { icon: 'clock', full: rp(t.belumCair) })}
  </div>
  <div class="card chartcard"><div class="ch"><div><div class="kl"><span>Uang cair</span></div><div class="big">${rp(t.cair)}</div><div class="kd">${deltaLine(dl.cair)}<span class="mut">${tgl(r.from)} – ${tgl(r.to)}</span></div></div></div>
    ${chart(d.series, belum ? { area: 'cair', areaLabel: 'Uang cair' } : { area: 'cair', line: 'laba', areaLabel: 'Uang cair', lineLabel: 'Laba bersih' })}
    <p class="small mut" style="margin:6px 0 0">${belum ? 'Garis laba muncul setelah modal produk diisi.' : 'Hari-hari terakhir bisa terlihat rendah karena uangnya belum cair.'}</p></div>
  <div class="grid g2">
    <div class="card"><div class="ch"><h3>Toko</h3>${can('toko:kelola') || can('data:ubah') ? `<a class="btn sm" href="#/toko">Kelola</a>` : ''}</div>
      <div class="rows">${shops.map(s => `<div class="row3"><div class="rn"><b>${pfDot(s.platform)}${esc(s.name)}</b><span class="sub">${PF[s.platform]} · ROAS ${s.roas != null ? dec(s.roas) + 'x' : '-'}</span></div><div class="rv"><span>Uang cair</span><b>${rpS(s.cair)}</b></div><div class="rv"><span>Laba</span><b>${labaBelumBisa(s) ? '—' : rpS(s.laba)}</b></div></div>`).join('') || empty('Belum ada toko.')}</div></div>
    <div class="card"><div class="ch"><h3>Produk teratas</h3><a class="btn sm" href="#/produk">Semua</a></div>
      <div class="rows">${d.topProducts.map((p, i) => `<a class="row3 lnk" href="#/produk"><div class="rn"><span class="rank">${i + 1}</span><b title="${esc(p.name)}">${esc(dn(p.name))}</b><span class="sub">Terjual ${num(p.qty)}</span></div><div class="rv"><span>Uang cair</span><b>${rpS(p.cair)}</b></div><div class="rv"><span>Laba</span><b class="${!p.tanpaHpp && p.laba < 0 ? 'down' : ''}">${p.tanpaHpp ? '—' : rpS(p.laba)}</b></div></a>`).join('') || empty('Belum ada data')}</div></div>
  </div>
  <div class="grid g2">
    ${calendar(cal.series, t0, belum)}
    <div class="card"><div class="ch"><h3>Perlu ditindaklanjuti</h3>${a.alertCount > a.todo.length ? `<a class="btn sm" href="#/peringatan">Semua (${a.alertCount})</a>` : ''}</div>
      <div class="rows">${a.todo.map(x => { const L = lv[x.level]; return `<a class="todo" href="${esc(x.link)}"><span class="ti ${L[1]}">${ic(x.icon, 16)}</span><div><b>${esc(x.title)}</b><span class="sub">${esc(x.action)}</span></div>${badge(L[0], L[1])}</a>`; }).join('') || empty('Tidak ada. Semua aman.')}</div></div>
  </div>`;
}
const deltaLine = d => d == null || !isFinite(d) ? '' : `<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '-'}${dec(Math.abs(d) * 100, 1)}%</span><span class="dot">·</span>`;
