import { db, tx, insertMany, chunks, encrypt, decrypt, acquireLock, releaseLock, analyzeTables, setSetting } from './db.js';
import { today, addDays } from './dates.js';
import { logEvent } from './connlog.js';
import * as tiktok from './connectors/tiktok.js';
import * as shopee from './connectors/shopee.js';
import { sleep } from './connectors/http.js';

const conn = { tiktok, shopee };
const LOCK_TTL = 6 * 60e3;   // sedikit di atas batas durasi fungsi (300 dtk); kunci otomatis lepas jika fungsi mati di tengah jalan

export async function saveShop({ platform, externalId, name, tokensObj, extra }) {
  const r = await db.run(`INSERT INTO shops(platform,name,external_id,token_enc,token_expires,extra,demo) VALUES(?,?,?,?,?,?,0)
    ON CONFLICT(platform, external_id) DO UPDATE SET name=excluded.name, token_enc=excluded.token_enc, token_expires=excluded.token_expires, extra=excluded.extra, last_error=NULL
    RETURNING id`, [platform, name, externalId, encrypt(tokensObj), tokensObj.expires || null, JSON.stringify(extra || {})]);
  return r.rows[0].id;
}

const lastBy = (arr, key) => [...new Map(arr.map(x => [key(x), x])).values()];   // baris duplikat dalam satu perintah ON CONFLICT ditolak Postgres; ambil yang terakhir

async function persist(shopId, data) {
  await tx(async t => {
    const orders = lastBy(data.orders, o => o.order_no);
    const got = await insertMany(t, 'orders', ['shop_id', 'order_no', 'day', 'ordered_at', 'status', 'gross', 'settled', 'settled_day'],
      orders.map(o => ({ shop_id: shopId, order_no: o.order_no, day: o.day, ordered_at: o.ordered_at ?? null, status: o.status, gross: o.gross, settled: o.settled, settled_day: o.settled_day })),
      { conflict: 'ON CONFLICT(shop_id,order_no) DO UPDATE SET status=excluded.status, gross=excluded.gross, settled=COALESCE(excluded.settled, orders.settled), settled_day=COALESCE(excluded.settled_day, orders.settled_day), ordered_at=COALESCE(excluded.ordered_at, orders.ordered_at)', returning: 'id, order_no' });
    const id = new Map(got.map(g => [g.order_no, g.id]));
    for (const part of chunks([...id.values()], 5000)) await t.run('DELETE FROM order_items WHERE order_id = ANY(?::int[])', [part]);
    const items = orders.flatMap(o => o.items.map(i => ({ order_id: id.get(o.order_no), sku: i.sku, name: i.name, qty: i.qty, price: i.price })));
    await insertMany(t, 'order_items', ['order_id', 'sku', 'name', 'qty', 'price'], items);
    await insertMany(t, 'products', ['shop_id', 'sku', 'name', 'stock'], lastBy(items, i => i.sku).map(i => ({ shop_id: shopId, sku: i.sku, name: i.name || i.sku, stock: null })), { conflict: 'ON CONFLICT(shop_id,sku) DO NOTHING' });
    await insertMany(t, 'products', ['shop_id', 'sku', 'name', 'stock'], lastBy(data.products, p => p.sku).map(p => ({ shop_id: shopId, sku: p.sku, name: p.name || p.sku, stock: p.stock })),
      { conflict: 'ON CONFLICT(shop_id,sku) DO UPDATE SET stock=excluded.stock, name=excluded.name' });
    await insertMany(t, 'ad_spend', ['shop_id', 'day', 'sku', 'spend', 'ad_revenue', 'source'], lastBy(data.ads, a => a.day + '|' + (a.sku || '')).map(a => ({ shop_id: shopId, day: a.day, sku: a.sku || '', spend: a.spend, ad_revenue: a.ad_revenue || 0, source: 'api' })),
      { conflict: 'ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue' });
  });
}

// Token akses yang masih berlaku (diperpanjang bila hampir habis). Dipakai sinkron penuh dan penyegaran cepat.
async function freshToken(shop, c) {
  let t = decrypt(shop.token_enc);
  if (!t) throw new Error('Toko belum terhubung. Silakan hubungkan ulang.');
  if (shop.token_expires && shop.token_expires - Date.now() / 1000 < 600) {
    t = { ...t, ...(await c.refresh(t)) };
    await db.run('UPDATE shops SET token_enc=?, token_expires=? WHERE id=?', [encrypt(t), t.expires, shop.id]);
  }
  return t;
}
// Catatan jumlah halaman & total_count dari TikTok: bila jumlah pesanan terambil beda dari total_count, selisihnya langsung terlihat di Catatan koneksi.
const statsNote = s => (s ? ` (halaman ${s.pages}${s.total != null ? `, total_count TikTok ${s.total}` : ''})` : '');

export async function syncShop(shop) {
  if (shop.demo) return { ok: true, skipped: 'demo' };
  const c = conn[shop.platform];
  try {
    const t = await freshToken(shop, c);
    const first = !shop.last_sync;
    const data = await c.fetchAll(t, { ...shop, extra: JSON.parse(shop.extra || '{}') }, addDays(today(), first ? -90 : -35), today());
    await persist(shop.id, data);
    if (data.orders.length > 200) await analyzeTables('orders', 'order_items', 'products');
    await db.run('UPDATE shops SET last_sync=?, last_error=? WHERE id=?', [new Date().toISOString(), data.warning || null, shop.id]);
    await logEvent(shop.platform, 'sinkron ' + shop.name, true, `${data.orders.length} pesanan${statsNote(data.stats)}, ${data.products.length} produk` + (data.warning ? ' | catatan: ' + data.warning : ''));
    return { ok: true, orders: data.orders.length, warning: data.warning };
  } catch (e) {
    await db.run('UPDATE shops SET last_error=? WHERE id=?', [e.message, shop.id]);
    await logEvent(shop.platform, 'sinkron ' + shop.name, false, e.message);
    return { ok: false, error: e.message };
  }
}

export async function syncAll() {
  if (!(await acquireLock('sync', LOCK_TTL))) return [{ ok: false, error: 'Sinkronisasi sedang berjalan' }];
  try {
    const res = [];
    for (const s of await db.all('SELECT * FROM shops WHERE demo=0 ORDER BY id')) res.push({ shop: s.name, ...(await syncShop(s)) });
    return res;
  } finally { await releaseLock('sync'); }
}

// Pembersihan berkala (dipanggil dari jadwal): data sementara yang tidak lagi dibutuhkan
export async function housekeeping() {
  const now = Date.now();
  const r = await Promise.all([
    db.run('DELETE FROM rate_limits WHERE t < ?', [now - 24 * 3600e3]),
    db.run('DELETE FROM oauth_states WHERE created < ?', [now - 15 * 60e3]),
    db.run('DELETE FROM upload_chunks WHERE created < ?', [now - 2 * 3600e3]),
    db.run('DELETE FROM locks WHERE held_until < ?', [now]),
  ]);
  return { rateLimits: r[0].changes, oauthStates: r[1].changes, uploadChunks: r[2].changes };
}

// ---------- Penyegaran cepat (tampilan realtime) ----------
// Dipicu webhook TikTok atau halaman Ringkasan yang terbuka. Hanya pesanan 3 hari terakhir (tanpa pencairan/produk), memakai jalur kode sinkron yang sama.
// Dibatasi kunci di database agar webhook berlebihan/palsu tidak membanjiri API TikTok: paling sering sekali per LIVE_GAP;
// permintaan di sela itu digabung menjadi satu penyegaran susulan (supaya pesanan yang masuk persis setelah penyegaran tidak terlewat).
const LIVE_GAP = Number(process.env.LIVE_GAP_MS || 15000);
const lockHeld = async name => !!(await db.get('SELECT 1 AS x FROM locks WHERE name=? AND held_until > ?', [name, Date.now()]));

export async function refreshRecent({ shopExternalId } = {}) {
  if (await lockHeld('sync')) return { ok: true, skipped: 'sinkron penuh sedang berjalan' };
  if (!(await acquireLock('live-run', LIVE_GAP))) {
    if (!(await acquireLock('live-wait', LIVE_GAP * 2))) return { ok: true, skipped: 'penyegaran susulan sudah menunggu' };
    const row = await db.get("SELECT held_until FROM locks WHERE name='live-run'");
    await sleep(Math.max(0, (row?.held_until ?? 0) - Date.now()) + 250);
    await releaseLock('live-wait');
    if (!(await acquireLock('live-run', LIVE_GAP))) return { ok: true, skipped: 'dibatasi' };
  }
  const all = await db.all("SELECT * FROM shops WHERE demo=0 AND platform='tiktok' ORDER BY id");
  const match = shopExternalId ? all.filter(s => s.external_id === String(shopExternalId)) : [];
  const results = [];
  for (const s of match.length ? match : all) results.push({ shop: s.name, ...(await refreshShopRecent(s)) });
  return { ok: true, results };
}

async function refreshShopRecent(shop) {
  try {
    const t = await freshToken(shop, tiktok);
    const data = await tiktok.fetchAll(t, { ...shop, extra: JSON.parse(shop.extra || '{}') }, addDays(today(), -2), today(), { ordersOnly: true });
    await persist(shop.id, data);
    await setSetting('live_refresh', new Date().toISOString());
    console.log(`[live] ${shop.name}: ${data.orders.length} pesanan 3 hari terakhir${statsNote(data.stats)}`);   // sukses hanya ke log fungsi: Catatan koneksi (60 baris) jangan dibanjiri
    return { ok: true, orders: data.orders.length };
  } catch (e) {
    await logEvent('tiktok', 'penyegaran cepat ' + shop.name, false, e.message);
    return { ok: false, error: e.message };
  }
}

// Diagnostik kreator/afiliasi TikTok (dipicu tombol di menu Toko). Tidak menyimpan apa pun; hanya mengembalikan bentuk respons.
export async function probeAffiliateAll() {
  const out = [];
  for (const s of await db.all("SELECT * FROM shops WHERE demo=0 AND platform='tiktok' ORDER BY id")) {
    try { const t = await freshToken(s, tiktok); out.push({ toko: s.name, ...(await tiktok.probeAffiliate(t, { ...s, extra: JSON.parse(s.extra || '{}') })) }); }
    catch (e) { out.push({ toko: s.name, error: e.message }); }
  }
  return out;
}

export const isConfigured = { tiktok: tiktok.configured, shopee: shopee.configured };
export { tiktok, shopee };
