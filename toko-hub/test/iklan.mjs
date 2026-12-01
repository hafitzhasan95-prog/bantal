// Menguji Iklan: pengenalan kolom (murni), impor CSV/Excel, ringkasan per periode (biaya, omzet iklan, pesanan, biaya per pesanan, ROAS, ROI), analisa materi, titik impas produk, dan izin.
// Angka dibuat bulat supaya bisa dihitung tangan: 36 pesanan terjual x harga 50.000, untung 20.000 per pesanan (uang cair 40.000 - modal 20.000) => margin 0,4.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';
import { makeXlsx } from './xlsx-fixture.mjs';
import { mapRows, sheetsToObjects } from '../lib/iklan.js';
import { parseCsv } from '../lib/csv.js';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), J = o => JSON.stringify(o);
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });

console.log('Iklan: pengenalan kolom (murni)');
await ok('kolom ekspor bergaya Ads Manager dikenali walau judulnya berbeda (huruf besar, spasi, tanda kurung); kolom lain dilaporkan tidak dipakai', () => {
  const rows = parseCsv('Date,Campaign name,Ad name,Cost,Impressions,Clicks,Orders (SKU),Gross revenue,Cost per order,ROI\n2026-11-25,Promo A,Video 1,"Rp 100.000",10000,200,5,"Rp 500.000",20000,5');
  const r = mapRows(rows); assert.equal(r.error, undefined);
  assert.deepEqual(r.dikenali, { day: 'date', campaign: 'campaign_name', creative: 'ad_name', spend: 'cost', impressions: 'impressions', clicks: 'clicks', orders: 'orders_sku', revenue: 'gross_revenue' });
  assert.deepEqual(r.tidakDikenali.sort(), ['cost_per_order', 'roi']);
  assert.deepEqual(r.items[0], { day: '2026-11-25', campaign: 'Promo A', creative: 'Video 1', spend: 100000, impressions: 10000, clicks: 200, orders: 5, revenue: 500000 });
});
await ok('judul berbahasa Indonesia dikenali; tanggal dd/mm/yyyy dan serial Excel dibaca; angka format Indonesia dan Inggris dibaca', () => {
  const r = mapRows(parseCsv('Tanggal;Nama iklan;Biaya;Omzet;Pesanan\n25/11/2026;Video A;"1.250.000";"3,500,000.50";4'));
  assert.deepEqual([r.items[0].day, r.items[0].spend, r.items[0].revenue, r.items[0].orders], ['2026-11-25', 1250000, 3500000.5, 4]);
  const x = mapRows([{ tanggal: 46000, biaya: 5000 }]); assert.equal(x.items[0].day, new Date(Math.round((46000 - 25569) * 86400000)).toISOString().slice(0, 10));
});
await ok('tanpa kolom biaya = galat yang menyebut nama kolom yang dikenali; tanpa kolom tanggal butuh tanggal bawaan', () => {
  const a = mapRows(parseCsv('Tanggal;Jumlah\n2026-11-25;5')); assert.match(a.error, /Kolom biaya iklan tidak ditemukan.*cost, spend, biaya/); assert.equal(a.items.length, 0);
  const b = mapRows(parseCsv('Cost;Orders\n5000;2')); assert.match(b.error, /Kolom tanggal tidak ditemukan/);
  const c = mapRows(parseCsv('Cost;Orders\n5000;2'), { defaultDay: '2026-11-20' }); assert.deepEqual([c.items[0].day, c.items[0].spend, c.items[0].orders], ['2026-11-20', 5000, 2]);
});
await ok('baris "Total" diabaikan; baris dengan tanggal/biaya tidak valid dilewati; baris kembar dijumlahkan; angka negatif tidak masuk', () => {
  const r = mapRows(parseCsv('Date;Ad name;Cost;Orders\n2026-11-25;A;1000;1\n2026-11-25;A;500;2\n2026-11-25;Total;1500;3\n;B;100;1\n2026-11-26;C;abc;1\n2026-11-26;D;-50;1\n2026-11-27;E;300;-4'));
  assert.equal(r.items.length, 2); assert.deepEqual(r.items[0], { day: '2026-11-25', campaign: '', creative: 'A', spend: 1500, impressions: 0, clicks: 0, orders: 3, revenue: 0 });
  assert.equal(r.items[1].orders, 0, 'pesanan negatif dianggap 0'); assert.equal(r.barisTotalDiabaikan, 1); assert.equal(r.dilewati, 3);
});
await ok('Excel: baris pembuka sebelum judul dilewati, lembar yang berisi kolom biaya dipilih, baris kosong dibuang', () => {
  const rows = sheetsToObjects([{ name: 'Info', rows: [['Catatan'], ['tidak relevan']] }, { name: 'Laporan', rows: [['Laporan iklan Nov 2026'], [], ['Date', 'Ad name', 'Cost'], ['2026-11-25', 'A', 1000], ['', '', ''], ['2026-11-26', 'B', 2000]] }]);
  assert.equal(rows.length, 2); const r = mapRows(rows); assert.deepEqual(r.items.map(x => [x.day, x.creative, x.spend]), [['2026-11-25', 'A', 1000], ['2026-11-26', 'B', 2000]]);
  assert.deepEqual(sheetsToObjects([{ name: 'x', rows: [['a', 'b'], [1, 2]] }]), []);
});

console.log('Iklan: impor dan laporan (server TikTok palsu)');
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
const orders = Array.from({ length: 40 }, (_, i) => ({ id: `O-${i}`, create_time: now() - 3600 - i * 43200, status: i % 10 === 9 ? 'CANCELLED' : 'COMPLETED' }));
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ code: 36004001, message: 'tanda tangan / token salah' })); }
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders: orders.map(o => ({ id: o.id, status: o.status, create_time: o.create_time, payment: { sub_total: '50000' }, line_items: [{ seller_sku: 'SKU-A', product_name: 'Barang A', quantity: 1, sale_price: '50000' }] })), next_page_token: '' });
    if (P === '/finance/202309/statements') return out({ statements: [] });
    if (P === '/product/202309/products/search') return out({ products: [], next_page_token: '' });
    if (P === '/analytics/202405/shop/performance') return out({ performance: { intervals: [] } });
    if (P === '/analytics/202409/shop_videos/performance') return out({ videos: [], next_page_token: '' });
    if (P === '/affiliate_seller/202410/orders/search') return out({ orders: [], total_count: 0, next_page_token: '' });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
const base = srv.base; let cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const as = async (ck, p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie: ck, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 25000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(250); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
const wib = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10), add = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const T = wib(), D1 = add(T, -1), D2 = add(T, -2), D10 = add(T, -10);
let SID;
try {
  await get('/api/setup', { method: 'POST', body: J({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=KODE123&state=${st}`, { redirect: 'manual' });
  await until(async () => (await q('SELECT COUNT(*)::int AS n FROM orders'))[0].n >= 40);
  SID = (await get('/api/shops')).j[0].id;
  await q("UPDATE products SET hpp=20000 WHERE sku='SKU-A'"); await q("UPDATE orders SET fee_total=10000, fee_json='{\"komisi_afiliasi\":5000,\"komisi_platform\":5000}', settled=40000 WHERE status!='batal'");
  const imp = async (b, ck) => (ck ? as(ck, '/api/import/iklan', { method: 'POST', body: J({ shop_id: SID, ...b }) }) : get('/api/import/iklan', { method: 'POST', body: J({ shop_id: SID, ...b }) }));
  const csv = `Date,Campaign name,Ad name,Cost,Impressions,Clicks,Orders (SKU),Gross revenue\n${D1},Promo,Video A,100000,10000,200,5,600000\n${D1},Promo,Video B,100000,8000,80,0,0\n${D2},Promo,Video A,50000,5000,100,3,300000\n${D10},Promo,Video C,20000,1000,10,1,100000\n${D1},Promo,Total,200000,18000,280,5,600000`;

  console.log('  (data: 4 materi/hari; 270.000 biaya, 1.000.000 omzet iklan, 9 pesanan)');
  await ok('impor CSV tingkat materi: tersimpan per materi, total harian dihitung dari materi, baris "Total" tidak ikut, hasil pengenalan kolom dikembalikan', async () => {
    const r = await imp({ text: csv }); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual([r.j.baris, r.j.hari, r.j.tingkatMateri, r.j.barisTotalDiabaikan], [4, 3, 4, 1]); assert.equal(r.j.dikenali.creative, 'ad_name'); assert.equal(r.j.dikenali.spend, 'cost');
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_creatives'))[0].n, 4);
    const d = (await q("SELECT day, spend, ad_revenue, orders, clicks, impressions, source FROM ad_spend WHERE sku='' ORDER BY day")), by = Object.fromEntries(d.map(x => [x.day, x]));
    assert.deepEqual([by[D1].spend, by[D1].ad_revenue, by[D1].orders, by[D1].clicks, by[D1].impressions, by[D1].source], [200000, 600000, 5, 280, 18000, 'file']); assert.equal(by[D2].spend, 50000); assert.equal(by[D10].spend, 20000);
  });
  await ok('impor ulang file yang sama menimpa, tidak menggandakan', async () => {
    assert.equal((await imp({ text: csv })).s, 200); assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_creatives'))[0].n, 4); assert.equal((await q("SELECT SUM(spend)::float8 AS s FROM ad_spend WHERE sku=''"))[0].s, 270000);
  });
  await ok('ringkasan per periode: biaya, omzet iklan, pesanan, biaya per pesanan, ROAS, ROI (margin 40% dari data), dan biaya ÷ omzet toko', async () => {
    const d = (await get('/api/ads')).j, P = Object.fromEntries(d.periode.map(x => [x.label, x]));
    assert.equal(d.margin.nilai, 0.4); assert.equal(d.margin.n, 36); assert.equal(d.margin.roasImpas, 2.5);
    assert.deepEqual([P['Kemarin'].biaya, P['Kemarin'].omzetIklan, P['Kemarin'].pesanan, P['Kemarin'].biayaPerPesanan, P['Kemarin'].roas], [200000, 600000, 5, 40000, 3]); assert.ok(Math.abs(P['Kemarin'].roi - 0.2) < 1e-9, 'ROI = (600.000 x 0,4 - 200.000) / 200.000');
    assert.deepEqual([P['7 hari'].biaya, P['7 hari'].omzetIklan, P['7 hari'].pesanan, P['7 hari'].biayaPerPesanan, P['7 hari'].roas], [250000, 900000, 8, 31250, 3.6]); assert.ok(Math.abs(P['7 hari'].roi - 0.44) < 1e-9);
    assert.deepEqual([P['30 hari'].biaya, P['30 hari'].omzetIklan, P['30 hari'].pesanan], [270000, 1000000, 9]); assert.deepEqual([P['Hari ini'].biaya, P['Hari ini'].roas, P['Hari ini'].roi, P['Hari ini'].biayaPerPesanan], [0, null, null, null], 'tanpa biaya = tidak ada rasio, bukan 0');
    const om7 = (await q("SELECT SUM(gross)::float8 AS o FROM orders WHERE day BETWEEN $1 AND $2 AND status!='batal'", [add(T, -6), T]))[0].o; assert.ok(Math.abs(P['7 hari'].persenOmzet - 250000 / om7) < 1e-9); assert.equal(P['7 hari'].omzetToko, om7);
  });
  await ok('grafik harian memakai definisi yang sama dengan KPI (ROAS = omzet iklan / biaya), satu titik per hari, hari tanpa iklan = tanpa ROAS', async () => {
    const d = (await get('/api/ads')).j.daily, by = Object.fromEntries(d.map(x => [x.day, x])); assert.equal(d.length, 30);
    assert.deepEqual([by[D1].iklan, by[D1].roas, by[D2].iklan, by[D2].roas, by[D10].roas], [200000, 3, 50000, 6, 5]); assert.equal(by[add(T, -5)].iklan, 0); assert.equal(by[add(T, -5)].roas, null);
    assert.ok(by[D1].omzet > 0, 'omzet toko tetap ikut untuk perbandingan');
  });
  await ok('filter tanggal memengaruhi KPI terpilih, bukan tabel per periode', async () => {
    const d = (await get(`/api/ads?from=${D2}&to=${D2}`)).j; assert.deepEqual([d.pilih.biaya, d.pilih.omzetIklan, d.pilih.pesanan, d.pilih.roas], [50000, 300000, 3, 6]); assert.equal(d.periode.find(x => x.label === '30 hari').biaya, 270000);
  });
  await ok('analisa materi: dibandingkan dengan ROAS rata-rata (3,7x); unggul, lemah (klik tanpa pesanan), dan metrik klik/CTR/CPC/biaya per pesanan', async () => {
    const k = (await get('/api/ads')).j.kreatif, by = Object.fromEntries(k.rows.map(x => [x.creative, x]));
    assert.ok(Math.abs(k.total.roas - 1000000 / 270000) < 1e-9); assert.deepEqual([by['Video A'].biaya, by['Video A'].omzetIklan, by['Video A'].pesanan, by['Video A'].klik, by['Video A'].label], [150000, 900000, 8, 300, 'unggul']); assert.equal(by['Video A'].roas, 6);
    assert.equal(by['Video B'].label, 'lemah'); assert.match(by['Video B'].alasan, /80 klik tanpa pesanan/); assert.equal(by['Video B'].roas, 0); assert.equal(by['Video B'].biayaPerPesanan, null, 'tanpa pesanan = tidak ada biaya per pesanan');
    assert.ok(Math.abs(by['Video A'].ctr - 300 / 15000) < 1e-9); assert.ok(Math.abs(by['Video A'].cpc - 500) < 1e-9); assert.ok(Math.abs(by['Video A'].cvr - 8 / 300) < 1e-9); assert.equal(by['Video C'].label, 'unggul'); assert.equal(k.rows[0].creative, 'Video A', 'urut biaya terbesar');
  });
  await ok('materi dengan porsi biaya < 3% tidak dinilai (terlalu sedikit data)', async () => {
    await imp({ text: `Date,Ad name,Cost,Gross revenue,Orders\n${D1},Video Kecil,2000,0,0` }); const r = (await get('/api/ads')).j.kreatif.rows.find(x => x.creative === 'Video Kecil'); assert.equal(r.label, 'data-sedikit');
  });
  await ok('titik impas produk memakai biaya platform NYATA (10% + ongkir 0) dan modal: harga 50.000, modal 20.000 => impas ROAS 2x', async () => {
    assert.equal((await get('/api/ads', { method: 'POST', body: J({ shop_id: SID, day: D1, sku: 'SKU-A', spend: 50000, ad_revenue: 600000 }) })).s, 200);
    const p = (await get('/api/ads')).j.products.find(x => x.sku === 'SKU-A'); assert.deepEqual([p.price, p.hpp, p.breakEven, p.verdict], [50000, 20000, 2, 'untung']); assert.equal(p.roas, 12);
    await q("UPDATE products SET hpp=NULL WHERE sku='SKU-A'"); const p2 = (await get('/api/ads')).j.products.find(x => x.sku === 'SKU-A'); assert.equal(p2.breakEven, null); assert.equal(p2.verdict, 'pantau'); assert.match(p2.verdictText, /Modal produk belum diisi/); await q("UPDATE products SET hpp=20000 WHERE sku='SKU-A'");
  });
  await ok('total harian tanpa kolom materi: langsung ke total harian; tanpa kolom tanggal memakai tanggal bawaan', async () => {
    const d3 = add(T, -20); assert.equal((await imp({ text: `Tanggal;Biaya;Pesanan;Omzet\n${d3};70000;2;350000` })).s, 200); const x = (await q("SELECT spend, orders, ad_revenue FROM ad_spend WHERE sku='' AND day=$1", [d3]))[0]; assert.deepEqual([x.spend, x.orders, x.ad_revenue], [70000, 2, 350000]);
    const d4 = add(T, -21); assert.equal((await imp({ text: 'Cost;Orders\n40000;1', default_day: d4 })).s, 200); assert.equal((await q("SELECT spend FROM ad_spend WHERE sku='' AND day=$1", [d4]))[0].spend, 40000);
    assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_creatives WHERE day IN ($1,$2)', [d3, d4]))[0].n, 0, 'tidak membuat baris materi kosong');
  });
  await ok('baris pembuka sebelum judul pada CSV dilewati; Excel (.xlsx) dibaca dari base64 dengan baris pembuka', async () => {
    const d5 = add(T, -25), d6 = add(T, -26);
    const r1 = await imp({ text: `Laporan TikTok Ads\nPeriode: Nov 2026\n\nDate;Ad name;Cost\n${d5};Video CSV;11000` }); assert.equal(r1.s, 200, JSON.stringify(r1.j)); assert.equal((await q("SELECT spend FROM ad_creatives WHERE creative='Video CSV'"))[0].spend, 11000);
    const xl = makeXlsx([{ name: 'Report', rows: [['Laporan iklan'], ['Date', 'Ad name', 'Cost', 'Gross revenue'], [d6, 'Video Excel', 33000, 99000]] }]);
    const r2 = await imp({ file_b64: xl.toString('base64') }); assert.equal(r2.s, 200, JSON.stringify(r2.j)); assert.equal(r2.j.dikenali.revenue, 'gross_revenue'); assert.deepEqual((await q("SELECT spend, revenue FROM ad_creatives WHERE creative='Video Excel'"))[0], { spend: 33000, revenue: 99000 });
  });
  await ok('galat jelas dan tidak menyimpan apa pun: tanpa kolom biaya, tanpa tanggal, file kosong, bukan Excel, toko tidak ada', async () => {
    const before = (await q('SELECT COUNT(*)::int AS n FROM ad_spend'))[0].n;
    const a = await imp({ text: `Tanggal;Jumlah\n${T};5` }); assert.equal(a.s, 400); assert.match(a.j.error, /Kolom biaya iklan tidak ditemukan/); assert.deepEqual(a.j.tidakDikenali, ['jumlah']);
    assert.equal((await imp({ text: 'Cost\n5000' })).s, 400); assert.equal((await imp({ text: '' })).s, 400); assert.equal((await imp({ text: 'Date;Cost\nbukan-tanggal;abc' })).s, 400);
    const x = await imp({ file_b64: Buffer.from('bukan excel sama sekali').toString('base64') }); assert.equal(x.s, 400); assert.match(x.j.error, /Excel/);
    assert.equal((await get('/api/import/iklan', { method: 'POST', body: J({ shop_id: 99999, text: csv }) })).s, 400); assert.equal((await q('SELECT COUNT(*)::int AS n FROM ad_spend'))[0].n, before);
  });
  await ok('izin: pembaca tidak boleh mengimpor atau mencatat iklan; staf kreator tidak melihat laporan iklan', async () => {
    const mk = async (username, role) => { const pw = 'SementaraKuat99'; assert.equal((await get('/api/users', { method: 'POST', body: J({ name: 'Tes ' + role, username, role, password: pw }) })).s, 200);
      const r = await get('/api/login', { method: 'POST', body: J({ username, password: pw }) }); const ck = r.h.get('set-cookie').split(';')[0], np = pw + 'Baru1'; const r2 = await as(ck, '/api/account/password', { method: 'POST', body: J({ old: pw, new: np, new2: np }) }); assert.equal(r2.s, 200); return r2.h.get('set-cookie').split(';')[0]; };
    const baca = await mk('baca', 'pembaca'), staf = await mk('stafku', 'staf_kreator');
    assert.equal((await imp({ text: csv }, baca)).s, 403); assert.equal((await as(baca, '/api/ads', { method: 'POST', body: J({ shop_id: SID, day: T, spend: 1 }) })).s, 403); assert.equal((await as(baca, '/api/ads')).s, 200); assert.equal((await as(staf, '/api/ads')).s, 403);
  });
  await ok('rahasia tidak bocor ke database mentah maupun log', async () => { const dump = await tdb.dump(); assert.ok(!dump.includes('AT-PALSU') && !dump.includes('RT-PALSU')); assert.ok(!srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET)); });
} catch (e) { console.log('GAGAL tak terduga:', e.stack); n++; }
finally { await srv.stop(); await new Promise(r => mock.close(r)); await tdb.drop().catch(() => {}); }
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
