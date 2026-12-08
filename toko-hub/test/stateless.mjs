// Bukti bahwa aplikasi tidak menyimpan keadaan di memori/disk instance: beberapa instance yang berbagi SATU database
// berperilaku seperti satu aplikasi (itulah yang terjadi saat Vercel menjalankan banyak instance fungsi).
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createTestDb, startServer, secret, runner, client, J, ROOT, freePort } from './helpers.mjs';

const MSECRET = 'rahasia-tes', MKEY = 'kunci-tes', now = Math.floor(Date.now() / 1000);
let DELAY = 0;
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', async () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now + 86400 * 30, seller_name: 'Penjual' });
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') { await new Promise(r => setTimeout(r, DELAY)); return out({ orders: [{ id: 'TT-O1', status: 'COMPLETED', create_time: now - 3 * 86400, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', sale_price: '50000' }] }], next_page_token: '' }); }
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mport = mock.address().port;
const tdb = await createTestDb(), APP_SECRET = secret();
const common = { DATABASE_URL: tdb.url, APP_SECRET, APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: MKEY, TIKTOK_APP_SECRET: MSECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: `http://127.0.0.1:${mport}`, TIKTOK_AUTH_BASE: `http://127.0.0.1:${mport}` };
const { ok, done } = runner();
const procs = [];
const harness = async (env) => {   // fungsi Vercel dengan env menyerupai Vercel
  const port = freePort(), proc = spawn('node', ['--no-warnings', 'test/vercel-harness.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(port), VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'toko-hub-demo.vercel.app', ...env } });
  let log = ''; proc.stdout.on('data', d => log += d); proc.stderr.on('data', d => log += d); procs.push(proc);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch {} if (proc.exitCode != null) throw new Error('harness berhenti: ' + log); await new Promise(r => setTimeout(r, 100)); }
  return { base, get log() { return log; }, stop: () => { proc.kill(); } };
};
let A, B, C;
try {
  console.log('Beberapa instance, satu database');
  await ok('dua instance menyala bersamaan pada database KOSONG tanpa bentrok skema (kunci penasihat)', async () => {
    [A, B] = await Promise.all([startServer(common), startServer(common)]);
    assert.equal((await tdb.query("SELECT value FROM settings WHERE k='schema_version'")).rows[0].value, '11');
  });
  const a = client(A.base), b = client(B.base);
  await ok('setup di instance A; sesi (cookie) yang sama langsung sah di instance B', async () => {
    const r = await a.get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) });
    assert.equal(r.s, 200, J(r.j)); const ck = r.h.get('set-cookie').split(';')[0]; a.setCookie(ck); b.setCookie(ck);
    assert.equal((await b.get('/api/me')).s, 200); assert.equal((await b.get('/api/setup-state')).j.needSetup, false);
    assert.equal((await b.get('/api/demo', { method: 'DELETE' })).s, 200);   // data contoh dibuat saat setup; hapus agar hanya toko asli (palsu) yang dihitung
    assert.equal((await b.get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'X', username: 'orang2', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) })).s, 409, 'Pemilik kedua tidak boleh dibuat');
  });
  await ok('pembatas percobaan masuk dibagi antar-instance (3 gagal di A + 3 gagal di B -> diblokir)', async () => {
    const bad = c => c.get('/api/login', { method: 'POST', body: J({ username: 'korban', password: 'salahsalah1' }) });
    for (let i = 0; i < 3; i++) { assert.equal((await bad(a)).s, 401); assert.equal((await bad(b)).s, 401); }
    assert.equal((await bad(a)).s, 429); assert.equal((await bad(b)).s, 429);
  });
  await ok('pengaturan awal serentak: hanya satu Pemilik yang jadi (atomik)', async () => {
    const t2 = await createTestDb(); const [X, Y] = await Promise.all([startServer({ ...common, DATABASE_URL: t2.url }), startServer({ ...common, DATABASE_URL: t2.url })]);
    try { const f = (s, u) => fetch(s.base + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ kode: 'rahasia123', name: u, username: u, password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => r.status);
      const rs = await Promise.all([f(X, 'satu'), f(Y, 'dua'), f(X, 'tiga'), f(Y, 'empat')]);
      assert.equal(rs.filter(x => x === 200).length, 1, J(rs)); assert.equal((await t2.query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c, 1); }
    finally { await X.stop(); await Y.stop(); await t2.drop(); } });
  let state;
  await ok('login toko (OAuth): state dibuat di instance A, callback mendarat di instance B, dan hanya sekali pakai', async () => {
    const r = await fetch(A.base + '/auth/tiktok/start', { headers: { cookie: a.cookie }, redirect: 'manual' }); state = new URL(r.headers.get('location')).searchParams.get('state'); assert.ok(state);
    const cb = await fetch(`${B.base}/auth/tiktok/callback?code=KODE&state=${state}`, { redirect: 'manual' }); assert.match(decodeURIComponent(cb.headers.get('location')), /toko TikTok terhubung/);
    const again = await fetch(`${A.base}/auth/tiktok/callback?code=KODE&state=${state}`, { redirect: 'manual' }); assert.match(decodeURIComponent(again.headers.get('location')), /kedaluwarsa|tidak dikenali/);
  });
  await ok('sinkron latar belakang (setelah callback) selesai dan datanya terlihat dari instance lain', async () => {
    for (let i = 0; i < 100; i++) { const s = (await a.get('/api/shops')).j; if (s[0]?.last_sync && !(await tdb.query("SELECT 1 FROM locks WHERE name='sync'")).rows.length) break; await new Promise(r => setTimeout(r, 100)); }
    const s = (await a.get('/api/shops')).j; assert.equal(s.length, 1); assert.ok(s[0].last_sync, 'toko belum tersinkron'); assert.equal((await b.get('/api/home?platform=tiktok')).j.totals.pesanan, 1);
  });
  await ok('dua sinkron serentak di dua instance: hanya satu yang berjalan (kunci pinjaman di database)', async () => {
    DELAY = 800;
    const [x, y] = await Promise.all([a.get('/api/sync', { method: 'POST' }), b.get('/api/sync', { method: 'POST' })]);
    const all = [...x.j.results, ...y.j.results]; DELAY = 0;
    assert.equal(all.filter(r => r.ok).length, 1, J(all)); assert.equal(all.filter(r => /sedang berjalan/.test(r.error || '')).length, 1, J(all));
    assert.equal((await a.get('/api/sync', { method: 'POST' })).j.results[0].ok, true, 'kunci dilepas setelah selesai');
  });
  await ok('instance dengan APP_SECRET berbeda tidak menerima sesi (kunci benar-benar dari APP_SECRET)', async () => {
    C = await startServer({ ...common, APP_SECRET: secret() }); assert.equal((await client(C.base).get('/api/me')).s, 401);
    const c = client(C.base); c.setCookie(a.cookie); assert.equal((await c.get('/api/me')).s, 401); });

  console.log('\nMenyerupai Vercel (api/index.js, VERCEL=1)');
  await ok('fungsi Vercel: /healthz ok, file statis tidak dilayani fungsi (itu tugas CDN), header keamanan tidak ganda', async () => {
    const h = await harness({ DATABASE_URL: tdb.url, APP_SECRET, APP_PASSWORD: 'rahasia123' });
    try { assert.equal(await (await fetch(h.base + '/healthz')).text(), 'ok');
      assert.equal((await fetch(h.base + '/')).status, 404); assert.equal((await fetch(h.base + '/style.css')).status, 404);
      const r = await fetch(h.base + '/api/setup-state'); assert.equal(r.status, 200); assert.equal(r.headers.get('x-frame-options'), null, 'header dipasang oleh vercel.json, bukan aplikasi (hindari ganda)'); }
    finally { h.stop(); } });
  await ok('fungsi Vercel: IP klien dari X-Forwarded-For (1 proxy) ke catatan audit; cookie Secure; alamat dasar dari domain produksi', async () => {
    const h = await harness({ DATABASE_URL: tdb.url, APP_SECRET, APP_PASSWORD: 'rahasia123' });
    try { const r = await fetch(h.base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' }, body: J({ username: 'pemilik', password: 'KataSandiKuat123' }) });
      assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie'), /; Secure/);
      assert.equal((await tdb.query("SELECT ip FROM audit WHERE action='masuk' ORDER BY id DESC LIMIT 1")).rows[0].ip, '203.0.113.7');
      const ck = r.headers.get('set-cookie').split(';')[0]; const me = await (await fetch(h.base + '/api/me', { headers: { cookie: ck } })).json(); assert.equal(me.baseUrl, 'https://toko-hub-demo.vercel.app'); }
    finally { h.stop(); } });
  await ok('fungsi Vercel: tanpa APP_PASSWORD, pengaturan awal ditolak dengan petunjuk (bukan kode acak per-instance)', async () => {
    const t2 = await createTestDb(); const h = await harness({ DATABASE_URL: t2.url, APP_SECRET });
    try { const r = await fetch(h.base + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ kode: '', name: 'x', username: 'abc', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) });
      assert.equal(r.status, 503); assert.match((await r.json()).error, /APP_PASSWORD/); }
    finally { h.stop(); await t2.drop(); } });
  await ok('fungsi Vercel: tanpa APP_SECRET, setup gagal JELAS dan TIDAK membuat akun setengah jadi', async () => {
    const t2 = await createTestDb(); const h = await harness({ DATABASE_URL: t2.url, APP_PASSWORD: 'rahasia123' });
    try { assert.equal((await fetch(h.base + '/healthz')).status, 200, 'healthz tetap hidup');
      const r = await fetch(h.base + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ kode: 'rahasia123', name: 'x', username: 'abc', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) });
      assert.equal(r.status, 500); assert.match((await r.json()).error, /APP_SECRET/);
      assert.equal((await t2.query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c, 0); }
    finally { h.stop(); await t2.drop(); } });
  await ok('fungsi Vercel: tanpa DATABASE_URL, pesannya menyebut variabelnya (tanpa membocorkan apa pun)', async () => {
    const h = await harness({ APP_SECRET, APP_PASSWORD: 'rahasia123' });
    try { const r = await fetch(h.base + '/api/setup-state'); assert.equal(r.status, 500); assert.match((await r.json()).error, /DATABASE_URL/); }
    finally { h.stop(); } });
  await ok('fungsi Vercel: galat database tidak dibocorkan ke browser', async () => {
    const h = await harness({ DATABASE_URL: 'postgres://postgres:salah@127.0.0.1:1/tidak_ada', APP_SECRET });
    try { const r = await fetch(h.base + '/api/setup-state'); const j = await r.json(); assert.equal(r.status, 500); assert.ok(!/127\.0\.0\.1|ECONN|password|authentication|tidak_ada/i.test(J(j)), J(j)); }
    finally { h.stop(); } });

  console.log('\nJadwal (api/cron-sync.js) & pembersihan');
  process.env.DATABASE_URL = tdb.url; Object.assign(process.env, { APP_SECRET, TIKTOK_APP_KEY: MKEY, TIKTOK_APP_SECRET: MSECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: common.TIKTOK_API_BASE, TIKTOK_AUTH_BASE: common.TIKTOK_AUTH_BASE });
  const { POST } = await import('../api/cron-sync.js'), { housekeeping } = await import('../lib/sync.js'), { closePool } = await import('../lib/db.js');
  const ce = { 'ce-specversion': '1.0', 'ce-type': 'com.vercel.schedule.v1beta', 'ce-source': 'vercel', 'ce-id': 'exec-1', 'ce-vssscheduledat': new Date().toISOString(), 'ce-vssscheduleid': 'sch_1', 'ce-vssschedulename': 'sync-toko', 'ce-vssnamespace': 'default', 'ce-vssschedulesource': 'static', 'ce-vssexpression': '0 * * * *' };
  await ok('fungsi cron menolak permintaan yang bukan dari penjadwal (tanpa header CloudEvent)', async () => { const r = await POST(new Request('http://x/api/cron-sync', { method: 'POST' })); assert.equal(r.status, 400); });
  await ok('fungsi cron: permintaan penjadwal menyinkronkan semua toko', async () => {
    const before = (await a.get('/api/shops')).j[0].last_sync; await new Promise(r => setTimeout(r, 20));
    const r = await POST(new Request('http://x/api/cron-sync', { method: 'POST', headers: ce })); assert.equal(r.status, 200);
    assert.ok((await a.get('/api/shops')).j[0].last_sync > before, 'last_sync tidak berubah'); });
  await ok('sinkron per jam memakai jendela 14 hari (35 hari hanya pada jam 03 WIB); sinkron manual selalu 35 hari', async () => {
    const { hourOf } = await import('../lib/dates.js'), win = ev => /jendela (\d+) hari/.exec(ev.msg || '')?.[1];
    const logs = async () => (await a.get('/api/connlog')).j.filter(e => e.step.startsWith('sinkron '));
    const cron = (await logs())[0]; assert.equal(win(cron), hourOf() === 3 ? '35' : '14', 'jadwal: ' + cron.msg);
    const id = (await a.get('/api/shops')).j[0].id; await a.get(`/api/shops/${id}/sync`, { method: 'POST' }); assert.equal(win((await logs())[0]), '35', 'manual');
  });
  await ok('bersih-bersih: data sementara kedaluwarsa dihapus, yang masih berlaku dibiarkan', async () => {
    const t = Date.now(), old = t - 3 * 86400e3;
    await tdb.query("INSERT INTO rate_limits(k,n,t) VALUES('lama',3,$1),('baru',3,$2)", [old, t]);
    await tdb.query("INSERT INTO oauth_states(state,created) VALUES('lama',$1),('baru',$2)", [t - 3600e3, t]);
    await tdb.query("INSERT INTO upload_chunks(upload_id,idx,user_id,data,created) VALUES('lama',0,1,'\\x01',$1),('baru',0,1,'\\x01',$2)", [t - 5 * 3600e3, t]);
    await tdb.query("INSERT INTO locks(name,held_until) VALUES('lama',$1),('baru',$2)", [t - 1000, t + 60000]);
    const r = await housekeeping(); assert.ok(r.rateLimits >= 1 && r.oauthStates >= 1 && r.uploadChunks >= 1, J(r));
    for (const [tbl, col] of [['rate_limits', 'k'], ['oauth_states', 'state'], ['upload_chunks', 'upload_id'], ['locks', 'name']]) assert.deepEqual((await tdb.query(`SELECT ${col} AS v FROM ${tbl} WHERE ${col} IN ('lama','baru') ORDER BY 1`)).rows.map(x => x.v), ['baru'], tbl); });
  await closePool();
} finally { for (const p of procs) p.kill(); for (const s of [A, B, C]) if (s) await s.stop(); mock.close(); await tdb.drop(); }
process.exit(done() ? 1 : 0);
