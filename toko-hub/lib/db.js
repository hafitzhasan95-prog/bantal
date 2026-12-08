// Lapisan database: Postgres (Neon lewat Vercel Marketplace, atau Postgres biasa).
// Sebelumnya SQLite di file lokal; di Vercel filesystem bersifat sementara, jadi semua keadaan (data, kunci, sesi, batas percobaan masuk,
// state OAuth, kunci sinkron) kini disimpan di database agar semua instance fungsi melihat hal yang sama.
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { attachDatabasePool } from '@vercel/functions';
import { cfg, ROOT, ConfigError } from './env.js';

// Kolom bigint/numeric dikembalikan sebagai angka JS (COUNT, SUM bilangan bulat, dst.). Semua nilai uang memakai DOUBLE PRECISION, sama seperti SQLite sebelumnya.
pg.types.setTypeParser(20, v => Number(v));
pg.types.setTypeParser(1700, v => Number(v));

// ---------- Kunci (dari APP_SECRET; di Vercel tidak ada disk untuk menyimpannya) ----------
let _keys;
function keys() {
  if (_keys) return _keys;
  let key;
  if (cfg.secret) {
    if (!/^[0-9a-fA-F]{64}$/.test(cfg.secret)) throw new ConfigError('APP_SECRET harus 64 karakter heksadesimal. Buat dengan: openssl rand -hex 32');
    key = Buffer.from(cfg.secret, 'hex');
  } else if (cfg.production) {
    throw new ConfigError('APP_SECRET belum diisi (kunci enkripsi token toko dan sesi login). Buat dengan: openssl rand -hex 32, lalu simpan di Environment Variables.');
  } else {   // hanya untuk menjalankan di komputer sendiri tanpa .env
    const dir = path.join(ROOT, 'data'), f = path.join(dir, '.key');
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    key = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
  }
  const h = label => crypto.createHash('sha256').update(key).update(label).digest();
  return (_keys = { key, buyer: h('buyer'), session: h('session') });
}
// Kunci khusus untuk menyamarkan identitas pembeli (HMAC satu arah): nama asli pembeli tidak pernah disimpan
export const buyerKey = () => keys().buyer;
export const sessionSecret = () => keys().session;

export function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keys().key, iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
export function decrypt(s) {
  if (!s) return null;
  const [iv, tag, enc] = s.split('.').map(x => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', keys().key, iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
}

// ---------- Koneksi ----------
let pool;
export function getPool() {
  if (pool) return pool;
  if (!cfg.databaseUrl) throw new ConfigError('DATABASE_URL belum diisi (alamat database Postgres). Di Vercel: tab Storage → tambahkan Neon Postgres ke proyek ini.');
  pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: Number(process.env.DB_POOL_MAX || 10), idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000 });
  pool.on('error', e => console.error('db pool:', e.message));
  if (cfg.onVercel) { try { attachDatabasePool(pool); } catch (e) { console.error('attachDatabasePool:', e.message); } }   // menutup koneksi menganggur sebelum instance Fluid tertidur
  return pool;
}
export async function closePool() { if (pool) { const p = pool; pool = null; readyP = null; await p.end(); } }

// "?" -> "$1, $2, ..." (melewati teks di dalam tanda kutip) agar SQL tetap mudah dibaca
export function toPg(sql) {
  let out = '', n = 0, q = false;
  for (const ch of sql) {
    if (ch === "'") q = !q;
    out += ch === '?' && !q ? '$' + ++n : ch;
  }
  return out;
}

// Antarmuka yang sama dipakai di luar maupun di dalam transaksi
const bind = (client, wait) => ({
  async query(sql, params = []) { if (wait) await wait(); return client().query(sql, params); },
  async all(sql, params = []) { return (await this.query(toPg(sql), params)).rows; },
  async get(sql, params = []) { return (await this.query(toPg(sql), params)).rows[0]; },
  async run(sql, params = []) { const r = await this.query(toPg(sql), params); return { changes: r.rowCount, rows: r.rows }; },
});
export const db = bind(() => getPool(), () => ready());

export async function tx(fn) {
  await ready();
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const r = await fn(bind(() => c));
    await c.query('COMMIT');
    return r;
  } catch (e) { try { await c.query('ROLLBACK'); } catch { /* koneksi sudah putus */ } throw e; }
  finally { c.release(); }
}

// Sisip banyak baris sekaligus (satu perjalanan ke database per ~ribuan baris, bukan satu per baris).
export async function insertMany(d, table, cols, rows, { conflict = '', returning = '' } = {}) {
  const out = [];
  if (!rows.length) return out;
  const per = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const params = [];
    const values = rows.slice(i, i + per).map(r => '(' + cols.map(c => { params.push(r[c] === undefined ? null : r[c]); return '$' + params.length; }).join(',') + ')').join(',');
    const res = await d.query(`INSERT INTO ${table}(${cols.join(',')}) VALUES ${values} ${conflict} ${returning ? 'RETURNING ' + returning : ''}`, params);
    if (returning) out.push(...res.rows);
  }
  return out;
}
// Setelah muat massal Postgres belum punya statistik tabel baru dan bisa memilih rencana kueri yang sangat lambat; ANALYZE memperbaikinya segera (ringan, tidak mengunci baca/tulis).
export async function analyzeTables(...tables) { try { await db.run('ANALYZE ' + tables.join(', ')); } catch (e) { console.error('analyze:', e.message); } }
export const chunks = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

// ---------- Skema ----------
const SCHEMA_VERSION = 11;
// ---- Aturan modal (HPP) per produk & variasi ----
// Satu aturan = "judul produk mengandung X" + "variasi mengandung Y" (huruf besar/kecil, spasi, dan tanda baca diabaikan) -> modal. Aturan yang paling spesifik (teks terpanjang) menang;
// modal yang diisi manual (hpp_src='manual') tidak pernah ditimpa. Produk bernama "Judul · Variasi" (format sinkron TikTok).
export const HPP_MATCH = `th_norm(regexp_replace(p.name, ' · [^·]*$', '')) LIKE '%' || th_norm(r.produk) || '%'
  AND (th_norm(r.varian) = '' OR th_norm(CASE WHEN position(' · ' in p.name) > 0 THEN regexp_replace(p.name, '^.* · ', '') ELSE '' END) LIKE '%' || th_norm(r.varian) || '%')
  AND th_norm(r.produk) <> ''`;
export const HPP_APPLY_SQL = `
WITH best AS (
  SELECT DISTINCT ON (p.id) p.id AS pid, r.hpp FROM products p JOIN hpp_rules r ON ${HPP_MATCH}
  ORDER BY p.id, length(th_norm(r.produk) || th_norm(r.varian)) DESC, r.id
)
UPDATE products p SET hpp = b.hpp, hpp_src = 'aturan' FROM best b WHERE p.id = b.pid AND (p.hpp_src = 'aturan' OR (p.hpp IS NULL AND p.hpp_src IS NULL));
UPDATE products p SET hpp = NULL, hpp_src = NULL WHERE p.hpp_src = 'aturan' AND NOT EXISTS (SELECT 1 FROM hpp_rules r WHERE ${HPP_MATCH});
`;
const NOW_TS = `to_char(timezone('utc', now()), 'YYYY-MM-DD HH24:MI:SS')`;
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS shops(
  id SERIAL PRIMARY KEY,
  platform TEXT NOT NULL CHECK(platform IN ('tiktok','shopee')),
  name TEXT NOT NULL,
  external_id TEXT,
  token_enc TEXT,                 -- access/refresh token (terenkripsi)
  token_expires BIGINT,           -- epoch detik
  extra TEXT,                     -- JSON (shop_cipher, dll)
  demo INTEGER DEFAULT 0,
  last_sync TEXT,
  last_error TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_shops_ext ON shops(platform, external_id);
CREATE TABLE IF NOT EXISTS products(
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  hpp DOUBLE PRECISION,           -- modal per unit; NULL = belum diisi
  stock INTEGER,
  min_stock INTEGER DEFAULT 10,
  UNIQUE(shop_id, sku)
);
CREATE TABLE IF NOT EXISTS creators(
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  handle TEXT,
  platform TEXT DEFAULT 'tiktok',
  followers BIGINT,
  niche TEXT,
  contact TEXT,
  status TEXT DEFAULT 'prospek',
  commission_pct DOUBLE PRECISION,
  notes TEXT,
  demo INTEGER DEFAULT 0,
  created_at TEXT DEFAULT to_char(timezone('utc', now()), 'YYYY-MM-DD')
);
CREATE TABLE IF NOT EXISTS orders(
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  order_no TEXT NOT NULL,
  day TEXT NOT NULL,              -- tanggal pesanan YYYY-MM-DD
  status TEXT NOT NULL,           -- selesai | dikirim | batal | proses
  gross DOUBLE PRECISION NOT NULL,-- nilai barang (omzet)
  settled DOUBLE PRECISION,       -- uang yang benar-benar cair (NULL = belum)
  settled_day TEXT,
  creator_id INTEGER REFERENCES creators(id) ON DELETE SET NULL,
  commission DOUBLE PRECISION DEFAULT 0,
  ad_deduct DOUBLE PRECISION DEFAULT 0,   -- isi saldo iklan yang sudah dipotong dari pencairan
  pay_method TEXT, cancel_reason TEXT, hour INTEGER, list_value DOUBLE PRECISION, fees TEXT, buyer_hash TEXT,
  source TEXT DEFAULT 'api',      -- api | file | file-sebagian
  UNIQUE(shop_id, order_no)
);
CREATE INDEX IF NOT EXISTS ix_orders_shop_day ON orders(shop_id, day);
CREATE INDEX IF NOT EXISTS ix_orders_shop_settled ON orders(shop_id, settled_day);
CREATE INDEX IF NOT EXISTS ix_orders_creator ON orders(creator_id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ordered_at TEXT;   -- waktu pesanan dibuat (ISO UTC); dipakai tampilan realtime. NULL untuk data lama/impor file
CREATE INDEX IF NOT EXISTS ix_orders_ordered_at ON orders(ordered_at);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pstatus TEXT;       -- status asli dari platform (mis. AWAITING_SHIPMENT, IN_TRANSIT, CANCELLED)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_by TEXT;     -- yang membatalkan: BUYER | SELLER | SYSTEM
ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_cod INTEGER;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_sample INTEGER DEFAULT 0;   -- pesanan sampel (bukan penjualan)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fee_total DOUBLE PRECISION;   -- total potongan marketplace (angka positif, termasuk ongkir bersih & pajak); NULL = belum cair
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fee_json TEXT;                -- rincian potongan (positif): komisi_platform, komisi_afiliasi, layanan_lain, pajak, ongkir
CREATE INDEX IF NOT EXISTS ix_orders_buyer ON orders(buyer_hash);
CREATE TABLE IF NOT EXISTS shop_daily(     -- metrik harian toko dari analitik marketplace (pengunjung, tayangan, GMV, ...)
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  gmv DOUBLE PRECISION DEFAULT 0, orders INTEGER DEFAULT 0, sku_orders INTEGER DEFAULT 0, units INTEGER DEFAULT 0, buyers INTEGER DEFAULT 0,
  visitors INTEGER DEFAULT 0, impressions INTEGER DEFAULT 0, page_views INTEGER DEFAULT 0,
  refunds DOUBLE PRECISION DEFAULT 0, cancel_returns INTEGER DEFAULT 0,
  gmv_live DOUBLE PRECISION DEFAULT 0, gmv_video DOUBLE PRECISION DEFAULT 0, gmv_card DOUBLE PRECISION DEFAULT 0,
  PRIMARY KEY(shop_id, day)
);
CREATE TABLE IF NOT EXISTS order_items(
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT,
  qty INTEGER NOT NULL,
  price DOUBLE PRECISION NOT NULL,-- harga satuan
  list_price DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS ix_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS ad_spend(
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',   -- '' = tingkat toko
  spend DOUBLE PRECISION NOT NULL,
  ad_revenue DOUBLE PRECISION DEFAULT 0,
  source TEXT DEFAULT 'manual',
  UNIQUE(shop_id, day, sku)
);
CREATE TABLE IF NOT EXISTS samples(
  id SERIAL PRIMARY KEY,
  creator_id INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
  sku TEXT,
  product_name TEXT,
  qty INTEGER DEFAULT 1,
  cost DOUBLE PRECISION DEFAULT 0,-- total HPP sampel
  sent_day TEXT NOT NULL,
  status TEXT DEFAULT 'dikirim',  -- dikirim | diterima | sudah_posting | tidak_posting
  post_url TEXT,
  posted_day TEXT
);
CREATE TABLE IF NOT EXISTS users(
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,         -- selalu huruf kecil (dirapikan di aplikasi); keunikan dijaga lower(username)
  name TEXT NOT NULL,
  role TEXT NOT NULL,             -- pemilik | admin | pembaca | staf_kreator
  pass_hash TEXT NOT NULL,        -- scrypt
  active INTEGER DEFAULT 1,
  sv INTEGER DEFAULT 1,           -- versi sesi: dinaikkan agar semua sesi lama tidak berlaku
  must_change INTEGER DEFAULT 0,  -- wajib ganti kata sandi saat masuk berikutnya
  totp_enc TEXT,                  -- rahasia verifikasi 2 langkah (terenkripsi)
  totp_on INTEGER DEFAULT 0,
  totp_last BIGINT DEFAULT 0,     -- langkah waktu terakhir yang dipakai (cegah pemakaian ulang kode)
  created_at TEXT DEFAULT ${NOW_TS},
  last_login TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username ON users(lower(username));
CREATE TABLE IF NOT EXISTS audit(
  id SERIAL PRIMARY KEY,
  at TEXT DEFAULT ${NOW_TS},
  user_id INTEGER, username TEXT, ip TEXT,
  action TEXT NOT NULL, detail TEXT
);
-- Keadaan yang dulu disimpan di memori proses (tidak bisa dibagi antar-instance di Vercel):
CREATE TABLE IF NOT EXISTS rate_limits(k TEXT PRIMARY KEY, n INTEGER NOT NULL, t BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_states(state TEXT PRIMARY KEY, created BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS conn_events(id SERIAL PRIMARY KEY, t TEXT NOT NULL, src TEXT, step TEXT, ok INTEGER, msg TEXT);
CREATE TABLE IF NOT EXISTS locks(name TEXT PRIMARY KEY, held_until BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS upload_chunks(    -- unggahan Excel besar dipecah (batas badan permintaan Vercel 4,5 MB)
  upload_id TEXT NOT NULL, idx INTEGER NOT NULL, user_id INTEGER, data BYTEA NOT NULL, created BIGINT NOT NULL,
  PRIMARY KEY(upload_id, idx)
);
-- ---- v8: Iklan dari ekspor TikTok Ads (data per video selama satu periode) + catatan impor ----
CREATE TABLE IF NOT EXISTS ad_videos(
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL, product_id TEXT NOT NULL DEFAULT '',
  title TEXT, username TEXT, product_name TEXT, auth_type TEXT, auth_status TEXT, posted TEXT,
  spend DOUBLE PRECISION NOT NULL DEFAULT 0, revenue DOUBLE PRECISION DEFAULT 0, orders INTEGER DEFAULT 0,
  impressions BIGINT DEFAULT 0, clicks BIGINT DEFAULT 0, view2 DOUBLE PRECISION, view6 DOUBLE PRECISION, auto_made INTEGER DEFAULT 0,
  PRIMARY KEY(shop_id, video_id, product_id)
);
CREATE INDEX IF NOT EXISTS ix_ad_videos_user ON ad_videos(shop_id, lower(username));
CREATE TABLE IF NOT EXISTS ad_imports(
  id SERIAL PRIMARY KEY, shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE, kind TEXT NOT NULL,   -- harian | video
  day_from TEXT, day_to TEXT, n_rows INTEGER DEFAULT 0, file TEXT, user_name TEXT, at TEXT DEFAULT ${NOW_TS}
);
-- ---- v7: aturan modal (HPP) per produk & variasi ----
CREATE OR REPLACE FUNCTION th_norm(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]+', '', 'g') $f$;
ALTER TABLE products ADD COLUMN IF NOT EXISTS hpp_src TEXT;   -- NULL | 'manual' | 'aturan'
CREATE TABLE IF NOT EXISTS hpp_rules(
  id SERIAL PRIMARY KEY, produk TEXT NOT NULL, varian TEXT NOT NULL DEFAULT '', hpp DOUBLE PRECISION NOT NULL,
  created_at TEXT DEFAULT ${NOW_TS}
);
-- Daftar modal awal dari pemilik toko (diisi SEKALI saat tabel aturan pertama dibuat; bisa diubah/dihapus di menu Toko). "spakbor" = kata pada judul etalase.
INSERT INTO hpp_rules(produk, varian, hpp)
  SELECT v.p, v.v, v.h FROM (VALUES
    ('accuro', '250ml', 4000), ('accuro', '500ml', 6000), ('ultragloss', '100ml', 14000), ('ultragloss', '250ml', 20000), ('foam cleaner', '', 29000),
    ('spakbor', 'Pick Up (40x30cm)', 17250), ('spakbor', 'L300 (30x25cm)', 9200), ('spakbor', 'Truk Fuso (70x60cm)', 40250), ('spakbor', 'Truk (50x30cm)', 17250),
    ('spakbor', 'Truk (70x50cm)', 40250), ('spakbor', 'Truk Dump (50x40cm)', 17250), ('spakbor', 'Truk (60x40cm)', 40250)
  ) AS v(p, v, h) WHERE NOT EXISTS (SELECT 1 FROM settings WHERE k = 'hpp_seed_v1');
INSERT INTO settings(k, value) VALUES('hpp_seed_v1', to_char(now(), 'YYYY-MM-DD')) ON CONFLICT(k) DO NOTHING;
${HPP_APPLY_SQL}
-- ---- v6: Iklan (pesanan/klik/tayangan dari iklan, dan rincian per kampanye/materi) ----
ALTER TABLE ad_spend ADD COLUMN IF NOT EXISTS orders INTEGER;
ALTER TABLE ad_spend ADD COLUMN IF NOT EXISTS impressions BIGINT;
ALTER TABLE ad_spend ADD COLUMN IF NOT EXISTS clicks BIGINT;
CREATE TABLE IF NOT EXISTS ad_creatives(
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  day TEXT NOT NULL, campaign TEXT NOT NULL DEFAULT '', creative TEXT NOT NULL DEFAULT '',
  spend DOUBLE PRECISION NOT NULL DEFAULT 0, impressions BIGINT DEFAULT 0, clicks BIGINT DEFAULT 0, orders INTEGER DEFAULT 0, revenue DOUBLE PRECISION DEFAULT 0,
  PRIMARY KEY(shop_id, day, campaign, creative)
);
-- ---- v4: Kreator (kampanye, video, postingan, broadcast, reward) ----
ALTER TABLE orders ADD COLUMN IF NOT EXISTS content_id TEXT;      -- id konten (video/live) yang mendatangkan pesanan afiliasi, dari TikTok
ALTER TABLE orders ADD COLUMN IF NOT EXISTS content_type TEXT;    -- VIDEO | LIVE | PRODUCT_CARD ...
CREATE INDEX IF NOT EXISTS ix_orders_content ON orders(shop_id, content_id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission_ads DOUBLE PRECISION DEFAULT 0;   -- komisi iklan toko (shop ads commission) dari pesanan afiliasi TikTok; terpisah dari commission, ikut dipotong saat pencairan
-- Sekali jalan (hanya saat versi skema naik): komisi iklan toko belum tersimpan untuk pesanan lama, jadi sinkron afiliasi berikutnya menarik riwayat penuh lagi.
DELETE FROM settings WHERE k LIKE 'aff_done_%' AND NOT EXISTS (SELECT 1 FROM orders WHERE commission_ads > 0);   -- tidak diulang bila kolomnya sudah terisi
ALTER TABLE creators ADD COLUMN IF NOT EXISTS kind TEXT;          -- kol | afiliasi | ugc (kosong = belum dikelompokkan)
ALTER TABLE creators ADD COLUMN IF NOT EXISTS rate_card DOUBLE PRECISION;   -- tarif per video (Rp), diisi manual
ALTER TABLE creators ADD COLUMN IF NOT EXISTS profile_url TEXT;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS address TEXT;       -- alamat kirim sampel
ALTER TABLE creators ADD COLUMN IF NOT EXISTS last_contact TEXT;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'manual';   -- manual | tiktok (dibuat otomatis dari pesanan afiliasi)
-- Pengisian ulang sekali jalan (blok ini hanya dijalankan saat versi skema naik): kreator yang dibuat otomatis dari pesanan afiliasi sebelum kolom source ada
-- ikut bernilai 'manual' karena nilai bawaan. Ciri kreator otomatis: status aktif, punya akun, dan tidak ada data isian manual (pengikut, bidang, kontak, catatan, komisi).
UPDATE creators SET source='tiktok' WHERE source='manual' AND demo=0 AND handle IS NOT NULL AND status='aktif' AND followers IS NULL AND niche IS NULL AND contact IS NULL AND notes IS NULL AND commission_pct IS NULL;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS ship_cost DOUBLE PRECISION DEFAULT 0;   -- ongkir kirim sampel
CREATE TABLE IF NOT EXISTS videos(     -- performa video toko dari analitik TikTok (jendela 30 hari terakhir saat sinkron) + keterlibatan
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL,
  username TEXT, title TEXT, post_time TEXT,
  views BIGINT DEFAULT 0, ctr DOUBLE PRECISION, gmv DOUBLE PRECISION DEFAULT 0, units INTEGER DEFAULT 0, sku_orders INTEGER DEFAULT 0,
  products TEXT,                       -- JSON [{id,name}]
  likes BIGINT, comments BIGINT, shares BIGINT, eng_views BIGINT, eng_at TEXT,   -- keterlibatan: eng_views = tayangan pada panggilan yang sama dengan suka/komentar/bagikan
  updated_at TEXT,
  PRIMARY KEY(shop_id, video_id)
);
CREATE INDEX IF NOT EXISTS ix_videos_user ON videos(shop_id, lower(username));
CREATE TABLE IF NOT EXISTS campaigns(
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL, goal TEXT,
  start_day TEXT, end_day TEXT,
  status TEXT DEFAULT 'rencana',       -- rencana | berjalan | selesai
  budget DOUBLE PRECISION, target_omzet DOUBLE PRECISION, target_pesanan INTEGER, commission_pct DOUBLE PRECISION,
  notes TEXT,
  created_at TEXT DEFAULT to_char(timezone('utc', now()), 'YYYY-MM-DD')
);
ALTER TABLE samples ADD COLUMN IF NOT EXISTS campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS campaign_creators(
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  creator_id INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  fee DOUBLE PRECISION DEFAULT 0,      -- biaya tetap (endorse) untuk kreator ini di kampanye ini
  target_videos INTEGER DEFAULT 1,
  stage TEXT DEFAULT 'diajak',         -- diajak | setuju | sampel | posting | selesai | batal
  notes TEXT,
  PRIMARY KEY(campaign_id, creator_id)
);
CREATE TABLE IF NOT EXISTS posts(      -- tautan video/postingan kreator yang dicatat
  id SERIAL PRIMARY KEY,
  creator_id INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  url TEXT NOT NULL, video_id TEXT, username TEXT, posted_day TEXT,
  views BIGINT, likes BIGINT, comments BIGINT, shares BIGINT,
  source TEXT DEFAULT 'manual',        -- manual | tiktok (angka diambil otomatis dari analitik toko)
  notes TEXT,
  created_at TEXT DEFAULT to_char(timezone('utc', now()), 'YYYY-MM-DD')
);
CREATE INDEX IF NOT EXISTS ix_posts_creator ON posts(creator_id);
CREATE TABLE IF NOT EXISTS broadcast_templates(
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(timezone('utc', now()), 'YYYY-MM-DD')
);
CREATE TABLE IF NOT EXISTS reward_payouts(
  creator_id INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  month TEXT NOT NULL,                 -- YYYY-MM
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'belum',   -- belum | dibayar
  paid_day TEXT, note TEXT,
  PRIMARY KEY(creator_id, month)
);
ALTER TABLE reward_payouts ADD COLUMN IF NOT EXISTS adjust DOUBLE PRECISION NOT NULL DEFAULT 0;   -- penyesuaian manual (+/-) di atas bonus hasil hitungan
ALTER TABLE reward_payouts ADD COLUMN IF NOT EXISTS adjust_note TEXT;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS reward_level TEXT;   -- nama level reward (kosong = aturan Standar)
ALTER TABLE creators ADD COLUMN IF NOT EXISTS next_follow TEXT;   -- tanggal follow-up berikutnya (YYYY-MM-DD), dijadwalkan manual atau setelah menghubungi
ALTER TABLE creators ADD COLUMN IF NOT EXISTS follow_note TEXT;
CREATE TABLE IF NOT EXISTS creator_contacts(   -- catatan tiap kali kreator dihubungi (bukan isi pesan, hanya jenis & catatan singkat)
  id SERIAL PRIMARY KEY,
  creator_id INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  day TEXT NOT NULL, jenis TEXT NOT NULL, note TEXT
);
CREATE INDEX IF NOT EXISTS ix_creator_contacts ON creator_contacts(creator_id, day);
`;

let readyP;
function ready() { return readyP ||= migrate().catch(e => { readyP = null; throw e; }); }
async function migrate() {
  const c = await getPool().connect();
  try {
    const ex = (await c.query("SELECT to_regclass('public.settings') AS t")).rows[0].t;
    if (ex) { const v = (await c.query("SELECT value FROM settings WHERE k='schema_version'")).rows[0]?.value; if (Number(v) >= SCHEMA_VERSION) return; }
    await c.query('SELECT pg_advisory_lock(727301)');   // beberapa instance yang baru menyala tidak saling menabrak
    try {
      await c.query(SCHEMA_SQL);
      await c.query("INSERT INTO settings(k,value) VALUES('schema_version',$1) ON CONFLICT(k) DO UPDATE SET value=excluded.value", [String(SCHEMA_VERSION)]);
    } finally { await c.query('SELECT pg_advisory_unlock(727301)'); }
  } finally { c.release(); }
}
export const ensureSchema = ready;

// ---------- Kunci pinjaman (mencegah sinkron berjalan ganda di beberapa instance) ----------
export async function acquireLock(name, ttlMs) {
  const now = Date.now();
  const r = await db.run('INSERT INTO locks(name, held_until) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET held_until=excluded.held_until WHERE locks.held_until < ? RETURNING name', [name, now + ttlMs, now]);
  return r.rows.length > 0;
}
export const releaseLock = name => db.run('DELETE FROM locks WHERE name=?', [name]);

export const getSetting = async k => (await db.get('SELECT value FROM settings WHERE k=?', [k]))?.value ?? null;
export const setSetting = (k, v) => db.run('INSERT INTO settings(k,value) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET value=excluded.value', [k, String(v)]);
