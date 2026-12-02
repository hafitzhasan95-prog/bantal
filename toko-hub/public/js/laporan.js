// Laporan harian / mingguan / bulanan: pilih jenis dan tanggal bebas (mis. 1 atau 20 Oktober), lihat semua aspek dalam satu halaman.
// Server menghitung semuanya (lib/laporan.js, definisi penjualan sama dengan halaman lain); halaman ini hanya menampilkan dan menyusun kesimpulan dari angka itu.
import { $, esc, ic, api, S, can, rp, rpS, num, pctS, dec, dn, head, empty, kpi, openModal, closeModal, toast, fail, addD } from './core.js';
import { bars, donut, hbars, stack, heat, spark, progress, fx } from './charts.js';

const Lp = { type: 'hari', date: null, metric: 'omzet', data: null };
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'], H3 = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const tp = d => `${Number(d.slice(8, 10))} ${BLN[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const tpS = d => `${Number(d.slice(8, 10))} ${BLN[Number(d.slice(5, 7)) - 1].slice(0, 3)}`;
const addM = (d, n) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10); };
const pc0 = v => (v == null ? '-' : Math.round(v * 100) + '%');
const STATUS = { COMPLETED: ['Selesai', ''], DELIVERED: ['Terkirim', ''], IN_TRANSIT: ['Dalam pengiriman', 'c2'], AWAITING_COLLECTION: ['Menunggu kurir', 'c2'], AWAITING_SHIPMENT: ['Perlu dikirim', 'c3'], ON_HOLD: ['Ditahan', 'c3'], PARTIALLY_SHIPPING: ['Dikirim sebagian', 'c2'], UNPAID: ['Belum dibayar', 'c4'], CANCELLED: ['Dibatalkan', 'c5'] };
const card = (title, body, right = '', cls = '') => `<div class="card ${cls}"><div class="ch"><h3>${title}</h3>${right}</div>${body}</div>`;
const rv = (a, b) => `<b>${a}</b>${b ? `<span class="mut"> · ${b}</span>` : ''}`;
const fr = (a, b) => (b ? (a - b) / Math.abs(b) : null);
const dlt = d => (d == null || !Number.isFinite(d) ? '' : `<span class="dl ${d >= 0 ? 'up' : 'down'}"><i>${d >= 0 ? '▲' : '▼'}</i>${dec(Math.abs(d) * 100, 1)}%</span>`);
const namaPeriode = P => P.type === 'hari' ? 'hari sebelumnya' : P.type === 'minggu' ? 'minggu sebelumnya' : 'bulan sebelumnya';
const labelBanding = P => P.type === 'hari' ? `${HARI[dow(P.pFrom)]}, ${tp(P.pFrom)}` : P.type === 'minggu' ? `${tp(P.pFrom)} – ${tp(P.pTo)}` : `${BLN[Number(P.pFrom.slice(5, 7)) - 1]} ${P.pFrom.slice(0, 4)}${P.berjalan ? ` (${P.hari} hari pertama)` : ''}`;

// ---------- Kontrol periode ----------
function controls(r) {
  const P = r.periode, t = S.me.today, ms = S.shops.filter(s => S.f.platform === 'all' || s.platform === S.f.platform);
  if (S.f.shop && !ms.some(s => s.id === S.f.shop)) S.f.shop = 0;
  const seg = (g, items, cur) => `<div class="seg2" ${g ? `data-g="${g}"` : ''}>${items.map(([v, l]) => `<button ${g ? 'data-v' : 'data-lt'}="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const input = P.type === 'bulan' ? `<input type="month" id="lDate" value="${P.date.slice(0, 7)}" max="${t.slice(0, 7)}" aria-label="Pilih bulan">` : `<input type="date" id="lDate" value="${P.date}" max="${t}" aria-label="Pilih tanggal">`;
  const nextOff = P.to >= t;
  const chips = P.type === 'hari' ? [['Hari ini', t], ['Kemarin', addD(t, -1)], ['Tgl 1 bulan ini', t.slice(0, 8) + '01']]
    : P.type === 'minggu' ? [['Minggu ini', t], ['Minggu lalu', addD(t, -7)]] : [['Bulan ini', t], ['Bulan lalu', addM(t.slice(0, 8) + '01', -1)]];
  return `<div class="lbar">${seg('', [['hari', 'Harian'], ['minggu', 'Mingguan'], ['bulan', 'Bulanan']], P.type)}
    <div class="lnav"><button class="btn sm" data-lnav="-1" aria-label="Sebelumnya">${ic('chevron', 14).replace('<svg', '<svg style="transform:rotate(180deg)"')}</button>${input}<button class="btn sm" data-lnav="1" aria-label="Berikutnya" ${nextOff ? 'disabled' : ''}>${ic('chevron', 14)}</button></div>
    <div class="lchipr">${chips.map(([l, d]) => `<button class="lchip ${d >= P.from && d <= P.to && (P.type !== 'hari' || d === P.date) ? 'on' : ''}" data-ld="${d}">${l}</button>`).join('')}</div>
    <span class="grow"></span>
    ${seg('platform', [['all', 'Semua'], ['tiktok', 'TikTok Shop'], ['shopee', 'Shopee']], S.f.platform)}
    ${ms.length > 1 ? `<select id="fShop" aria-label="Pilih toko" style="width:auto"><option value="0">Semua toko</option>${ms.map(s => `<option value="${s.id}" ${S.f.shop === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}</div>`;
}

// ---------- Kesimpulan otomatis ----------
function insights(r) {
  const k = r.kpi, kp = r.sebelumnya, d = r.delta, P = r.periode, pl = r.pelanggan, ps = pl.pesanan, out = [], add = (tone, icon, html) => out.push({ tone, icon, html });
  const sel = P.hariIni ? 'hari ini' : 'pada periode ini';
  if (!k.pesanan) {
    add('warn', 'info', `Belum ada penjualan ${sel}.`);
  } else {
    const ch = kp.omzet > 0 && d.omzet != null ? `, ${d.omzet >= 0 ? 'naik' : 'turun'} <b>${dec(Math.abs(d.omzet) * 100, 0)}%</b> dibanding ${namaPeriode(P)}` : kp.omzet > 0 ? '' : ` (${namaPeriode(P)} tidak ada penjualan)`;
    add(d.omzet == null ? 'info' : d.omzet >= 0 ? 'good' : 'bad', d.omzet != null && d.omzet < 0 ? 'down' : 'up', `<b>${num(k.pesanan)} pesanan</b> terjual dengan omzet <b>${rp(k.omzet)}</b>${ch}.`);
  }
  if (ps.total) add('info', 'users', `<b>${pctS(ps.persenBaru)}</b> pesanan dari pembeli baru dan <b>${pctS(ps.persenLama)}</b> dari pembeli lama (${num(pl.pembeli.unik)} pembeli unik).${pl.awalData ? ' Data pembeli baru mulai tersimpan, jadi pembeli baru terlihat lebih banyak dari sebenarnya.' : ''}`);
  const tp1 = r.produk[0];
  if (tp1) add(tp1.persen > .6 ? 'warn' : 'info', 'box', `Produk terlaris: <b>${esc(dn(tp1.nama))}</b>, ${pctS(tp1.persen)} dari omzet produk${tp1.persen > .6 ? ' (penjualan sangat bergantung pada satu produk)' : ''}.`);
  if (k.pesanan) {
    if (r.seri.jenis === 'jam') { const mx = r.seri.sekarang.reduce((b, x) => (x.pesanan > b.pesanan ? x : b), { pesanan: 0 }); if (mx.pesanan > 0) add('info', 'clock', `Jam tersibuk: <b>${String(mx.jam).padStart(2, '0')}:00–${String(mx.jam).padStart(2, '0')}:59 WIB</b> (${num(mx.pesanan)} pesanan).`); }
    else { const b = r.seri.sekarang.reduce((b, x) => (x.omzet > b.omzet ? x : b), { omzet: -1 }); if (b.omzet > 0) add('info', 'clock', `Hari terbaik: <b>${HARI[dow(b.day)]}, ${tpS(b.day)}</b> (${rp(b.omzet)}, ${num(b.pesanan)} pesanan).`); }
  }
  if (k.batal > 0) {
    const why = r.status.batal[0], tinggi = k.persenBatal >= .1;
    add(tinggi ? 'warn' : 'info', tinggi ? 'warn' : 'info', `${tinggi ? 'Tingkat pembatalan tinggi: ' : ''}<b>${num(k.batal)} pesanan dibatalkan</b> (${pctS(k.persenBatal)} dari pesanan tercatat)${why ? `; alasan terbanyak: “${esc(why.alasan)}” (${esc(why.pihak.toLowerCase())})` : ''}.`);
  }
  if (k.untung != null) add(k.untung >= 0 ? 'good' : 'bad', k.untung >= 0 ? 'up' : 'down', `Untung <b>${rp(k.untung)}</b>${k.margin != null ? ` (margin ${pctS(k.margin)})` : ''}${k.estimasi ? '; sebagian masih estimasi karena belum cair' : ''}.`);
  else if (k.tanpaModal) add('warn', 'info', `Untung belum bisa dihitung: ${num(k.tanpaModal)} pesanan memakai produk yang modalnya belum diisi (<a href="#/toko">isi di menu Toko</a>).`);
  if (r.asal.persenKreator > 0) add('info', 'gift', `<b>${pctS(r.asal.persenKreator)}</b> pesanan datang lewat kreator (omzet ${rpS(r.asal.kreator.omzet)}).`);
  if (r.iklan.roas != null) add(r.iklan.roas < 1 ? 'warn' : 'info', 'megaphone', `Iklan: biaya ${rpS(r.iklan.biaya)}, ROAS <b>${dec(r.iklan.roas, 1)}x</b>${r.iklan.roas < 1 ? ' (omzet iklan lebih kecil dari biayanya)' : ''}.`);
  if (r.proyeksi) add('info', 'chart', `Jika laju bulan ini bertahan, omzet akhir bulan sekitar <b>${rpS(r.proyeksi.omzet)}</b> (estimasi kasar).`);
  if (r.target && r.target.omzet > 0 && r.periode.berjalan) add(r.target.proyeksiPersen >= 1 ? 'good' : 'warn', 'check', `Target bulan ${rpS(r.target.omzet)}: tercapai <b>${pctS(r.target.persen)}</b>${r.target.perluPerHari != null ? `; perlu rata-rata ${rpS(r.target.perluPerHari)} per hari selama ${r.target.sisaHari} hari lagi` : ''}.`);
  if (r.tempo && r.tempo.kemarin.pesanan > 0) { const dd = fr(r.tempo.sekarang.pesanan, r.tempo.kemarin.pesanan); add(dd >= 0 ? 'good' : 'warn', 'pulse', `Sampai jam ${String(r.tempo.sampaiJam).padStart(2, '0')}:59, ${num(r.tempo.sekarang.pesanan)} pesanan (kemarin pada jam yang sama ${num(r.tempo.kemarin.pesanan)}): ${dd >= 0 ? 'lebih cepat' : 'lebih lambat'} ${dec(Math.abs(dd) * 100, 0)}%.`); }
  return out.slice(0, 8);
}
const cardKesimpulan = r => card('Kesimpulan', `<ul class="sum">${insights(r).map(x => `<li class="${x.tone}">${ic(x.icon, 16)}<span>${x.html}</span></li>`).join('')}</ul>`, '<span class="mut small">disusun otomatis dari angka di bawah</span>');

// ---------- Kartu angka ----------
function kpis(r) {
  const k = r.kpi, kp = r.sebelumnya, d = r.delta, S0 = r.seri.sekarang, pl = r.pelanggan.pesanan;
  const sOm = spark(S0.map(x => x.omzet)), sPs = spark(S0.map(x => x.pesanan));
  return `<div class="kgrid">
    ${kpi('Omzet', rpS(k.omzet), `${num(k.pcs)} pcs terjual`, d.omzet, { icon: 'wallet', full: rp(k.omzet), to: k.omzet, k: 'rpS', spark: sOm })}
    ${kpi('Pesanan terjual', num(k.pesanan), `dari ${num(k.pesananTotal)} tercatat`, d.pesanan, { icon: 'cart', to: k.pesanan, k: 'num', spark: sPs })}
    ${kpi('Rata-rata per pesanan', k.aov == null ? '—' : rpS(k.aov), 'nilai keranjang', d.aov, { icon: 'receipt', full: k.aov == null ? '' : rp(k.aov), to: k.aov, k: 'rpS' })}
    ${k.untung != null ? kpi('Untung', rpS(k.untung), `margin ${pctS(k.margin)}${k.estimasi ? ' · sebagian estimasi' : ''}`, d.untung, { icon: 'up', cls: k.untung < 0 ? 'down' : '', full: rp(k.untung), to: k.untung, k: 'rpS' }) : kpi('Untung', '—', k.tanpaModal ? 'isi modal produk dulu' : 'belum bisa dihitung', null, { icon: 'up' })}
    ${kpi('Dibatalkan', num(k.batal), `${pctS(k.persenBatal)} dari tercatat`, fr(k.batal, kp.batal), { icon: 'undo', inv: true, to: k.batal, k: 'num' })}
    ${kpi('Pembeli baru', pl.total ? pctS(pl.persenBaru) : '—', pl.total ? `${num(r.pelanggan.pembeli.unik)} pembeli unik` : 'belum ada data pembeli', null, { icon: 'users', to: pl.total ? pl.persenBaru : null, k: 'pct' })}
  </div>`;
}

// ---------- Hari ini: tempo  |  Bulan: target & proyeksi ----------
function cardTempo(r) {
  const t = r.tempo; if (!t) return '';
  const a = t.sekarang, b = t.kemarin, dp = fr(a.pesanan, b.pesanan), dr = fr(a.omzet, b.omzet);
  return card('Tempo hari ini', `<div class="grid g3 stack" style="margin:0">
    <div><div class="kl">Pesanan sampai jam ${String(t.sampaiJam).padStart(2, '0')}:59</div><div class="opsn">${num(a.pesanan)}</div><div class="kd"><span class="mut">kemarin ${num(b.pesanan)}</span> ${dlt(dp)}</div></div>
    <div><div class="kl">Omzet sampai jam yang sama</div><div class="opsn">${rpS(a.omzet)}</div><div class="kd"><span class="mut">kemarin ${rpS(b.omzet)}</span> ${dlt(dr)}</div></div>
    <div><div class="kl">Perkiraan sehari penuh</div><div class="opsn">${b.omzet > 0 && a.omzet > 0 ? '≈ ' + rpS(a.omzet / Math.max(1e-9, b.omzet) * (r.sebelumnya.omzet || 0)) : '—'}</div><div class="kd"><span class="mut">${b.omzet > 0 ? 'laju hari ini × total kemarin (kasar)' : 'butuh data kemarin'}</span></div></div></div>`, '<span class="mut small">dibanding kemarin pada jam yang sama</span>');
}
function cardTarget(r) {
  const T = r.target; if (!T) return '';
  const P = r.periode, canEdit = can('data:ubah'), pr = r.proyeksi;
  const edit = canEdit ? `<button class="btn sm" id="lTarget">${ic('edit', 14)} ${T.omzet ? 'Ubah target' : 'Atur target'}</button>` : '';
  if (!T.omzet && !pr) return T.omzet || !canEdit ? '' : card('Target bulanan', `<p class="mut" style="margin:0 0 10px">Tetapkan target omzet bulanan untuk melihat kemajuan dan berapa yang perlu dicapai per hari.</p>${edit}`);
  const mark = T.omzet && pr ? pr.omzet / T.omzet : null;
  return card('Target & proyeksi', `<div class="tgt"><div>
      ${T.omzet ? `<div class="kd" style="justify-content:space-between;margin-bottom:8px"><span><b style="font-size:1.1rem">${rpS(T.tercapai)}</b> <span class="mut">dari ${rpS(T.omzet)}</span></span><b>${pctS(T.persen)}</b></div>${progress(Math.min(1, T.persen), mark != null && mark <= 1.25 ? Math.min(1, mark) : null)}
        <p class="small mut" style="margin:10px 0 0">${P.berjalan ? `${T.sisaHari} hari tersisa${T.perluPerHari != null ? ` · perlu rata-rata <b>${rpS(T.perluPerHari)}</b> per hari` : ''}` : 'Bulan sudah selesai.'}</p>` : '<p class="mut" style="margin:0">Belum ada target. Atur target untuk melihat kemajuan.</p>'}
    </div><div class="kv2">
      ${pr ? `<div class="ln"><span class="mut">Proyeksi omzet akhir bulan</span><b>${rpS(pr.omzet)}</b></div><div class="ln"><span class="mut">Proyeksi pesanan</span><b>${num(pr.pesanan)}</b></div>${pr.untung != null ? `<div class="ln"><span class="mut">Proyeksi untung</span><b>${rpS(pr.untung)}</b></div>` : ''}${T.omzet ? `<div class="ln"><span class="mut">Proyeksi vs target</span><b>${pctS(T.proyeksiPersen)}</b></div>` : ''}<p class="small mut" style="margin:2px 0 0">Estimasi kasar: rata-rata ${P.hari} hari pertama dikali ${pr.hariBulan} hari. Tidak memperhitungkan hari ramai/sepi.</p>` : '<p class="small mut" style="margin:0">Proyeksi muncul setelah 3 hari berjalan dan ada penjualan.</p>'}
      ${edit ? `<div>${edit}</div>` : ''}</div></div>`);
}

// ---------- Tren ----------
function trendItems(r, m) {
  const a = r.seri.sekarang, b = r.seri.sebelumnya;
  if (r.seri.jenis === 'jam') return a.map((x, i) => ({ l: x.jam % 3 === 0 ? String(x.jam).padStart(2, '0') : '', t: `${String(x.jam).padStart(2, '0')}:00–${String(x.jam).padStart(2, '0')}:59 WIB`, v: x[m], p: b[i] ? b[i][m] : null }));
  // seluruh hari dalam periode (periode berjalan: hari yang belum terjadi tetap tampil kosong supaya grafik tidak melebar)
  const P = r.periode, by = new Map(a.map((x, i) => [x.day, { x, p: b[i] }])), items = [];
  for (let d = P.from; d <= P.to; d = addD(d, 1)) {
    const e = by.get(d), lab = P.type === 'minggu' ? `${H3[dow(d)]} ${Number(d.slice(8))}` : String(Number(d.slice(8)));
    items.push({ l: lab, t: `${HARI[dow(d)]}, ${tp(d)}${e ? '' : ' (belum terjadi)'}`, v: e ? (e.x[m] ?? 0) : 0, p: e && e.p ? (e.p[m] ?? 0) : null });
  }
  return items;
}
function trendBody(r) {
  const m = Lp.metric === 'untung' && r.seri.jenis === 'jam' ? 'omzet' : Lp.metric, isRp = m !== 'pesanan', hari = r.periode.type === 'hari';
  const opts = [['omzet', 'Omzet'], ['pesanan', 'Pesanan'], ...(r.seri.jenis === 'hari' && r.kpi.untung != null ? [['untung', 'Untung']] : [])];
  const tools = `<div class="seg2" data-g="">${opts.map(([v, l]) => `<button data-lm="${v}" class="${m === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  return `<div class="ch"><h3>${m === 'omzet' ? 'Omzet' : m === 'pesanan' ? 'Pesanan' : 'Untung'} per ${hari ? 'jam' : 'hari'}</h3>${tools}</div>
    ${bars(trendItems(r, m), { fmt: isRp ? rpS : num, legend: [hari ? tp(r.periode.from) : 'Periode ini', hari ? tp(r.periode.pFrom) : labelBanding(r.periode)] })}
    ${hari ? '<p class="small mut" style="margin:6px 0 0">Jam dalam WIB. Garis biru = jam yang sama pada hari pembanding.</p>' : ''}`;
}
const cardTrend = r => `<div class="card" id="lTrend">${trendBody(r)}</div>`;

// ---------- Pembeli baru vs lama ----------
function cardPembeli(r) {
  const p = r.pelanggan, ps = p.pesanan, pb = p.pembeli, om = p.omzet, fq = p.frekuensi, pv = p.sebelumnya;
  const ket = '<p class="small mut" style="margin:-4px 0 12px"><b>Baru</b> = pertama kali membeli di periode ini · <b>Lama</b> = sudah pernah membeli sebelum periode ini. Dihitung dari riwayat pesanan yang tersimpan.</p>';
  if (!ps.total) return card('Pembeli baru vs lama', ket + empty('Belum ada pesanan dengan data pembeli pada periode ini.') + (p.tanpaData.pesanan ? `<p class="small mut">${num(p.tanpaData.pesanan)} pesanan tanpa data pembeli.</p>` : ''));
  const sel = pv.persenBaru != null && ps.persenBaru != null ? (ps.persenBaru - pv.persenBaru) * 100 : null;
  const pill = sel == null ? '' : `<span class="pill ${Math.abs(sel) < 1 ? '' : sel > 0 ? 'good' : 'warn'}">${Math.abs(sel) < 1 ? 'Sama seperti' : sel > 0 ? `Pembeli baru naik ${dec(sel, 0)} poin dari` : `Pembeli baru turun ${dec(-sel, 0)} poin dari`} ${namaPeriode(r.periode)} (${pc0(pv.persenBaru)})</span>`;
  const totalFq = fq.satu + fq.dua + fq.tigaPlus;
  const riwayat = p.dataSejak ? Math.round((Date.parse(S.me.today) - Date.parse(p.dataSejak)) / 86400e3) : 0;
  return card('Pembeli baru vs lama', ket + `<div class="grid g2" style="margin:0;align-items:center">
    <div class="dsplit">${donut([{ l: 'Pembeli baru', v: ps.baru, c: 'c1' }, { l: 'Pembeli lama', v: ps.lama, c: 'c2' }], { center: pc0(ps.persenBaru), sub: 'pembeli baru' })}
      <div class="kv2">
        <div class="ln"><span><i class="dot-k c1"></i>Pembeli baru</span><b>${num(ps.baru)} pesanan · ${pctS(ps.persenBaru)}</b></div>
        <div class="ln"><span><i class="dot-k c2"></i>Pembeli lama</span><b>${num(ps.lama)} pesanan · ${pctS(ps.persenLama)}</b></div>
        <div class="ln"><span class="mut">Pembeli unik</span><b>${num(pb.unik)} (${num(pb.baru)} baru · ${num(pb.lama)} lama)</b></div>
        <div class="ln"><span class="mut">Pesanan per pembeli</span><b>${pb.pesananPerPembeli == null ? '-' : dec(pb.pesananPerPembeli, 2)}</b></div>
      </div></div>
    <div><div class="sech2">Omzet dari pembeli baru vs lama</div>${stack([{ l: 'Baru', v: om.baru, c: 'c1' }, { l: 'Lama', v: om.lama, c: 'c2' }])}
      <div class="kd" style="justify-content:space-between;margin-top:6px"><span><i class="dot-k c1"></i>Baru <b>${rpS(om.baru)}</b> (${pctS(om.persenBaru)})</span><span><i class="dot-k c2"></i>Lama <b>${rpS(om.lama)}</b> (${pctS(om.persenLama)})</span></div>
      <div class="sech2">Seberapa sering mereka membeli (seluruh riwayat)</div>
      ${hbars([{ l: 'Beli 1 kali', v: fq.satu, r: rv(num(fq.satu), totalFq ? pc0(fq.satu / totalFq) : '') }, { l: 'Beli 2 kali', v: fq.dua, c: 'c2', r: rv(num(fq.dua), totalFq ? pc0(fq.dua / totalFq) : '') }, { l: 'Beli 3 kali atau lebih', v: fq.tigaPlus, c: 'c3', r: rv(num(fq.tigaPlus), totalFq ? pc0(fq.tigaPlus / totalFq) : '') }], { max: Math.max(1, fq.satu, fq.dua, fq.tigaPlus) })}</div></div>
    <div class="lchips" style="margin-top:12px">${pill}${p.awalData ? '<span class="pill warn">Periode ini mencakup awal data: pembeli lama sebelum itu terlihat sebagai baru</span>' : ''}${riwayat < 120 && !p.awalData ? `<span class="pill warn">Riwayat pembeli baru ${num(riwayat)} hari: yang membeli sebelum ${tp(p.dataSejak)} terhitung baru, jadi pembeli lama sebenarnya bisa lebih banyak</span>` : ''}</div>
    <p class="small mut" style="margin:8px 0 0">${p.dataSejak ? `Riwayat pembeli tersimpan sejak ${tp(p.dataSejak)}. ` : ''}${p.tanpaData.pesanan ? `${num(p.tanpaData.pesanan)} pesanan (${rpS(p.tanpaData.omzet)}) tanpa data pembeli tidak ikut dihitung. ` : ''}Nama pembeli tidak disimpan; hanya kode acak satu arah.</p>`);
}

// ---------- Ke mana omzet pergi, status, produk, asal, iklan ----------
function cardPembagian(r) {
  const k = r.kpi, rows = [['Biaya marketplace', k.biaya, 'c5'], ['Modal barang (HPP)', k.modal, 'c3'], ['Alokasi iklan', k.iklan, 'c2']].filter(x => x[1] > 0);
  if (k.untung != null) rows.push([k.untung >= 0 ? 'Untung' : 'Rugi', k.untung, k.untung >= 0 ? '' : 'c5']);
  if (!k.omzet || !rows.length) return card('Ke mana omzet pergi', `<div class="empty">${k.tanpaModal ? 'Isi modal produk (menu Toko) untuk melihat pembagian omzet.' : 'Belum ada data.'}</div>`);
  return card('Ke mana omzet pergi', hbars(rows.map(([l, v, c]) => ({ l, v: Math.abs(v), c, r: rv(rpS(v), pctS(v / k.omzet)) })), { max: k.omzet }) + `<p class="small mut" style="margin:10px 0 0">Persen dari omzet ${rp(k.omzet)}. ${k.untung == null ? 'Untung belum bisa dihitung penuh: ' + (k.tanpaModal ? 'sebagian modal produk masih kosong' : 'biaya pesanan belum cair') + '. ' : ''}${k.estimasi ? 'Sebagian biaya masih estimasi (pesanan belum cair). ' : ''}</p>`);
}
function cardStatus(r) {
  const st = Object.entries(r.status.perStatus).sort((a, b) => b[1] - a[1]), tot = st.reduce((a, [, n]) => a + n, 0);
  if (!tot) return card('Status pesanan', empty('Belum ada pesanan.'));
  const b = r.status.batal, cod = r.status.cod;
  return card('Status & pembatalan', hbars(st.map(([k2, n]) => ({ l: (STATUS[k2] || [k2])[0], v: n, c: (STATUS[k2] || ['', ''])[1], r: rv(num(n), pc0(n / tot)) })), { max: tot })
    + (b.length ? `<div class="sech2">Alasan pembatalan</div>${hbars(b.map(x => ({ l: x.alasan, s: esc(x.pihak), v: x.jumlah, c: 'c5', r: `<b>${num(x.jumlah)}</b>` })), { stack: true })}` : '')
    + `<div class="kv2" style="margin-top:12px"><div class="ln"><span class="mut">Bayar di tempat (COD)</span><b>${num(cod.n)} dari ${num(cod.total)} pesanan${cod.persen != null ? ` · ${pc0(cod.persen)}` : ''}</b></div></div>`);
}
function cardProduk(r) {
  if (!r.produk.length) return card('Produk terlaris', empty('Belum ada produk terjual.'));
  return card('Produk terlaris', hbars(r.produk.slice(0, 8).map(p => ({ l: dn(p.nama), s: `${num(p.qty)} pcs · ${num(p.pesanan)} pesanan · ${p.modalKosong ? '<span class="down">modal kosong</span>' : `kontribusi ${rpS(p.kontribusi)}`}`, v: p.omzet, r: rv(rpS(p.omzet), pc0(p.persen)) })), { stack: true }), `<a class="btn sm" href="#/produk">Semua produk</a>`);
}
function cardAsal(r) {
  const a = r.asal, tot = a.kreator.n + a.lainnya.n;
  const iklan = r.iklan, ik = r.iklanSebelumnya;
  const asal = card('Asal pesanan', tot ? `<div class="dsplit">${donut([{ l: 'Lewat kreator', v: a.kreator.n, c: 'c3' }, { l: 'Lainnya (organik/iklan)', v: a.lainnya.n, c: 'c4' }], { size: 112, center: pc0(a.persenKreator), sub: 'kreator' })}
      <div class="kv2"><div class="ln"><span><i class="dot-k c3"></i>Kreator</span><b>${num(a.kreator.n)} · ${rpS(a.kreator.omzet)}</b></div><div class="ln"><span><i class="dot-k c4"></i>Lainnya</span><b>${num(a.lainnya.n)} · ${rpS(a.lainnya.omzet)}</b></div></div></div>
    ${a.top.length ? `<div class="sech2">Kreator teratas</div>${hbars(a.top.map(t => ({ l: t.nama || t.handle, s: esc(t.handle || ''), v: t.omzet, c: 'c3', r: rv(rpS(t.omzet), num(t.pesanan) + ' pesanan') })), { stack: true })}` : ''}` : empty('Belum ada pesanan.'));
  const dBiaya = ik.biaya ? fr(iklan.biaya, ik.biaya) : null;
  const adv = card('Iklan', iklan.biaya > 0 ? `<div class="kv2"><div class="ln"><span class="mut">Biaya iklan</span><b>${rp(iklan.biaya)} ${dlt(dBiaya)}</b></div>
      <div class="ln"><span class="mut">Omzet dari iklan</span><b>${iklan.omzetIklan ? rp(iklan.omzetIklan) : '-'}</b></div>
      <div class="ln"><span class="mut">ROAS</span><b>${iklan.roas != null ? dec(iklan.roas, 1) + 'x' : '-'}</b></div>
      <div class="ln"><span class="mut">Biaya iklan / omzet toko</span><b>${r.kpi.omzet ? pctS(iklan.biaya / r.kpi.omzet) : '-'}</b></div></div>` : `<div class="empty">Belum ada data iklan pada periode ini. <a href="#/iklan">Isi / impor di menu Iklan</a>.</div>`);
  return `<div style="display:grid;gap:14px;align-content:start">${asal}${adv}</div>`;
}
function cardToko(r) {
  const t = r.toko || []; if (t.length < 2) return '';
  const tot = t.reduce((a, x) => a + x.omzet, 0);
  return card('Per toko / marketplace', hbars(t.map(x => ({ l: x.nama, s: `${x.platform === 'tiktok' ? 'TikTok Shop' : 'Shopee'} · ${num(x.pesanan)} pesanan`, v: x.omzet, c: x.platform === 'tiktok' ? 'c1' : 'c3', r: rv(rpS(x.omzet), tot ? pc0(x.omzet / tot) : '') })), { stack: true }), '<span class="mut small">bagian dari omzet</span>');
}
function cardTikTok(r) {
  const k = r.kpi, kp = r.sebelumnya, d = r.delta; if (k.gmv == null && k.pengunjung == null) return '';
  const t = (l, v, dd) => `<div><div class="kl">${l}</div><div class="opsn" style="font-size:1.2rem">${v}</div><div class="kd">${dlt(dd)}</div></div>`;
  return card('Statistik TikTok Shop', `<div class="grid g4" style="margin:0">${t('GMV TikTok', k.gmv == null ? '—' : rpS(k.gmv), d.gmv)}${t('Pengunjung', k.pengunjung == null ? '—' : num(k.pengunjung), d.pengunjung)}${t('Konversi pengunjung', k.konversi == null ? '—' : pctS(k.konversi), fr(k.konversi, kp.konversi))}${t('Klik tayangan (CTR)', k.ctr == null ? '—' : pctS(k.ctr), fr(k.ctr, kp.ctr))}</div>
    <p class="small mut" style="margin:10px 0 0">GMV dan angka pesanan di analitik TikTok memakai definisi TikTok sendiri, jadi bisa berbeda dari omzet di atas (yang dihitung dari daftar pesanan).${r.catatan.hariTanpaAnalitik.length ? ` ${num(r.catatan.hariTanpaAnalitik.length)} hari belum punya analitik.` : ''}</p>`);
}
const cardCatatan = r => `<details class="card fold"><summary>Catatan & definisi</summary>
  <p class="small"><b>Pesanan terjual</b> = bukan sampel, bukan dibatalkan, bukan belum dibayar. Sama dengan menu Pesanan, Ringkasan, dan Analisa.</p>
  <p class="small"><b>Pembanding</b>: ${esc(labelBanding(r.periode))}${r.periode.berjalan ? '. Periode ini belum selesai, jadi dibandingkan pada jumlah hari yang sama.' : '.'}</p>
  ${r.catatan.estimasi ? `<p class="small">${num(r.catatan.estimasi)} pesanan memakai biaya <b>estimasi</b> karena belum cair.</p>` : ''}${r.catatan.tanpaModal ? `<p class="small">${num(r.catatan.tanpaModal)} pesanan belum dihitung untungnya karena modal produk kosong.</p>` : ''}
  <p class="small">Jam memakai zona waktu WIB. Pembeli baru/lama hanya dari riwayat pesanan yang tersimpan di aplikasi.</p></details>`;

function body(r) {
  const P = r.periode, ban = labelBanding(P);
  const hero = `<div class="lhero"><div><div class="lt">${esc(P.judul)}</div><div class="ls">${P.hariIni ? 'Hari ini, sampai sekarang · ' : ''}${P.type !== 'hari' ? `${num(P.hari)} hari${P.berjalan ? ' berjalan' : ''} · ` : ''}dibanding ${esc(ban)}</div></div>
    <div class="pa noprint"><button class="btn sm" data-lprint>${ic('file', 14)} Cetak / PDF</button><select id="lExp" class="btn sm" style="width:auto" aria-label="Unduh CSV"><option value="">Unduh CSV…</option><option value="seri">Tren ${P.type === 'hari' ? 'per jam' : 'per hari'}</option><option value="produk">Produk terlaris</option><option value="pembeli">Pembeli baru vs lama</option></select></div></div>`;
  return controls(r) + hero + cardKesimpulan(r) + kpis(r) + (P.hariIni ? cardTempo(r) : '') + (P.type === 'bulan' ? cardTarget(r) : '') + cardTrend(r) + cardPembeli(r)
    + `<div class="grid g2 eq">${cardPembagian(r)}${cardStatus(r)}</div><div class="grid g2 eq">${cardProduk(r)}${cardAsal(r)}</div>`
    + cardToko(r) + (P.type !== 'hari' && r.jam.heat.flat().some(Boolean) ? card('Jam sibuk', heat(r.jam.heat), '<span class="mut small">jumlah pesanan per hari & jam (WIB)</span>') : '') + cardTikTok(r) + cardCatatan(r);
}

export async function pageLaporan() {
  const t = S.me.today; if (!Lp.date) Lp.date = t;
  const r = await api(`/api/laporan?type=${Lp.type}&date=${Lp.date}&platform=${S.f.platform}&shop=${S.f.shop || 0}`);
  Lp.data = r; Lp.date = r.periode.date;
  return head('Laporan', 'file', '') + body(r);
}

// ---------- Interaksi ----------
const go = () => S.refresh();
const doPrint = () => { document.body.classList.add('print-page'); const off = () => { document.body.classList.remove('print-page'); window.removeEventListener('afterprint', off); }; window.addEventListener('afterprint', off); setTimeout(() => window.print(), 50); };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-lt],[data-lnav],[data-ld],[data-lm],[data-lprint],#lTarget'); if (!t || !$('#lDate') && !t.dataset.lm) return;
  if (t.dataset.lt) { Lp.type = t.dataset.lt; return go(); }
  if (t.dataset.lnav) { const d = Number(t.dataset.lnav), T = S.me.today; Lp.date = Lp.type === 'hari' ? addD(Lp.date, d) : Lp.type === 'minggu' ? addD(Lp.date, 7 * d) : addM(Lp.date.slice(0, 8) + '01', d); if (Lp.date > T) Lp.date = T; return go(); }
  if (t.dataset.ld) { Lp.date = t.dataset.ld; return go(); }
  if (t.dataset.lm && Lp.data) { Lp.metric = t.dataset.lm; const el = $('#lTrend'); if (el) { el.innerHTML = trendBody(Lp.data); fx(el); } return; }
  if (t.dataset.lprint !== undefined) return doPrint();
  if (t.id === 'lTarget') openTarget();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'lDate' && t.value) { Lp.date = t.type === 'month' ? t.value + '-01' : t.value; go(); }
  if (t.id === 'lExp' && t.value && Lp.data) { const P = Lp.data.periode; location.href = `/api/laporan/export?type=${P.type}&date=${P.date}&platform=${S.f.platform}&shop=${S.f.shop || 0}&jenis=${t.value}`; t.value = ''; }
});
function openTarget() {
  const cur = Lp.data?.target?.omzet || '';
  openModal(`<div class="mhead"><h2>Target omzet bulanan</h2><button class="btn sm" data-close>${ic('x', 14)}</button></div>
    <form id="tgtForm" class="hform"><label class="f">Target omzet per bulan (Rp)<input id="tgtVal" inputmode="numeric" value="${cur}" placeholder="mis. 50000000" autocomplete="off"><small>Berlaku untuk setiap bulan. Kosongkan atau isi 0 untuk menghapus target.</small></label>
    <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
  $('#tgtForm').onsubmit = async ev => {
    ev.preventDefault(); const v = $('#tgtVal').value.replace(/[^\d]/g, '');
    try { await api('/api/target', { method: 'POST', body: { omzet: v ? Number(v) : 0 } }); closeModal(); toast('Target disimpan'); go(); } catch (er) { fail(er); }
  };
}
