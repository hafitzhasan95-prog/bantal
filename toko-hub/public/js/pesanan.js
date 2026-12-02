// Halaman Pesanan harian: status pesanan, pembatalan, untung/rugi per pesanan, asal pesanan, pembeli lama, dan tren produk.
// Server menghitung semuanya (lib/pesanan.js); halaman ini hanya menampilkan. Untuk hari ini, halaman membaca ulang tiap 10 detik (data masuk lewat webhook TikTok / penyegaran cadangan).
import { $, esc, ic, api, S, can, rp, rpS, num, pctS, tgl, dec, pfDot, head, badge, empty, kpi } from './core.js';
import { donut } from './charts.js';

const WIB_MS = 7 * 3600e3, jam = iso => (iso ? new Date(Date.parse(iso) + WIB_MS).toISOString().slice(11, 16) : '');
const addD = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const STATUS = {   // nama status mengikuti status asli TikTok
  UNPAID: ['Belum dibayar', 'warn'], AWAITING_SHIPMENT: ['Perlu dikirim', 'warn'], ON_HOLD: ['Ditahan', 'warn'], PARTIALLY_SHIPPING: ['Dikirim sebagian', 'info'],
  AWAITING_COLLECTION: ['Menunggu kurir', 'info'], IN_TRANSIT: ['Dalam pengiriman', 'info'], DELIVERED: ['Terkirim', 'ok'], COMPLETED: ['Selesai', 'ok'], CANCELLED: ['Dibatalkan', 'bad'],
};
const KAT = { belumDibayar: ['Belum dibayar', 'warn'], belumDiproses: ['Belum diproses', 'warn'], diproses: ['Diproses / dikirim', 'info'], batal: ['Dibatalkan', 'bad'] };
const RINCI = { komisi_platform: 'Komisi platform', layanan_lain: 'Biaya layanan & program (termasuk komisi dinamis)', pajak: 'Pajak (PPh dll.)', ongkir: 'Ongkir bersih', komisi_afiliasi: 'Komisi kreator', biaya_platform_estimasi: 'Biaya platform (estimasi)' };
const P = { day: null, limit: 60, seen: new Set(), first: true, timer: null, last: null, open: new Set() };
export const stopPesanan = () => { if (P.timer) clearInterval(P.timer); P.timer = null; };
const WHY = o => { const t = String(o.tanpaUntung || ''); return /sampel/.test(t) ? 'sampel' : /dibatalkan|belum dibayar/.test(t) ? '' : /modal/.test(t) ? 'modal kosong' : /biaya/.test(t) ? 'biaya belum ada' : t; };
const stOf = o => STATUS[String(o.pstatus || '').toUpperCase()] || KAT[o.kategori] || ['-', ''];

const tiles = d => {
  const s = d.ringkas, up = s.untung >= 0, kirim = (d.perStatus.AWAITING_SHIPMENT || 0) + (d.perStatus.ON_HOLD || 0);
  return `<div class="grid g4">
    ${kpi('Pesanan terjual', num(s.pesananJual), 'tidak termasuk batal, belum dibayar, sampel', null, { icon: 'cart', to: s.pesananJual, k: 'num' })}
    ${kpi('Omzet', rpS(s.omzet), 'harga barang setelah diskon penjual', null, { icon: 'wallet', full: rp(s.omzet), to: s.omzet, k: 'rpS' })}
    ${s.untungDihitung > 0 ? kpi('Untung / rugi', rpS(s.untung), `${num(s.untungDihitung)} dari ${num(s.pesananJual)} pesanan${s.untungEstimasi ? ` · ${num(s.untungEstimasi)} estimasi` : ''}`, null, { icon: 'up', cls: up ? '' : 'down', full: rp(s.untung) })
      : kpi('Untung / rugi', '—', s.tanpaModal ? 'isi modal produk (HPP) dulu' : 'belum ada pesanan yang bisa dihitung', null, { icon: 'up' })}
    ${kpi('Perlu dikirim', num(kirim), kirim ? 'belum diserahkan ke kurir' : 'tidak ada yang menunggu', null, { icon: 'clock', cls: kirim > 0 ? 'down' : '' })}
  </div>`;
};

// Rincian yang menjelaskan SEMUA angka: jumlah di TikTok -> yang tidak dihitung sebagai penjualan -> terjual. Dan tombol cek langsung ke TikTok.
const recon = d => {
  const s = d.ringkas, ps = Object.entries(d.perStatus || {}).sort((a, b) => b[1] - a[1]);
  const seg = (n, label, cls = '') => `<div class="${cls}"><b>${num(n)}</b><span>${label}</span></div>`;
  const flow = [seg(s.total, 'pesanan di TikTok'), seg(s.batal, 'dibatalkan'), ...(s.belumDibayar ? [seg(s.belumDibayar, 'belum dibayar')] : []), ...(s.sampelAktif ? [seg(s.sampelAktif, 'sampel')] : []), seg(s.pesananJual, 'terjual', 'hi')];
  const ops = flow.map((x, i) => i === 0 ? x : i === flow.length - 1 ? `<i>=</i>${x}` : `<i>−</i>${x}`).join('');
  const bt = d.batal.pihak.map(p => `${esc(p.pihak)} ${p.jumlah}`).join(' · ');
  return `<div class="card recon"><div class="ch"><h3>Cocok dengan TikTok</h3>${can('toko:kelola') ? `<button class="btn sm" id="pCek">${ic('check', 14)} Cek langsung ke TikTok</button>` : ''}</div>
    <div class="rflow">${ops}</div>
    <div class="lchips" style="margin-top:12px">${ps.map(([k, v]) => badge(`${(STATUS[k] || [k])[0]} ${num(v)}`, (STATUS[k] || ['', ''])[1])).join(' ')}</div>
    ${bt ? `<p class="mut small" style="margin:8px 0 0">Dibatalkan oleh: ${bt}.</p>` : ''}
    <div id="pCekOut"></div></div>`;
};

const notes = d => {
  const s = d.ringkas, n = [];
  n.push(d.rate
    ? `Untung per pesanan = uang yang cair dari TikTok (sudah dipotong semua biaya) − modal (HPP) − alokasi iklan. Pesanan yang <b>belum cair</b> memakai <b>estimasi</b>: ${pctS(d.rate.persenBiaya)} dari harga + ongkir rata-rata ${rp(d.rate.ongkirRata)} + komisi kreator (rata-rata dari ${num(d.rate.n)} pesanan cair, 60 hari terakhir).`
    : 'Biaya pesanan yang <b>belum cair</b> baru bisa diestimasi setelah ada minimal 20 pesanan yang sudah cair; sampai itu, untung hanya tampil untuk pesanan yang sudah cair.');
  if (s.tanpaModal) n.push(`<b>${num(s.tanpaModal)} pesanan</b> belum bisa dihitung untungnya karena modal (HPP) produknya belum diisi. <a href="#/toko">Isi modal di menu Toko</a>; nama produk mengikuti judul etalase + varian yang dipesan.`);
  n.push('Iklan belum bisa dipisahkan dari pesanan organik, jadi kolom Asal hanya membedakan pesanan dari <b>kreator (afiliator)</b> dan <b>lainnya</b>.');
  return `<details class="card fold"><summary>Catatan & definisi</summary>${n.map(t => `<p class="small">${t}</p>`).join('')}</details>`;
};

const batalCard = d => !d.batal.total ? '' : `<div class="card"><div class="ch"><h3>Pesanan dibatalkan</h3><span class="mut small">${num(d.batal.total)} pesanan</span></div>
  <div class="lchips">${d.batal.pihak.map(p => badge(`${esc(p.pihak)} ${p.jumlah}`, p.pihak === 'Pembeli' ? 'warn' : p.pihak === 'Penjual' ? 'bad' : 'info')).join(' ')}</div>
  <div class="rows" style="margin-top:10px">${d.batal.alasan.map(a => `<div class="row3"><div class="rn"><b>${esc(a.alasan)}</b><span class="sub">${esc(a.pihak)}</span></div><div class="rv"><span>Pesanan</span><b>${num(a.jumlah)}</b></div><div></div></div>`).join('')}</div></div>`;

const line = (l, v, cls = '') => `<div class="ln"><span class="mut">${l}</span><b class="${cls}">${v}</b></div>`;
const detail = o => {
  const est = !o.biayaAktual;
  const rinci = o.rinci ? Object.entries(o.rinci).filter(([k, v]) => v).map(([k, v]) => line(RINCI[k] || k, '−' + rp(v))).join('') : '';
  return `<tr class="det" hidden data-d="${o.id}"><td colspan="5"><div class="pdet">
    <div><h4>Barang</h4>${o.barang.map(b => line(`${esc(b.nama)} ×${num(b.qty)}`, rp(b.harga * b.qty))).join('') || '<span class="mut small">Rincian barang belum ada</span>'}
      ${o.hargaCoret && o.hargaCoret > o.harga ? line('Harga sebelum diskon penjual', rp(o.hargaCoret)) : ''}${line('Harga jual', rp(o.harga), 'b')}</div>
    <div><h4>Biaya marketplace ${o.biaya == null ? '' : est ? badge('estimasi', 'warn') : badge('aktual', 'ok')}</h4>${rinci || '<span class="mut small">Belum ada rincian biaya</span>'}${o.biaya != null ? line('Total biaya', '−' + rp(o.biaya), 'b') : ''}</div>
    <div><h4>Hasil</h4>${o.diterima != null ? line(est ? 'Diterima (estimasi)' : 'Uang cair', rp(o.diterima)) : ''}${o.modal != null ? line('Modal (HPP)', '−' + rp(o.modal)) : '<span class="mut small">Modal (HPP) belum diisi</span>'}
      ${o.iklan ? line('Alokasi iklan', '−' + rp(o.iklan)) : ''}${o.untung != null ? line(o.untung >= 0 ? 'Untung' : 'Rugi', rp(o.untung), o.untung >= 0 ? 'up' : 'down') : `<span class="mut small">${esc(o.tanpaUntung || '')}</span>`}</div>
    <div><h4>Info</h4>${line('No. pesanan', '#' + esc(String(o.no).slice(-10)))}${o.cod ? line('Pembayaran', 'COD (bayar di tempat)') : ''}${o.kategori === 'batal' ? line('Dibatalkan oleh', esc(o.batalOleh || '-')) + line('Alasan', esc(o.alasan || '-')) : ''}</div>
  </div></td></tr>`;
};
const row = o => {
  const first = o.barang[0], more = o.barang.length - 1, [stT, stTone] = stOf(o), fresh = !P.first && !P.seen.has(o.id);
  const asal = o.sumber.tipe === 'affiliator' ? `${badge('Kreator', 'info')}<span class="sub">${esc(o.sumber.kreator || '')}</span>` : `<span class="mut small" title="Iklan belum bisa dipisahkan dari organik">Organik / iklan</span>`;
  const beli = o.pembeli ? `${badge(o.pembeli.tipe === 'repeat' ? 'Pembeli lama' : 'Pembeli baru', o.pembeli.tipe === 'repeat' ? 'ok' : 'info')}<span class="sub">#${esc(o.pembeli.kode)}${o.pembeli.ke > 1 ? ` · pesanan ke-${o.pembeli.ke}` : ''}</span>` : '<span class="mut">-</span>';
  const u = o.untung != null ? `<b class="${o.untung >= 0 ? 'up' : 'down'}">${o.untung >= 0 ? '' : '−'}${rp(Math.abs(o.untung))}</b><span class="sub">${o.estimasi ? 'estimasi' : 'aktual'}</span>` : `<span class="mut small">${esc(WHY(o) || '-')}</span>`;
  return `<tr class="po${fresh ? ' flash' : ''}" data-o="${o.id}"><td class="nowrap">${o.waktu ? jam(o.waktu) : tgl(o.tgl)}</td>
    <td><b class="pn">${pfDot(o.platform)}${esc(first ? first.nama : 'Pesanan #' + o.no)}${more > 0 ? ` <span class="mut">+${more}</span>` : ''}</b><span class="sub">×${num(o.qty)} · ${esc(o.toko)}${o.cod ? ' · COD' : ''}${o.sampel ? ' · sampel' : ''}${o.sumber.tipe === 'affiliator' ? ' · kreator ' + esc(o.sumber.kreator || '') : ''}${o.pembeli && o.pembeli.tipe === 'repeat' ? ' · pembeli lama' : ''}</span>
      <span class="sub mo">${esc(stT)}${o.harga ? ' · ' + rp(o.harga) : ''}${o.untung != null ? `${o.harga ? ' · ' : ''}<b class="${o.untung >= 0 ? 'up' : 'down'}">${o.untung >= 0 ? 'untung ' : 'rugi '}${rp(Math.abs(o.untung))}</b>${o.estimasi ? ' (est.)' : ''}` : ''}</span></td>
    <td>${badge(stT, stTone)}</td><td class="n">${o.harga ? rp(o.harga) : '<span class="mut">-</span>'}</td><td class="n">${u}</td></tr>${detail(o)}`;
};
const tabel = d => {
  const rows = d.pesanan.slice(0, P.limit);
  return `<div class="card"><div class="ch"><h3>Rincian pesanan</h3><span class="mut small">${num(d.pesanan.length)} pesanan · klik baris untuk rincian biaya</span></div>
    ${rows.length ? `<div class="tw"><table class="ptbl"><thead><tr><th>Jam</th><th>Pesanan</th><th>Status</th><th class="n">Harga jual</th><th class="n">Untung / rugi</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>
      ${d.pesanan.length > P.limit ? `<div class="actions" style="margin-top:10px"><button class="btn" id="pMore">Tampilkan ${Math.min(60, d.pesanan.length - P.limit)} lagi</button></div>` : ''}` : empty('Belum ada pesanan pada hari ini.')}</div>`;
};
const pembeliCard = d => {
  const b = d.pembeli, a = d.sumber, tot = a.affiliator.n + a.lainnya.n;
  return `<div class="grid g2"><div class="card"><div class="ch"><h3>Asal pesanan</h3></div>
      <div class="rows"><div class="row3"><div class="rn"><b>${badge('Kreator', 'info')} Lewat kreator (afiliator)</b><span class="sub">${tot ? pctS(a.affiliator.n / tot) : '-'} dari penjualan</span></div><div class="rv"><span>Pesanan</span><b>${num(a.affiliator.n)}</b></div><div class="rv"><span>Omzet</span><b>${rpS(a.affiliator.omzet)}</b></div></div>
        <div class="row3"><div class="rn"><b>Organik / iklan</b><span class="sub">iklan belum bisa dipisahkan</span></div><div class="rv"><span>Pesanan</span><b>${num(a.lainnya.n)}</b></div><div class="rv"><span>Omzet</span><b>${rpS(a.lainnya.omzet)}</b></div></div></div></div>
    <div class="card"><div class="ch"><h3>Pembeli baru vs lama</h3><span class="mut small">pesanan hari ini · riwayat 90 hari</span></div>
      ${b.baru + b.repeat ? `<div class="dsplit">${donut([{ l: 'Pembeli baru', v: b.baru, c: 'c1' }, { l: 'Pembeli lama', v: b.repeat, c: 'c2' }], { size: 112, center: Math.round(b.persenBaru * 100) + '%', sub: 'pembeli baru' })}
        <div class="kv2"><div class="ln"><span><i class="dot-k c1"></i>Pembeli baru</span><b>${num(b.baru)} pesanan · ${pctS(b.persenBaru)}</b></div><div class="ln"><span><i class="dot-k c2"></i>Pembeli lama</span><b>${num(b.repeat)} pesanan · ${pctS(b.persenRepeat)}</b></div>
          ${b.tidakDiketahui ? `<div class="ln"><span class="mut">Tanpa data pembeli</span><b>${num(b.tidakDiketahui)}</b></div>` : ''}</div></div>
        <p class="small mut" style="margin:8px 0 0">Baru = belum pernah membeli di hari-hari sebelumnya. Sama dengan menu <a href="#/laporan">Laporan</a>.</p>` : `<p class="mut small">Belum ada pesanan dengan data pembeli hari ini.</p>${b.tidakDiketahui ? `<div class="lchips">${badge(`Tanpa data pembeli ${b.tidakDiketahui}`, '')}</div>` : ''}`}
      <p class="small mut" style="margin:10px 0 6px">${b.total90 ? `${num(b.repeat90)} dari ${num(b.total90)} pembeli (${pctS(b.tingkatRepeat90)}) membeli 2 kali atau lebih dalam 90 hari.` : 'Belum ada data pembeli.'}</p>
      ${b.top.length ? `<div class="tw"><table style="min-width:0"><thead><tr><th>Pembeli</th><th class="n">Pesanan</th><th class="n">Omzet</th><th>Terakhir</th></tr></thead><tbody>${b.top.slice(0, 8).map(x => `<tr><td>#${esc(x.kode)}</td><td class="n">${num(x.pesanan)}</td><td class="n">${rp(x.omzet)}</td><td>${tgl(x.terakhir)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="small mut" style="margin:8px 0 0">Nama pembeli tidak disimpan; hanya kode acak satu arah.</p></div></div>`;
};
const produkCard = d => `<div class="card"><div class="ch"><h3>Produk: laris, turun, stabil</h3><span class="mut small">7 hari terakhir dibanding 7 hari sebelumnya</span></div>
  ${d.heroPerluModal ? `<div class="note" style="margin-bottom:10px">${ic('bulb', 16)}<div>Produk <b>hero</b> (kontribusi terbesar setelah modal) hanya bisa ditentukan untuk produk yang modalnya sudah diisi. <a href="#/toko">Isi modal produk</a>.</div></div>` : ''}
  ${d.produk.length ? `<div class="tw"><table><thead><tr><th>Produk (judul · varian)</th><th class="n">Terjual 7 hari</th><th class="n">7 hari sebelumnya</th><th class="n">Perubahan</th><th class="n">Omzet 7 hari</th><th class="n">Kontribusi*</th><th>Tren</th></tr></thead><tbody>
  ${d.produk.map(p => `<tr><td>${p.hero ? ic('check', 14) + ' ' : ''}${esc(p.nama)}</td><td class="n">${num(p.u7)}</td><td class="n">${num(p.p7)}</td><td class="n">${p.perubahan == null ? '-' : `<span class="${p.perubahan >= 0 ? 'up' : 'down'}">${p.perubahan >= 0 ? '+' : ''}${dec(p.perubahan * 100, 0)}%</span>`}</td>
    <td class="n">${rp(p.omzet7)}</td><td class="n">${p.kontribusi7 == null ? '<span class="mut small">modal kosong</span>' : rp(p.kontribusi7)}</td><td>${badge(p.label, p.tone)}</td></tr>`).join('')}</tbody></table></div>
  <p class="small mut" style="margin:8px 0 0">*Kontribusi = omzet − modal (HPP) 7 hari, belum dikurangi biaya marketplace. Tren: naik/turun bila berubah ≥ 20%; "Sepi" bila terjual kurang dari 3.</p>` : empty('Belum ada penjualan 14 hari terakhir.')}</div>`;

const body = d => `${recon(d)}${tiles(d)}${tabel(d)}${batalCard(d)}${pembeliCard(d)}${produkCard(d)}${notes(d)}`;
const paint = d => {
  const el = $('#pBody'); if (!el) return;
  const open = P.open; el.innerHTML = body(d);
  for (const id of open) { const r = el.querySelector(`tr.det[data-d="${id}"]`); if (r) r.hidden = false; }
  d.pesanan.forEach(o => P.seen.add(o.id)); P.first = false; P.last = d;
  const st = $('#pStamp'); if (st) st.textContent = 'diperbarui ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
};
const url = day => `/api/pesanan?day=${day}&platform=${S.f.platform}&shop=${S.f.shop || 0}`;

export async function pagePesanan() {
  const today = S.me.today, day = P.day || today; P.day = day; P.seen = new Set(); P.first = true; P.limit = 60; P.open = new Set();
  const d = await api(url(day)), shops = S.shops.filter(s => S.f.platform === 'all' || s.platform === S.f.platform);
  const seg = (g, items, cur) => `<div class="seg2" data-g="${g}">${items.map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const filt = `<div class="filters">${seg('platform', [['all', 'Semua'], ['tiktok', 'TikTok Shop'], ['shopee', 'Shopee']], S.f.platform)}
    ${shops.length > 1 ? `<select id="fShop" aria-label="Pilih toko"><option value="0">Semua toko</option>${shops.map(s => `<option value="${s.id}" ${S.f.shop === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
    <span class="grow"></span><div class="seg2" data-pday="1"><button data-pd="${today}" class="${day === today ? 'on' : ''}">Hari ini</button><button data-pd="${addD(today, -1)}" class="${day === addD(today, -1) ? 'on' : ''}">Kemarin</button></div>
    <input type="date" id="pDay" value="${day}" max="${today}" aria-label="Pilih tanggal"></div>`;
  const inner = body(d);   // dirender dulu supaya baris awal tidak disorot sebagai "baru"
  P.seen = new Set(d.pesanan.map(o => o.id)); P.first = false; P.last = d;
  return head('Pesanan harian', 'cart', `${tgl(day)}${day === today ? ' (hari ini, diperbarui otomatis)' : ''}. Semua biaya, modal, dan untung/rugi per pesanan.`, `<span class="mut small" id="pStamp"></span>`) + filt + `<div id="pBody">${inner}</div>`;
}
export function startPesanan() {
  stopPesanan(); if (!$('#pBody')) return;
  const stamp = () => { const st = $('#pStamp'); if (st) st.textContent = 'diperbarui ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB'; };
  stamp();
  const tick = async () => {
    if (!$('#pBody')) return stopPesanan();   // halaman sudah berganti
    if (document.hidden || P.day !== S.me.today) return;   // hanya hari ini yang diperbarui otomatis
    try { paint(await api(url(P.day))); } catch { const s = $('#pStamp'); if (s) s.textContent = 'terputus, mencoba lagi…'; }
  };
  P.timer = setInterval(tick, 10000);
}
async function cekTikTok(btn) {
  const out = $('#pCekOut'); btn.disabled = true; out.innerHTML = '<p class="mut small">Mengecek ke TikTok…</p>';
  try {
    const r = await api(`/api/pesanan/cek?day=${P.day}`, { method: 'POST' });
    out.innerHTML = r.cocok ? `<div class="note ok">${ic('check', 16)}<div><b>Cocok.</b> TikTok ${num(r.tiktok.semua)} pesanan = aplikasi ${num(r.aplikasi.semua)} pesanan, semua status sama (dicek ${new Date(r.waktu).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB).</div></div>`
      : `<div class="note">${ic('info', 16)}<div><b>Ada selisih dan sudah diperbarui:</b> TikTok ${num(r.tiktok.semua)} pesanan, aplikasi tadi ${num(r.aplikasi.semua)}. ${r.hilang ? `${num(r.hilang)} pesanan belum masuk. ` : ''}${r.statusBeda ? `${num(r.statusBeda)} status berubah. ` : ''}${r.kelebihan ? `${num(r.kelebihan)} pesanan ada di aplikasi tetapi tidak ada di TikTok. ` : ''}</div></div>`;
    if (!r.cocok) { const d = await api(url(P.day)); paint(d); $('#pCekOut').innerHTML = out.innerHTML; }
  } catch (e) { out.innerHTML = `<div class="note">${ic('info', 16)}<div>${esc(e.message)}</div></div>`; } finally { btn.disabled = false; }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pd],#pMore,tr.po,#pCek'); if (!b) return;
  if (b.id === 'pCek') return cekTikTok(b);
  if (b.dataset.pd) { P.day = b.dataset.pd; return S.refresh(); }
  if (b.id === 'pMore') { P.limit += 60; if (P.last) paint(P.last); return; }
  if (b.matches('tr.po')) { const id = b.dataset.o, det = b.nextElementSibling; if (det && det.classList.contains('det')) { det.hidden = !det.hidden; det.hidden ? P.open.delete(id) : P.open.add(id); } }
});
document.addEventListener('change', e => { if (e.target.id === 'pDay' && e.target.value) { P.day = e.target.value; S.refresh(); } });
