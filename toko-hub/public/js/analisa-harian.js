// Analisa harian / periode: pesanan, pengunjung, CTR, konversi, GMV, dan untung. Server menghitung (lib/analisa-harian.js); halaman ini hanya menampilkan.
import { esc, ic, api, S, rp, rpS, num, pctS, tgl, dec, pfDot, head, badge, empty, kpi, chart, mini } from './core.js';

const addD = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const PRESETS = [['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['7', '7 hari'], ['30', '30 hari'], ['90', '3 bulan']];
const A = { preset: '7' };
const rangeOf = p => { const t = S.me.today; if (p === 'today') return [t, t]; if (p === 'yesterday') return [addD(t, -1), addD(t, -1)]; if (p === '90') return [addD(t, -89), t]; if (p === '30') return [addD(t, -29), t]; return [addD(t, -6), t]; };
const poin = x => (x == null ? '' : ` · ${x >= 0 ? '+' : '−'}${dec(Math.abs(x) * 100, 1)} poin`);
const dash = '—';

const tiktokTiles = d => {
  const t = d.tiktok, de = d.delta, ok = t.tersedia, v = (x, f) => (ok && x != null ? f(x) : dash);
  return `<div class="grid g3">
    ${kpi('GMV (TikTok)', v(t.gmv, rpS), ok ? `${num(t.orders)} pesanan · rata-rata ${rp(t.aov)}` : 'belum terbit', de.gmv, { icon: 'wallet', full: ok ? rp(t.gmv) : '' })}
    ${kpi('Pesanan (TikTok)', v(t.orders, num), ok ? `${num(t.buyers)} pembeli` : 'belum terbit', de.orders, { icon: 'cart' })}
    ${kpi('Pengunjung', v(t.visitors, num), ok ? 'jumlah pengunjung harian' : 'belum terbit', de.visitors, { icon: 'users' })}
    ${kpi('CTR', v(t.ctr, pctS), ok ? `${num(t.page_views)} dilihat dari ${num(t.impressions)} tayangan${poin(de.ctrPoin)}` : 'belum terbit', null, { icon: 'pulse' })}
    ${kpi('Konversi', v(t.konversi, pctS), ok ? `pesanan ÷ pengunjung${poin(de.konversiPoin)}` : 'belum terbit', null, { icon: 'check' })}
    ${kpi('Batal / retur', v(t.cancel_returns, num), ok ? `refund ${rp(t.refunds)}` : 'belum terbit', null, { icon: 'undo' })}
  </div>`;
};
const appTiles = d => {
  const a = d.app, up = a.untung >= 0;
  return `<div class="grid g3">
    ${kpi('Omzet bersih', rpS(a.omzet), `${num(a.pesananJual)} penjualan, setelah semua diskon`, null, { icon: 'wallet', full: rp(a.omzet) })}
    ${kpi('Biaya marketplace', rpS(a.biaya), d.rate ? 'aktual bila sudah cair, selain itu estimasi' : 'hanya yang sudah cair', null, { icon: 'receipt', full: rp(a.biaya) })}
    ${kpi('Modal (HPP)', rpS(a.modal), a.tanpaModal ? `${num(a.tanpaModal)} pesanan belum ada modal` : 'dari modal produk', null, { icon: 'box', full: rp(a.modal) })}
    ${a.untung != null ? kpi('Untung', rpS(a.untung), `${a.margin != null ? 'margin ' + pctS(a.margin) + ' · ' : ''}${num(a.untungDihitung)} pesanan${a.estimasi ? ` · ${num(a.estimasi)} estimasi` : ''}`, null, { icon: 'up', cls: up ? '' : 'down', full: rp(a.untung) })
      : kpi('Untung', dash, a.tanpaModal ? 'isi modal produk (HPP) dulu' : 'belum ada pesanan yang bisa dihitung', null, { icon: 'up' })}
    ${kpi('Pembatalan', pctS(a.tingkatBatal), `${num(a.batal)} dari ${num(a.pesananApp)} pesanan`, null, { icon: 'undo' })}
    ${kpi('Iklan', rpS(a.iklan), a.iklan ? 'alokasi dari biaya iklan yang dicatat' : 'belum ada data iklan', null, { icon: 'megaphone', full: rp(a.iklan) })}
  </div>`;
};
const notes = d => {
  const n = [];
  if (!d.tiktok.tersedia) n.push('Analitik TikTok belum tersedia untuk periode ini (hari berjalan biasanya tertunda sekitar satu hari). Angka dari pesanan tetap ditampilkan di bawah.');
  else if (d.tiktok.hariTanpaAnalitik.length) n.push(`Analitik TikTok belum terbit untuk ${d.tiktok.hariTanpaAnalitik.map(tgl).join(', ')}; hari itu hanya angka dari pesanan yang tampil.`);
  const defs = '<b>GMV</b> mengikuti definisi TikTok (sama dengan Seller Center) dan hampir selalu lebih besar dari <b>Omzet bersih</b>, yang dihitung dari harga barang setelah diskon penjual, tanpa ongkir dan biaya pembeli, serta tanpa pesanan batal, belum dibayar, dan sampel. Jumlah "pesanan" analitik TikTok juga bisa berbeda dari jumlah di daftar pesanan. <b>Pengunjung</b> adalah jumlah pengunjung harian, jadi orang yang sama di hari berbeda dihitung lagi. CTR = dilihat ÷ tayangan; konversi = pesanan ÷ pengunjung.';
  if (d.deltaPerHari) n.push(`Perubahan dihitung dari <b>rata-rata per hari</b>, karena periode ini punya ${num(d.tiktok.hari)} hari beranalitik sedangkan periode sebelumnya ${num(d.sebelumnya.hari)} hari.`);
  if (d.app.estimasi) n.push(`Untung ${num(d.app.estimasi)} pesanan masih <b>estimasi</b> (belum cair): biaya diperkirakan dari rata-rata pesanan yang sudah cair${d.rate ? ` (${pctS(d.rate.persenBiaya)} dari harga + ongkir rata-rata ${rp(d.rate.ongkirRata)})` : ''}.`);
  if (d.app.tanpaModal) n.push(`<b>${num(d.app.tanpaModal)} pesanan</b> belum bisa dihitung untungnya karena modal produknya belum diisi. <a href="#/toko">Isi modal di menu Toko</a>.`);
  return n.map(t => `<div class="note">${ic('info', 16)}<div>${t}</div></div>`).join('') + `<details class="card fold"><summary>Definisi angka</summary><p class="small">${defs}</p></details>`;
};
const tabel = d => `<div class="card"><div class="ch"><h3>Per hari</h3><span class="mut small">${num(d.harian.length)} hari</span></div><div class="tw"><table class="ptbl"><thead><tr><th>Tanggal</th><th class="n">Pengunjung</th><th class="n">Tayangan</th><th class="n">CTR</th><th class="n">Pesanan</th><th class="n">GMV (TikTok)</th><th class="n">Omzet bersih</th><th class="n">Untung</th></tr></thead><tbody>
  ${[...d.harian].reverse().map(h => `<tr><td class="nowrap">${tgl(h.day)}${h.analitik ? '' : ` ${badge('belum terbit', 'warn')}`}</td><td class="n">${h.pengunjung == null ? dash : num(h.pengunjung)}</td><td class="n">${h.tayangan == null ? dash : num(h.tayangan)}</td><td class="n">${h.ctr == null ? dash : pctS(h.ctr)}</td>
    <td class="n">${h.pesananTT == null ? `${num(h.pesananJual)}<span class="sub">dari pesanan</span>` : num(h.pesananTT)}</td><td class="n">${h.gmv == null ? dash : rp(h.gmv)}</td><td class="n">${rp(h.omzet)}</td>
    <td class="n">${h.untung == null ? '<span class="mut small">modal kosong</span>' : `<b class="${h.untung >= 0 ? 'up' : 'down'}">${h.untung >= 0 ? '' : '−'}${rp(Math.abs(h.untung))}</b>${h.estimasi ? '<span class="sub">estimasi</span>' : ''}`}</td></tr>`).join('')}</tbody></table></div></div>`;
const komposisi = d => {
  const t = d.tiktok, tot = t.gmv_live + t.gmv_video + t.gmv_card; if (!t.tersedia || !tot) return '';
  const r = (l, v) => `<div class="row3"><div class="rn"><b>${l}</b><span class="sub">${pctS(v / tot)} dari GMV</span></div><div class="rv"><span>GMV</span><b>${rpS(v)}</b></div><div></div></div>`;
  return `<div class="card"><div class="ch"><h3>GMV per jenis konten</h3></div><div class="rows">${r('Video', t.gmv_video)}${r('Kartu produk', t.gmv_card)}${r('Live', t.gmv_live)}</div></div>`;
};
const body = d => {
  // grafik hanya memuat hari yang punya analitik TikTok (hari tanpa analitik bukan GMV nol, hanya belum terbit)
  const ah = d.harian.filter(h => h.analitik), series = ah.map(h => ({ day: h.day, gmv: h.gmv, untung: h.untung ?? 0 })), adaUntung = ah.some(h => h.untung != null);
  return `<div class="sech"><h2>Dari analitik TikTok</h2></div>${tiktokTiles(d)}<div class="sech"><h2>Dari pesanan</h2></div>${appTiles(d)}${notes(d)}
  ${series.length > 1 ? `<div class="card"><div class="ch"><h3>GMV${adaUntung ? ' dan untung' : ''} per hari</h3></div>${chart(series, { area: 'gmv', line: adaUntung ? 'untung' : undefined, areaLabel: 'GMV (TikTok)', lineLabel: 'Untung' })}</div>` : ''}
  <div class="grid g2">${komposisi(d) || ''}<div class="card"><div class="ch"><h3>Pesanan per jam</h3><span class="mut small">jam WIB, penjualan pada periode ini</span></div>${mini(d.jam, d.jam.map((_, i) => String(i).padStart(2, '0')), 3)}</div></div>
  ${tabel(d)}`;
};
export async function pageAnalisaHarian(opt = {}) {
  const [from, to] = rangeOf(A.preset), d = await api(`/api/analisa-harian?from=${from}&to=${to}&platform=${S.f.platform}&shop=${S.f.shop || 0}`);
  const shops = S.shops.filter(s => S.f.platform === 'all' || s.platform === S.f.platform);
  const seg = (g, items, cur) => `<div class="seg2" ${g ? `data-g="${g}"` : 'data-ahp="1"'}>${items.map(([v, l]) => `<button ${g ? `data-v="${v}"` : `data-ap="${v}"`} class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const filt = `<div class="filters">${seg('platform', [['all', 'Semua'], ['tiktok', 'TikTok Shop'], ['shopee', 'Shopee']], S.f.platform)}
    ${shops.length > 1 ? `<select id="fShop" aria-label="Pilih toko"><option value="0">Semua toko</option>${shops.map(s => `<option value="${s.id}" ${S.f.shop === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
    <span class="grow"></span>${seg('', PRESETS, A.preset)}</div>`;
  const desc = `${tgl(d.from)}${d.from === d.to ? '' : ' s/d ' + tgl(d.to)} (${num(d.hari)} hari). Perubahan dibandingkan ${num(d.hari)} hari sebelumnya (${tgl(d.sebelumnya.from)} s/d ${tgl(d.sebelumnya.to)}).`;
  return (opt.embed ? `<p class="pdesc">${desc}</p>` : head('Analisa harian', 'chart', desc)) + filt + body(d);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-ap]'); if (!b) return; A.preset = b.dataset.ap; S.refresh(); });
