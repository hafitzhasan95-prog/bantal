// Laporan harian / mingguan / bulanan untuk semua aspek: ringkasan, tren, pembeli baru vs lama, status & pembatalan, produk, asal pesanan, iklan, jam sibuk.
// Semua angka memakai definisi penjualan yang sama dengan halaman lain (SELL di analytics.js) dan, untuk untung, rumus yang sama dengan halaman Pesanan.
// Periode bisa dipilih bebas lewat tanggal: harian (tanggal itu), mingguan (Senin-Minggu yang memuat tanggal itu), bulanan (bulan yang memuat tanggal itu).
import { db, getSetting, setSetting } from './db.js';
import { shopIds, inList, SELL } from './analytics.js';
import { analisaHarian } from './analisa-harian.js';
import { today, addDays, daysBetween } from './dates.js';

const R = v => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const frac = (c, p) => (p ? (c - p) / Math.abs(p) : null);
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'], BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const tglPanjang = d => { const x = new Date(d + 'T00:00:00Z'); return `${x.getUTCDate()} ${BULAN[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };

// Periode terpilih + periode pembanding (sebelumnya, pada jumlah hari yang sama bila periode terpilih belum selesai).
export function periodeLaporan(type, date) {
  type = ['hari', 'minggu', 'bulan'].includes(type) ? type : 'hari';
  const t = today(); date = ok(date) ? date : t; if (date > t) date = t;
  let from, to;
  if (type === 'hari') { from = to = date; }
  else if (type === 'minggu') { const dow = new Date(date + 'T00:00:00Z').getUTCDay(); from = addDays(date, -((dow + 6) % 7)); to = addDays(from, 6); }
  else { const [y, m] = date.split('-').map(Number); from = `${date.slice(0, 7)}-01`; to = `${date.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; }
  const berjalan = to > t, end = berjalan ? t : to, hari = daysBetween(from, end) + 1;
  let pFrom, pTo;
  if (type === 'hari') { pFrom = pTo = addDays(from, -1); }
  else if (type === 'minggu') { pFrom = addDays(from, -7); pTo = addDays(pFrom, hari - 1); }
  else { const p = addDays(from, -1), [py, pm] = p.split('-').map(Number); pFrom = `${p.slice(0, 7)}-01`; pTo = berjalan ? addDays(pFrom, hari - 1) : `${p.slice(0, 7)}-${String(new Date(Date.UTC(py, pm, 0)).getUTCDate()).padStart(2, '0')}`; }
  const dow = new Date(from + 'T00:00:00Z').getUTCDay(), [fy, fm] = from.split('-').map(Number);
  const judul = type === 'hari' ? `${HARI[dow]}, ${tglPanjang(from)}` : type === 'minggu' ? `${tglPanjang(from)} – ${tglPanjang(to)}` : `${BULAN[fm - 1]} ${fy}`;
  return { type, date, from, to, end, berjalan, hari, pFrom, pTo, judul, hariIni: type === 'hari' && from === t };
}

// Pembeli baru vs lama: seorang pembeli "baru" bila pesanan terjual PERTAMA-nya (di seluruh riwayat yang tersimpan) jatuh di dalam periode laporan; "lama" bila sudah pernah membeli sebelum periode dimulai.
// Semua pesanan pembeli itu pada periode ikut golongannya, jadi persentase pesanan, omzet, dan pembeli konsisten. Identitas pembeli hanya berupa kode acak (HMAC), tidak pernah nama/ID asli.
// Hanya dari data yang tersimpan (sejak sinkron pertama): pembeli yang dulu pernah beli sebelum data ada akan terhitung "baru".
async function pelanggan(L, from, to) {
  const rows = await db.all(`WITH f AS (
      SELECT buyer_hash, MIN(day) AS first_day, COUNT(*)::int AS total FROM orders WHERE shop_id IN ${L} AND ${SELL()} AND buyer_hash IS NOT NULL GROUP BY buyer_hash)
    SELECT o.buyer_hash, o.gross, f.first_day, f.total FROM orders o JOIN f ON f.buyer_hash=o.buyer_hash
    WHERE o.shop_id IN ${L} AND ${SELL('o')} AND o.day BETWEEN ? AND ?`, [from, to]);
  const tanpa = await db.get(`SELECT COUNT(*)::int AS n, COALESCE(SUM(gross),0) AS om FROM orders WHERE shop_id IN ${L} AND ${SELL()} AND buyer_hash IS NULL AND day BETWEEN ? AND ?`, [from, to]);
  const since = await db.get(`SELECT MIN(day) AS d FROM orders WHERE shop_id IN ${L} AND buyer_hash IS NOT NULL`);
  const o = { baru: { n: 0, om: 0 }, lama: { n: 0, om: 0 } }, buyers = new Map();
  for (const r of rows) {
    const k = r.first_day >= from ? 'baru' : 'lama'; o[k].n++; o[k].om += Number(r.gross);
    if (!buyers.has(r.buyer_hash)) buyers.set(r.buyer_hash, { k, total: Number(r.total) });
  }
  const bn = [...buyers.values()].filter(b => b.k === 'baru').length, bl = buyers.size - bn, jml = o.baru.n + o.lama.n, om = o.baru.om + o.lama.om;
  const freq = { satu: 0, dua: 0, tigaPlus: 0 }; for (const b of buyers.values()) { if (b.total >= 3) freq.tigaPlus++; else if (b.total === 2) freq.dua++; else freq.satu++; }
  const d = since && since.d || null;
  return {
    pesanan: { baru: o.baru.n, lama: o.lama.n, total: jml, persenBaru: jml ? o.baru.n / jml : null, persenLama: jml ? o.lama.n / jml : null },
    omzet: { baru: R(o.baru.om), lama: R(o.lama.om), persenBaru: om ? o.baru.om / om : null, persenLama: om ? o.lama.om / om : null },
    pembeli: { unik: buyers.size, baru: bn, lama: bl, persenBaru: buyers.size ? bn / buyers.size : null, persenLama: buyers.size ? bl / buyers.size : null, pesananPerPembeli: buyers.size ? jml / buyers.size : null },
    frekuensi: freq, tanpaData: { pesanan: tanpa.n, omzet: R(tanpa.om) }, dataSejak: d, awalData: !d || from <= d,   // awalData: periode mencakup hari pertama data, jadi semua pembeli terlihat "baru"
  };
}

const ps = a => `COALESCE(${a}pstatus, CASE ${a}status WHEN 'batal' THEN 'CANCELLED' WHEN 'selesai' THEN 'COMPLETED' WHEN 'dikirim' THEN 'IN_TRANSIT' ELSE 'AWAITING_SHIPMENT' END)`;

async function detail(L, from, to) {
  const W = [from, to];
  const [qty, status, batalRows, bayar, produk, asal, kreator, iklan, jam, toko] = await Promise.all([
    db.get(`SELECT COALESCE(SUM(i.qty),0)::int AS qty, COUNT(DISTINCT o.id)::int AS n FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')}`, W),
    db.all(`SELECT ${ps('')} AS st, COUNT(*)::int AS n FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY 1`, W),
    db.all(`SELECT cancel_by AS pihak, COALESCE(NULLIF(cancel_reason,''), 'Tanpa alasan') AS alasan, COUNT(*)::int AS n FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND ${ps('')}='CANCELLED' GROUP BY 1,2 ORDER BY n DESC LIMIT 6`, W),
    db.get(`SELECT COUNT(*) FILTER (WHERE is_cod=1)::int AS cod, COUNT(*)::int AS n FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND ${SELL()}`, W),
    db.all(`SELECT i.sku, MAX(i.name) AS nama, SUM(i.qty)::int AS qty, SUM(i.qty*i.price) AS omzet, COUNT(DISTINCT o.id)::int AS pesanan, BOOL_OR(p.hpp IS NULL) AS modal_kosong, SUM(i.qty*COALESCE(p.hpp,0)) AS modal
      FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} GROUP BY i.sku ORDER BY omzet DESC LIMIT 10`, W),
    db.get(`SELECT COUNT(*) FILTER (WHERE creator_id IS NOT NULL)::int AS k_n, COALESCE(SUM(gross) FILTER (WHERE creator_id IS NOT NULL),0) AS k_om, COUNT(*) FILTER (WHERE creator_id IS NULL)::int AS l_n, COALESCE(SUM(gross) FILTER (WHERE creator_id IS NULL),0) AS l_om
      FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND ${SELL()}`, W),
    db.all(`SELECT c.name, c.handle, COUNT(*)::int AS pesanan, SUM(o.gross) AS omzet FROM orders o JOIN creators c ON c.id=o.creator_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} GROUP BY c.id ORDER BY omzet DESC LIMIT 5`, W),
    db.get(`SELECT COALESCE(SUM(spend),0) AS spend, COALESCE(SUM(rev),0) AS rev, COALESCE(SUM(orders),0)::int AS orders FROM (
        SELECT COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend, COALESCE(NULLIF(MAX(CASE WHEN sku='' THEN ad_revenue END),0), SUM(CASE WHEN sku!='' THEN ad_revenue END), 0) AS rev,
          COALESCE(MAX(CASE WHEN sku='' THEN orders END), SUM(orders), 0) AS orders FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day) x`, W),
    db.all(`SELECT EXTRACT(isodow FROM o.ordered_at::timestamptz AT TIME ZONE 'Asia/Jakarta')::int AS dow, EXTRACT(hour FROM o.ordered_at::timestamptz AT TIME ZONE 'Asia/Jakarta')::int AS jam, COUNT(*)::int AS n, COALESCE(SUM(o.gross),0) AS omzet
      FROM orders o WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} AND o.ordered_at IS NOT NULL GROUP BY 1,2`, W),
    db.all(`SELECT s.id, s.name, s.platform, COUNT(*)::int AS n, COALESCE(SUM(o.gross),0) AS omzet FROM orders o JOIN shops s ON s.id=o.shop_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} GROUP BY s.id, s.name, s.platform ORDER BY omzet DESC`, W),
  ]);
  const tot = produk.reduce((a, p) => a + Number(p.omzet), 0);
  return {
    qty: qty.qty, status: Object.fromEntries(status.map(r => [r.st, r.n])), batal: batalRows.map(r => ({ pihak: { BUYER: 'Pembeli', SELLER: 'Penjual', SYSTEM: 'Platform / sistem' }[String(r.pihak || '').toUpperCase()] || 'Tidak diketahui', alasan: r.alasan, jumlah: r.n })),
    cod: { n: bayar.cod, total: bayar.n, persen: bayar.n ? bayar.cod / bayar.n : null },
    produk: produk.map(p => ({ sku: p.sku, nama: p.nama, qty: p.qty, pesanan: p.pesanan, omzet: R(p.omzet), persen: null, modalKosong: p.modal_kosong, kontribusi: p.modal_kosong ? null : R(Number(p.omzet) - Number(p.modal)) })),
    asal: { kreator: { n: asal.k_n, omzet: R(asal.k_om) }, lainnya: { n: asal.l_n, omzet: R(asal.l_om) }, top: kreator.map(k => ({ nama: k.name, handle: k.handle, pesanan: k.pesanan, omzet: R(k.omzet) })) },
    iklan: { biaya: R(iklan.spend), omzetIklan: R(iklan.rev), pesanan: iklan.orders, roas: Number(iklan.spend) > 0 && Number(iklan.rev) > 0 ? Number(iklan.rev) / Number(iklan.spend) : null },
    jam: jam.map(r => ({ dow: r.dow, jam: r.jam, n: r.n, omzet: R(r.omzet) })), toko: toko.map(r => ({ id: r.id, nama: r.name, platform: r.platform, pesanan: r.n, omzet: R(r.omzet) })),
    _totalProduk: tot,
  };
}

const kpiOf = (a, d, tiktok) => ({
  omzet: a.omzet, pesanan: a.pesananJual, aov: a.pesananJual ? R(a.omzet / a.pesananJual) : null, pcs: d.qty, batal: a.batal, pesananTotal: a.pesananApp, persenBatal: a.tingkatBatal,
  untung: a.untung, margin: a.margin, untungDihitung: a.untungDihitung, tanpaModal: a.tanpaModal, estimasi: a.estimasi, biaya: a.biaya, modal: a.modal, iklan: a.iklan,
  gmv: tiktok.tersedia ? tiktok.gmv : null, pengunjung: tiktok.tersedia ? tiktok.visitors : null, ctr: tiktok.tersedia ? tiktok.ctr : null, konversi: tiktok.tersedia ? tiktok.konversi : null,
});

export async function laporan(f, type, date) {
  const P = periodeLaporan(type, date), ids = await shopIds(f), L = inList(ids);
  const [cur, prev, dCur, dPrev, plgCur, plgPrev] = await Promise.all([analisaHarian(f, P.from, P.end), analisaHarian(f, P.pFrom, P.pTo), detail(L, P.from, P.end), detail(L, P.pFrom, P.pTo), pelanggan(L, P.from, P.end), pelanggan(L, P.pFrom, P.pTo)]);
  const k = kpiOf(cur.app, dCur, cur.tiktok), kp = kpiOf(prev.app, dPrev, prev.tiktok);
  const delta = Object.fromEntries(['omzet', 'pesanan', 'aov', 'untung', 'gmv', 'pengunjung', 'biaya', 'iklan', 'pcs'].map(x => [x, frac(k[x], kp[x])]));
  for (const p of dCur.produk) p.persen = dCur._totalProduk ? p.omzet / dCur._totalProduk : null;
  delete dCur._totalProduk; delete dPrev._totalProduk;
  // seri waktu: per jam (laporan harian) atau per hari (mingguan/bulanan), dengan periode pembanding sejajar
  let seri;
  if (P.type === 'hari') {
    const byJam = d => { const a = Array.from({ length: 24 }, (_, h) => ({ jam: h, pesanan: 0, omzet: 0 })); for (const r of d.jam) { a[r.jam].pesanan += r.n; a[r.jam].omzet += r.omzet; } return a; };
    seri = { jenis: 'jam', sekarang: byJam(dCur), sebelumnya: byJam(dPrev) };
  } else {
    const pick = h => h.map(x => ({ day: x.day, pesanan: x.pesananJual, omzet: x.omzet, untung: x.untung, gmv: x.gmv }));
    seri = { jenis: 'hari', sekarang: pick(cur.harian), sebelumnya: pick(prev.harian) };
  }
  // tempo hari ini: dibanding kemarin pada jam yang sama
  let tempo = null;
  if (P.hariIni) { const h = (new Date(Date.now() + 7 * 3600e3)).getUTCHours(), upto = a => a.filter(x => x.jam <= h).reduce((s, x) => ({ pesanan: s.pesanan + x.pesanan, omzet: s.omzet + x.omzet }), { pesanan: 0, omzet: 0 }); tempo = { sampaiJam: h, sekarang: upto(seri.sekarang), kemarin: upto(seri.sebelumnya) }; }
  const heat = Array.from({ length: 7 }, () => new Array(24).fill(0)); for (const r of dCur.jam) heat[r.dow - 1][r.jam] += r.n;
  const sell = k.pesanan || 0;
  // Bulanan: proyeksi akhir bulan (rata-rata harian berjalan x jumlah hari; estimasi kasar, tidak memperhitungkan pola hari) dan kemajuan menuju target.
  let proyeksi = null, target = null;
  if (P.type === 'bulan') {
    const hariBulan = daysBetween(P.from, P.to) + 1, tgt = Number(await getSetting('target_omzet_bulanan')) || 0, sisa = hariBulan - P.hari;
    if (P.berjalan && P.hari >= 3 && k.pesanan) proyeksi = { hariBerlalu: P.hari, hariBulan, omzet: R(k.omzet / P.hari * hariBulan), pesanan: R(k.pesanan / P.hari * hariBulan), untung: k.untung != null && k.untungDihitung === k.pesanan ? R(k.untung / P.hari * hariBulan) : null };
    if (tgt > 0) target = { omzet: tgt, tercapai: k.omzet, persen: k.omzet / tgt, sisaHari: P.berjalan ? sisa : 0, perluPerHari: P.berjalan && sisa > 0 ? R(Math.max(0, tgt - k.omzet) / sisa) : null, proyeksiPersen: proyeksi ? proyeksi.omzet / tgt : null };
    else target = { omzet: 0 };
  }
  return { periode: P, proyeksi, target, kpi: k, sebelumnya: kp, delta, seri, tempo, pelanggan: { ...plgCur, sebelumnya: { persenBaru: plgPrev.pesanan.persenBaru, persenLama: plgPrev.pesanan.persenLama, pembeliPersenBaru: plgPrev.pembeli.persenBaru } },
    status: { perStatus: dCur.status, batal: dCur.batal, persenBatal: k.persenBatal, cod: dCur.cod }, produk: dCur.produk, asal: { ...dCur.asal, persenKreator: sell ? dCur.asal.kreator.n / sell : null }, iklan: dCur.iklan, iklanSebelumnya: dPrev.iklan, jam: { heat, perJam: seri.jenis === 'jam' ? seri.sekarang : null }, toko: dCur.toko,
    tiktok: cur.tiktok, harian: cur.harian, catatan: { estimasi: cur.app.estimasi, tanpaModal: cur.app.tanpaModal, hariTanpaAnalitik: cur.tiktok.hariTanpaAnalitik } };
}

// Target omzet bulanan (satu angka, berlaku untuk setiap bulan; 0 = tanpa target).
export async function simpanTarget(v) {
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0 || x > 1e13) { const e = new Error('Target harus berupa angka rupiah (0 untuk menghapus).'); e.status = 400; throw e; }
  await setSetting('target_omzet_bulanan', Math.round(x)); return { omzet: Math.round(x) };
}

// Hal yang perlu dikerjakan SEKARANG (tidak bergantung pada periode laporan): umur pesanan yang belum dikirim dan stok yang diperkirakan habis.
export async function operasi(f) {
  const ids = await shopIds(f), L = inList(ids), t = today(), d14 = addDays(t, -13);
  const [stok, kirim] = await Promise.all([
    db.all(`SELECT p.sku, MAX(p.name) AS nama, SUM(p.stock)::int AS stok, MIN(p.min_stock)::int AS mn, COALESCE(MAX(v.q), 0)::int AS q14
      FROM products p LEFT JOIN (SELECT i.sku, SUM(i.qty) AS q FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} GROUP BY i.sku) v ON v.sku=p.sku
      WHERE p.shop_id IN ${L} AND p.stock IS NOT NULL GROUP BY p.sku`, [d14, t]),
    db.all(`SELECT ordered_at FROM orders WHERE shop_id IN ${L} AND COALESCE(is_sample,0)=0 AND pstatus IN ('AWAITING_SHIPMENT','ON_HOLD') AND ordered_at IS NOT NULL AND day >= ?`, [addDays(t, -30)]),
  ]);
  const now = Date.now(), umur = kirim.map(r => (now - Date.parse(r.ordered_at)) / 3600e3).filter(Number.isFinite);
  const bucket = { kurang12: 0, jam12_24: 0, jam24_48: 0, lebih48: 0 };
  for (const h of umur) { if (h < 12) bucket.kurang12++; else if (h < 24) bucket.jam12_24++; else if (h < 48) bucket.jam24_48++; else bucket.lebih48++; }
  // perkiraan habis = stok / rata-rata terjual per hari (14 hari terakhir); hanya ditampilkan bila habis dalam 14 hari atau sudah di bawah batas minimum
  const habis = stok.map(r => { const perHari = r.q14 / 14, hari = perHari > 0 ? r.stok / perHari : null; return { sku: r.sku, nama: r.nama, stok: r.stok, minimum: r.mn, perHari: Math.round(perHari * 10) / 10, hariHabis: hari == null ? null : Math.round(hari * 10) / 10 }; })
    .filter(r => r.stok <= r.minimum || (r.hariHabis != null && r.hariHabis <= 14)).sort((a, b) => (a.hariHabis ?? 1e9) - (b.hariHabis ?? 1e9) || a.stok - b.stok).slice(0, 8);
  return { kirim: { total: umur.length, ...bucket, tertuaJam: umur.length ? Math.round(Math.max(...umur)) : 0 }, stok: habis };
}
