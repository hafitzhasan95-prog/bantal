// Pemeriksaan API TikTok oleh pengembang (HANYA-BACA). MATI secara bawaan: aktif hanya bila DIAG_TOKEN (>= 32 karakter) diisi di Environment Variables,
// dan setiap permintaan wajib membawa header x-diag-token yang sama. Hapus variabelnya untuk mematikan.
//
// Dipakai untuk mempelajari BENTUK respons API TikTok tanpa menebak (dokumentasi TikTok tidak terjangkau dari lingkungan pengembangan):
//  - hanya endpoint BACA yang boleh (daftar putih akar API; metode POST hanya untuk /search, /performance, /query); segmen berverba tulis (create, update, cancel, ship, ...) ditolak;
//  - yang dikembalikan hanya BENTUK: nama bidang + tipe + panjang daftar. Nilai hanya untuk bidang bertipe angka/status yang jelas BUKAN data pribadi
//    (jumlah uang, biaya, status, alasan, tipe, mata uang, waktu). Nama, alamat, telepon, email, ID pembeli, dan semua ID tidak pernah dikembalikan;
//  - nilai yang ditangkap antar langkah ({{nama}}) hanya hidup selama satu permintaan dan tidak dikembalikan.
import crypto from 'node:crypto';
import { tiktokAccess } from './sync.js';
import { rawRead, fetchAffiliateOrders } from './connectors/tiktok.js';
import { today, addDays } from './dates.js';
import { laporanKreator, performaKreator, laporanVideo, rewardReport, ordersWithEcon } from './kreator.js';

export const diagEnabled = () => String(process.env.DIAG_TOKEN || '').length >= 32;
export const diagAuthorized = req => {
  const a = crypto.createHash('sha256').update(String(req.headers['x-diag-token'] || '')).digest(), b = crypto.createHash('sha256').update(String(process.env.DIAG_TOKEN || '')).digest();
  return diagEnabled() && crypto.timingSafeEqual(a, b);
};

const ROOTS = new Set(['order', 'finance', 'product', 'analytics', 'return_refund', 'affiliate_seller', 'authorization', 'logistics', 'fulfillment', 'promotion', 'event', 'data_reconciliation']);
const BLOCK_SEG = new Set(['create', 'update', 'edit', 'delete', 'cancel', 'approve', 'reject', 'ship', 'split', 'combine', 'upload', 'activate', 'deactivate', 'publish', 'recover', 'confirm', 'deliver', 'print', 'label', 'remove', 'add', 'set', 'batch', 'import']);
export function pathAllowed(method, path) {
  if (typeof path !== 'string' || path.includes('..') || path.includes('//') || /[%?#\\\s]/.test(path)) return false;   // pengalihan path (../), sandi persen, query/fragmen disisipkan
  const m = /^\/([a-z_]+)\/(\d{6})((?:\/[A-Za-z0-9_.-]+)*)$/.exec(path);
  if (!m || !ROOTS.has(m[1])) return false;
  const segs = m[3].split('/').filter(Boolean);
  if (segs.some(s => BLOCK_SEG.has(s.toLowerCase()))) return false;
  if (method === 'GET') return true;
  return method === 'POST' && ['search', 'performance', 'query'].includes(segs[segs.length - 1] || '');
}

// ---- bentuk respons (bukan isi) ----
const SAFE_KEY = /(amount|fee|price|cost|total|discount|commission|tax|count|status|reason|type|currency|time|date|quantity|rate|ratio|percent|method|option|source|channel|initiator|granularity|is_|has_)/i;
const PII_KEY = /(name|address|phone|email|nick|avatar|url|link|message|note|token|cipher|secret|user|buyer|recipient|district|city|province|zip|postal|street|tracking|id$)/i;
function mergeElems(arr) {
  const part = arr.slice(0, 10), objs = part.filter(x => x && typeof x === 'object' && !Array.isArray(x));
  if (!objs.length || objs.length !== part.length) return arr[0];
  const m = {}; for (const o of objs) for (const [k, v] of Object.entries(o)) if (m[k] === undefined || m[k] === null) m[k] = v;
  return m;
}
export function sample(v, key = '', depth = 0) {
  if (v === null || v === undefined) return 'kosong';
  if (Array.isArray(v)) return v.length ? `[${v.length}× ${sample(mergeElems(v), key, depth + 1)}]` : '[kosong]';
  if (typeof v === 'object') {
    if (depth >= 9) return '{…}';
    const ks = Object.keys(v);
    return '{' + ks.slice(0, 150).map(k => `${k}: ${sample(v[k], k, depth + 1)}`).join(', ') + (ks.length > 150 ? ', …' : '') + '}';
  }
  const safe = SAFE_KEY.test(key) && !PII_KEY.test(key);
  if (typeof v === 'number') return safe ? String(v) : 'angka';
  if (typeof v === 'boolean') return String(v);
  const s = String(v);
  return safe && s.length <= 60 ? JSON.stringify(s) : 'teks';
}

const get = (o, p) => String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const subst = (v, vars) => {
  if (typeof v === 'string') { const only = /^\{\{(\w+)\}\}$/.exec(v); return only ? (vars[only[1]] ?? '') : v.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? ''); }
  if (Array.isArray(v)) return v.map(x => subst(x, vars));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, subst(x, vars)]));
  return v;
};
const VER_INVALID = /Invalid API version|36009004/i;

export async function runDiag(spec) {
  const { t, shop } = await tiktokAccess(spec.shop_id);
  const now = Math.floor(Date.now() / 1000), td = today();
  const vars = { now, d1: now - 86400, d3: now - 3 * 86400, d7: now - 7 * 86400, d30: now - 30 * 86400, today: td, tomorrow: addDays(td, 1), ago7: addDays(td, -7), ago30: addDays(td, -30), ago90: addDays(td, -90) };
  const out = [], t0 = Date.now();
  for (const st of (Array.isArray(spec.steps) ? spec.steps : []).slice(0, 30)) {
    if (Date.now() - t0 > 150000) { out.push({ name: st.name, ok: false, error: 'anggaran waktu habis' }); continue; }
    const method = String(st.method || 'GET').toUpperCase(), res = { name: String(st.name || st.path).slice(0, 80), ok: false };
    const versions = Array.isArray(st.versions) && st.versions.length ? st.versions : [null], invalid = [];
    for (const v of versions) {
      const path = String(subst(String(st.path), vars)).replace('{v}', v || '');
      if (!pathAllowed(method, path)) { res.error = `path/metode tidak diizinkan: ${method} ${path}`; break; }
      try {
        const d = await rawRead(t, shop, method, path, subst(st.query || {}, vars), st.body === undefined ? undefined : subst(st.body, vars));
        res.ok = true; res.path = path; res.shape = sample(d);
        for (const [k, jp] of Object.entries(st.capture || {})) { const val = get(d, jp); if (val !== undefined && val !== null) vars[k] = typeof val === 'number' ? val : String(val); }
        break;
      } catch (e) {
        const msg = String(e.message).slice(0, 320);
        if (VER_INVALID.test(msg)) { invalid.push(v); continue; }
        res.path = path; res.error = msg; break;
      }
    }
    if (invalid.length) res.invalidVersions = invalid;
    out.push(res);
  }
  return { ok: true, toko: shop.name, steps: out };
}

// Laporan diagnostik (hanya angka, tanpa nama/kode pembeli): ringkasan halaman Pesanan untuk satu hari + rekonsiliasi per hari antara omzet di database
// dan GMV dari analitik TikTok (shop_daily). Dipakai untuk membuktikan angka di data nyata tanpa perlu login.
import { db, getSetting } from './db.js';
import { pesananReport } from './pesanan.js';
import { shopIds, inList } from './analytics.js';
import { laporan, operasi } from './laporan.js';
export async function runLaporan(spec) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(spec.day || '') ? spec.day : today(), f = { platform: 'all', shop: 0 }, ids = await shopIds(f), L = inList(ids);
  const r = await pesananReport(f, day), from = addDays(day, -13);
  const ours = await db.all(`SELECT day, COUNT(*)::int AS n_semua,
      COUNT(*) FILTER (WHERE COALESCE(pstatus, CASE WHEN status='batal' THEN 'CANCELLED' ELSE 'X' END) NOT IN ('CANCELLED','UNPAID') AND COALESCE(is_sample,0)=0)::int AS n_jual,
      COALESCE(SUM(gross) FILTER (WHERE COALESCE(pstatus, CASE WHEN status='batal' THEN 'CANCELLED' ELSE 'X' END) NOT IN ('CANCELLED','UNPAID') AND COALESCE(is_sample,0)=0),0) AS omzet_jual,
      COALESCE(SUM(gross) FILTER (WHERE COALESCE(pstatus,'X') <> 'UNPAID' AND COALESCE(is_sample,0)=0),0) AS omzet_termasuk_batal
    FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY day ORDER BY day`, [from, day]);
  const tk = await db.all(`SELECT day, SUM(gmv) AS gmv, SUM(orders)::int AS orders, SUM(sku_orders)::int AS sku_orders, SUM(visitors)::int AS visitors, SUM(impressions)::int AS impressions, SUM(page_views)::int AS page_views FROM shop_daily WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY day ORDER BY day`, [from, day]);
  const tkBy = new Map(tk.map(x => [x.day, x]));
  const cov = await db.get(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE pstatus IS NOT NULL)::int AS n_pstatus, COUNT(*) FILTER (WHERE fee_total IS NOT NULL)::int AS n_cair, COUNT(*) FILTER (WHERE buyer_hash IS NOT NULL)::int AS n_pembeli, COUNT(*) FILTER (WHERE creator_id IS NOT NULL)::int AS n_kreator FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ?`, [from, day]);
  return {
    ok: true, day, ringkas: r.ringkas, rate: r.rate, batal: r.batal, sumber: r.sumber,
    pembeli: { baru: r.pembeli.baru, repeat: r.pembeli.repeat, total90: r.pembeli.total90, repeat90: r.pembeli.repeat90, tingkatRepeat90: r.pembeli.tingkatRepeat90 },
    produkTop: r.produk.slice(0, 8).map(p => ({ nama: p.nama, u7: p.u7, p7: p.p7, label: p.label, modalKosong: p.modalKosong })),
    contoh: r.pesanan.slice(0, 6).map(o => ({ kategori: o.kategori, pstatus: o.pstatus, harga: o.harga, biaya: o.biaya, aktual: o.biayaAktual, modal: o.modal, untung: o.untung, estimasi: o.estimasi, sumber: o.sumber.tipe, cod: o.cod })),
    cakupan14hari: cov,
    rekonsiliasi: ours.map(o => ({ day: o.day, appPesananSemua: o.n_semua, appPesananJual: o.n_jual, appOmzetJual: Math.round(o.omzet_jual), appOmzetTermasukBatal: Math.round(o.omzet_termasuk_batal),
      tiktokGmv: tkBy.has(o.day) ? Math.round(tkBy.get(o.day).gmv) : null, tiktokPesanan: tkBy.has(o.day) ? tkBy.get(o.day).orders : null, tiktokSkuPesanan: tkBy.has(o.day) ? tkBy.get(o.day).sku_orders : null,
      pengunjung: tkBy.has(o.day) ? tkBy.get(o.day).visitors : null, tayangan: tkBy.has(o.day) ? tkBy.get(o.day).impressions : null, lihatHalaman: tkBy.has(o.day) ? tkBy.get(o.day).page_views : null })),
  };
}

// Ringkasan angka halaman Kreator pada data nyata (tanpa nama, akun, atau id): memastikan laporan berjalan tanpa galat dan cukup cepat.
export async function runKreator(spec = {}) {
  const f = { platform: 'all', shop: 0 }, to = today(), from = addDays(to, -29), t = {}, tick = async (k, fn) => { const t0 = Date.now(); try { const v = await fn(); t[k] = Date.now() - t0; return v; } catch (e) { t[k] = 'GALAT: ' + e.message.slice(0, 200); return null; } };
  const [bulan, minggu, perf, vid, rw] = [await tick('laporanBulan_ms', () => laporanKreator(f, 'bulan', spec.anchor, { money: true })), await tick('laporanMinggu_ms', () => laporanKreator(f, 'minggu', spec.anchor, { money: true })),
    await tick('performa_ms', () => performaKreator(f, from, to, { money: true })), await tick('video_ms', () => laporanVideo(f, from, to, { money: true })), await tick('reward_ms', () => rewardReport(f, spec.month))];
  const sum = (a, k) => a.reduce((x, r) => x + (Number(r[k]) || 0), 0), top = perf ? [...perf].sort((a, b) => b.omzet - a.omzet) : [];
  return { ok: true, waktu: t,
    laporan: bulan ? { periode: bulan.periode, sekarang: bulan.sekarang, delta: bulan.delta, jumlahTop: bulan.top.length, rekomendasiJudul: bulan.rekomendasi.map(x => x.judul), pipeline: bulan.pipeline.status } : null,
    laporanMinggu: minggu ? { periode: minggu.periode, sekarang: minggu.sekarang } : null,
    performa: perf ? { kreator: perf.length, adaPenjualan: perf.filter(x => x.omzet > 0).length, omzet: sum(perf, 'omzet'), pesanan: sum(perf, 'pesanan'), komisi: sum(perf, 'komisi'), untung: sum(perf, 'untung'), tanpaModal: sum(perf, 'tanpaModal'),
      denganEr: perf.filter(x => x.er != null).length, denganTier: perf.filter(x => x.tier).length, denganVideo: perf.filter(x => x.video > 0).length, top3PersenOmzet: top.length && sum(perf, 'omzet') ? top.slice(0, 3).reduce((a, x) => a + x.omzet, 0) / sum(perf, 'omzet') : null } : null,
    video: vid ? { total: vid.total, dikembalikan: vid.rows.length, denganPesanan: vid.rows.filter(x => x.pesanan > 0).length, denganEr: vid.rows.filter(x => x.er != null).length, denganJudul: vid.rows.filter(x => x.judul).length, denganKreator: vid.rows.filter(x => x.kreator).length, omzetTotal: sum(vid.rows, 'omzet') } : null,
    reward: rw ? { month: rw.month, baris: rw.rows.length, aturanKosong: rw.aturanKosong, omzet: rw.total.omzet } : null };
}

// Rekonsiliasi pesanan satu hari (WIB) antara TikTok dan database: jumlah per status, pesanan yang hilang di salah satu sisi, selisih nilai, dan rincian nilai pembayaran
// (untuk mengetahui definisi GMV). Hanya angka: tidak ada ID pesanan, nama, atau data pembeli yang dikembalikan.
export async function runRekon(spec = {}) {
  const { t, shop } = await tiktokAccess(spec.shop_id), day = /^\d{4}-\d{2}-\d{2}$/.test(spec.day || '') ? spec.day : today();
  const t0 = Math.floor(Date.parse(day + 'T00:00:00+07:00') / 1000), t1 = t0 + 86400, N = v => Number(v) || 0;
  const orders = []; let tok = '', pages = 0, total = null;
  do {
    const d = await rawRead(t, shop, 'POST', '/order/202309/orders/search', { page_size: 50, sort_field: 'create_time', sort_order: 'DESC', ...(tok ? { page_token: tok } : {}) }, { create_time_ge: t0, create_time_lt: t1 });
    pages++; if (d.total_count != null) total = Number(d.total_count); orders.push(...(d.orders || [])); tok = d.next_page_token || '';
  } while (tok && pages < 40);
  const dbRows = await db.all(`SELECT order_no, pstatus, status, gross, is_sample, day, ordered_at FROM orders WHERE shop_id=? AND day=?`, [shop.id, day]), dbBy = new Map(dbRows.map(r => [r.order_no, r]));
  const cnt = (arr, f) => { const m = {}; for (const x of arr) { const k = f(x); m[k] = (m[k] || 0) + 1; } return m; };
  const pay = o => o.payment || {}, byStatus = {}, paidFlag = o => (Number(o.paid_time) > 0 ? 'bayar' : 'belum-bayar'), numLike = v => (typeof v === 'string' || typeof v === 'number') && /^-?\d+(\.\d+)?$/.test(String(v));
  for (const o of orders) { const k = `${o.status || '?'}|${paidFlag(o)}`, a = byStatus[k] || (byStatus[k] = { n: 0, unit_lines: 0, payment: {} });
    a.n++; a.unit_lines += (o.line_items || []).length; for (const [f, v] of Object.entries(pay(o))) if (numLike(v)) a.payment[f] = (a.payment[f] || 0) + N(v); }
  const ttIds = new Set(orders.map(o => String(o.id))), cross = {}, diffs = [];
  let missingInDb = 0, subTotalEqual = 0, subTotalDiff = 0, dayMismatch = 0;
  for (const o of orders) {
    const r = dbBy.get(String(o.id)); if (!r) { missingInDb++; continue; }
    const k = `${o.status} -> ${r.pstatus ?? 'NULL'}`; cross[k] = (cross[k] || 0) + 1;
    if (N(pay(o).sub_total) === N(r.gross)) subTotalEqual++; else { subTotalDiff++; if (diffs.length < 8) diffs.push({ tiktok: N(pay(o).sub_total), db: N(r.gross), total_amount: N(pay(o).total_amount) }); }
    if (r.day !== day) dayMismatch++;
  }
  const missingInTikTok = dbRows.filter(r => !ttIds.has(r.order_no)).length;
  let analytics = null;
  try { const a = await rawRead(t, shop, 'GET', '/analytics/202405/shop/performance', { start_date_ge: day, end_date_lt: addDays(day, 1), granularity: '1D', with_comparison: 'false', currency: 'LOCAL' });
    const iv = (a.performance && a.performance.intervals || [])[0] || null; analytics = iv ? { gmv: N(iv.gmv && iv.gmv.amount), orders: N(iv.orders), sku_orders: N(iv.sku_orders), units_sold: N(iv.units_sold), buyers: N(iv.buyers), refunds: N(iv.refunds && iv.refunds.amount), cancellations_and_returns: N(iv.cancellations_and_returns) } : null; } catch (e) { analytics = { error: String(e.message).slice(0, 200) }; }
  const hours = cnt(orders, o => String((new Date(o.create_time * 1000).getUTCHours() + 7) % 24).padStart(2, '0'));
  return { ok: true, day, tiktok: { total_count: total, diambil: orders.length, halaman: pages, perStatus: byStatus, perJam: hours },
    db: { total: dbRows.length, perPstatus: cnt(dbRows, r => r.pstatus ?? 'NULL'), perStatusLama: cnt(dbRows, r => r.status), sampel: dbRows.filter(r => r.is_sample).length },
    webhook: { terakhir: await getSetting('tiktok_webhook_last'), tandaTangan: await getSetting('tiktok_webhook_sig') },
    silang: cross, hilangDiDatabase: missingInDb, hilangDiTikTok: missingInTikTok, nilaiSama: subTotalEqual, nilaiBeda: subTotalDiff, contohBeda: diffs, tanggalBeda: dayMismatch, analitik: analytics };
}

// Daftar produk di database (judul · varian, stok, ada/tidaknya modal, terjual 30 hari): untuk menyusun aturan modal per produk. Nama produk adalah judul etalase (bukan data pribadi).
export async function runProduk() {
  const day = today(), rows = await db.all(`SELECT p.shop_id, p.sku, p.name, p.hpp IS NOT NULL AS ada_modal, p.stock,
      COALESCE((SELECT SUM(i.qty) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id=p.shop_id AND i.sku=p.sku AND o.day >= ?), 0)::int AS qty30,
      COALESCE((SELECT MAX(i.name) FROM order_items i WHERE i.sku=p.sku), '') AS nama_pesanan
    FROM products p ORDER BY qty30 DESC, p.name LIMIT 200`, [addDays(day, -29)]);
  const orphan = await db.all(`SELECT i.sku, MAX(i.name) AS nama, SUM(i.qty)::int AS qty30 FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku WHERE o.day >= ? AND p.sku IS NULL GROUP BY i.sku ORDER BY qty30 DESC LIMIT 50`, [addDays(day, -29)]);
  return { ok: true, produk: rows.map(r => ({ nama: r.name, namaPesanan: r.nama_pesanan, skuPanjang: String(r.sku).length, adaModal: r.ada_modal, stok: r.stock, qty30: r.qty30 })), tanpaKatalog: orphan.map(r => ({ nama: r.nama, qty30: r.qty30 })) };
}

// Laporan (harian/mingguan/bulanan) pada data nyata: HANYA angka dan jumlah. Tanpa nama produk/kreator/toko dan tanpa kode pembeli.
export async function runLap(spec = {}) {
  const f = { platform: 'all', shop: 0 }, r = await laporan(f, spec.type, spec.date), op = await operasi(f), pl = r.pelanggan, sm = k => r.seri.sekarang.reduce((a, x) => a + (x[k] || 0), 0);
  return {
    periode: { type: r.periode.type, from: r.periode.from, to: r.periode.to, hari: r.periode.hari, berjalan: r.periode.berjalan, pembanding: [r.periode.pFrom, r.periode.pTo] },
    kpi: r.kpi, delta: r.delta,
    pelanggan: { pesanan: pl.pesanan, omzet: pl.omzet, pembeli: pl.pembeli, frekuensi: pl.frekuensi, tanpaData: pl.tanpaData, dataSejak: pl.dataSejak, awalData: pl.awalData, sebelumnya: pl.sebelumnya },
    status: { perStatus: r.status.perStatus, alasanBatal: r.status.batal.length, cod: r.status.cod },
    produk: { jumlah: r.produk.length, tanpaModal: r.produk.filter(p => p.modalKosong).length, tiga: r.produk.slice(0, 3).map(p => ({ qty: p.qty, pesanan: p.pesanan, omzet: p.omzet, persen: p.persen })) },
    asal: { kreator: r.asal.kreator, lainnya: r.asal.lainnya, persenKreator: r.asal.persenKreator }, iklan: r.iklan, toko: r.toko ? r.toko.length : null,
    seri: { jenis: r.seri.jenis, titik: r.seri.sekarang.length, jumlahPesanan: sm('pesanan'), jumlahOmzet: sm('omzet') }, tempo: r.tempo, proyeksi: r.proyeksi, target: r.target,
    operasi: { kirim: op.kirim, stokPerluPerhatian: op.stok.length },
  };
}

// Akurasi angka kreator: membandingkan pesanan afiliasi di TikTok (penarik yang sama dengan sinkron) dengan yang tersimpan di database dan dengan yang ditampilkan halaman Kreator.
// Hanya angka dan bentuk (tanpa nama, akun, atau id): selisih per kreator diberi nomor urut, bukan nama.
const bare = v => String(v || '').toLowerCase().replace(/^@/, '');
export async function runKreatorAkurasi(spec = {}) {
  const { t, shop } = await tiktokAccess(spec.shop_id), days = Math.max(1, Math.min(Number(spec.days) || 30, 120)), to = today(), from = addDays(to, -(days - 1)), N = v => Number(v) || 0;
  const cutoff = Math.floor(Date.parse(from + 'T00:00:00+07:00') / 1000);
  const dist = {}, sums = {}, shape = { pesanan: null, sku: null }, bump = (m, k, v) => { (m[k] || (m[k] = {}))[v] = ((m[k] || {})[v] || 0) + 1; };
  let nRaw = 0, nSku = 0, ordersMultiCreator = 0, skuNoCreator = 0;
  const rawBy = new Map();   // id pesanan -> jumlah mentah dari API (tidak pernah dikembalikan apa adanya)
  const onRaw = o => {
    nRaw++; if (!shape.pesanan) shape.pesanan = sample(o);
    for (const [k, v] of Object.entries(o)) if (typeof v === 'string' && /status|type|currency|reason/i.test(k) && !PII_KEY.test(k) && v.length <= 40) bump(dist, 'pesanan.' + k, v);
    const users = new Set();
    for (const s of o.skus || []) {
      nSku++; if (!shape.sku) shape.sku = sample(s);
      if (s.creator_username) users.add(bare(s.creator_username)); else skuNoCreator++;
      for (const [k, v] of Object.entries(s)) {
        if (typeof v === 'string' && /status|type|currency|reason/i.test(k) && !PII_KEY.test(k) && v.length <= 40) bump(dist, 'sku.' + k, v);
        if (v && typeof v === 'object' && !Array.isArray(v) && Number.isFinite(Number(v.amount)) && !PII_KEY.test(k)) sums['sku.' + k + '.amount'] = (sums['sku.' + k + '.amount'] || 0) + N(v.amount);
        else if (typeof v === 'number' && !PII_KEY.test(k) && /quantity|count|qty/i.test(k)) sums['sku.' + k] = (sums['sku.' + k] || 0) + v;
      }
    }
    if (users.size > 1) ordersMultiCreator++;
    const A = k => (o.skus || []).reduce((t, s) => t + N(s[k] && s[k].amount), 0);
    rawBy.set(String(o.id), { ac: A('actual_paid_commission'), ec: A('estimated_paid_commission'), aa: A('actual_paid_shop_ads_commission'), ea: A('estimated_paid_shop_ads_commission'),
      harga: A('price'), hargaQty: (o.skus || []).reduce((t, s) => t + N(s.price && s.price.amount) * (N(s.quantity) || 1), 0), settle: (o.skus || []).map(s => s.settlement_status).join('|') });
  };
  const r = await fetchAffiliateOrders(t, shop, { cutoff, onRaw });
  const tt = new Map(r.rows.map(x => [x.order_no, x]));
  const dbAll = await db.all('SELECT o.order_no, o.shop_id, o.creator_id, o.commission, o.pstatus, o.status, COALESCE(o.is_sample,0) AS is_sample, o.day, c.handle, c.name FROM orders o LEFT JOIN creators c ON c.id=o.creator_id WHERE o.shop_id=? AND o.order_no = ANY(?::text[])', [shop.id, [...tt.keys()]]);
  const dbBy = new Map(dbAll.map(x => [x.order_no, x]));
  const dbFin = await db.all('SELECT order_no, commission, commission_ads, gross, fee_total, fee_json, pstatus FROM orders WHERE shop_id=? AND creator_id IS NOT NULL AND order_no = ANY(?::text[])', [shop.id, [...tt.keys()]]);
  const dbLinked = await db.all('SELECT o.order_no, o.creator_id, o.commission, o.pstatus, o.status, COALESCE(o.is_sample,0) AS is_sample, o.day FROM orders o WHERE o.shop_id=? AND o.creator_id IS NOT NULL AND o.day BETWEEN ? AND ?', [shop.id, from, to]);
  const cnt = (arr, f) => { const m = {}; for (const x of arr) { const k = f(x); m[k] = (m[k] || 0) + 1; } return m; };
  let notInDb = 0, inDbNotLinked = 0, creatorDiff = 0, commDiff = 0, commDiffAbs = 0, commSame = 0, dayOutside = 0; const exDiff = [];
  for (const [no, x] of tt) {
    const d = dbBy.get(no); if (!d) { notInDb++; continue; }
    if (d.creator_id == null) { inDbNotLinked++; continue; }
    if (bare(d.handle) !== bare(x.creator) && bare(d.name) !== bare(x.creator)) creatorDiff++;
    const df = N(d.commission) - N(x.commission);
    if (Math.abs(df) > 0.5) { commDiff++; commDiffAbs += Math.abs(df); if (exDiff.length < 8) exDiff.push({ tiktok: N(x.commission), db: N(d.commission), pstatus: d.pstatus || null }); } else commSame++;
    if (d.day < from) dayOutside++;
  }
  const dbLinkedNotInTT = dbLinked.filter(x => !tt.has(x.order_no));
  const contohTanpaTikTok = dbLinkedNotInTT.slice(0, 6).map(x => ({ pstatus: x.pstatus || null, day: x.day, komisi: N(x.commission), adaDiTikTokTanpaKreator: rawBy.has(x.order_no) }));
  const contohBelumTersambung = [...tt.keys()].map(no => ({ no, d: dbBy.get(no) })).filter(x => x.d && x.d.creator_id == null).slice(0, 6).map(x => ({ pstatus: x.d.pstatus || null, day: x.d.day, komisiTikTok: N(tt.get(x.no).commission) }));
  const sum = (arr, k) => arr.reduce((a, x) => a + N(x[k]), 0), ttComm = sum(r.rows, 'commission');
  // yang ditampilkan halaman Kreator (definisi penjualan: bukan sampel, bukan batal, bukan belum dibayar)
  const ids = await shopIds({ platform: 'all', shop: shop.id }), L = inList(ids), app = await ordersWithEcon(L, from, to);
  const appBy = new Map(); for (const x of app) { const k = x.o.creator_id; const a = appBy.get(k) || { n: 0, komisi: 0 }; a.n++; a.komisi += N(x.o.commission); appBy.set(k, a); }
  const isSale = d => d && !d.is_sample && !['CANCELLED', 'UNPAID'].includes(d.pstatus || (d.status === 'batal' ? 'CANCELLED' : 'X'));   // sama dengan SELL() di analytics.js: tanpa status asli, pakai status lama
  const ttByC = new Map(); for (const x of r.rows.filter(y => isSale(dbBy.get(y.order_no)) && dbBy.get(y.order_no).creator_id != null)) { const a = ttByC.get(bare(x.creator)) || { n: 0, komisi: 0 }; a.n++; a.komisi += N(x.commission); ttByC.set(bare(x.creator), a); }
  const creators = await db.all('SELECT id, handle, name FROM creators'), keyOf = new Map(); for (const c of creators) { if (c.handle) keyOf.set(bare(c.handle), c.id); keyOf.set(bare(c.name), c.id); }
  const perC = [...ttByC.entries()].map(([u, a]) => { const id = keyOf.get(u), p = id != null ? appBy.get(id) : null; return { tiktokPesanan: a.n, tiktokKomisi: Math.round(a.komisi), appPesanan: p ? p.n : 0, appKomisi: p ? Math.round(p.komisi) : 0, tanpaKreatorDiDb: id == null }; });
  const selisih = perC.map(x => ({ ...x, d: x.tiktokKomisi - x.appKomisi })).filter(x => x.d !== 0 || x.tiktokPesanan !== x.appPesanan).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const rv = x => Math.round(x);
  // pesanan penjualan (menurut database) yang ada di TikTok tetapi TIDAK masuk hitungan halaman Kreator: mengapa?
  const appSet = new Set(app.map(x => x.o.order_no)), hilangDiHalaman = [];
  for (const x of r.rows) { const d = dbBy.get(x.order_no); if (isSale(d) && d.creator_id != null && !appSet.has(x.order_no)) hilangDiHalaman.push({ day: d.day, pstatus: d.pstatus || null, statusLama: d.status || null, komisi: N(x.commission) }); }
  // Komisi iklan toko (shop_ads_commission) terpisah dari komisi biasa atau sudah termasuk? Dibandingkan dengan laporan pencairan (komisi_afiliasi = afiliasi + mitra + iklan) pada pesanan yang sudah cair.
  const IK = { cocok: 0, beda: 0, selisihAbs: 0, dbTotal: 0, apiTotal: 0 };
  const EA = { nKomisi: 0, estKomisi: 0, aktKomisi: 0, nIklan: 0, estIklan: 0, aktIklan: 0, nKomisiLebihBesar: 0, nKomisiLebihKecil: 0 };
  const F = { n: 0, stmt: 0, ac: 0, aa: 0, ec: 0, ea: 0, nBelum: 0, ecBelum: 0, eaBelum: 0, sama_ac: 0, sama_acAa: 0, lain: 0 }, G = { n: 0, gross: 0, harga: 0, hargaQty: 0, samaHarga: 0, samaHargaQty: 0, grossLebihKecil: 0, grossLebihBesar: 0 };
  for (const d of dbFin) {
    const w = rawBy.get(d.order_no); if (!w) continue;
    const cancelled = (d.pstatus || '') === 'CANCELLED' || (d.pstatus || '') === 'UNPAID';
    if (!cancelled) {
      G.n++; G.gross += N(d.gross); G.harga += w.harga; G.hargaQty += w.hargaQty;
      if (Math.abs(N(d.gross) - w.harga) < 1) G.samaHarga++; if (Math.abs(N(d.gross) - w.hargaQty) < 1) G.samaHargaQty++;
      if (N(d.gross) < w.hargaQty - 1) G.grossLebihKecil++; else if (N(d.gross) > w.hargaQty + 1) G.grossLebihBesar++;
    }
    { const apiAds = w.aa > 0 ? w.aa : w.ea; IK.dbTotal += N(d.commission_ads); IK.apiTotal += apiAds; if (Math.abs(N(d.commission_ads) - apiAds) < 1) IK.cocok++; else { IK.beda++; IK.selisihAbs += Math.abs(N(d.commission_ads) - apiAds); } }
    if (!cancelled && w.ac > 0) { EA.nKomisi++; EA.estKomisi += w.ec; EA.aktKomisi += w.ac; if (w.ac > w.ec + 1) EA.nKomisiLebihBesar++; else if (w.ac < w.ec - 1) EA.nKomisiLebihKecil++; }
    if (!cancelled && w.aa > 0) { EA.nIklan++; EA.estIklan += w.ea; EA.aktIklan += w.aa; }
    if (d.fee_total != null) {
      let j = {}; try { j = JSON.parse(d.fee_json || '{}'); } catch {}
      const st = N(j.komisi_afiliasi); F.n++; F.stmt += st; F.ac += w.ac; F.aa += w.aa; F.ec += w.ec; F.ea += w.ea;
      if (Math.abs(st - w.ac) < 1) F.sama_ac++; else if (Math.abs(st - (w.ac + w.aa)) < 1) F.sama_acAa++; else F.lain++;
    } else if (!cancelled) { F.nBelum++; F.ecBelum += w.ec; F.eaBelum += w.ea; }
  }
  return { ok: true, jendela: { dari: from, sampai: to, hari: days }, penarikan: { halaman: r.pages, total_count: r.total, urutan: r.order, filter: r.filter, sort: r.sort, terpotong: r.truncated, paramNote: r.paramNote || null },
    tiktok: { pesananMentah: nRaw, pesananBerkreator: r.rows.length, barisSku: nSku, skuTanpaKreator: skuNoCreator, pesananBanyakKreator: ordersMultiCreator, kreatorUnik: ttByC.size, komisi: rv(ttComm), sebaranNilai: dist, jumlahSku: Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, rv(v)])) },
    database: { tersambung: dbLinked.length, komisiTersambung: rv(sum(dbLinked, 'commission')), perPstatus: cnt(dbLinked, x => x.pstatus || 'NULL'), sampel: dbLinked.filter(x => x.is_sample).length, komisiDiPesananDibuangApp: rv(sum(dbLinked.filter(x => x.is_sample || ['CANCELLED', 'UNPAID'].includes(x.pstatus || (x.status === 'batal' ? 'CANCELLED' : 'X'))), 'commission')) },
    silang: { tiktokTidakAdaDiTabelPesanan: notInDb, adaDiTabelTapiBelumTersambung: inDbNotLinked, kreatorBeda: creatorDiff, komisiSama: commSame, komisiBeda: commDiff, totalSelisihAbsolut: rv(commDiffAbs), contohKomisiBeda: exDiff, tersambungTapiTidakAdaDiTikTok: dbLinkedNotInTT.length, contohTersambungTanpaTikTok: contohTanpaTikTok, contohBelumTersambung, tanggalSebelumJendela: dayOutside },
    estimasiVsAktual: { pesananKomisiAktual: EA.nKomisi, estimasi: rv(EA.estKomisi), aktual: rv(EA.aktKomisi), aktualLebihBesar: EA.nKomisiLebihBesar, aktualLebihKecil: EA.nKomisiLebihKecil, pesananIklanAktual: EA.nIklan, estimasiIklan: rv(EA.estIklan), aktualIklan: rv(EA.aktIklan) },
    kolomKomisiIklan: { cocokDenganTikTok: IK.cocok, beda: IK.beda, selisihAbsolut: rv(IK.selisihAbs), totalDatabase: rv(IK.dbTotal), totalTikTok: rv(IK.apiTotal) },
    komisiIklanToko: { sudahCair: F.n, laporanPencairanKomisiAfiliasi: rv(F.stmt), apiAktualKomisi: rv(F.ac), apiAktualKomisiIklan: rv(F.aa), apiEstimasiKomisi: rv(F.ec), apiEstimasiKomisiIklan: rv(F.ea),
      pesananPencairanSamaDenganKomisiSaja: F.sama_ac, pesananPencairanSamaDenganKomisiPlusIklan: F.sama_acAa, pesananPencairanLain: F.lain, belumCair: F.nBelum, belumCairEstimasiKomisi: rv(F.ecBelum), belumCairEstimasiKomisiIklan: rv(F.eaBelum) },
    omzetBanding: { pesananJual: G.n, grossDatabase: rv(G.gross), apiHargaSatuan: rv(G.harga), apiHargaKaliJumlah: rv(G.hargaQty), sama_hargaSatuan: G.samaHarga, sama_hargaKaliJumlah: G.samaHargaQty, grossLebihKecil: G.grossLebihKecil, grossLebihBesar: G.grossLebihBesar },
    halamanKreator: { hilangDiHalaman: hilangDiHalaman.length, contohHilang: hilangDiHalaman.slice(0, 10), pesananPenjualan: app.length, komisi: rv(app.reduce((a, x) => a + N(x.o.commission), 0)), kreatorBerjualan: appBy.size },
    perKreator: { jumlahKreatorTikTok: perC.length, denganSelisih: selisih.length, tanpaKreatorDiDb: perC.filter(x => x.tanpaKreatorDiDb).length, contoh: selisih.slice(0, 12) } };
}
