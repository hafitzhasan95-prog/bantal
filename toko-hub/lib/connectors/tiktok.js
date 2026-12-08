// TikTok Shop Partner API (versi 202309).
// PENTING: Kode ini ditulis berdasarkan dokumentasi publik, BELUM diuji dengan akun toko asli.
// Bagian yang paling mungkin perlu disesuaikan sudah diberi tanda  // CEK:
// Jika ada error, kirimkan pesan error / contoh respons ke saya, lalu kita sesuaikan.
import crypto from 'node:crypto';
import { cfg } from '../env.js';
import { getJson, sleep } from './http.js';
import { toDay, addDays } from '../dates.js';

const API = process.env.TIKTOK_API_BASE || 'https://open-api.tiktokglobalshop.com';     // (variabel ini hanya untuk tes otomatis)
const AUTH = process.env.TIKTOK_AUTH_BASE || 'https://auth.tiktok-shops.com';

export const configured = () => !!(cfg.tiktok.appKey && cfg.tiktok.appSecret && cfg.tiktok.serviceId);

export function authUrl(state) {
  return `https://services.tiktokshop.com/open/authorize?service_id=${encodeURIComponent(cfg.tiktok.serviceId)}&state=${encodeURIComponent(state)}`;
}

export function sign(path, params, body, secret = cfg.tiktok.appSecret) {
  const keys = Object.keys(params).filter(k => k !== 'sign' && k !== 'access_token').sort();
  const base = secret + path + keys.map(k => k + params[k]).join('') + (body || '') + secret;
  return crypto.createHmac('sha256', secret).update(base).digest('hex');
}

function unwrap(j, what) {
  if (j.code !== 0) throw new Error(`TikTok Shop menolak permintaan "${what}": ${j.message || 'kode ' + j.code} (kode ${j.code})`);
  return j.data || {};
}

export async function exchangeCode(code) {
  const u = `${AUTH}/api/v2/token/get?app_key=${cfg.tiktok.appKey}&app_secret=${cfg.tiktok.appSecret}&auth_code=${encodeURIComponent(code)}&grant_type=authorized_code`;
  const d = unwrap(await getJson(u), 'tukar kode login');
  return tokens(d);
}
export async function refresh(t) {
  const u = `${AUTH}/api/v2/token/refresh?app_key=${cfg.tiktok.appKey}&app_secret=${cfg.tiktok.appSecret}&refresh_token=${encodeURIComponent(t.refresh)}&grant_type=refresh_token`;
  return tokens(unwrap(await getJson(u), 'perpanjang akses'));
}
// scopes: daftar izin yang diberikan (nama izin, bukan rahasia). CEK: nama field granted_scopes dari dokumentasi publik; bila tak ada, diagnostik menyatakannya.
const tokens = d => ({ access: d.access_token, refresh: d.refresh_token, expires: d.access_token_expire_in, refreshExpires: d.refresh_token_expire_in, sellerName: d.seller_name,
  scopes: Array.isArray(d.granted_scopes) ? d.granted_scopes.map(x => String(x).slice(0, 80)).slice(0, 80) : undefined });

// Galat sementara dari TikTok ("Internal error. Retry later", kode 36009003, batas laju, jaringan) diulang sampai 3 kali dengan jeda; galat lain langsung dilempar.
// Semua panggilan di sini hanya membaca, jadi aman diulang; tanda tangan dan timestamp dihitung ulang tiap percobaan.
const TRANSIENT = /Internal error|Retry later|try again|too many requests|rate limit|timed? ?out|ETIMEDOUT|ECONNRESET|fetch failed|Tidak bisa menghubungi/i;
async function call(t, ctx, method, path, query = {}, bodyObj) {
  for (let attempt = 1; ; attempt++) {
    try { return await callOnce(t, ctx, method, path, query, bodyObj); }
    catch (e) { if (attempt >= 3 || !TRANSIENT.test(String(e.message))) throw e; await sleep(800 * attempt); }
  }
}
async function callOnce(t, ctx, method, path, query = {}, bodyObj) {
  const params = { app_key: cfg.tiktok.appKey, timestamp: Math.floor(Date.now() / 1000), ...query };
  if (ctx.cipher && path !== '/authorization/202309/shops') params.shop_cipher = ctx.cipher;
  const body = bodyObj ? JSON.stringify(bodyObj) : '';
  params.sign = sign(path, params, body);
  const qs = new URLSearchParams(params).toString();
  const j = await getJson(`${API}${path}?${qs}`, { method, headers: { 'content-type': 'application/json', 'x-tts-access-token': t.access }, body: body || undefined });
  return unwrap(j, path);
}

export async function listShops(t) {
  const d = await call(t, {}, 'GET', '/authorization/202309/shops');
  return (d.shops || []).map(s => ({ externalId: String(s.id), name: s.name || s.code || 'Toko TikTok', cipher: s.cipher, region: s.region }));
}

const STATUS = { COMPLETED: 'selesai', DELIVERED: 'dikirim', IN_TRANSIT: 'dikirim', AWAITING_COLLECTION: 'proses', AWAITING_SHIPMENT: 'proses', ON_HOLD: 'proses', UNPAID: 'batal', CANCELLED: 'batal', PARTIALLY_SHIPPING: 'proses' };

export async function fetchAll(t, shop, from, to, { ordersOnly = false } = {}) {
  const ctx = { cipher: shop.extra.cipher };
  const out = { orders: [], products: [], ads: [] };
  const t0 = Math.floor(Date.parse(from + 'T00:00:00+07:00') / 1000), t1 = Math.floor(Date.parse(to + 'T23:59:59+07:00') / 1000) + 1;

  // 1) Pesanan
  let pageToken = '', pages = 0, total = null;
  do {
    const d = await call(t, ctx, 'POST', '/order/202309/orders/search', { page_size: 50, sort_field: 'create_time', sort_order: 'DESC', ...(pageToken ? { page_token: pageToken } : {}) }, { create_time_ge: t0, create_time_lt: t1 });
    pages++; if (d.total_count != null) total = Number(d.total_count);   // CEK: nama field total_count dari dokumentasi publik; dicatat agar selisih jumlah pesanan terlihat
    for (const o of d.orders || []) {
      const items = new Map();
      // CEK: pada versi 202309 tiap unit barang biasanya muncul sebagai satu baris line_items
      for (const li of o.line_items || []) {
        const sku = li.seller_sku || li.sku_id || String(li.product_id);
        // "Judul etalase · Varian yang dipesan" (format yang dikenali tampilan produk); varian bawaan tanpa makna tidak ditambahkan
        const vname = li.sku_name && li.sku_name !== li.product_name && !/^(default|-|tanpa varian)$/i.test(String(li.sku_name).trim()) ? ` · ${li.sku_name}` : '';
        const it = items.get(sku) || { sku, name: `${li.product_name || sku}${vname}`, qty: 0, price: Number(li.sale_price || li.original_price || 0), list_price: Number(li.original_price) || null };
        it.qty += Number(li.quantity || 1); items.set(sku, it);
      }
      const pay = o.payment || {};
      out.orders.push({
        order_no: String(o.id), day: toDay(new Date(o.create_time * 1000)), status: STATUS[o.status] || 'proses',
        ordered_at: o.create_time ? new Date(Number(o.create_time) * 1000).toISOString() : null,
        gross: Number(pay.sub_total ?? pay.total_amount ?? 0), settled: null, settled_day: null, items: [...items.values()],
        // Rincian untuk halaman Pesanan (terverifikasi di toko nyata lewat diagnostik): status asli, pembatal & alasan, COD, sampel, pembeli (di-hash di sync.js), harga coret
        pstatus: o.status || null, cancel_reason: o.cancel_reason || (o.line_items || []).map(l => l.cancel_reason).find(Boolean) || null, cancel_by: o.cancellation_initiator || null,
        is_cod: o.is_cod ? 1 : 0, pay_method: o.is_cod ? 'COD (Bayar di tempat)' : (o.payment_method_name || null), is_sample: o.is_sample_order ? 1 : 0,
        buyer: o.user_id ? String(o.user_id) : null, list_value: Number(pay.original_total_product_price) || null,
      });
    }
    pageToken = d.next_page_token || '';
    await sleep(150);
  } while (pageToken);
  out.stats = { pages, total };
  if (ordersOnly) return out;   // penyegaran cepat (realtime): tanpa pencairan & produk

  // 2) Pencairan: statement -> transaksi per pesanan, dengan rincian potongan (kolom bernama dari respons nyata /finance/202309/statements/{id}/statement_transactions).
  //    settlement_amount = revenue_amount + fee_amount; fee_amount (negatif) sudah termasuk ongkir bersih & pajak. Rincian: komisi platform, komisi afiliasi, pajak, ongkir bersih;
  //    sisanya (komisi dinamis, biaya layanan & program) dihitung sebagai selisih supaya total tetap persis cocok.
  try {
    const byOrder = new Map(out.orders.map(o => [o.order_no, o])), N = v => Number(v) || 0, r2 = v => Math.round(v * 100) / 100;
    let stTok = '', sg = 0;
    do {
      const st = await call(t, ctx, 'GET', '/finance/202309/statements', { page_size: 100, sort_field: 'statement_time', statement_time_ge: t0, statement_time_lt: t1, ...(stTok ? { page_token: stTok } : {}) });
      for (const s of st.statements || []) {
        const sday = toDay(new Date(Number(s.statement_time) * 1000));
        let trTok = '', tg = 0;
        do {
          const tr = await call(t, ctx, 'GET', `/finance/202309/statements/${s.id}/statement_transactions`, { page_size: 100, sort_field: 'order_create_time', ...(trTok ? { page_token: trTok } : {}) });
          for (const x of tr.statement_transactions || []) {
            const o = byOrder.get(String(x.order_id));
            if (!o || (x.type && x.type !== 'ORDER')) continue;
            o.settled = N(x.settlement_amount); o.settled_day = sday; if (o.pstatus !== 'CANCELLED') o.status = 'selesai';   // pesanan batal yang punya transaksi refund tetap 'batal'
            const total = -N(x.fee_amount), kp = -N(x.platform_commission_amount),
              ka = -(N(x.affiliate_commission_amount) + N(x.affiliate_partner_commission_amount) + N(x.affiliate_ads_commission_amount)),
              pajak = -(N(x.isr_income_tax_amount) + N(x.pit_amount) + N(x.iva_vat_amount) + N(x.sales_tax_amount)), ongkir = -N(x.shipping_cost_amount);
            o.fee_total = r2(total);
            o.fee_json = JSON.stringify({ komisi_platform: r2(kp), komisi_afiliasi: r2(ka), pajak: r2(pajak), ongkir: r2(ongkir), layanan_lain: r2(total - kp - ka - pajak - ongkir) });
          }
          trTok = tr.next_page_token || ''; await sleep(150);
        } while (trTok && ++tg < 100);
      }
      stTok = st.next_page_token || '';
    } while (stTok && ++sg < 50);
  } catch (e) { out.warning = 'Data pencairan TikTok belum bisa dibaca: ' + e.message; }

  // 3) Produk & stok, dengan nama varian dari detail produk ("Judul etalase · Varian") agar modal (HPP) diisi per judul + varian
  try {
    let tok = '', pg = 0;
    do {
      const d = await call(t, ctx, 'POST', '/product/202309/products/search', { page_size: 100, ...(tok ? { page_token: tok } : {}) }, { status: 'ACTIVATE' });
      for (const p of d.products || []) {
        const labels = await variantLabels(t, ctx, p.id).catch(() => new Map());
        for (const s of p.skus || []) {
          const v = labels.get(String(s.id));
          out.products.push({ sku: s.seller_sku || s.id, name: v ? `${p.title} · ${v}` : p.title, stock: (s.inventory || []).reduce((a, i) => a + Number(i.quantity || 0), 0) });
        }
      }
      tok = d.next_page_token || '';
    } while (tok && ++pg < 20);
  } catch (e) { out.warning = (out.warning ? out.warning + ' | ' : '') + 'Produk/stok: ' + e.message; }

  // 4) Iklan TikTok memakai API terpisah (GMV Max / Marketing API) dengan izin sendiri -> isi lewat menu Iklan.
  return out;
}

// ---------- Diagnostik kreator & afiliasi (hanya baca) ----------
// Dipicu manual oleh Pemilik/Admin toko. Yang dilaporkan hanya BENTUK respons (nama bidang + tipe + panjang daftar), tidak pernah isi teks (nama kreator, handle, dsb.).
// Hasil di toko nyata: pesanan afiliasi = /affiliate_seller/202410/orders/search (berhasil). Pencarian kreator di marketplace menolak 202406/202405/202409
// dengan "Invalid API version" (kode 36009004), jadi versi lain dipindai: berhenti di versi yang diterima, atau di galat selain "versi tidak valid" (itu yang penting dibaca).
const VER_INVALID = /Invalid API version|36009004/i;
const V_ALL = ['202412', '202410', '202411', '202408', '202407', '202404', '202501', '202502', '202503', '202504', '202505', '202506', '202507', '202508'];
const AFF = [
  { name: 'Cari kreator di marketplace', method: 'POST', query: { page_size: 10 }, body: {}, tpl: v => `/affiliate_seller/${v}/marketplace_creators/search`, versions: ['202406', '202405', '202409', ...V_ALL] },
  { name: 'Pesanan afiliasi penjual', method: 'POST', query: { page_size: 10 }, body: {}, tpl: v => `/affiliate_seller/${v}/orders/search`, versions: ['202410', '202409', '202406', '202405'] },
];
const KEEP_NUM = /^(total_count|count|total|page_size)$/;
const MAXD = 8;
// Elemen daftar tidak selalu punya bidang yang sama: gabungkan kunci dari sampai 10 elemen supaya bidang opsional tetap tampak.
function mergeElems(arr) {
  const part = arr.slice(0, 10), objs = part.filter(x => x && typeof x === 'object' && !Array.isArray(x));
  if (!objs.length || objs.length !== part.length) return arr[0];
  const m = {}; for (const o of objs) for (const [k, v] of Object.entries(o)) if (m[k] === undefined || m[k] === null) m[k] = v;
  return m;
}
export function shape(v, depth = 0, key = '') {
  if (v === null || v === undefined) return 'kosong';
  if (Array.isArray(v)) return v.length ? `[${v.length}× ${shape(mergeElems(v), depth + 1)}]` : '[kosong]';
  if (typeof v === 'object') {
    if (depth >= MAXD) return '{…}';
    const ks = Object.keys(v);
    return '{' + ks.slice(0, 30).map(k => `${k}: ${shape(v[k], depth + 1, k)}`).join(', ') + (ks.length > 30 ? ', …' : '') + '}';
  }
  if (typeof v === 'number') return KEEP_NUM.test(key) ? `angka(${v})` : 'angka';
  return typeof v === 'string' ? 'teks' : typeof v;
}
export async function probeAffiliate(t, shop) {
  const ctx = { cipher: shop.extra.cipher }, groups = [];
  for (const g of AFF) {
    const r = { name: g.name, ok: false, tries: [], invalidVersions: [] };
    for (const v of g.versions) {
      const path = g.tpl(v);
      try {
        const d = await call(t, ctx, g.method, path, g.query, g.body);
        r.ok = true; r.path = path; r.shape = shape(d); break;
      } catch (e) {
        const msg = String(e.message).slice(0, 300);
        if (VER_INVALID.test(msg)) r.invalidVersions.push(v);
        else { r.tries.push({ path, error: msg }); if (!/Balasan tidak dikenali/.test(msg)) break; }   // bukan JSON (jalur salah): lanjut; galat lain (izin/parameter): berhenti, pesannya yang penting
      }
      await sleep(150);
    }
    groups.push(r);
  }
  return { scopes: Array.isArray(t.scopes) ? t.scopes : null, groups };
}

// ---------- Pesanan afiliasi (kreator + komisi per pesanan) ----------
// Terverifikasi di toko nyata lewat diagnostik: POST /affiliate_seller/202410/orders/search; tiap pesanan memuat id, create_time, skus[] dengan
// creator_username, estimated_paid_commission / actual_paid_commission ({amount, currency}), content_id, content_type, settlement_status, dst.
// BELUM diketahui dari API: urutan hasil, nama parameter filter tanggal, batas page_size. Karena itu penarikan menyesuaikan diri dan mencatat apa yang terjadi:
//  - urutan terdeteksi dari halaman pertama; bila menurun (terbaru dulu), berhenti begitu satu halaman sudah lebih tua dari batas;
//  - filter create_time_ge/lt dicoba; bila ditolak API, diulang tanpa filter dan dipotong di sisi kita;
//  - page_size 50, turun ke 20 lalu 10 bila ditolak.
const AFF_ORDERS = '/affiliate_seller/202410/orders/search';
let affSize = 50, affNoFilter = false, affNoSort = false;   // ingatan per instance (hanya mempercepat; aman bila hilang)
const money = o => { const n = Number(o && o.amount); return Number.isFinite(n) ? n : 0; };
// Galat yang BUKAN soal parameter (izin, tanda tangan, gangguan sementara): jangan buang filter/sort karenanya, langsung dilempar.
const NOT_PARAM = /permission|scope|auth|token|signature|izin|version|Internal error|Retry later|rate limit|timed? ?out|Tidak bisa menghubungi/i;
// Hasil di toko nyata: TikTok mengembalikan pesanan TERLAMA dulu dan menolak filter create_time_ge/lt. Tanpa urutan menurun, tiap sinkron menyisir seluruh riwayat
// (±2.600 pesanan = 53 halaman, ±22 dtk). Karena itu dicoba sort_field/sort_order (urutan menurun => berhenti dini); bila ditolak/diabaikan, tetap benar tapi menyisir semua.
// Pesan penolakan asli dari TikTok dicatat (paramNote) supaya nama parameter yang benar bisa dipelajari dari Catatan koneksi.
export async function fetchAffiliateOrders(t, shop, { cutoff, maxPages = 400, budgetMs = 120000, onRaw = null } = {}) {   // onRaw: dipanggil untuk tiap pesanan mentah dalam jendela (hanya untuk diagnostik)
  const ctx = { cipher: shop.extra.cipher }, nowS = Math.floor(Date.now() / 1000), t0 = Date.now();
  const rows = []; let token = '', pages = 0, total = null, order = '?', truncated = false, paramNote = '';
  let useFilter = !affNoFilter, useSort = !affNoSort;
  const note = m => { paramNote = (paramNote ? paramNote + ' / ' : '') + m.replace(/^[^:]*":\s*/, '').slice(0, 150); };
  for (;;) {
    const body = useFilter ? { create_time_ge: cutoff, create_time_lt: nowS + 60 } : {};
    const query = { page_size: affSize, ...(useSort ? { sort_field: 'create_time', sort_order: 'DESC' } : {}), ...(token ? { page_token: token } : {}) };
    let d;
    try { d = await call(t, ctx, 'POST', AFF_ORDERS, query, body); }
    catch (e) {
      const m = String(e.message);
      if (pages > 0 || NOT_PARAM.test(m)) throw e;   // hanya halaman pertama yang boleh menyesuaikan parameter
      if (/page_?size/i.test(m) && affSize > 10) { affSize = affSize > 20 ? 20 : 10; continue; }
      note(m);
      if (useSort && /sort/i.test(m)) { useSort = false; affNoSort = true; continue; }
      if (useFilter && /create_time|time/i.test(m)) { useFilter = false; affNoFilter = true; continue; }
      if (useSort) { useSort = false; affNoSort = true; continue; }
      if (useFilter) { useFilter = false; affNoFilter = true; continue; }
      throw e;
    }
    pages++; if (d.total_count != null) total = Number(d.total_count);
    const list = d.orders || [], times = list.map(o => Number(o.create_time)).filter(Number.isFinite);
    if (order === '?' && times.length >= 2) order = times[0] >= times[times.length - 1] ? 'turun' : 'naik';
    for (const o of list) {
      if (Number(o.create_time) < cutoff) continue;   // di luar jendela (bila filter tanggal diabaikan/ditolak API)
      if (onRaw) onRaw(o);
      const per = new Map(), ads = new Map(), cont = new Map();
      for (const s of o.skus || []) {
        const u = String(s.creator_username || '').trim().replace(/^@/, ''); if (!u) continue;
        const actual = money(s.actual_paid_commission), est = money(s.estimated_paid_commission);
        per.set(u, (per.get(u) || 0) + (actual > 0 ? actual : est));   // komisi sebenarnya bila sudah dibayar, kalau belum perkiraannya
        const aAct = money(s.actual_paid_shop_ads_commission), aEst = money(s.estimated_paid_shop_ads_commission);
        ads.set(u, (ads.get(u) || 0) + (aAct > 0 ? aAct : aEst));   // komisi iklan toko: terpisah dari komisi biasa, ikut dipotong saat pencairan (terbukti dari laporan pencairan di toko nyata)
        if (s.content_id && !cont.has(u)) cont.set(u, { id: String(s.content_id), type: s.content_type ? String(s.content_type) : null });   // konten (video/live) yang mendatangkan pesanan
      }
      if (!per.size) continue;
      const [creator, commission] = [...per.entries()].sort((a, b) => b[1] - a[1])[0];   // satu pesanan = satu kreator (yang komisinya terbesar)
      rows.push({ order_no: String(o.id), creator, commission, commission_ads: ads.get(creator) || 0, content_id: cont.get(creator)?.id || null, content_type: cont.get(creator)?.type || null });
    }
    token = d.next_page_token || '';
    if (!token) break;
    if (order === 'turun' && times.length && Math.min(...times) < cutoff) break;   // sisanya lebih tua dari jendela
    if (pages >= maxPages || Date.now() - t0 > budgetMs) { truncated = true; break; }
    await sleep(150);
  }
  return { rows, pages, total, order, filter: useFilter ? 'dikirim' : 'ditolak API', sort: useSort ? 'dikirim' : 'ditolak API', truncated, paramNote };
}

// Performa video toko (terverifikasi di toko nyata: GET /analytics/202409/shop_videos/performance). Angka (views, CTR, GMV, ...) berlaku untuk jendela tanggal yang diminta.
// Halaman besar dicoba dulu, lalu diperkecil bila TikTok menolak page_size. Dibatasi jumlah halaman & waktu supaya aman di fungsi serverless.
export async function fetchVideos(t, shop, fromDay, toDay_, { maxPages = 80, budgetMs = 60000 } = {}) {
  const ctx = { cipher: shop.extra.cipher }, rows = [], t0 = Date.now(), N = v => Number(v) || 0; let token = '', pages = 0, total = null, size = 50, truncated = false;
  for (;;) {
    let d;
    try { d = await call(t, ctx, 'GET', '/analytics/202409/shop_videos/performance', { start_date_ge: fromDay, end_date_lt: addDays(toDay_, 1), page_size: size, sort_field: 'gmv', sort_order: 'DESC', currency: 'LOCAL', ...(token ? { page_token: token } : {}) }); }
    catch (e) { if (pages === 0 && /page_?size/i.test(String(e.message)) && size > 10) { size = size > 20 ? 20 : 10; continue; } throw e; }
    pages++; if (d.total_count != null) total = Number(d.total_count);
    for (const v of d.videos || []) rows.push({ video_id: String(v.id), username: String(v.username || '').replace(/^@/, '') || null, title: v.title || null, post_time: v.video_post_time || null,
      views: N(v.views), ctr: v.click_through_rate != null ? Number(v.click_through_rate) : null, gmv: N(v.gmv && v.gmv.amount), units: N(v.units_sold), sku_orders: N(v.sku_orders), products: JSON.stringify((v.products || []).map(p => ({ id: p.id, name: p.name }))) });
    token = d.next_page_token || '';
    if (!token) break;
    if (pages >= maxPages || Date.now() - t0 > budgetMs) { truncated = true; break; }
    await sleep(150);
  }
  return { rows, pages, total, truncated };
}
// Keterlibatan satu video (suka, komentar, bagikan, tayang). Satu panggilan per video, jadi dipanggil untuk sebagian video per sinkron.
export async function fetchVideoEngagement(t, shop, videoId, fromDay, toDay_) {
  const d = await call(t, { cipher: shop.extra.cipher }, 'GET', `/analytics/202409/shop_videos/${encodeURIComponent(videoId)}/performance`, { start_date_ge: fromDay, end_date_lt: addDays(toDay_, 1), granularity: 'ALL', with_comparison: 'false', currency: 'LOCAL' });
  const e = d.engagement_data || {}, N = v => (v == null || v === '' ? null : Number(v));
  return { views: N(e.total_views), likes: N(e.total_likes), comments: N(e.total_comments), shares: N(e.total_shares) };
}

// Pembaca mentah untuk diagnostik pengembang (lib/diag.js). Pembatasan path/metode ada di diag.js; di sini hanya menandatangani dan memanggil.
export const rawRead = (t, shop, method, path, query = {}, body) => call(t, { cipher: shop.extra.cipher }, method, path, query, body);

// Nama varian per SKU dari detail produk: sales_attributes[].value_name digabung " / ". Produk tanpa varian -> peta kosong.
async function variantLabels(t, ctx, productId) {
  const d = await call(t, ctx, 'GET', `/product/202309/products/${productId}`);
  const m = new Map();
  for (const s of d.skus || []) { const v = (s.sales_attributes || []).map(a => a.value_name).filter(Boolean).join(' / '); if (v) m.set(String(s.id), v); }
  await sleep(100);
  return m;
}

// Analitik harian toko (terverifikasi di toko nyata: GET /analytics/202405/shop/performance, granularity=1D). Mengembalikan satu baris per hari.
// pengunjung = avg_product_page_visitors; CTR = page_views / impressions (dihitung di laporan). Jendela 30 hari per panggilan agar aman.
export async function fetchShopDaily(t, shop, fromDay, toDay_) {
  const ctx = { cipher: shop.extra.cipher }, rows = [], N = v => Number(v) || 0, G = o => Number(o && o.amount) || 0, B = (arr, type) => Number((arr || []).find(z => z.type === type)?.amount) || 0;
  for (let a = fromDay; a <= toDay_; a = addDays(a, 30)) {
    const b = addDays(a, 30) < addDays(toDay_, 1) ? addDays(a, 30) : addDays(toDay_, 1);
    const d = await call(t, ctx, 'GET', '/analytics/202405/shop/performance', { start_date_ge: a, end_date_lt: b, granularity: '1D', with_comparison: 'false', currency: 'LOCAL' });
    for (const iv of (d.performance && d.performance.intervals) || []) {
      rows.push({ day: iv.start_date, gmv: G(iv.gmv), orders: N(iv.orders), sku_orders: N(iv.sku_orders), units: N(iv.units_sold), buyers: N(iv.buyers), visitors: N(iv.avg_product_page_visitors),
        impressions: N(iv.product_impressions), page_views: N(iv.product_page_views), refunds: G(iv.refunds), cancel_returns: N(iv.cancellations_and_returns),
        gmv_live: B(iv.gmv_breakdowns, 'LIVE'), gmv_video: B(iv.gmv_breakdowns, 'VIDEO'), gmv_card: B(iv.gmv_breakdowns, 'PRODUCT_CARD') });
    }
    await sleep(150);
  }
  return rows;
}
