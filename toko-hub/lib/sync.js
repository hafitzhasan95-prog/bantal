import crypto from 'node:crypto';
import { db, tx, insertMany, chunks, encrypt, decrypt, acquireLock, releaseLock, analyzeTables, setSetting, getSetting, buyerKey } from './db.js';
import { today, addDays } from './dates.js';
import { logEvent } from './connlog.js';
import * as tiktok from './connectors/tiktok.js';
import * as shopee from './connectors/shopee.js';
import { sleep } from './connectors/http.js';
import { applyHppRules } from './hpp.js';

const conn = { tiktok, shopee };
const LOCK_TTL = 6 * 60e3;   // sedikit di atas batas durasi fungsi (300 dtk); kunci otomatis lepas jika fungsi mati di tengah jalan

export async function saveShop({ platform, externalId, name, tokensObj, extra }) {
  const r = await db.run(`INSERT INTO shops(platform,name,external_id,token_enc,token_expires,extra,demo) VALUES(?,?,?,?,?,?,0)
    ON CONFLICT(platform, external_id) DO UPDATE SET name=excluded.name, token_enc=excluded.token_enc, token_expires=excluded.token_expires, extra=excluded.extra, last_error=NULL
    RETURNING id`, [platform, name, externalId, encrypt(tokensObj), tokensObj.expires || null, JSON.stringify(extra || {})]);
  return r.rows[0].id;
}

const lastBy = (arr, key) => [...new Map(arr.map(x => [key(x), x])).values()];   // baris duplikat dalam satu perintah ON CONFLICT ditolak Postgres; ambil yang terakhir

// Pembeli disamarkan dengan HMAC satu arah (kunci dari APP_SECRET), sama seperti impor Shopee: ID pembeli asli tidak pernah disimpan.
const hashBuyer = v => (v ? crypto.createHmac('sha256', buyerKey()).update(String(v).trim().toLowerCase()).digest('hex').slice(0, 16) : null);

async function persist(shopId, data) {
  await tx(async t => {
    const orders = lastBy(data.orders, o => o.order_no);
    const got = await insertMany(t, 'orders', ['shop_id', 'order_no', 'day', 'ordered_at', 'status', 'gross', 'settled', 'settled_day', 'pstatus', 'cancel_reason', 'cancel_by', 'is_cod', 'pay_method', 'is_sample', 'buyer_hash', 'list_value', 'fee_total', 'fee_json'],
      orders.map(o => ({ shop_id: shopId, order_no: o.order_no, day: o.day, ordered_at: o.ordered_at ?? null, status: o.status, gross: o.gross, settled: o.settled, settled_day: o.settled_day,
        pstatus: o.pstatus ?? null, cancel_reason: o.cancel_reason ?? null, cancel_by: o.cancel_by ?? null, is_cod: o.is_cod ?? null, pay_method: o.pay_method ?? null, is_sample: o.is_sample ?? 0,
        buyer_hash: hashBuyer(o.buyer), list_value: o.list_value ?? null, fee_total: o.fee_total ?? null, fee_json: o.fee_json ?? null })),
      { conflict: 'ON CONFLICT(shop_id,order_no) DO UPDATE SET status=excluded.status, gross=excluded.gross, settled=COALESCE(excluded.settled, orders.settled), settled_day=COALESCE(excluded.settled_day, orders.settled_day), ordered_at=COALESCE(excluded.ordered_at, orders.ordered_at), '
        + 'pstatus=COALESCE(excluded.pstatus, orders.pstatus), cancel_reason=COALESCE(excluded.cancel_reason, orders.cancel_reason), cancel_by=COALESCE(excluded.cancel_by, orders.cancel_by), is_cod=COALESCE(excluded.is_cod, orders.is_cod), '
        + 'pay_method=COALESCE(excluded.pay_method, orders.pay_method), is_sample=COALESCE(excluded.is_sample, orders.is_sample), buyer_hash=COALESCE(excluded.buyer_hash, orders.buyer_hash), list_value=COALESCE(excluded.list_value, orders.list_value), '
        + 'fee_total=COALESCE(excluded.fee_total, orders.fee_total), fee_json=COALESCE(excluded.fee_json, orders.fee_json)', returning: 'id, order_no' });
    const id = new Map(got.map(g => [g.order_no, g.id]));
    for (const part of chunks([...id.values()], 5000)) await t.run('DELETE FROM order_items WHERE order_id = ANY(?::int[])', [part]);
    const items = orders.flatMap(o => o.items.map(i => ({ order_id: id.get(o.order_no), sku: i.sku, name: i.name, qty: i.qty, price: i.price, list_price: i.list_price ?? null })));
    await insertMany(t, 'order_items', ['order_id', 'sku', 'name', 'qty', 'price', 'list_price'], items);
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

// ---------- Kreator & komisi dari pesanan afiliasi TikTok ----------
// Mengisi orders.creator_id dan orders.commission (tabel yang sama dengan impor afiliasi manual) supaya laporan Kreator terisi otomatis.
// Sinkron pertama menarik 400 hari (riwayat penuh), berikutnya 35 hari. Kegagalan hanya dicatat di Catatan koneksi; tidak menandai toko "Bermasalah" dan tidak menggagalkan sinkron pesanan.
async function persistAffiliate(shopId, rows) {
  if (!rows.length) return { linked: 0, newCreators: 0 };
  return tx(async t => {
    const bare = s => String(s || '').toLowerCase().replace(/^@/, ''), byKey = new Map();   // nama pengguna tanpa @ (huruf kecil) -> id kreator; cocok dengan handle ATAU nama
    for (const c of await t.all('SELECT id, handle, name FROM creators')) { if (c.handle) byKey.set(bare(c.handle), c.id); byKey.set(bare(c.name), c.id); }
    let newCreators = 0;
    for (const u of new Set(rows.map(r => r.creator))) {
      if (byKey.has(bare(u))) continue;
      byKey.set(bare(u), (await t.run("INSERT INTO creators(name,handle,status,source) VALUES(?,?, 'aktif', 'tiktok') RETURNING id", [u, '@' + u])).rows[0].id); newCreators++;
    }
    const upd = [...new Map(rows.map(r => [r.order_no, r])).values()].map(r => ({ no: r.order_no, cid: byKey.get(bare(r.creator)), com: r.commission, ads: r.commission_ads || 0, cont: r.content_id || null, ctype: r.content_type || null }));
    const hit = new Set();
    for (const part of chunks(upd, 5000)) {
      for (const r of (await t.run('UPDATE orders o SET creator_id=v.cid, commission=v.com, commission_ads=v.ads, content_id=COALESCE(v.cont, o.content_id), content_type=COALESCE(v.ctype, o.content_type) FROM unnest(?::text[], ?::int[], ?::float8[], ?::float8[], ?::text[], ?::text[]) AS v(ono, cid, com, ads, cont, ctype) WHERE o.shop_id=? AND o.order_no=v.ono RETURNING o.order_no',
        [part.map(x => x.no), part.map(x => x.cid), part.map(x => x.com), part.map(x => x.ads), part.map(x => x.cont), part.map(x => x.ctype), shopId])).rows) hit.add(r.order_no);
    }
    return { linked: hit.size, newCreators };
  });
}

async function syncAffiliate(shop, t) {
  const doneKey = 'aff_done_' + shop.id;
  try {
    const backfill = !(await getSetting(doneKey));
    const cutoff = Math.floor(Date.now() / 1000) - (backfill ? 400 : 35) * 86400;
    const r = await tiktok.fetchAffiliateOrders(t, { ...shop, extra: JSON.parse(shop.extra || '{}') }, { cutoff });
    const p = await persistAffiliate(shop.id, r.rows);
    if (!r.truncated) await setSetting(doneKey, new Date().toISOString());
    await logEvent('tiktok', 'afiliasi ' + shop.name, true, `${r.rows.length} pesanan afiliasi, ${p.linked} dihubungkan ke kreator, ${p.newCreators} kreator baru (halaman ${r.pages}, total_count TikTok ${r.total ?? '-'}, urutan ${r.order}, sort ${r.sort}, filter tanggal ${r.filter}${backfill ? ', riwayat penuh' : ''})`
      + (r.paramNote ? ` | parameter ditolak TikTok: "${r.paramNote}"` : '')
      + (r.truncated ? (r.order === 'naik' ? ' | PERINGATAN: terpotong pada urutan naik, pesanan terbaru bisa belum terhubung ke kreator' : ' | terpotong batas halaman, dilanjutkan di sinkron berikutnya') : ''));
    return { ok: true, pesananAfiliasi: r.rows.length, dihubungkan: p.linked, kreatorBaru: p.newCreators };
  } catch (e) {
    await logEvent('tiktok', 'afiliasi ' + shop.name, false, e.message);
    return { ok: false, error: e.message };
  }
}

// ---------- Analitik harian toko (pengunjung, tayangan, GMV) ----------
// Sinkron pertama menarik 120 hari, berikutnya 14 hari terakhir (angka hari-hari terbaru bisa direvisi platform). Kegagalan (mis. izin Analytics belum diberikan) hanya dicatat.
async function syncShopDaily(shop, t) {
  const doneKey = 'daily_done_' + shop.id;
  try {
    const backfill = !(await getSetting(doneKey)), to = today(), from = addDays(to, backfill ? -120 : -14);
    const rows = await tiktok.fetchShopDaily(t, { ...shop, extra: JSON.parse(shop.extra || '{}') }, from, to);
    await insertMany(db, 'shop_daily', ['shop_id', 'day', 'gmv', 'orders', 'sku_orders', 'units', 'buyers', 'visitors', 'impressions', 'page_views', 'refunds', 'cancel_returns', 'gmv_live', 'gmv_video', 'gmv_card'],
      lastBy(rows.filter(r => r.day), r => r.day).map(r => ({ shop_id: shop.id, ...r })),
      { conflict: 'ON CONFLICT(shop_id,day) DO UPDATE SET gmv=excluded.gmv, orders=excluded.orders, sku_orders=excluded.sku_orders, units=excluded.units, buyers=excluded.buyers, visitors=excluded.visitors, impressions=excluded.impressions, page_views=excluded.page_views, refunds=excluded.refunds, cancel_returns=excluded.cancel_returns, gmv_live=excluded.gmv_live, gmv_video=excluded.gmv_video, gmv_card=excluded.gmv_card' });
    await setSetting(doneKey, new Date().toISOString());
    console.log(`[tiktok] analitik toko ${shop.name}: ${rows.length} hari${backfill ? ' (riwayat penuh)' : ''}`);
    return { ok: true, hari: rows.length };
  } catch (e) {
    await logEvent('tiktok', 'analitik toko ' + shop.name, false, e.message);
    return { ok: false, error: e.message };
  }
}

// ---------- Performa video (views, CTR, GMV per video) + keterlibatan ----------
// Jendela 30 hari terakhir tiap sinkron (angka TikTok untuk jendela itu). Keterlibatan (suka/komentar/bagikan) butuh satu panggilan per video, jadi hanya sebagian per sinkron:
// video yang belum pernah diambil atau sudah lebih dari 3 hari, GMV terbesar dulu. Kegagalan (mis. izin Analytics belum ada) hanya dicatat.
const ENG_PER_SYNC = Number(process.env.VIDEO_ENG_PER_SYNC || 40), ENG_STALE_DAYS = 3;
async function syncVideos(shop, t) {
  try {
    const sh = { ...shop, extra: JSON.parse(shop.extra || '{}') }, to = today(), from = addDays(to, -29), nowTs = new Date().toISOString();
    const r = await tiktok.fetchVideos(t, sh, from, to);
    await insertMany(db, 'videos', ['shop_id', 'video_id', 'username', 'title', 'post_time', 'views', 'ctr', 'gmv', 'units', 'sku_orders', 'products', 'updated_at'],
      lastBy(r.rows, x => x.video_id).map(x => ({ shop_id: shop.id, ...x, updated_at: nowTs })),
      { conflict: 'ON CONFLICT(shop_id,video_id) DO UPDATE SET username=excluded.username, title=excluded.title, post_time=excluded.post_time, views=excluded.views, ctr=excluded.ctr, gmv=excluded.gmv, units=excluded.units, sku_orders=excluded.sku_orders, products=excluded.products, updated_at=excluded.updated_at' });
    const stale = new Date(Date.now() - ENG_STALE_DAYS * 86400e3).toISOString();
    const todo = await db.all('SELECT video_id FROM videos WHERE shop_id=? AND (eng_at IS NULL OR eng_at < ?) ORDER BY gmv DESC LIMIT ?', [shop.id, stale, ENG_PER_SYNC]);
    let eng = 0, engFail = 0, lastErr = ''; const t0 = Date.now();
    for (const v of todo) {
      if (Date.now() - t0 > 45000) break;
      try {
        const e = await tiktok.fetchVideoEngagement(t, sh, v.video_id, from, to);
        await db.run('UPDATE videos SET likes=?, comments=?, shares=?, eng_views=?, eng_at=? WHERE shop_id=? AND video_id=?', [e.likes, e.comments, e.shares, e.views, nowTs, shop.id, v.video_id]); eng++;
      } catch (er) { engFail++; lastErr = er.message; await db.run('UPDATE videos SET eng_at=? WHERE shop_id=? AND video_id=?', [nowTs, shop.id, v.video_id]); if (engFail >= 3) break; }   // ditandai dicoba: tidak mengulang tiap sinkron
    }
    const link = await db.get(`SELECT COUNT(DISTINCT o.content_id)::int AS konten, COUNT(DISTINCT CASE WHEN v.video_id IS NOT NULL THEN o.content_id END)::int AS cocok
      FROM orders o LEFT JOIN videos v ON v.shop_id=o.shop_id AND v.video_id=o.content_id WHERE o.shop_id=? AND o.content_id IS NOT NULL AND o.day >= ?`, [shop.id, addDays(to, -29)]);
    await logEvent('tiktok', 'video ' + shop.name, true, `${r.rows.length} video${r.total != null ? ` (total_count TikTok ${r.total})` : ''}, halaman ${r.pages}${r.truncated ? ', terpotong batas halaman' : ''}; keterlibatan ${eng} video diambil${engFail ? `, ${engFail} gagal (${lastErr.slice(0, 120)})` : ''}; `
      + `id konten pesanan afiliasi 30 hari: ${link.konten}, cocok dengan video: ${link.cocok}`);
    return { ok: true, video: r.rows.length, keterlibatan: eng };
  } catch (e) {
    await logEvent('tiktok', 'video ' + shop.name, false, e.message);
    return { ok: false, error: e.message };
  }
}

// deep = jendela pesanan 35 hari (menangkap perubahan status/pencairan pesanan lama); sinkron per jam hanya 14 hari supaya jauh dari batas waktu fungsi dan hemat panggilan API. Sinkron pertama selalu 90 hari.
export async function syncShop(shop, { deep = true } = {}) {
  if (shop.demo) return { ok: true, skipped: 'demo' };
  const c = conn[shop.platform];
  try {
    const t = await freshToken(shop, c);
    const first = !shop.last_sync; let win;
    const data = await c.fetchAll(t, { ...shop, extra: JSON.parse(shop.extra || '{}') }, addDays(today(), win = first ? -90 : deep ? -35 : -14), today());
    await persist(shop.id, data);
    await applyHppRules().catch(e => console.error('aturan modal:', e.message));   // produk baru/berubah langsung mendapat modal dari aturan
    if (data.orders.length > 200) await analyzeTables('orders', 'order_items', 'products');
    await db.run('UPDATE shops SET last_sync=?, last_error=? WHERE id=?', [new Date().toISOString(), data.warning || null, shop.id]);
    await logEvent(shop.platform, 'sinkron ' + shop.name, true, `${data.orders.length} pesanan${statsNote(data.stats)}, ${data.products.length} produk, jendela ${-win} hari` + (data.warning ? ' | catatan: ' + data.warning : ''));
    const afiliasi = shop.platform === 'tiktok' ? await syncAffiliate(shop, t) : undefined;   // tidak pernah melempar galat
    const analitik = shop.platform === 'tiktok' ? await syncShopDaily(shop, t) : undefined;   // idem
    const video = shop.platform === 'tiktok' ? await syncVideos(shop, t) : undefined;   // idem
    return { ok: true, orders: data.orders.length, warning: data.warning, afiliasi, analitik, video };
  } catch (e) {
    await db.run('UPDATE shops SET last_error=? WHERE id=?', [e.message, shop.id]);
    await logEvent(shop.platform, 'sinkron ' + shop.name, false, e.message);
    return { ok: false, error: e.message };
  }
}

export async function syncAll({ deep = true } = {}) {
  if (!(await acquireLock('sync', LOCK_TTL))) return [{ ok: false, error: 'Sinkronisasi sedang berjalan' }];
  try {
    const res = [];
    for (const s of await db.all('SELECT * FROM shops WHERE demo=0 ORDER BY id')) res.push({ shop: s.name, ...(await syncShop(s, { deep })) });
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

// Token segar + toko TikTok pertama (atau yang dipilih) untuk diagnostik pengembang. Tidak menyimpan apa pun.
export async function tiktokAccess(shopId) {
  const s = shopId ? await db.get("SELECT * FROM shops WHERE id=? AND demo=0 AND platform='tiktok'", [shopId]) : await db.get("SELECT * FROM shops WHERE demo=0 AND platform='tiktok' ORDER BY id LIMIT 1");
  if (!s) throw new Error('Belum ada toko TikTok.');
  return { t: await freshToken(s, tiktok), shop: { ...s, extra: JSON.parse(s.extra || '{}') } };
}

// Pengecekan langsung ke TikTok untuk satu hari: membandingkan jumlah & status pesanan di TikTok dengan database, lalu MEMPERBARUI database dari TikTok.
// Hanya angka yang dikembalikan. Dibatasi satu pengecekan per 15 detik.
export async function cekPesananTikTok(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) day = today();
  if (!(await acquireLock('cek-pesanan', 15000))) return { ok: false, error: 'Pengecekan sebelumnya masih berjalan. Coba lagi beberapa detik lagi.' };
  try {
    const { t, shop } = await tiktokAccess(), before = await db.all('SELECT order_no, pstatus FROM orders WHERE shop_id=? AND day=?', [shop.id, day]);
    const data = await tiktok.fetchAll(t, shop, day, day, { ordersOnly: true }), tt = new Map(data.orders.map(o => [o.order_no, o.pstatus || null])), app = new Map(before.map(r => [r.order_no, r.pstatus || null]));
    const cnt = m => { const o = {}; for (const v of m.values()) o[v || 'LAINNYA'] = (o[v || 'LAINNYA'] || 0) + 1; return o; };
    let hilang = 0, kelebihan = 0, statusBeda = 0;
    for (const [k, v] of tt) { if (!app.has(k)) hilang++; else if (app.get(k) !== v) statusBeda++; }
    for (const k of app.keys()) if (!tt.has(k)) kelebihan++;
    await persist(shop.id, data);
    return { ok: true, day, tiktok: { semua: tt.size, perStatus: cnt(tt) }, aplikasi: { semua: app.size, perStatus: cnt(app) }, hilang, kelebihan, statusBeda, cocok: !hilang && !kelebihan && !statusBeda, diperbarui: hilang + statusBeda, waktu: new Date().toISOString() };
  } finally { await releaseLock('cek-pesanan'); }
}

export const isConfigured = { tiktok: tiktok.configured, shopee: shopee.configured };
export { tiktok, shopee };
