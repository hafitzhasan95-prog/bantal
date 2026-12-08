// Halaman Iklan: kesimpulan otomatis, angka utama dengan pembanding periode sebelumnya, grafik harian dengan titik impas, kinerja per produk,
// kreator, daftar video (urut / saring), dan impor dua jenis file TikTok Ads. Semua angka dihitung server (lib/iklan.js); halaman ini hanya menampilkan.
import { $, esc, ic, api, S, can, rp, rpS, num, pctS, dec, tgl, pfDot, qs, kpi, head, badge, empty, openModal, closeModal, toast, fail } from './core.js';
import { bars, donut, hbars, spark } from './charts.js';

export function sumberNote(jenis) {
  const demo = S.shops.some(x => x.demo), real = S.shops.some(x => !x.demo);
  const tk = S.shops.some(x => x.platform === 'tiktok' && !x.demo), sp = S.shops.some(x => x.platform === 'shopee' && !x.demo), n = [];
  if (demo && real) n.push('<b>Data contoh masih ikut terhitung</b> di halaman ini. Hapus lewat Toko, tombol "Hapus data contoh".');
  if (jenis === 'iklan') { if (tk) n.push('TikTok Shop: biaya iklan <b>tidak</b> tersinkron lewat API toko (API iklannya terpisah). Isi lewat "Catat biaya iklan" atau impor di bawah.'); if (sp) n.push('Shopee: dari file Penghasilan hanya terbaca <b>isi saldo iklan otomatis</b>. Biaya iklan lengkap perlu laporan Shopee Ads (impor) atau API iklan.'); }
  if (jenis === 'kreator') { if (tk) n.push('TikTok Shop: nama kreator dan komisi terbaca <b>otomatis</b> dari pesanan afiliasi setiap sinkron. Kreator yang belum muncul biasanya belum punya pesanan afiliasi; cek Catatan koneksi di menu Toko bila ada yang janggal.'); if (sp) n.push('Shopee: komisi afiliasi (AMS) terbaca per pesanan, tetapi file tidak memuat nama kreatornya.'); }
  return n.length ? `<div class="note">${ic('info', 16)}<div>${n.join('<br>')}</div></div>` : '';
}

const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tg = d => `${Number(d.slice(8, 10))} ${BLN[Number(d.slice(5, 7)) - 1]}`, tgp = d => `${tg(d)} ${d.slice(0, 4)}`;
const dash = '—', mx = v => (v == null ? dash : dec(v) + 'x'), rpN = v => (v == null ? dash : rp(v)), pc = v => (v == null ? dash : pctS(v));
const VB = { untung: 'ok', pantau: 'warn', rugi: 'bad' };
const LAB = { unggul: ['Unggul', 'ok'], 'rata-rata': ['Rata-rata', ''], bawah: ['Di bawah rata-rata', 'warn'], rugi: ['Rugi', 'bad'], boros: ['Boros', 'bad'], 'data-sedikit': ['Data sedikit', ''] };
const card = (title, body, right = '', cls = '') => `<div class="card ${cls}"><div class="ch"><h3>${title}</h3>${right}</div>${body}</div>`;
const fr = (a, b) => (b > 0 ? (a - b) / b : null);
const chg = d => (d == null || !Number.isFinite(d) ? '' : `${d >= 0 ? 'naik' : 'turun'} <b>${dec(Math.abs(d) * 100, 0)}%</b>`);
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Nama etalase dipendekkan (6 kata); bila dua etalase jadi sama, ditambah 4 angka terakhir ID-nya supaya tetap bisa dibedakan.
function namaPendek(list) {
  const base = list.map(p => clip(String(p.nama).split(/\s+/).slice(0, 6).join(' '), 46)), cnt = {}; for (const b of base) cnt[b] = (cnt[b] || 0) + 1;
  return Object.fromEntries(list.map((p, i) => [p.pid || p.nama, cnt[base[i]] > 1 && p.pid ? `${base[i]} (…${p.pid.slice(-4)})` : base[i]]));
}

// ---------- Kesimpulan otomatis ----------
function insights(d) {
  const p = d.pilih, sb = d.sebelumnya, dl = d.delta, m = d.margin, mt = d.materi, dd = d.daily, out = [], add = (tone, icon, html) => out.push({ tone, icon, html });
  if (!d.adaData) return out;
  if (p.biaya > 0) add('info', 'megaphone', `Biaya iklan <b>${rp(p.biaya)}</b> menghasilkan omzet iklan <b>${rp(p.omzetIklan)}</b> (ROAS <b>${mx(p.roas)}</b>) dari <b>${num(p.pesanan)} pesanan</b>; biaya per pesanan ${rpN(p.biayaPerPesanan == null ? null : Math.round(p.biayaPerPesanan))}.`);
  else add('warn', 'info', 'Tidak ada biaya iklan pada rentang tanggal ini.');
  if (dl && p.roas != null && sb.roas != null) add(dl.roas >= 0 ? 'good' : 'warn', dl.roas >= 0 ? 'up' : 'down', `ROAS ${chg(dl.roas)} dibanding periode sebelumnya (${mx(sb.roas)}); biaya iklan ${chg(dl.biaya)}, omzet iklan ${chg(dl.omzetIklan)}.`);
  if (m.nilai != null && p.labaIklan != null && p.biaya > 0) add(p.labaIklan >= 0 ? 'good' : 'bad', p.labaIklan >= 0 ? 'up' : 'down', `Perkiraan untung dari iklan <b>${rp(p.labaIklan)}</b> (omzet iklan × margin ${pctS(m.nilai)} − biaya). Iklan impas di ROAS <b>${mx(m.roasImpas)}</b>; ${p.roas != null && p.roas >= m.roasImpas ? 'ROAS Anda di atasnya' : 'ROAS Anda di bawahnya'}.`);
  else if (p.biaya > 0) add('warn', 'info', 'Untung iklan belum bisa dihitung: margin toko butuh modal produk yang terisi dan pesanan yang sudah cair (<a href="#/toko">isi modal di menu Toko</a>).');
  if (dd.length >= 14) {
    const A = dd.slice(-7), B = dd.slice(-14, -7), f = a => a.reduce((s, x) => ({ b: s.b + x.iklan, o: s.o + x.omzetIklan }), { b: 0, o: 0 });
    const a = f(A), b = f(B);
    if (a.b > 0 && b.b > 0 && a.o > 0 && b.o > 0) { const ra = a.o / a.b, rb = b.o / b.b; add(ra >= rb ? 'good' : 'warn', ra >= rb ? 'up' : 'down', `7 hari terakhir pada rentang ini: ROAS <b>${mx(ra)}</b> (biaya ${rpS(a.b)}) dibanding ${mx(rb)} pada 7 hari sebelumnya (biaya ${rpS(b.b)}).`); }
  }
  const aktif = dd.filter(x => x.iklan > 0), rata = aktif.length ? aktif.reduce((s, x) => s + x.iklan, 0) / aktif.length : 0;
  const kandidat = aktif.filter(x => x.iklan >= rata * 0.5 && x.roas != null);
  if (kandidat.length >= 5) {
    const w = kandidat.reduce((a, x) => (x.roas < a.roas ? x : a)), bst = kandidat.reduce((a, x) => (x.roas > a.roas ? x : a));
    add(m.roasImpas && w.roas < m.roasImpas ? 'bad' : 'info', 'clock', `Hari terlemah: <b>${tg(w.day)}</b> (ROAS ${mx(w.roas)}, biaya ${rpS(w.iklan)}); terbaik: <b>${tg(bst.day)}</b> (ROAS ${mx(bst.roas)}, biaya ${rpS(bst.iklan)}). Hanya hari dengan biaya ≥ separuh rata-rata yang dibandingkan.`);
  }
  if (mt) {
    const pn = namaPendek(mt.produk), t1 = mt.produk[0];
    if (t1) add(t1.porsiBiaya > 0.7 ? 'warn' : 'info', 'box', `<b>${esc(pn[t1.pid || t1.nama])}</b> menyerap <b>${pctS(t1.porsiBiaya)}</b> biaya iklan (ROAS ${mx(t1.roas)}${t1.vonis === 'untung' ? ', di atas titik impas' : ''})${t1.porsiBiaya > 0.7 ? '; iklan sangat bergantung pada satu etalase' : ''}.`);
    const rugi = mt.produk.filter(x => x.vonis === 'rugi' && x.porsiBiaya >= 0.01);
    if (rugi.length) add('bad', 'warn', `Etalase di bawah titik impas: ${rugi.slice(0, 3).map(x => `<b>${esc(pn[x.pid || x.nama])}</b> (ROAS ${mx(x.roas)} < ${mx(x.roasImpas)})`).join(', ')}.`);
    const r = mt.ringkas;
    if (r.top10Omzet != null) add('info', 'chart', `Hanya <b>10 dari ${num(r.video)} video</b> menghasilkan <b>${pctS(r.top10Omzet)}</b> omzet iklan, dan 5 akun teratas ${pctS(r.top5AkunOmzet)}. Hasil sangat terpusat pada sedikit video dan kreator.`);
    const bs = mt.segmen.boros; if (bs.n > 0) add('warn', 'warn', `<b>${num(bs.n)} video</b> sudah cukup banyak ditayangkan tetapi <b>tanpa pesanan</b> (biaya ${rp(bs.biaya)}, ${pctS(bs.biaya / (mt.ringkas.biaya || 1))} dari biaya video).`);
    if (mt.cakupan?.persenBiaya != null) add('info', 'info', `Rincian video mencakup <b>${pctS(mt.cakupan.persenBiaya)}</b> biaya iklan pada periode file (${rpS(mt.cakupan.biayaHarian)}); sisanya iklan tanpa rincian per video.`);
  }
  const h = d.sumber?.harian; if (h?.sampai && h.sampai < addDay(S.me.today, -1)) add('warn', 'info', `Data iklan harian terakhir adalah <b>${tgp(h.sampai)}</b>. Impor file terbaru agar angka hari-hari berikutnya ikut muncul.`);
  return out.slice(0, 9);
}
const addDay = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// ---------- Angka utama ----------
function kpis(d) {
  const p = d.pilih, dl = d.delta || {}, m = d.margin, dd = d.daily, imp = m.roasImpas, ok = p.omzetToko != null && p.porsiOmzetIklan != null && p.porsiOmzetIklan <= 1;
  const sB = spark(dd.map(x => x.iklan)), sO = spark(dd.map(x => x.omzetIklan)), sR = spark(dd.map(x => x.roas || 0)), sP = spark(dd.map(x => x.pesanan)), sC = spark(dd.map(x => (x.pesanan > 0 ? x.iklan / x.pesanan : 0)));
  const sL = m.nilai != null ? spark(dd.map(x => x.omzetIklan * m.nilai - x.iklan)) : '';
  const roasRugi = p.roas != null && imp != null && p.roas < imp;
  return `<div class="kgrid">
    ${kpi('Biaya iklan', rpS(p.biaya), d.sebelumnya.biaya > 0 ? `sebelumnya ${rpS(d.sebelumnya.biaya)}` : `${num(dd.filter(x => x.iklan > 0).length)} hari aktif`, null, { icon: 'megaphone', full: rp(p.biaya), to: p.biaya, k: 'rpS', spark: sB })}
    ${kpi('Omzet iklan', rpS(p.omzetIklan), ok ? `${pctS(p.porsiOmzetIklan)} dari omzet toko` : 'angka atribusi platform', dl.omzetIklan, { icon: 'wallet', full: rp(p.omzetIklan), to: p.omzetIklan, k: 'rpS', spark: sO })}
    ${kpi('ROAS', mx(p.roas), imp != null ? `impas di ${mx(imp)}` : 'impas belum diketahui', dl.roas, { icon: 'up', cls: roasRugi ? 'down' : '', to: p.roas, k: 'x', spark: sR })}
    ${kpi('Pesanan dari iklan', num(p.pesanan), p.pesanan && p.omzetIklan ? `${rpS(p.omzetIklan / p.pesanan)} per pesanan` : 'belum ada pesanan iklan', dl.pesanan, { icon: 'cart', to: p.pesanan, k: 'num', spark: sP })}
    ${kpi('Biaya per pesanan', p.biayaPerPesanan == null ? dash : rpS(p.biayaPerPesanan), 'makin kecil makin baik', dl.biayaPerPesanan, { icon: 'receipt', inv: true, full: p.biayaPerPesanan == null ? '' : rp(p.biayaPerPesanan), to: p.biayaPerPesanan, k: 'rpS', spark: sC })}
    ${p.labaIklan != null ? kpi('Perkiraan untung iklan', rpS(p.labaIklan), `margin ${pctS(m.nilai)} · ROI ${p.roi == null ? dash : (p.roi >= 0 ? '+' : '−') + dec(Math.abs(p.roi) * 100, 0) + '%'}`, null, { icon: 'cash', cls: p.labaIklan < 0 ? 'down' : '', full: rp(p.labaIklan), to: p.labaIklan, k: 'rpS', spark: sL }) : kpi('Perkiraan untung iklan', dash, 'butuh modal produk & pesanan cair', null, { icon: 'cash' })}
  </div>`;
}

// ---------- Grafik harian ----------
function grafik(d) {
  const dd = d.daily, imp = d.margin.roasImpas;
  if (!dd.some(x => x.iklan > 0 || x.omzetIklan > 0)) return '';
  const A = dd.map(x => ({ l: tg(x.day), t: tg(x.day), v: x.omzetIklan, p: x.iklan })), B = dd.map(x => ({ l: tg(x.day), t: tg(x.day), v: x.roas || 0, p: imp, c: imp && x.roas != null && x.roas < imp ? 'neg' : '' }));
  const f = v => dec(v, 1) + 'x';
  // satu hari ROAS ekstrem (biaya sangat kecil) meratakan semua batang lain: potong sumbu di sekitar persentil ke-90
  const rs = B.map(x => x.v).filter(v => v > 0).sort((a, b) => a - b), p90 = rs.length ? rs[Math.min(rs.length - 1, Math.floor(rs.length * .9))] : 0;
  const cap = Math.max(p90 * 1.6, (imp || 0) * 3), dipotong = rs.length > 4 && rs[rs.length - 1] > cap * 1.4 ? cap : 0;
  return `<div class="grid g2 eq">${card('Omzet dan biaya per hari', bars(A, { fmt: rpS, legend: ['Omzet iklan', 'Biaya iklan'], pLabel: 'biaya' }), '<span class="mut small">garis = biaya</span>')}
    ${card('ROAS per hari', bars(B, { fmt: f, legend: ['ROAS', imp ? `Titik impas ${f(imp)}` : ''], pLabel: 'impas', cap: dipotong }), '<span class="mut small">' + (imp ? 'merah = di bawah impas' : 'impas muncul setelah modal terisi') + (dipotong ? ' · ▲ = dipotong' : '') + '</span>')}</div>`;
}

// ---------- Ringkasan per periode ----------
function cardPeriode(d) {
  const rows = d.periode.map(x => `<tr><td><b>${x.label}</b><span class="sub">${x.dari === x.sampai ? tgl(x.dari) : tgl(x.dari) + ' – ' + tgl(x.sampai)}</span></td><td class="n">${rpN(x.biaya)}</td><td class="n">${rpN(x.omzetIklan)}</td><td class="n">${x.pesanan ? num(x.pesanan) : dash}</td><td class="n adv">${rpN(x.biayaPerPesanan == null ? null : Math.round(x.biayaPerPesanan))}</td><td class="n"><b>${mx(x.roas)}</b></td><td class="n adv">${x.labaIklan == null ? dash : `<span class="${x.labaIklan < 0 ? 'down' : ''}">${rp(x.labaIklan)}</span>`}</td><td class="n adv">${x.persenOmzet == null ? dash : pctS(x.persenOmzet)}</td></tr>`).join('');
  return card('Ringkasan per periode', `<div class="tw"><table class="at"><thead><tr><th>Periode</th><th class="n">Biaya</th><th class="n">Omzet iklan</th><th class="n">Pesanan</th><th class="n adv">Biaya / pesanan</th><th class="n">ROAS</th><th class="n adv">Untung (perkiraan)</th><th class="n adv" title="Biaya iklan dibagi omzet toko; kosong bila pesanan toko belum tersimpan sejak awal periode">Biaya ÷ omzet toko</th></tr></thead><tbody>${rows}</tbody></table></div>`, '<span class="mut small">tidak mengikuti filter tanggal di atas</span>');
}

// ---------- Produk (etalase) ----------
function cardProduk(d) {
  const mt = d.materi; if (!mt || !mt.produk.length) return '';
  const pn = namaPendek(mt.produk), imp = d.margin.roasImpas;
  const rows = mt.produk.map(p => `<tr><td><b class="clip" title="${esc(p.nama)}">${esc(pn[p.pid || p.nama])}</b><span class="sub">${num(p.video)} video · ${pctS(p.porsiBiaya)} dari biaya</span><span class="mbar"><i style="--w:${Math.max(2, p.porsiBiaya * 100)}%"></i></span></td>
    <td class="n">${rp(p.biaya)}</td><td class="n">${rp(p.omzet)}</td><td class="n">${num(p.pesanan)}</td><td class="n"><b class="${p.roasImpas && p.roas < p.roasImpas ? 'down' : p.vonis === 'untung' ? 'up' : ''}">${mx(p.roas)}</b><span class="sub">impas ${mx(p.roasImpas)}${p.marginSumber === 'toko' ? '*' : ''}</span></td>
    <td class="n adv">${p.labaEst == null ? dash : `<span class="${p.labaEst < 0 ? 'down' : ''}">${rp(p.labaEst)}</span>`}</td><td>${badge(esc(p.vonisTeks), VB[p.vonis])}</td></tr>`).join('');
  const toko = mt.produk.some(p => p.marginSumber === 'toko');
  return card('Iklan per produk', `<p class="mut small" style="margin:0 0 10px">Titik impas = ROAS minimum agar iklan tidak rugi (1 ÷ margin sebelum iklan). Margin dihitung dari pesanan nyata 30 hari terakhir yang modal dan biayanya lengkap${toko ? '; tanda <b>*</b> = memakai margin seluruh toko karena pesanan etalase ini belum cukup (< 15)' : ''}. Penilaian baru diberikan bila ada ≥ ${mt.batas.pesananVonis} pesanan dari iklan.${mt.ringkas.produkTanpaBiaya ? ` ${num(mt.ringkas.produkTanpaBiaya)} etalase lain ada di file tetapi tanpa biaya iklan.` : ''}</p>
    <div class="tw"><table class="at"><thead><tr><th>Etalase</th><th class="n">Biaya</th><th class="n">Omzet iklan</th><th class="n">Pesanan</th><th class="n">ROAS</th><th class="n adv">Untung (perkiraan)</th><th>Penilaian</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    imp != null ? `<span class="mut small">impas toko ${mx(imp)}</span>` : '');
}

// ---------- Corong + jenis akun ----------
function cardCorong(d) {
  const c = d.materi?.corong; if (!c) return '';
  const st = (v, l, w) => `<div class="fst" style="--w:${w}%"><i></i><b>${v}</b><span>${l}</span></div>`;
  return card('Dari tayangan sampai pesanan', `<div class="fnl">${st(num(c.tayang), 'impresi', 100)}<div class="fra">${pc(c.ctr)}<small>diklik</small></div>${st(num(c.klik), 'klik', 62)}<div class="fra">${pc(c.cvr)}<small>jadi pesanan</small></div>${st(num(c.pesanan), 'pesanan', 38)}</div>
    <div class="kv2" style="margin-top:14px"><div class="ln"><span class="mut">Biaya per 1.000 tayangan</span><b>${rpN(c.cpm == null ? null : Math.round(c.cpm))}</b></div><div class="ln"><span class="mut">Biaya per klik</span><b>${rpN(c.cpc == null ? null : Math.round(c.cpc))}</b></div>
    <div class="ln"><span class="mut">Ditonton ≥ 2 detik</span><b>${pc(c.hook2)}</b></div><div class="ln"><span class="mut">Ditonton ≥ 6 detik</span><b>${pc(c.hook6)}</b></div></div>`, '<span class="mut small">data video, periode file</span>');
}
function cardJenisAkun(d) {
  const o = d.materi?.otorisasi; if (!o || !o.length) return '';
  const tot = o.reduce((s, x) => s + x.biaya, 0), cls = ['c1', 'c2', 'c3', 'c4', 'c5'];
  const parts = o.filter(x => x.biaya > 0).map((x, i) => ({ l: x.jenis, v: x.biaya, c: cls[i % 5] }));
  return card('Biaya menurut jenis akun', `<div class="dsplit">${donut(parts, { center: num(d.materi.ringkas.video), sub: 'video', size: 124 })}<div class="kv2">${o.filter(x => x.biaya > 0).map((x, i) => `<div class="ln"><span><i class="dot-k ${cls[i % 5]}"></i>${esc(x.jenis)}<span class="sub">${num(x.video)} video · ROAS ${mx(x.roas)}</span></span><b>${pctS(tot ? x.biaya / tot : 0)}</b></div>`).join('')}</div></div>
    <p class="mut small" style="margin:12px 0 0">Persen = porsi biaya iklan. ${o.some(x => x.jenis === 'Otorisasi massal afiliasi') ? 'Otorisasi massal afiliasi = video kreator afiliasi yang otomatis boleh diiklankan.' : ''}</p>`, '<span class="mut small">data video, periode file</span>');
}

// ---------- Kreator ----------
function cardKreator(d) {
  const mt = d.materi; if (!mt || !mt.kreator.length) return '';
  const mxo = Math.max(1, ...mt.kreator.map(k => k.omzet)), r = mt.ringkas;
  const rows = mt.kreator.slice(0, 12).map(k => `<tr><td><b>@${esc(k.akun)}</b>${k.terdaftar ? ` ${badge('terdaftar', 'ok')}` : ''}<span class="sub">${esc(k.jenis || 'tanpa keterangan')} · ${num(k.video)} video</span></td><td class="n">${rp(k.biaya)}</td><td class="n">${rp(k.omzet)}<span class="mbar"><i style="--w:${Math.max(2, k.omzet / mxo * 100)}%"></i></span></td><td class="n">${num(k.pesanan)}</td><td class="n"><b>${mx(k.roas)}</b></td></tr>`).join('');
  return card('Akun dan kreator dengan hasil terbesar', `<p class="mut small" style="margin:0 0 10px">${num(r.akun)} akun punya video yang diiklankan; ${num(r.akunDenganPesanan)} di antaranya menghasilkan pesanan. 5 akun teratas = ${pctS(r.top5AkunOmzet)} omzet iklan.</p>
    <div class="tw"><table class="at"><thead><tr><th>Akun</th><th class="n">Biaya</th><th class="n">Omzet iklan</th><th class="n">Pesanan</th><th class="n">ROAS</th></tr></thead><tbody>${rows}</tbody></table></div>`, '<span class="mut small">data video, periode file</span>');
}

// ---------- Daftar tindakan ----------
const vrow = x => `<li><b class="clip" title="${esc(x.judul)}">${esc(clip(x.judul, 60) || '(tanpa judul)')}</b><span class="sub">@${esc(x.akun)} · ${esc(clip(x.produk, 28))}</span><span class="sub vm">${rp(x.biaya)} → ${rp(x.omzet)} · ROAS <b>${mx(x.roas)}</b> · ${num(x.pesanan)} pesanan ${x.label === 'boros' || x.label === 'rugi' || x.label === 'bawah' ? badge(LAB[x.label][0], LAB[x.label][1]) : ''}</span></li>`;
function cardTindakan(d) {
  const t = d.materi?.daftar; if (!t) return '';
  const kol = (judul, ket, list, kosong) => `<div class="card"><div class="ch"><h3>${judul}</h3></div><p class="mut small" style="margin:0 0 8px">${ket}</p><ul class="vl">${list.map(vrow).join('') || `<li class="mut small">${kosong}</li>`}</ul></div>`;
  return `<div class="sech"><h2>Video: mana yang dipertahankan, mana yang ditinjau</h2></div><div class="grid g3 eq">
    ${kol('Terbaik', 'Omzet iklan terbesar.', t.terbaik, 'Belum ada.')}
    ${kol('Potensi', `ROAS ≥ 1,5× rata-rata, pesanan ≥ 3, biaya masih kecil (< 1% dari total) tetapi sudah ≥ ${rp(d.materi.batas.biaya)}.`, t.potensi, 'Belum ada video yang memenuhi syarat.')}
    ${kol('Perlu ditinjau', 'Tanpa pesanan, di bawah titik impas, atau jauh di bawah rata-rata etalasenya dengan biaya besar.', t.tinjau, 'Tidak ada yang perlu ditinjau.')}</div>`;
}

// ---------- Semua video (tabel yang bisa diurutkan / disaring) ----------
const V = { sort: 'omzet', dir: 'desc', q: '', produk: '', label: '', limit: 25, tok: 0 };
const SORTS = [['omzet', 'Omzet iklan'], ['biaya', 'Biaya'], ['pesanan', 'Pesanan'], ['roas', 'ROAS'], ['klik', 'Klik'], ['ctr', 'CTR'], ['cvr', 'Klik jadi pesanan'], ['hook2', 'Tayang 2 detik'], ['posted', 'Tanggal posting']];
function cardVideo(d) {
  const mt = d.materi; if (!mt) return '';
  const pn = namaPendek(mt.produk), sg = mt.segmen;
  const th = (k, l, cls = '') => `<th class="n ${cls} srt ${V.sort === k ? 'on' : ''}" data-vs="${k}" role="button" tabindex="0">${l}${V.sort === k ? (V.dir === 'desc' ? ' ↓' : ' ↑') : ''}</th>`;
  return card('Semua video', `<div class="vbar"><input id="vq" type="search" placeholder="Cari judul, akun, atau ID video…" value="${esc(V.q)}" aria-label="Cari video">
    <select id="vp" aria-label="Filter etalase"><option value="">Semua etalase</option>${mt.produk.map(p => `<option value="${esc(p.pid)}" ${V.produk === p.pid ? 'selected' : ''}>${esc(pn[p.pid || p.nama])}</option>`).join('')}</select>
    <select id="vl" aria-label="Filter penilaian"><option value="">Semua penilaian</option>${Object.entries(LAB).map(([k, [l]]) => `<option value="${k}" ${V.label === k ? 'selected' : ''}>${l} (${num(sg[k]?.n || 0)})</option>`).join('')}</select>
    <select id="vs" aria-label="Urutkan">${SORTS.map(([k, l]) => `<option value="${k}" ${V.sort === k ? 'selected' : ''}>Urut: ${l}</option>`).join('')}</select>
    <button class="btn sm" id="vdir" title="Balik urutan">${V.dir === 'desc' ? '↓ Terbesar dulu' : '↑ Terkecil dulu'}</button></div>
    <div class="tw"><table class="at vt"><thead><tr><th>Video</th>${th('biaya', 'Biaya')}${th('omzet', 'Omzet iklan')}${th('pesanan', 'Pesanan')}${th('roas', 'ROAS')}${th('ctr', 'CTR', 'adv')}${th('cvr', 'Klik→pesanan', 'adv')}${th('hook2', '2 detik', 'adv')}<th>Penilaian</th></tr></thead><tbody id="vBody"><tr><td colspan="9"><span class="mut small">Memuat…</span></td></tr></tbody></table></div>
    <div class="vfoot"><span class="mut small" id="vInfo"></span><button class="btn sm" id="vMore" hidden>Tampilkan lebih banyak</button></div>`,
    `<a class="btn sm" href="/api/ads/export?jenis=video&platform=${S.f.platform}&shop=${S.f.shop || 0}" download>${ic('download', 14)} CSV</a>`);
}
function videoRows(rows) {
  if (!rows.length) return `<tr><td colspan="9">${empty('Tidak ada video yang cocok dengan pencarian ini.')}</td></tr>`;
  return rows.map(r => { const l = LAB[r.label]; return `<tr><td><b class="clip2" title="${esc(r.judul)}">${esc(clip(r.judul, 90) || '(tanpa judul)')}</b><span class="sub">@${esc(r.akun)}${r.posted ? ' · ' + tgl(r.posted) : ''}${r.auto ? ' · dibuat otomatis' : ''} · ${esc(clip(r.produk, 30))}</span><span class="sub mo">${rp(r.biaya)} → ${rp(r.omzet)} · ${num(r.pesanan)} pesanan · ROAS ${mx(r.roas)}</span></td>
    <td class="n">${rp(r.biaya)}</td><td class="n">${rp(r.omzet)}</td><td class="n">${num(r.pesanan)}</td><td class="n"><b class="${r.label === 'unggul' ? 'up' : r.label === 'rugi' || r.label === 'boros' ? 'down' : ''}">${mx(r.roas)}</b></td><td class="n adv">${pc(r.ctr)}</td><td class="n adv">${pc(r.cvr)}</td><td class="n adv">${pc(r.hook2)}</td><td>${badge(l[0], l[1])}${r.alasan ? `<span class="sub">${esc(r.alasan)}</span>` : ''}</td></tr>`; }).join('');
}
async function loadVideos() {
  const body = $('#vBody'); if (!body) return; const tok = ++V.tok;
  try {
    const r = await api('/api/ads/video' + qs() + `&sort=${V.sort}&dir=${V.dir}&limit=${V.limit}&q=${encodeURIComponent(V.q)}&produk=${encodeURIComponent(V.produk)}&label=${V.label}`);
    if (tok !== V.tok || !$('#vBody')) return;
    $('#vBody').innerHTML = videoRows(r.rows); $('#vInfo').textContent = `Menampilkan ${num(r.rows.length)} dari ${num(r.total)} video${r.total !== r.jumlah ? ` (disaring dari ${num(r.jumlah)})` : ''}`; $('#vMore').hidden = r.rows.length >= r.total; labelCells();
  } catch (e) { if (tok === V.tok && $('#vBody')) $('#vBody').innerHTML = `<tr><td colspan="9"><span class="down small">${esc(e.message)}</span></td></tr>`; }
}
const setV = patch => { Object.assign(V, patch); loadVideos(); };
const syncSortUi = () => { const s = $('#vs'), b = $('#vdir'); if (s) s.value = V.sort; if (b) b.textContent = V.dir === 'desc' ? '↓ Terbesar dulu' : '↑ Terkecil dulu'; document.querySelectorAll('th.srt').forEach(h => { const k = h.dataset.vs, lbl = h.textContent.replace(/ [↓↑]$/, ''); h.classList.toggle('on', V.sort === k); h.textContent = lbl + (V.sort === k ? (V.dir === 'desc' ? ' ↓' : ' ↑') : ''); }); };

// ---------- Data lama (tingkat SKU / materi per hari), hanya bila ada ----------
function cardSkuLama(d) {
  if (!d.products.length) return '';
  return card('Biaya iklan per SKU (catatan manual)', `<div class="tw"><table class="at"><thead><tr><th>Produk</th><th class="n">Biaya iklan</th><th class="n">Omzet iklan</th><th class="n">ROAS</th><th class="n adv">Titik impas</th><th>Saran</th></tr></thead><tbody>${d.products.map(x => `<tr><td>${esc(x.name)}<span class="sub">${x.sku !== x.name ? esc(x.sku) : ''}</span></td><td class="n">${rp(x.spend)}</td><td class="n">${rp(x.adRevenue)}</td><td class="n">${mx(x.roas)}</td><td class="n adv">${x.breakEven ? dec(x.breakEven) + 'x' : dash}</td><td>${badge(esc(x.verdictText), VB[x.verdict])}</td></tr>`).join('')}</tbody></table></div>`);
}
function cardMateriLama(d) {
  if (d.materi || !d.kreatif.rows.length) return '';
  const LL = { unggul: ['Unggul', 'ok'], lemah: ['Lemah', 'bad'], 'rata-rata': ['Rata-rata', ''], 'data-sedikit': ['Data sedikit', ''] };
  const kr = d.kreatif.rows.map(r => { const l = LL[r.label]; return `<tr><td>${esc(r.creative || '(tanpa nama materi)')}<span class="sub">${esc(r.campaign || '')}</span></td><td class="n">${rp(r.biaya)}</td><td class="n">${rpN(r.omzetIklan)}</td><td class="n">${num(r.pesanan)}</td><td class="n">${mx(r.roas)}</td><td class="n adv">${pc(r.ctr)}</td><td>${badge(l[0], l[1])}<span class="sub">${esc(r.alasan)}</span></td></tr>`; }).join('');
  return card('Analisa materi iklan', `<div class="tw"><table class="at"><thead><tr><th>Materi / kampanye</th><th class="n">Biaya</th><th class="n">Omzet iklan</th><th class="n">Pesanan</th><th class="n">ROAS</th><th class="n adv">CTR</th><th>Penilaian</th></tr></thead><tbody>${kr}</tbody></table></div>`, `<span class="mut small">dibanding rata-rata (ROAS ${mx(d.roasRata)})</span>`);
}
function cardToko(d) {
  if (d.perShop.length < 2) return '';
  return card('Iklan per toko', `<div class="tw"><table class="at"><thead><tr><th>Toko</th><th class="n">Biaya iklan</th><th class="n">Omzet toko</th></tr></thead><tbody>${d.perShop.map(s => `<tr><td>${pfDot(s.platform)}${esc(s.name)}</td><td class="n">${rp(s.spend)}</td><td class="n">${rp(s.omzet)}</td></tr>`).join('')}</tbody></table></div>`);
}

// ---------- Cara membaca ----------
function caraBaca(d) {
  const m = d.margin;
  return `<details class="how card"><summary>Cara membaca angka di halaman ini</summary><ul>
    <li><b>ROAS</b> = omzet iklan ÷ biaya iklan. Di ekspor TikTok kolom ini bernama <i>ROI</i>, tetapi rumusnya sama dengan ROAS.</li>
    <li><b>Omzet iklan</b> (Penghasilan bruto) adalah angka atribusi dari platform. Bisa tumpang tindih dengan penjualan organik, dan belum dipastikan apakah pesanan yang kemudian dibatalkan sudah dikeluarkan, jadi ROAS cenderung optimistis.</li>
    <li><b>Titik impas</b> = 1 ÷ margin sebelum iklan${m.nilai != null ? ` (margin toko sekarang ${pctS(m.nilai)} dari ${num(m.n)} pesanan 30 hari yang untungnya bisa dihitung)` : ' (margin belum bisa dihitung)'}. Di bawah titik impas iklan merugi, di atasnya untung. <b>Untung iklan</b> = omzet iklan × margin − biaya (perkiraan).</li>
    <li><b>Data video</b> adalah gambaran satu periode (bukan per hari), jadi tidak mengikuti filter tanggal. Isinya hanya iklan yang berbasis video, sehingga biayanya lebih kecil dari total harian.</li>
    <li>Penilaian video: <b>boros</b> = biaya ≥ ${rp(d.materi?.batas.biaya || 10000)} atau ≥ ${d.materi?.batas.klik || 50} klik tanpa pesanan; <b>rugi</b> = ROAS di bawah titik impas; <b>unggul</b> = ROAS ≥ 1,25× rata-rata etalasenya dan ≥ 3 pesanan; <b>di bawah rata-rata</b> = ≤ 0,75×. Video yang biayanya sangat kecil dan klik sedikit tidak dinilai. Ini aturan sederhana buatan aplikasi, bukan standar industri.</li>
    <li>ROAS pada video berbiaya sangat kecil bisa tampak ratusan kali lipat; itu derau karena pembaginya hampir nol, jadi jangan dijadikan patokan.</li></ul></details>`;
}

// ---------- Impor ----------
let PICK = [];
function cardImpor(d, edit) {
  if (!edit) return '';
  const s = d.sumber || {}, ada = s.harian || s.video;
  return card('Impor data iklan dari file', `<p class="mut small" style="margin:0 0 10px">Pilih file ekspor dari TikTok Ads Manager (boleh dua sekaligus). Jenisnya dikenali otomatis: <b>laporan harian</b> (kolom Tanggal, Biaya, Pesanan SKU, Penghasilan bruto) dan <b>data per video</b> (ID video, ID produk, Biaya, Impresi, Klik, ...). Hasil pengenalan kolom ditampilkan setelah impor. Excel maksimal sekitar 3 MB per file.</p>
    ${ada ? `<div class="mut small" style="margin:0 0 10px">Data saat ini: ${s.harian ? `harian ${tgl(s.harian.dari)} – ${tgl(s.harian.sampai)} (${esc(s.harian.file || 'file')})` : 'harian: belum ada'}; ${s.video ? `per video ${s.video.dari ? tgl(s.video.dari) + ' – ' + tgl(s.video.sampai) : 'periode tidak diketahui'} (${num(s.video.baris)} baris)` : 'per video: belum ada'}.</div>` : ''}
    <div class="grid g2"><label class="f">Untuk toko<select id="impAdShop">${S.shops.filter(x => !x.demo || !S.shops.some(y => !y.demo)).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="f">Pilih file<input type="file" id="impAdFile" accept=".csv,.txt,.tsv,.xlsx" multiple></label></div>
    <div id="impAdList" class="mut small" style="margin-top:8px"></div>
    <label class="chk" style="margin-top:10px"><input type="checkbox" id="impAdReplace" checked> <span><b>Ganti data iklan harian yang lama</b> dengan isi file (disarankan, supaya tidak tercampur). Data per video selalu diganti.</span></label>
    <details style="margin-top:8px"><summary class="mut small">Pengaturan lanjutan</summary><div class="grid g2" style="margin-top:8px"><label class="f">Periode data video: dari<small>otomatis dari nama file (…_20261001_-_20261206); isi bila nama file diubah</small><input type="date" id="impAdFrom"></label><label class="f">sampai<input type="date" id="impAdTo"></label></div>
    <div class="grid g2" style="margin-top:8px"><label class="f">Tanggal untuk semua baris <small>hanya jika file harian tidak punya kolom tanggal</small><input type="date" id="impAdDay"></label><div></div></div>
    <label class="f" style="margin-top:8px">Atau tempel isi tabel (CSV) di sini<textarea id="impAdText" placeholder="tanggal;biaya;pesanan;omzet&#10;2026-11-25;350000;7;1400000"></textarea></label></details>
    <div class="actions" style="margin-top:12px"><button class="btn danger" data-act="ad-reset">${ic('trash', 15)} Hapus semua data iklan</button><button class="btn primary" id="impAdGo">Impor</button></div><div id="impAdOut" style="margin-top:10px"></div>`);
}
const kb = n => (n < 1e6 ? dec(n / 1024, 1) + ' KB' : dec(n / 1048576, 1) + ' MB');
const b64 = async file => { const u = new Uint8Array(await file.arrayBuffer()); let x = ''; for (let i = 0; i < u.length; i += 0x8000) x += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(x); };
const KOL = { day: 'Tanggal', campaign: 'Kampanye', creative: 'Materi / iklan', spend: 'Biaya', impressions: 'Tayangan', clicks: 'Klik', orders: 'Pesanan', revenue: 'Omzet iklan', video_id: 'ID video', product_id: 'ID produk', title: 'Judul', username: 'Akun', product_name: 'Produk', auth_type: 'Jenis otorisasi', auth_status: 'Status otorisasi', posted: 'Tanggal posting', view2: 'Tayang 2 detik', view6: 'Tayang 6 detik', source: 'Sumber video' };
const kolHtml = d => `<div class="mut small">Kolom dikenali: ${Object.entries(d.dikenali || {}).map(([k, v]) => `<b>${KOL[k] || k}</b> ← <code>${esc(v)}</code>`).join(', ') || 'tidak ada'}.${(d.tidakDikenali || []).length ? ` Tidak dipakai: ${(d.tidakDikenali || []).slice(0, 14).map(x => `<code>${esc(x)}</code>`).join(', ')}.` : ''}</div>`;
function hasilHtml(f, r) {
  if (r.jenis === 'video') return `<div class="note ok">${ic('check', 16)}<div><b>${esc(f)}: data per video masuk.</b> ${num(r.video)} video-produk, ${num(r.produk)} etalase, ${num(r.akun)} akun. ${r.periode ? `Periode ${tgp(r.periode.dari)} – ${tgp(r.periode.sampai)}.` : '<b>Periode tidak terbaca dari nama file</b>; buka "Pengaturan lanjutan" untuk mengisinya.'} Biaya ${rp(r.jumlah.spend)}, omzet iklan ${rp(r.jumlah.revenue)}, ${num(r.jumlah.orders)} pesanan.${r.idRusak ? ` <b>${num(r.idRusak)} baris dilewati karena ID video rusak</b> (Excel membulatkan angka panjang; simpan kolom ID sebagai teks).` : ''}${r.dilewati ? ` ${num(r.dilewati)} baris dilewati.` : ''}${kolHtml(r)}</div></div>`;
  const cocok = r.cocok === true ? '<b class="up">cocok dengan baris Total di file</b>' : r.cocok === false ? `<b class="down">TIDAK cocok dengan baris Total di file</b> (file: biaya ${rp(r.totalFile.spend)}${r.totalFile.orders != null ? `, ${num(r.totalFile.orders)} pesanan` : ''})` : '';
  return `<div class="note ${r.cocok === false ? '' : 'ok'}">${ic(r.cocok === false ? 'warn' : 'check', 16)}<div><b>${esc(f)}: laporan harian masuk.</b> ${num(r.baris)} baris, ${num(r.hari)} hari${r.dari ? ` (${tg(r.dari)} – ${tgp(r.sampai)})` : ''}. ${r.jumlah ? `Total biaya ${rp(r.jumlah.spend)}, ${num(r.jumlah.orders)} pesanan, omzet iklan ${rp(r.jumlah.revenue)}${cocok ? ' · ' + cocok : ''}.` : ''}${r.dilewati ? ` ${num(r.dilewati)} baris dilewati.` : ''}${r.barisTotalDiabaikan ? ` ${num(r.barisTotalDiabaikan)} baris total tidak dijumlahkan ulang.` : ''}${kolHtml(r)}</div></div>`;
}

// ---------- Halaman ----------
export async function pageIklan() {
  const d = await api('/api/ads' + qs()), edit = can('data:ubah'), p = d.pilih;
  const ins = insights(d), mt = d.materi, s = d.sumber || {};
  const kosong = !d.adaData && !mt;
  const sumber = (s.harian || s.video) ? `<div class="srcbar mut small">${ic('file', 14)}<span>Sumber: ${s.harian ? `harian <b>${tgl(s.harian.dari)} – ${tgl(s.harian.sampai)}</b>` : 'harian —'} · ${s.video ? `video <b>${s.video.dari ? tgl(s.video.dari) + ' – ' + tgl(s.video.sampai) : 'periode ?'}</b> (${num(s.video.baris)} baris)` : 'video —'}</span></div>` : '';
  return head('Iklan', 'megaphone', 'Apakah uang iklan menghasilkan untung? ROAS = omzet iklan ÷ biaya iklan; titik impas dihitung dari margin tokomu.', edit ? `<button class="btn" data-act="ad-new">${ic('plus', 16)} Catat biaya</button>` : '')
    + sumberNote('iklan') + sumber
    + (kosong ? `<div class="note">${ic('info', 16)}<div><b>Belum ada data iklan.</b> Impor file dari TikTok Ads Manager di bagian bawah halaman, atau catat biayanya manual.</div></div>` : '')
    + (ins.length ? card('Kesimpulan', `<ul class="sum">${ins.map(x => `<li class="${x.tone}">${ic(x.icon, 16)}<span>${x.html}</span></li>`).join('')}</ul>`, '<span class="mut small">disusun otomatis dari angka di bawah</span>') : '')
    + `<div class="sech2">${tgl(p.dari)}${p.dari === p.sampai ? '' : ' – ' + tgl(p.sampai)} <span class="mut">· dibanding ${tgl(d.sebelumnya.dari)} – ${tgl(d.sebelumnya.sampai)}</span></div>`
    + kpis(d) + grafik(d)
    + `<div class="grid g2 eq">${cardCorong(d)}${cardJenisAkun(d)}</div>`
    + cardProduk(d) + cardKreator(d) + cardTindakan(d) + cardVideo(d)
    + cardPeriode(d) + cardSkuLama(d) + cardMateriLama(d) + cardToko(d)
    + caraBaca(d) + cardImpor(d, edit);
}
// Dipanggil router setelah halaman tampil: mengisi tabel video (data diambil terpisah supaya halaman utama tidak berat).
// Di layar sempit tabel berubah jadi kartu; label kolom diambil dari judul kolom (CSS memakai atribut data-l)
export const labelCells = () => document.querySelectorAll('table.at').forEach(t => {
  const L = [...t.querySelectorAll('thead th')].map(h => h.textContent.replace(/ [↓↑]$/, '').trim());
  t.querySelectorAll('tbody tr').forEach(r => [...r.children].forEach((c, i) => { if (i && L[i] && !c.dataset.l) c.dataset.l = L[i]; }));
});
export const afterIklan = () => { syncSortUi(); labelCells(); loadVideos(); };

// ---------- Interaksi ----------
function adModal() {
  openModal(`<h2>Catat biaya iklan</h2><form id="adForm"><label class="f">Toko<select name="shop_id">${S.shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
  <div class="form2"><label class="f">Tanggal<input type="date" name="day" value="${S.me.today}" required></label><label class="f">Biaya iklan (Rp)<input name="spend" inputmode="numeric" placeholder="350000" required></label></div>
  <div class="form2 adv"><label class="f">SKU produk<small>Kosongkan untuk seluruh toko</small><input name="sku"></label><label class="f">Omzet dari iklan (Rp)<small>Opsional</small><input name="ad_revenue" inputmode="numeric"></label></div>
  <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
function resetModal() {
  openModal(`<h2>Hapus semua data iklan?</h2><form id="adReset"><p>Ini menghapus <b>seluruh</b> data iklan di aplikasi: laporan harian, rincian materi, data per video, dan catatan impor, untuk <b>semua toko</b>. Pesanan, produk, dan modal <b>tidak</b> ikut terhapus. Tindakan ini tidak bisa dibatalkan (data bisa diimpor lagi dari file).</p>
  <label class="f">Ketik <b>HAPUS</b> untuk melanjutkan<input name="konfirmasi" autocomplete="off" required></label><div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn danger">Hapus semua</button></div></form>`);
}
let tq;
document.addEventListener('click', async e => {
  const sortTh = e.target.closest('th.srt'); if (sortTh) { const k = sortTh.dataset.vs; setV(V.sort === k ? { dir: V.dir === 'desc' ? 'asc' : 'desc' } : { sort: k, dir: k === 'posted' || k === 'roas' ? 'desc' : 'desc' }); return syncSortUi(); }
  if (e.target.closest('#vdir')) { setV({ dir: V.dir === 'desc' ? 'asc' : 'desc' }); return syncSortUi(); }
  if (e.target.closest('#vMore')) return setV({ limit: V.limit + 50 });
  const t = e.target.closest('[data-act="ad-new"],[data-act="ad-reset"],#impAdGo'); if (!t) return;
  try {
    if (t.dataset.act === 'ad-new') return adModal();
    if (t.dataset.act === 'ad-reset') return resetModal();
    const out = $('#impAdOut'), text = $('#impAdText').value;
    if (!PICK.length && !text.trim()) { out.innerHTML = `<div class="note">${ic('info', 16)}<div>Pilih file dulu, atau tempel isi tabel.</div></div>`; return; }
    t.disabled = true; out.innerHTML = '<span class="mut small">Mengimpor…</span>';
    const jobs = PICK.length ? PICK : [{ name: 'tempel', text }], html = []; let okN = 0;
    for (const j of jobs) {
      try {
        const r = await api('/api/import/iklan', { method: 'POST', body: { shop_id: $('#impAdShop').value, text: j.text, file_b64: j.b64, filename: j.name, replace: $('#impAdReplace').checked, default_day: $('#impAdDay').value || undefined, from: $('#impAdFrom').value || undefined, to: $('#impAdTo').value || undefined } });
        html.push(hasilHtml(j.name, r)); okN++;
      } catch (er) { html.push(`<div class="note">${ic('warn', 16)}<div><b class="down">${esc(j.name)}: gagal.</b> ${esc(er.message)}${er.data ? kolHtml(er.data) : ''}</div></div>`); }
      out.innerHTML = html.join('') + (okN < jobs.length || html.length < jobs.length ? '<span class="mut small">Mengimpor…</span>' : '');
    }
    t.disabled = false; if (okN) { toast(`${okN} file masuk`); V.limit = 25; setTimeout(() => S.refresh(), 3500); }
  } catch (er) { const b = $('#impAdGo'); if (b) b.disabled = false; fail(er); }
});
document.addEventListener('keydown', e => { const th = e.target.closest?.('th.srt'); if (th && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); th.click(); } });
document.addEventListener('input', e => { if (e.target.id !== 'vq') return; clearTimeout(tq); tq = setTimeout(() => setV({ q: e.target.value.trim(), limit: 25 }), 250); });
document.addEventListener('change', async e => {
  const id = e.target.id;
  if (id === 'vp') return setV({ produk: e.target.value, limit: 25 });
  if (id === 'vl') return setV({ label: e.target.value, limit: 25 });
  if (id === 'vs') { setV({ sort: e.target.value, dir: 'desc' }); return syncSortUi(); }
  if (id !== 'impAdFile') return;
  PICK = []; const list = $('#impAdList'); list.textContent = '';
  for (const f of [...e.target.files].slice(0, 4)) {
    if (/\.xlsx$/i.test(f.name)) { if (f.size > 3.2e6) { toast(`${f.name}: terlalu besar (maks. sekitar 3 MB). Ekspor per rentang tanggal yang lebih pendek.`, true); continue; } PICK.push({ name: f.name, b64: await b64(f), size: f.size }); }
    else PICK.push({ name: f.name, text: await f.text(), size: f.size });
  }
  list.innerHTML = PICK.map(x => `${ic('file', 13)} ${esc(x.name)} <span class="mut">(${kb(x.size)})</span>`).join('<br>');
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'adForm') { e.preventDefault(); try { await api('/api/ads', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); toast('Biaya iklan tersimpan'); S.refresh(); } catch (er) { fail(er); } }
  if (e.target.id === 'adReset') { e.preventDefault(); try { const r = await api('/api/ads/reset', { method: 'POST', body: { konfirmasi: $('#adReset [name=konfirmasi]').value.trim() } }); closeModal(); toast(`Terhapus: ${num(r.harian)} hari, ${num(r.video)} video`); S.refresh(); } catch (er) { fail(er); } }
});
