// Handler HTTP tunggal untuk seluruh aplikasi. Dipakai oleh fungsi Vercel (api/index.js) dan server lokal (server.js).
// Tidak menyimpan keadaan apa pun di memori proses: semuanya di database, supaya aman dijalankan di banyak instance serverless.
import crypto from 'node:crypto';
import { cfg, ConfigError } from './env.js';
import { db, tx, insertMany, chunks, getSetting, setSetting } from './db.js';
import { seedDemo, deleteDemo } from './seed.js';
import { parseFilter, summary, series, productReport, adsReport, creatorsReport, liveReport, SELL } from './analytics.js';
import { buildAlerts, buildAdvice } from './alerts.js';
import { analyze } from './analysis.js';
import { syncAll, syncShop, saveShop, isConfigured, tiktok, shopee, refreshRecent, probeAffiliateAll, cekPesananTikTok } from './sync.js';
import { parseCsv, num, dateStr } from './csv.js';
import { today } from './dates.js';
import { importShopeeFile } from './importer.js';
import { logEvent, events } from './connlog.js';
import { userFromRequest, can, publicUser, audit, ipAllowed, ROLES } from './auth.js';
import { publicRoutes, privateRoutes } from './routes-akun.js';
import { bg } from './bg.js';
import { diagEnabled, diagAuthorized, runDiag, runLaporan, runKreator, runKreatorAkurasi, runRekon, runProduk, runLap } from './diag.js';
import { pesananReport } from './pesanan.js';
import { analisaHarian } from './analisa-harian.js';
import { kreatorRoutes } from './routes-kreator.js';
import { iklanReport, daftarVideo, mapRows, mapVideos, jenisFile, periodeDariNama, sheetsToObjects, importIklan, importVideos, hapusDataIklan } from './iklan.js';
import { SECURITY_HEADERS } from './security.js';
import { listHppRules, saveHppRule, deleteHppRule, applyHppRules } from './hpp.js';
import { laporan, operasi, simpanTarget } from './laporan.js';
import { toCsv } from './kreator-tools.js';
import { readXlsx } from './xlsx.js';

// Kode pengaturan awal (dipakai SEKALI untuk membuat akun Pemilik). Memakai APP_PASSWORD; jika kosong dan berjalan di komputer sendiri, dibuat acak.
// Di Vercel tidak ada kode acak (tiap instance akan berbeda), jadi APP_PASSWORD wajib diisi.
export const SETUP_CODE = cfg.password || (cfg.production ? '' : crypto.randomBytes(5).toString('hex'));
const ALLOWED = cfg.allowedIps || [];
const LOOP_IPS = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const MAX_DIRECT = 4.4e6;       // batas badan permintaan Vercel 4,5 MB
const MAX_FILE = 40e6;          // batas file Excel (setelah potongan digabung)
const MAX_CHUNKS = 40;
const LIVE_STALE = Number(process.env.LIVE_STALE_MS || 60000);   // bila tak ada penyegaran selama ini, halaman Ringkasan yang terbuka memicunya (cadangan webhook)

export const clientIp = req => {
  const ra = req.socket?.remoteAddress || '', xff = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  if (cfg.trustProxyHops > 0 && xff.length) return xff[Math.max(0, xff.length - cfg.trustProxyHops)];   // dihitung dari kanan: yang ditambahkan proxy tepercaya, bukan yang bisa dipalsukan klien
  return (LOOP_IPS.includes(ra) && xff.length) ? xff[xff.length - 1] : ra;
};

// ---------- Util ----------
const send = (res, code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };
const redirect = (res, url) => { res.writeHead(302, { location: url }); res.end(); };
const nz = v => (v === '' || v === undefined ? null : v);
const int = v => { const n = num(v); return n == null ? null : Math.round(n); };
// Galat database/jaringan (bukan salah pengguna) tidak boleh dibocorkan ke browser: pg memberi `severity`, sistem memberi kode seperti ECONNREFUSED
const isInternal = e => !!e && (!!e.severity || /^E[A-Z]+$/.test(String(e.code || '')));
const userMsg = e => (e instanceof ConfigError ? 'Konfigurasi server belum lengkap: ' + e.message : isInternal(e) ? 'Terjadi kesalahan di server. Coba lagi sebentar lagi.' : e.message);
const STAT_KREATOR = ['prospek', 'dihubungi', 'sampel_dikirim', 'sudah_posting', 'aktif', 'berhenti'];
const STAT_SAMPEL = ['dikirim', 'diterima', 'sudah_posting', 'tidak_posting'];
const KIND_KREATOR = ['kol', 'afiliasi', 'ugc'];

// Membaca badan permintaan mentah. Di Vercel badan bisa sudah dibaca oleh runtime (req.body); tangani keduanya.
// Jika melebihi batas: sisa data dibuang (tidak disimpan) dan permintaan dijawab 413, bukan memutus sambungan.
const httpErr = (status, msg) => Object.assign(new Error(msg), { status });
function readRaw(req, max, tooBig) {
  if (req.readableEnded) {
    const b = req.body;
    const buf = Buffer.isBuffer(b) ? b : typeof b === 'string' ? Buffer.from(b) : b ? Buffer.from(JSON.stringify(b)) : Buffer.alloc(0);
    return buf.length > max ? Promise.reject(httpErr(413, tooBig)) : Promise.resolve(buf);
  }
  return new Promise((ok, no) => {
    const c = []; let n = 0, over = false;
    req.on('data', d => { if (over) return; n += d.length; if (n > max) { over = true; c.length = 0; req.resume(); no(httpErr(413, tooBig)); } else c.push(d); });
    req.on('end', () => ok(Buffer.concat(c)));
    req.on('error', no);
  });
}
const readBody = async req => { const b = await readRaw(req, 5e6, 'Data terlalu besar'); try { return b.length ? JSON.parse(b.toString('utf8')) : {}; } catch { throw httpErr(400, 'Format data salah'); } };

// State login toko (OAuth), sekali pakai dan berlaku 15 menit; di database karena callback bisa mendarat di instance lain
async function newState() { const st = crypto.randomBytes(12).toString('hex'); await db.run('INSERT INTO oauth_states(state, created) VALUES(?,?)', [st, Date.now()]); return st; }
async function takeState(st) {
  await db.run('DELETE FROM oauth_states WHERE created < ?', [Date.now() - 15 * 60e3]);
  if (st) return (await db.run('DELETE FROM oauth_states WHERE state=? RETURNING state', [st])).rows.length ? 'ok' : 'salah';
  return (await db.get('SELECT COUNT(*) AS c FROM oauth_states')).c ? 'tanpa-state' : 'salah';
}

async function avgHpp(sku, shopId) {
  const r = shopId ? await db.get('SELECT hpp FROM products WHERE sku=? AND shop_id=? AND hpp IS NOT NULL', [sku, shopId]) : await db.get('SELECT AVG(hpp) AS hpp FROM products WHERE sku=? AND hpp IS NOT NULL', [sku]);
  return r?.hpp ?? 0;
}

// Unggahan Excel besar: browser memecah file (batas badan permintaan Vercel 4,5 MB), server menggabungkan saat selesai
async function takeUpload(id, n, user) {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id) || !Number.isInteger(n) || n < 1 || n > MAX_CHUNKS) throw new Error('Unggahan tidak valid.');
  const rows = await db.all('SELECT idx, data FROM upload_chunks WHERE upload_id=? AND user_id=? ORDER BY idx', [id, user.id]);
  await db.run('DELETE FROM upload_chunks WHERE upload_id=? AND user_id=?', [id, user.id]);
  if (rows.length !== n || rows.some((r, k) => r.idx !== k)) throw new Error('Unggahan belum lengkap. Coba unggah ulang file ini.');
  const buf = Buffer.concat(rows.map(r => r.data));
  if (buf.length > MAX_FILE) throw new Error('File terlalu besar (maks. 40 MB).');
  return buf;
}

// ---------- API ----------
// Izin yang dibutuhkan tiap rute (salah satu cukup). null = cukup sudah masuk.
const ANY_VIEW = ['keuangan:lihat', 'kreator:lihat'];
function routePerm(m, p) {
  const w = m !== 'GET';
  if (/^\/api\/(me|logout|setup-status)$/.test(p) || p.startsWith('/api/account/')) return null;
  if (/^\/api\/(users|audit)/.test(p)) return ['tim:kelola'];
  if (p === '/api/connlog') return ['toko:kelola'];
  if (p === '/api/target') return [w ? 'data:ubah' : 'keuangan:lihat'];   // target omzet bulanan
  if (/^\/api\/hpp-rules/.test(p)) return [w ? 'data:ubah' : 'keuangan:lihat'];   // modal adalah data keuangan
  if (p === '/api/pesanan/cek') return ['toko:kelola'];   // memanggil API TikTok dan menulis ke database
  if (/^\/api\/(sync|demo|uji-kreator)$/.test(p) || (w && /^\/api\/shops\/\d+(\/sync)?$/.test(p))) return ['toko:kelola'];
  if (p === '/api/shops' || p === '/api/products-list') return ANY_VIEW;
  if (w && /^\/api\/(products\/|ads$|ads\/reset$|import\/)/.test(p)) return ['data:ubah'];
  if (/^\/api\/(kreator\/(cek-tarif|engagement)|broadcast\/render)$/.test(p)) return ['kreator:lihat'];   // hitung saja, tidak mengubah data
  if (/^\/api\/(creators|samples|kreator|kampanye|posts|broadcast|reward|spk)/.test(p)) return [w ? 'kreator:ubah' : 'kreator:lihat'];
  if (/^\/api\/(home|summary|daily|products|ads|ads\/video|ads\/export|alerts|analisa|live|pesanan|analisa-harian|laporan|laporan\/export|operasi)$/.test(p)) return ['keuangan:lihat'];
  return ['tim:kelola'];   // rute tidak dikenal: paling ketat
}

const sameStr = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const ms = s => (s ? Date.parse(s) || 0 : 0);

// Webhook TikTok Shop (pesanan baru / status berubah). PENTING: isi webhook TIDAK dipercaya. Ia hanya isyarat "ada yang berubah";
// datanya diambil ulang dari API TikTok memakai token toko kita sendiri, jadi webhook palsu tidak bisa menyuntikkan pesanan.
// Tanda tangan (CEK: dugaan Authorization = HMAC-SHA256(app_secret, app_key + badan), belum diverifikasi dengan webhook asli) hanya DICATAT, belum dipakai menolak.
// Penyegarannya dibatasi di sync.js (refreshRecent), jadi banjir permintaan tidak membanjiri API TikTok.
const tiktokWebhookWarn = {};   // membatasi peringatan di log (maks. 1 per menit per instance)
async function tiktokWebhook(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Gunakan POST.' }, { allow: 'POST' });
  let raw; try { raw = await readRaw(req, 256e3, 'Data terlalu besar'); } catch (e) { return send(res, e.status || 400, { error: e.message }); }
  let j = {}; try { j = JSON.parse(raw.toString('utf8') || '{}'); } catch { /* bukan JSON: tetap dijawab 200; tidak ada yang dipercaya dari isinya */ }
  if (!j || typeof j !== 'object' || Array.isArray(j)) j = {};
  send(res, 200, { ok: true });
  bg((async () => {
    // Tanda tangan WAJIB cocok: HMAC-SHA256(app secret, app key + isi) di header Authorization (terverifikasi pada lalu lintas webhook nyata: "cocok").
    // Yang tidak cocok / tanpa tanda tangan diabaikan sama sekali (tetap dijawab 200 supaya TikTok tidak mencoba ulang atau menonaktifkan webhook);
    // sinkron per jam dan penyegaran saat halaman dibuka tetap menjadi cadangan.
    const hdr = String(req.headers.authorization || '').trim();
    const sigOk = !!(hdr && cfg.tiktok.appSecret && cfg.tiktok.appKey && sameStr(hdr, crypto.createHmac('sha256', cfg.tiktok.appSecret).update(cfg.tiktok.appKey + raw.toString('utf8')).digest('hex')));
    if (!sigOk) { if (Date.now() - (tiktokWebhookWarn.t || 0) > 60e3) { tiktokWebhookWarn.t = Date.now(); console.warn(`webhook TikTok diabaikan: tanda tangan ${hdr ? 'tidak cocok' : 'tidak ada'}`); } return; }
    const sig = 'cocok', prev = await getSetting('tiktok_webhook_last');
    await Promise.all([setSetting('tiktok_webhook_last', new Date().toISOString()), setSetting('tiktok_webhook_sig', sig)]);
    // Catatan koneksi hanya 60 baris: catat bila sudah lama sepi saja, jangan dibanjiri tiap perubahan status pesanan.
    if (!prev || Date.now() - ms(prev) > 30 * 60e3) await logEvent('tiktok', 'webhook diterima', true, `tipe=${String(j.type ?? '?').slice(0, 20)} toko=${String(j.shop_id ?? '?').slice(0, 30)} tanda-tangan=${sig}`);
    await refreshRecent({ shopExternalId: j.shop_id });
  })());
}

async function api(req, res, url) {
  const p = url.pathname, m = req.method, q = Object.fromEntries(url.searchParams), ip = clientIp(req);
  if (p === '/api/webhook/tiktok') return tiktokWebhook(req, res);   // publik (dipanggil server TikTok); sebelum pemeriksaan login dan badan JSON
  // Pemeriksaan API TikTok oleh pengembang: tidak ada sama sekali (rute tidak dikenal) kecuali DIAG_TOKEN diisi; lihat lib/diag.js. Hanya-baca, hanya bentuk respons.
  if (p === '/api/diag/tiktok' && diagEnabled()) {
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    const spec = await readBody(req); return send(res, 200, await runDiag(spec));
  }
  if (p === '/api/diag/laporan' && diagEnabled()) {   // angka saja (tanpa nama/kode pembeli): ringkasan Pesanan + rekonsiliasi dengan analitik TikTok
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    const spec = await readBody(req); return send(res, 200, await runLaporan(spec));
  }
  if (p === '/api/diag/lap' && diagEnabled()) {   // angka saja: laporan harian/mingguan/bulanan pada data nyata (tanpa nama dan kode pembeli)
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    const spec = await readBody(req); return send(res, 200, await runLap(spec));
  }
  if (p === '/api/diag/produk' && diagEnabled()) {   // daftar produk (judul, varian, stok, terjual 30 hari)
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    return send(res, 200, await runProduk());
  }
  if (p === '/api/diag/rekon' && diagEnabled()) {   // angka saja: rekonsiliasi pesanan satu hari antara TikTok dan database
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    const spec = await readBody(req); return send(res, 200, await runRekon(spec));
  }
  if (p === '/api/diag/kreator-akurasi' && diagEnabled()) {   // angka saja: pesanan afiliasi TikTok vs database vs halaman Kreator
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    const spec = await readBody(req); return send(res, 200, await runKreatorAkurasi(spec));
  }
  if (p === '/api/diag/kreator' && diagEnabled()) {   // angka saja: ringkasan laporan Kreator pada data nyata
    if (m !== 'POST' || !diagAuthorized(req)) return send(res, 403, { error: 'Ditolak.' });
    const spec = await readBody(req); return send(res, 200, await runKreator(spec));
  }
  if (m !== 'GET' && m !== 'HEAD' && /^cross-site$|^same-site$/.test(String(req.headers['sec-fetch-site'] || ''))) return send(res, 403, { error: 'Asal permintaan tidak dikenali.' });   // peramban modern menyatakan asal permintaan; lintas-situs ditolak
  if (m !== 'GET' && m !== 'HEAD' && req.headers.origin) {   // tolak permintaan lintas-situs
    let ok = false; try { ok = new URL(req.headers.origin).host === req.headers.host; } catch {}
    if (!ok) return send(res, 403, { error: 'Asal permintaan tidak dikenali.' });
  }
  const user = await userFromRequest(req);
  const isRaw = (p === '/api/import/shopee' || p === '/api/import/chunk') && m === 'POST';
  const body = (!isRaw && (m === 'POST' || m === 'PUT')) ? await readBody(req) : {};
  const ctx = { req, res, p, m, q, body, ip, user, send, cfg, setupCode: SETUP_CODE };
  if (await publicRoutes(ctx)) return;
  if (!user) return send(res, 401, { error: 'login' });
  if (user.must_change && !/^\/api\/(account\/password|logout|me)$/.test(p)) return send(res, 403, { error: 'ganti-sandi' });
  const need = routePerm(m, p);
  if (need && !need.some(x => can(user, x))) { await audit(user, ip, 'ditolak', `${m} ${p}`); return send(res, 403, { error: 'Anda tidak punya izin untuk tindakan ini.' }); }
  if (await privateRoutes(ctx)) return;
  if (await kreatorRoutes(ctx)) return;

  if (p === '/api/import/chunk' && m === 'POST') {
    const id = String(q.id || ''), i = Number(q.i), n = Number(q.n);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id) || !Number.isInteger(i) || !Number.isInteger(n) || i < 0 || i >= n || n > MAX_CHUNKS) return send(res, 400, { error: 'Potongan file tidak valid.' });
    const buf = await readRaw(req, MAX_DIRECT, 'Potongan file terlalu besar.');
    if (!buf.length) return send(res, 400, { error: 'Potongan file kosong.' });
    await db.run('INSERT INTO upload_chunks(upload_id, idx, user_id, data, created) VALUES(?,?,?,?,?) ON CONFLICT(upload_id, idx) DO UPDATE SET data=excluded.data, created=excluded.created WHERE upload_chunks.user_id=excluded.user_id', [id, i, user.id, buf, Date.now()]);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/import/shopee' && m === 'POST') {
    try {
      const buf = q.upload ? await takeUpload(String(q.upload), Number(q.n), user) : await readRaw(req, MAX_DIRECT, 'File terlalu besar untuk dikirim sekaligus; aplikasi memecahnya otomatis. Muat ulang halaman lalu coba lagi.');
      const r = await importShopeeFile(buf, { shopId: q.shop, shopName: q.name });
      await audit(user, ip, 'impor', `${r.jenis}: ${r.pesanan ?? r.pesananCair} pesanan`); return send(res, 200, { ok: true, ...r });
    } catch (e) { if (isInternal(e) || e instanceof ConfigError) throw e; return send(res, e.status || 400, { error: e.message }); }   // galat database bukan salah file: biarkan jadi 500
  }

  if (p === '/api/me') return send(res, 200, { ok: true, user: publicUser(user), roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, { label: v.label, desc: v.desc }])), httpWarn: !/^https:|^http:\/\/(localhost|127\.0\.0\.1)/.test(cfg.baseUrl), today: today(), configured: { tiktok: isConfigured.tiktok(), shopee: isConfigured.shopee() }, missing: { tiktok: [['TIKTOK_APP_KEY', cfg.tiktok.appKey], ['TIKTOK_APP_SECRET', cfg.tiktok.appSecret], ['TIKTOK_SERVICE_ID', cfg.tiktok.serviceId]].filter(x => !x[1]).map(x => x[0]), shopee: [['SHOPEE_PARTNER_ID', cfg.shopee.partnerId], ['SHOPEE_PARTNER_KEY', cfg.shopee.partnerKey]].filter(x => !x[1]).map(x => x[0]) }, baseUrl: cfg.baseUrl, syncMinutes: cfg.syncMinutes });

  if (p === '/api/connlog') return send(res, 200, await events());

  // --- Ringkasan & laporan
  const f = parseFilter(q);
  if (p === '/api/live') {
    const rep = await liveReport(f);
    // Cadangan bila webhook belum aktif: halaman yang terbuka ikut memicu penyegaran (dibatasi kunci di database); hasilnya terlihat di pemanggilan berikutnya.
    if (Date.now() - Math.max(ms(rep.refreshedAt), ms(rep.webhookAt)) > LIVE_STALE) bg(refreshRecent());
    return send(res, 200, rep);
  }
  if (p === '/api/analisa-harian') return send(res, 200, await analisaHarian(f, q.from, q.to));
  if (p === '/api/laporan') return send(res, 200, await laporan(f, q.type, q.date));
  if (p === '/api/operasi') return send(res, 200, await operasi(f));
  if (p === '/api/laporan/export') {   // CSV (titik koma + BOM, Excel Indonesia): seri waktu, produk, atau pembeli
    const r = await laporan(f, q.type, q.date), P = r.periode, jenis = ['seri', 'produk', 'pembeli'].includes(q.jenis) ? q.jenis : 'seri';
    let csv;
    if (jenis === 'seri') csv = r.seri.jenis === 'jam'
      ? toCsv(r.seri.sekarang, [['jam', 'Jam (WIB)'], ['pesanan', 'Pesanan terjual'], ['omzet', 'Omzet (Rp)']])
      : toCsv(r.seri.sekarang, [['day', 'Tanggal'], ['pesanan', 'Pesanan terjual'], ['omzet', 'Omzet (Rp)'], ['untung', 'Untung (Rp)'], ['gmv', 'GMV TikTok (Rp)']]);
    else if (jenis === 'produk') csv = toCsv(r.produk, [['nama', 'Produk'], ['pesanan', 'Pesanan'], ['qty', 'Terjual (pcs)'], ['omzet', 'Omzet (Rp)'], [x => (x.persen == null ? '' : Math.round(x.persen * 1000) / 10), 'Porsi omzet (%)'], ['kontribusi', 'Omzet - modal (Rp)']]);
    else { const pl = r.pelanggan; csv = toCsv([['Pesanan dari pembeli baru', pl.pesanan.baru], ['Pesanan dari pembeli lama', pl.pesanan.lama], ['Pesanan tanpa data pembeli', pl.tanpaData.pesanan], ['Omzet pembeli baru (Rp)', pl.omzet.baru], ['Omzet pembeli lama (Rp)', pl.omzet.lama], ['Pembeli unik', pl.pembeli.unik], ['Pembeli baru', pl.pembeli.baru], ['Pembeli lama', pl.pembeli.lama]].map(([k, v]) => ({ k, v })), [['k', 'Ukuran'], ['v', 'Nilai']]); }
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="laporan-${P.type}-${P.from}-${jenis}.csv"`, 'cache-control': 'no-store' }); res.end(csv); return;
  }
  if (p === '/api/pesanan/cek' && m === 'POST') { const r = await cekPesananTikTok(q.day); if (r.ok) await audit(user, ip, 'cek-pesanan', `${r.day}: ${r.cocok ? 'cocok' : 'diperbarui ' + r.diperbarui}`); return send(res, r.ok ? 200 : 429, r); }
  if (p === '/api/pesanan') {   // halaman Pesanan harian; untuk hari ini ikut memicu penyegaran cadangan seperti /api/live
    const rep = await pesananReport(f, q.day);
    if (rep.hariIni && Date.now() - Math.max(ms(rep.refreshedAt), ms(rep.webhookAt)) > LIVE_STALE) bg(refreshRecent());
    return send(res, 200, rep);
  }
  if (p === '/api/home') { const s = await summary(f); const [advice, top] = await Promise.all([buildAdvice(f, s), productReport(f)]); return send(res, 200, { ...s, advice, topProducts: top.rows.slice(0, 5) }); }
  if (p === '/api/summary') return send(res, 200, await summary(f));
  if (p === '/api/daily') return send(res, 200, { series: await series(f) });
  if (p === '/api/products') return send(res, 200, await productReport(f, { includeAds: q.ads !== '0', includeSamples: q.samples !== '0' }));
  if (p === '/api/ads' && m === 'GET') return send(res, 200, await iklanReport(f));
  if (p === '/api/ads/video' && m === 'GET') return send(res, 200, await daftarVideo(f, q));   // tabel video: urut / saring / halaman
  if (p === '/api/ads/export' && m === 'GET') {   // CSV (titik koma + BOM): data video lengkap, atau total harian pada rentang tanggal terpilih
    const harian = q.jenis === 'harian';
    const csv = harian ? toCsv((await iklanReport(f)).daily, [['day', 'Tanggal'], ['iklan', 'Biaya iklan (Rp)'], ['omzetIklan', 'Omzet iklan (Rp)'], ['pesanan', 'Pesanan iklan'], [x => (x.roas == null ? '' : Math.round(x.roas * 100) / 100), 'ROAS'], ['omzet', 'Omzet toko (Rp)']])
      : toCsv((await daftarVideo(f, { ...q, all: 1, sort: q.sort || 'biaya' })).rows, [['id', 'ID video'], ['akun', 'Akun'], ['jenis', 'Jenis otorisasi'], ['produk', 'Produk'], ['judul', 'Judul video'], ['posted', 'Tanggal posting'], ['biaya', 'Biaya (Rp)'], ['omzet', 'Omzet iklan (Rp)'], ['pesanan', 'Pesanan'],
        [x => (x.roas == null ? '' : Math.round(x.roas * 100) / 100), 'ROAS'], ['tayang', 'Impresi'], ['klik', 'Klik'], [x => (x.ctr == null ? '' : Math.round(x.ctr * 10000) / 100), 'CTR (%)'], [x => (x.cvr == null ? '' : Math.round(x.cvr * 10000) / 100), 'Klik jadi pesanan (%)'], [x => (x.hook2 == null ? '' : Math.round(x.hook2 * 10000) / 100), 'Tayang 2 detik (%)'], ['label', 'Penilaian'], ['alasan', 'Alasan']]);
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="iklan-${harian ? 'harian-' + f.from + '-' + f.to : 'video'}.csv"`, 'cache-control': 'no-store' }); res.end(csv); return;
  }
  if (p === '/api/alerts') return send(res, 200, await buildAlerts());
  if (p === '/api/analisa') return send(res, 200, await analyze(f));
  if (p === '/api/creators' && m === 'GET') {
    const rep = await creatorsReport(f);
    if (!can(user, 'keuangan:lihat')) rep.tanpaNama = { pesanan: 0, omzet: 0, komisi: 0 };   // angka toko secara keseluruhan bukan untuk peran kreator
    return send(res, 200, rep);
  }

  // --- Toko
  if (p === '/api/shops' && m === 'GET') return send(res, 200, await db.all('SELECT id,platform,name,demo,last_sync,last_error,token_expires FROM shops ORDER BY id'));
  let mm;
  if ((mm = p.match(/^\/api\/shops\/(\d+)$/)) && m === 'DELETE') { const sh = await db.get('SELECT name FROM shops WHERE id=?', [mm[1]]); await db.run('DELETE FROM shops WHERE id=?', [mm[1]]); await audit(user, ip, 'toko-hapus', sh?.name || mm[1]); return send(res, 200, { ok: true }); }
  if ((mm = p.match(/^\/api\/shops\/(\d+)\/sync$/)) && m === 'POST') {
    const s = await db.get('SELECT * FROM shops WHERE id=?', [mm[1]]); if (!s) return send(res, 404, { error: 'Toko tidak ditemukan.' });
    await audit(user, ip, 'sinkron-manual', s.name); return send(res, 200, await syncShop(s));
  }
  if (p === '/api/uji-kreator' && m === 'POST') { await audit(user, ip, 'uji-kreator', ''); return send(res, 200, { hasil: await probeAffiliateAll() }); }
  if (p === '/api/sync' && m === 'POST') { await audit(user, ip, 'sinkron-semua', ''); return send(res, 200, { results: await syncAll() }); }
  if (p === '/api/demo' && m === 'DELETE') { await deleteDemo(); await audit(user, ip, 'demo-hapus', ''); return send(res, 200, { ok: true }); }
  if (p === '/api/demo' && m === 'POST') { return send(res, 200, { ok: await seedDemo() }); }

  // --- Aturan modal per produk & variasi
  if (p === '/api/hpp-rules' && m === 'GET') return send(res, 200, await listHppRules());
  if (p === '/api/hpp-rules' && m === 'POST') {
    try { const r = await saveHppRule(body); await audit(user, ip, 'aturan-modal', `${body.produk} / ${body.varian || '*'} = ${body.hpp}`); return send(res, 200, { ok: true, ...r, ...(await listHppRules()) }); }
    catch (e) { if (e.status) return send(res, e.status, { error: e.message }); throw e; }
  }
  if (p === '/api/target' && m === 'POST') { const r = await simpanTarget(body.omzet); await audit(user, ip, 'target-bulanan', String(r.omzet)); return send(res, 200, { ok: true, ...r }); }
  if ((mm = p.match(/^\/api\/hpp-rules\/(\d+)$/)) && m === 'DELETE') { await deleteHppRule(mm[1]); await audit(user, ip, 'aturan-modal-hapus', mm[1]); return send(res, 200, { ok: true, ...(await listHppRules()) }); }

  // --- Produk (modal/HPP & stok)
  if (p === '/api/products-list') {
    let rows = await db.all(`SELECT sku, MAX(name) AS name, AVG(hpp) AS hpp, SUM(stock) AS stock, MIN(min_stock) AS min_stock, MAX(hpp_src) AS hpp_src, COUNT(*) AS shops, SUM(CASE WHEN hpp IS NULL THEN 1 ELSE 0 END) AS kosong FROM products GROUP BY sku ORDER BY (SUM(CASE WHEN hpp IS NULL THEN 1 ELSE 0 END) > 0) DESC, MAX(name)`);
    if (!can(user, 'keuangan:lihat')) rows = rows.map(({ hpp, kosong, ...r }) => r);   // modal adalah data keuangan
    return send(res, 200, rows);
  }
  if ((mm = p.match(/^\/api\/products\/(.+)$/)) && m === 'PUT') {
    const sku = decodeURIComponent(mm[1]);
    const hpp = body.hpp === undefined ? undefined : (body.hpp === '' || body.hpp === null ? null : Number(body.hpp));
    if (hpp != null && !Number.isFinite(hpp)) return send(res, 400, { error: 'Modal harus berupa angka.' });
    if (body.hpp !== undefined) await audit(user, ip, 'modal-ubah', `${sku} = ${hpp == null ? '(kosong)' : hpp}`);
    if (hpp !== undefined) { await db.run("UPDATE products SET hpp=?, hpp_src=CASE WHEN ?::float8 IS NULL THEN NULL ELSE 'manual' END WHERE sku=?", [hpp, hpp, sku]); if (hpp == null) await applyHppRules(); }   // diisi manual = tidak ditimpa aturan; dikosongkan = aturan boleh mengisi lagi
    if (hpp != null) await db.run('UPDATE samples SET cost=qty*?::float8 WHERE sku=? AND COALESCE(cost,0)=0', [hpp, sku]);
    if (body.min_stock !== undefined) await db.run('UPDATE products SET min_stock=? WHERE sku=?', [Math.round(Number(body.min_stock)) || 0, sku]);
    return send(res, 200, { ok: true });
  }

  // --- Iklan manual
  if (p === '/api/import/iklan' && m === 'POST') {   // CSV (teks) atau Excel (base64); jenis file (harian / per video) dan kolomnya dikenali otomatis, hasil pengenalannya dikembalikan
    const shop = Number(body.shop_id); if (!shop || !(await db.get('SELECT 1 AS x FROM shops WHERE id=?', [shop]))) return send(res, 400, { error: 'Pilih toko dulu.' });
    const opt = { defaultDay: dateStr(body.default_day) || undefined }; let r, jenis = 'harian';
    const baca = rows => { jenis = jenisFile(rows.length ? Object.keys(rows[0]) : []); return jenis === 'video' ? mapVideos(rows) : mapRows(rows, opt); };
    try {
      if (body.file_b64) r = baca(sheetsToObjects(readXlsx(Buffer.from(String(body.file_b64), 'base64'))));
      else { const lines = String(body.text || '').split(/\r?\n/); let first, fj; for (let k = 0; k < Math.min(12, lines.length); k++) { r = baca(parseCsv(lines.slice(k).join('\n'))); if (!first) { first = r; fj = jenis; } if (!r.error) break; } if (r && r.error) { r = first; jenis = fj; } }   // gagal semua: laporkan hasil dari baris pertama (judul sebenarnya), bukan percobaan terakhir; abaikan baris pembuka sebelum judul kolom
    } catch (e) { if (isInternal(e)) throw e; return send(res, 400, { error: e.message }); }
    if (!r || r.error) return send(res, 400, { error: r?.error || 'File kosong.', dikenali: r?.dikenali, tidakDikenali: r?.tidakDikenali });
    if (!r.items.length) return send(res, 400, { error: jenis === 'video' ? 'Tidak ada baris video yang bisa dibaca (ID video atau biaya kosong).' : 'Tidak ada baris yang bisa dibaca (tanggal atau biaya kosong).', dikenali: r.dikenali, tidakDikenali: r.tidakDikenali });
    const file = String(body.filename || '').slice(0, 200) || null, ex = { dikenali: r.dikenali, tidakDikenali: r.tidakDikenali, dilewati: r.dilewati, jumlah: r.jumlah };
    if (jenis === 'video') {
      const per = (dateStr(body.from) && dateStr(body.to) && dateStr(body.from) <= dateStr(body.to) ? { dari: dateStr(body.from), sampai: dateStr(body.to) } : null) || periodeDariNama(file) || { dari: null, sampai: null };
      const sum = await importVideos(shop, r.items, { ...per, file, user: user.username }); await audit(user, ip, 'impor-iklan', `video: ${sum.video} baris`);
      return send(res, 200, { ok: true, jenis, ...sum, periode: per.dari ? per : null, idRusak: r.idRusak, ...ex });
    }
    const sum = await importIklan(shop, r.items, { replace: body.replace === true, file, user: user.username }); await audit(user, ip, 'impor-iklan', `harian: ${sum.baris} baris, ${sum.hari} hari${body.replace === true ? ' (ganti semua)' : ''}`);
    return send(res, 200, { ok: true, jenis, ...sum, barisTotalDiabaikan: r.barisTotalDiabaikan, cocok: r.cocok, totalFile: r.totalFile, ...ex });
  }
  if (p === '/api/ads/reset' && m === 'POST') {   // hapus SEMUA data iklan (satu toko, atau semua toko bila shop_id kosong); wajib konfirmasi
    if (body.konfirmasi !== 'HAPUS') return send(res, 400, { error: 'Ketik HAPUS untuk mengonfirmasi.' });
    const shop = Number(body.shop_id) || null, r = await hapusDataIklan(shop); await audit(user, ip, 'iklan-hapus', `${shop ? 'toko ' + shop : 'semua toko'}: ${r.harian} hari, ${r.video} video`);
    return send(res, 200, { ok: true, ...r });
  }
  if (p === '/api/ads' && m === 'POST') {
    const shop = Number(body.shop_id), day = dateStr(body.day), spend = num(body.spend);
    if (!shop || !day || spend == null) return send(res, 400, { error: 'Pilih toko, tanggal, dan isi biaya iklan.' });
    await audit(user, ip, 'iklan-manual', `${day} ${spend}`);
    await db.run(`INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,source) VALUES(?,?,?,?,?,'manual') ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue`, [shop, day, body.sku || '', spend, num(body.ad_revenue) || 0]);
    return send(res, 200, { ok: true });
  }

  // --- Impor CSV
  if (p === '/api/import/hpp' && m === 'POST') {
    await audit(user, ip, 'impor-modal', '');
    const rows = parseCsv(body.text); let n = 0;
    const valid = rows.map(r => ({ sku: r.sku || r.kode || r.kode_sku, h: num(r.hpp ?? r.modal ?? r.harga_modal) })).filter(x => x.sku && x.h != null);
    const last = [...new Map(valid.map(x => [x.sku, x])).values()], hit = new Set();
    await tx(async t => { for (const part of chunks(last, 5000)) for (const r of (await t.run('UPDATE products pr SET hpp=v.h, hpp_src=\'manual\' FROM unnest(?::text[], ?::float8[]) AS v(sku, h) WHERE pr.sku=v.sku RETURNING pr.sku', [part.map(x => x.sku), part.map(x => x.h)])).rows) hit.add(r.sku); });
    for (const x of valid) if (hit.has(x.sku)) n++;
    return send(res, 200, { ok: true, diperbarui: n, dilewati: rows.length - n });
  }
  if (p === '/api/import/ads' && m === 'POST') {
    await audit(user, ip, 'impor-iklan', '');
    const shop = Number(body.shop_id); if (!shop) return send(res, 400, { error: 'Pilih toko dulu.' });
    const rows = parseCsv(body.text); let skip = 0; const ok = [];
    for (const r of rows) { const d = dateStr(r.tanggal || r.day || r.date), s = num(r.biaya ?? r.spend ?? r.biaya_iklan ?? r.expense); if (!d || s == null) { skip++; continue; } ok.push({ shop_id: shop, day: d, sku: r.sku || '', spend: s, ad_revenue: num(r.omzet_iklan ?? r.ad_revenue ?? r.gmv) || 0, source: 'csv' }); }
    await insertMany(db, 'ad_spend', ['shop_id', 'day', 'sku', 'spend', 'ad_revenue', 'source'], [...new Map(ok.map(x => [x.day + '|' + x.sku, x])).values()], { conflict: 'ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue' });
    return send(res, 200, { ok: true, masuk: ok.length, dilewati: skip });
  }
  if (p === '/api/import/affiliate' && m === 'POST') {
    await audit(user, ip, 'impor-afiliasi', '');
    const rows = parseCsv(body.text); let n = 0, skip = 0, baru = 0;
    await tx(async t => {
      const byKey = new Map();   // handle/nama (huruf kecil) -> id kreator
      for (const c of await t.all('SELECT id, handle, name FROM creators')) { if (c.handle) byKey.set(c.handle.toLowerCase(), c.id); byKey.set(c.name.toLowerCase(), c.id); }
      const upd = [];
      for (const r of rows) {
        const no = r.order_no || r.no_pesanan || r.order_id || r.id_pesanan, h = (r.kreator || r.creator || r.handle || r.username || '').trim();
        if (!no || !h) { skip++; continue; }
        let id = byKey.get(h.toLowerCase());
        if (!id) { const handle = h.startsWith('@') ? h : '@' + h; id = (await t.run(`INSERT INTO creators(name,handle,status) VALUES(?,?, 'aktif') RETURNING id`, [h.replace(/^@/, ''), handle])).rows[0].id; byKey.set(h.toLowerCase(), id); byKey.set(handle.toLowerCase(), id); baru++; }
        upd.push({ no: String(no), cid: id, com: num(r.komisi ?? r.commission) || 0 });
      }
      const hit = new Set();
      for (const part of chunks([...new Map(upd.map(x => [x.no, x])).values()], 5000)) {
        for (const r of (await t.run('UPDATE orders o SET creator_id=v.cid, commission=v.com FROM unnest(?::text[], ?::int[], ?::float8[]) AS v(ono, cid, com) WHERE o.order_no=v.ono RETURNING o.order_no', [part.map(x => x.no), part.map(x => x.cid), part.map(x => x.com)])).rows) hit.add(r.order_no);
      }
      for (const x of upd) if (hit.has(x.no)) n++; else skip++;
    });
    return send(res, 200, { ok: true, terhubung: n, kreatorBaru: baru, dilewati: skip });
  }

  // --- Kreator
  if (p === '/api/creators' && m === 'POST') {
    if (!String(body.name || '').trim()) return send(res, 400, { error: 'Nama kreator wajib diisi.' });
    const st = STAT_KREATOR.includes(body.status) ? body.status : 'prospek';
    const r = await db.run('INSERT INTO creators(name,handle,platform,followers,niche,contact,status,commission_pct,notes,kind,rate_card,profile_url,address) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id', [body.name.trim(), nz(body.handle), body.platform || 'tiktok', int(body.followers), nz(body.niche), nz(body.contact), st, num(body.commission_pct), nz(body.notes), KIND_KREATOR.includes(body.kind) ? body.kind : null, num(body.rate_card), nz(body.profile_url), nz(body.address)]);
    return send(res, 200, { ok: true, id: r.rows[0].id });
  }
  if ((mm = p.match(/^\/api\/creators\/(\d+)$/))) {
    const id = Number(mm[1]);
    if (m === 'GET') {
      const c = (await creatorsReport(f)).rows.find(r => r.id === id); if (!c) return send(res, 404, { error: 'Tidak ditemukan' });
      const [samples, orders] = await Promise.all([
        db.all('SELECT * FROM samples WHERE creator_id=? ORDER BY sent_day DESC', [id]),
        db.all(`SELECT o.order_no, o.day, o.gross, o.commission + COALESCE(o.commission_ads,0) AS commission, s.name AS shop FROM orders o JOIN shops s ON s.id=o.shop_id WHERE o.creator_id=? AND ${SELL('o')} ORDER BY o.day DESC LIMIT 50`, [id]),
      ]);
      return send(res, 200, { creator: c, samples, orders });
    }
    if (m === 'PUT') {
      const cur = await db.get('SELECT * FROM creators WHERE id=?', [id]); if (!cur) return send(res, 404, { error: 'Tidak ditemukan' });
      const v = { ...cur, ...body };
      if (!STAT_KREATOR.includes(v.status)) v.status = cur.status;
      await db.run('UPDATE creators SET name=?,handle=?,platform=?,followers=?,niche=?,contact=?,status=?,commission_pct=?,notes=?,kind=?,rate_card=?,profile_url=?,address=?,last_contact=? WHERE id=?', [v.name, nz(v.handle), v.platform, int(v.followers), nz(v.niche), nz(v.contact), v.status, num(v.commission_pct), nz(v.notes), KIND_KREATOR.includes(v.kind) ? v.kind : null, num(v.rate_card), nz(v.profile_url), nz(v.address), dateStr(v.last_contact) || null, id]);
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE') { const cr = await db.get('SELECT name FROM creators WHERE id=?', [id]); await db.run('DELETE FROM creators WHERE id=?', [id]); await audit(user, ip, 'kreator-hapus', cr?.name || id); return send(res, 200, { ok: true }); }
  }
  if (p === '/api/samples' && m === 'GET') {
    return send(res, 200, await db.all(`SELECT s.*, c.name AS creator_name, c.handle FROM samples s JOIN creators c ON c.id=s.creator_id ORDER BY (s.status IN ('dikirim','diterima')) DESC, s.sent_day DESC LIMIT 300`));
  }
  if (p === '/api/samples' && m === 'POST') {
    const cid = Number(body.creator_id); if (!Number.isInteger(cid) || !(await db.get('SELECT 1 AS x FROM creators WHERE id=?', [cid]))) return send(res, 400, { error: 'Pilih kreator.' });
    const qty = Math.max(1, Math.round(Number(body.qty)) || 1), shop = Number(body.shop_id) || null;
    const name = body.product_name || (await db.get('SELECT MAX(name) AS n FROM products WHERE sku=?', [body.sku || '']))?.n || body.sku || 'Produk';
    const cost = body.cost != null && body.cost !== '' ? num(body.cost) : qty * await avgHpp(body.sku, shop);
    const camp = Number(body.campaign_id) || null; if (camp && !(await db.get('SELECT 1 AS x FROM campaigns WHERE id=?', [camp]))) return send(res, 400, { error: 'Kampanye tidak ditemukan.' });
    await db.run('INSERT INTO samples(creator_id,shop_id,sku,product_name,qty,cost,sent_day,status,ship_cost,campaign_id) VALUES(?,?,?,?,?,?,?,?,?,?)', [cid, shop, nz(body.sku), name, qty, cost, dateStr(body.sent_day) || today(), 'dikirim', Math.max(0, num(body.ship_cost) || 0), camp]);
    await db.run(`UPDATE creators SET status='sampel_dikirim' WHERE id=? AND status IN ('prospek','dihubungi')`, [cid]);
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/samples\/(\d+)$/))) {
    const id = Number(mm[1]);
    if (m === 'PUT') {
      const cur = await db.get('SELECT * FROM samples WHERE id=?', [id]); if (!cur) return send(res, 404, { error: 'Tidak ditemukan' });
      const status = STAT_SAMPEL.includes(body.status) ? body.status : cur.status;
      const posted = status === 'sudah_posting' ? (cur.posted_day || today()) : null;
      await db.run('UPDATE samples SET status=?, post_url=?, posted_day=? WHERE id=?', [status, body.post_url !== undefined ? nz(body.post_url) : cur.post_url, posted, id]);
      if (status === 'sudah_posting') await db.run(`UPDATE creators SET status='sudah_posting' WHERE id=? AND status IN ('prospek','dihubungi','sampel_dikirim')`, [cur.creator_id]);
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE') { await db.run('DELETE FROM samples WHERE id=?', [id]); return send(res, 200, { ok: true }); }
  }
  return send(res, 404, { error: 'Tidak ditemukan' });
}

// ---------- Login toko (OAuth) ----------
async function auth(req, res, url) {
  const p = url.pathname;
  const back = (msg, ok) => redirect(res, `/#/toko?${ok ? 'ok' : 'err'}=${encodeURIComponent(msg)}`);
  // Callback TikTok dipercaya lewat "state" sekali pakai yang dibuat saat Anda menekan tombol Hubungkan (sudah login saat itu).
  // Jadi tetap jalan walau browser membuka alamat berbeda sehingga cookie login tidak ikut.
  const user = await userFromRequest(req);
  if (p !== '/auth/tiktok/callback' && !(user && can(user, 'toko:kelola'))) return redirect(res, '/');
  const envHint = 'Isi di Vercel: Settings → Environment Variables, lalu deploy ulang.';
  try {
    if (p === '/auth/tiktok/start') {
      const miss = [['TIKTOK_APP_KEY', cfg.tiktok.appKey], ['TIKTOK_APP_SECRET', cfg.tiktok.appSecret], ['TIKTOK_SERVICE_ID', cfg.tiktok.serviceId]].filter(x => !x[1]).map(x => x[0]);
      if (miss.length) { await logEvent('tiktok', 'mulai', false, 'belum terisi di Environment Variables: ' + miss.join(', ')); return back('Belum terisi di Environment Variables: ' + miss.join(', ') + '. ' + envHint, false); }
      const st = await newState();
      await logEvent('tiktok', 'mulai', true, 'membuka halaman izin TikTok');
      return redirect(res, tiktok.authUrl(st));
    }
    if (p === '/auth/tiktok/callback') {
      const q = url.searchParams, names = [...q.keys()].join(', ') || '(tidak ada)';
      await logEvent('tiktok', 'kembali dari TikTok', true, 'parameter diterima: ' + names);
      if (q.get('error') || q.get('error_description')) { await logEvent('tiktok', 'izin ditolak', false, q.get('error_description') || q.get('error')); return back('TikTok menolak: ' + (q.get('error_description') || q.get('error')), false); }
      const code = q.get('code') || q.get('auth_code');
      if (!code) return back(`TikTok tidak mengirim kode otorisasi. Parameter yang diterima: ${names}. Kirim pesan ini ke Claude.`, false);
      const sv = await takeState(q.get('state'));
      if (sv === 'salah') { await logEvent('tiktok', 'cek state', false, 'tidak cocok atau kedaluwarsa'); return back('Sesi login toko kedaluwarsa atau tidak dikenali. Tekan Hubungkan toko lagi dari awal (jangan membuka tautan lama).', false); }
      if (sv === 'tanpa-state') await logEvent('tiktok', 'cek state', true, 'TikTok tidak mengembalikan state; diterima karena baru saja memulai dari aplikasi');
      const t = await tiktok.exchangeCode(code); await logEvent('tiktok', 'tukar kode jadi akses', true, 'berhasil');
      const shops = await tiktok.listShops(t); await logEvent('tiktok', 'ambil daftar toko', true, `${shops.length} toko`);
      if (!shops.length) return back('Tidak ada toko yang diizinkan pada aplikasi ini. Pastikan toko dipilih saat memberi izin.', false);
      await audit(user, clientIp(req), 'toko-hubung', 'TikTok: ' + shops.map(x => x.name).join(', '));
      for (const s of shops) await saveShop({ platform: 'tiktok', externalId: s.externalId, name: s.name, tokensObj: t, extra: { cipher: s.cipher, region: s.region } });
      bg(syncAll().then(async r => { for (const x of r) await logEvent('tiktok', 'sinkron ' + x.shop, x.ok, x.ok ? `${x.orders ?? 0} pesanan` + (x.warning ? ' | ' + x.warning : '') : x.error); }));
      return back(`${shops.length} toko TikTok terhubung. Data sedang diambil, tunggu beberapa menit lalu muat ulang halaman ini.`, true);
    }
    if (p === '/auth/shopee/start') {
      if (!shopee.configured()) { const miss = [['SHOPEE_PARTNER_ID', cfg.shopee.partnerId], ['SHOPEE_PARTNER_KEY', cfg.shopee.partnerKey]].filter(x => !x[1]).map(x => x[0]); await logEvent('shopee', 'mulai', false, 'belum terisi di Environment Variables: ' + miss.join(', ')); return back('Belum terisi di Environment Variables: ' + miss.join(', ') + '. ' + envHint, false); }
      await logEvent('shopee', 'mulai', true, 'membuka halaman izin Shopee'); return redirect(res, shopee.authUrl());
    }
    if (p === '/auth/shopee/callback') {
      const code = url.searchParams.get('code'), sid = url.searchParams.get('shop_id');
      await logEvent('shopee', 'kembali dari Shopee', true, 'parameter diterima: ' + ([...url.searchParams.keys()].join(', ') || '(tidak ada)'));
      if (!code || !sid) return back('Shopee tidak mengirim kode toko (pilih toko, bukan akun utama). Parameter yang diterima: ' + ([...url.searchParams.keys()].join(', ') || '(tidak ada)'), false);
      const t = await shopee.exchangeCode(code, sid);
      await audit(user, clientIp(req), 'toko-hubung', 'Shopee: ' + sid);
      await saveShop({ platform: 'shopee', externalId: String(sid), name: await shopee.shopName(t).catch(() => 'Toko Shopee'), tokensObj: t, extra: {} });
      bg(syncAll());
      return back('Toko Shopee terhubung. Data sedang diambil...', true);
    }
  } catch (e) { await logEvent(p.includes('tiktok') ? 'tiktok' : 'shopee', 'kesalahan', false, e.message); return back(userMsg(e), false); }
  res.writeHead(404); res.end('Tidak ditemukan');
}

// ---------- Pintu masuk ----------
// Mengembalikan false bila alamat bukan milik aplikasi ini (server lokal lalu menyajikan file statis).
export async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (!cfg.onVercel) {   // di Vercel, header keamanan dipasang oleh vercel.json untuk semua respons (isinya dicocokkan dengan lib/security.js oleh tes)
    const https = cfg.baseUrl.startsWith('https');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (k !== 'Strict-Transport-Security' || https) res.setHeader(k, v);
  }
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); res.end('ok'); return true; }   // pemeriksaan kesehatan; tidak menyentuh database dan tidak memuat data
  const mine = url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/');
  if (!mine && cfg.onVercel) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Tidak ditemukan'); return true; }
  if (ALLOWED.length && !ipAllowed(clientIp(req), ALLOWED)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Akses ditolak.'); return true; }
  { const h = String(req.headers.host || ''), LOOP = /^(127\.0\.0\.1|\[::1\]|localhost)(:\d+)?$/; let bh = ''; try { bh = new URL(cfg.baseUrl).host; } catch {}
    if (bh && h !== bh && LOOP.test(h) && LOOP.test(bh)) { redirect(res, cfg.baseUrl + req.url); return true; } }   // satu alamat saja, agar cookie login tidak terpisah
  if (!mine) return false;
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url); else await auth(req, res, url);
  } catch (e) {
    console.error(e);
    // Pesan konfigurasi aman ditampilkan (hanya menyebut nama variabel). Galat database/sistem tidak dibocorkan ke browser.
    if (!res.headersSent) send(res, e.status || 500, { error: e instanceof ConfigError || isInternal(e) ? userMsg(e) : e.status ? e.message : 'Terjadi kesalahan: ' + e.message });
  }
  return true;
}
