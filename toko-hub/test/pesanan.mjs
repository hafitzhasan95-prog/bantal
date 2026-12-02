// Menguji halaman Pesanan harian terhadap server TikTok PALSU. Bentuk respons disalin dari hasil diagnostik di toko nyata
// (orders/search lengkap, pencairan per transaksi dengan rincian potongan, detail produk dengan varian, analitik harian).
// Angka sengaja dibuat bulat supaya untung/rugi per pesanan bisa dihitung tangan dan dibuktikan sampai rupiah.
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createTestDb, startServer, secret } from './helpers.mjs';

const SECRET = 'rahasia-tes', KEY = 'kunci-tes', now = () => Math.floor(Date.now() / 1000), DAY = 86400;
const verify = (u, body, hdr) => {
  const q = Object.fromEntries(u.searchParams); const sig = q.sign; delete q.sign; delete q.access_token;
  return crypto.createHmac('sha256', SECRET).update(SECRET + u.pathname + Object.keys(q).sort().map(k => k + q[k]).join('') + body + SECRET).digest('hex') === sig && hdr['x-tts-access-token'] === 'AT-PALSU';
};
// ---- data "di TikTok" ----
let seq = 0;
const ord = ({ id, ago, status, user, items, sub, orig, cod = false, sample = false, cancel, initiator, method = 'Transfer bank' }) => ({
  id, status, create_time: now() - ago, user_id: user, is_cod: cod, is_sample_order: sample, payment_method_name: method, cancel_reason: cancel, cancellation_initiator: initiator,
  payment: { sub_total: String(sub), original_total_product_price: String(orig ?? sub), total_amount: String(sub + 9000), currency: 'IDR', shipping_fee: '9000' },
  line_items: items.map(it => ({ id: 'L' + (++seq), product_name: it.t, sku_name: it.v, seller_sku: it.sku, sku_id: 'ID-' + it.sku, sale_price: String(it.p), original_price: String(it.p * 1.5), quantity: it.q })),
});
const KP = { t: 'Kunci Pas', v: '12 Pcs', sku: 'KP-12', p: 100000 }, OB = { t: 'Obeng Set', v: 'Biru', sku: 'OB-BR', p: 50000 }, MT = { t: 'Meteran', v: '5 Meter', sku: 'MT-5', p: 20000 }, TG = { t: 'Tang', v: '8 Inci', sku: 'TG-8', p: 70000 };
const ORD = [];
// hari ini (menit-menit terakhir; urutan waktu penting untuk "pembeli repeat")
ORD.push(ord({ id: 'O1', ago: 600, status: 'COMPLETED', user: 'BUYER-A', items: [{ ...KP, q: 1 }], sub: 100000, orig: 150000 }));
ORD.push(ord({ id: 'O2', ago: 480, status: 'IN_TRANSIT', user: 'BUYER-A', items: [{ ...KP, q: 2 }], sub: 200000 }));
ORD.push(ord({ id: 'O3', ago: 420, status: 'AWAITING_SHIPMENT', user: 'BUYER-B', items: [{ ...KP, q: 1 }], sub: 100000 }));
ORD.push(ord({ id: 'O4', ago: 360, status: 'CANCELLED', user: 'BUYER-B', items: [{ ...KP, q: 1 }], sub: 100000, cancel: 'Tidak perlu lagi', initiator: 'BUYER' }));
ORD.push(ord({ id: 'O5', ago: 300, status: 'CANCELLED', user: 'BUYER-D', items: [{ ...KP, q: 1 }], sub: 100000, cancel: 'Pembayaran tidak diterima', initiator: 'SYSTEM' }));
ORD.push(ord({ id: 'O6', ago: 240, status: 'UNPAID', user: 'BUYER-E', items: [{ ...KP, q: 1 }], sub: 100000 }));
ORD.push(ord({ id: 'O7', ago: 180, status: 'DELIVERED', user: 'BUYER-F', items: [{ ...KP, q: 1 }], sub: 0, sample: true }));
ORD.push(ord({ id: 'O8', ago: 120, status: 'AWAITING_COLLECTION', user: 'BUYER-C', items: [{ ...OB, q: 1 }], sub: 50000, cod: true, method: 'Cash on delivery' }));
// 3 hari lalu: 25 pesanan KP-12 yang SUDAH CAIR (dasar estimasi biaya): tiap pesanan 100.000, potongan 12.000 (komisi 5.000, pajak 500, ongkir 2.000, layanan 4.500)
const SETTLED = [];
for (let i = 0; i < 25; i++) { const o = ord({ id: 'F' + i, ago: 3 * DAY + i * 60, status: 'COMPLETED', user: 'BUYER-F' + i, items: [{ ...KP, q: 1 }], sub: 100000 }); ORD.push(o); SETTLED.push(o.id); }
SETTLED.push('O1');
// riwayat produk untuk tren 7 hari vs 7 hari sebelumnya
const hist = (item, daysAgo) => daysAgo.forEach(d => ORD.push(ord({ id: `H${++seq}`, ago: d * DAY + 7200, status: 'COMPLETED', user: 'BUYER-H' + seq, items: [{ ...item, q: 1 }], sub: item.p })));
hist(OB, [1, 2, 3, 4, 5, 8, 9, 10]);                 // OB: minggu ini 5 + O8 (1) = 6, minggu lalu 3  -> naik
hist(MT, [2, 3, 4, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12]); // MT: minggu ini 3, minggu lalu 10          -> turun
hist(TG, [1, 1, 2, 2, 3, 3, 4, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12]); // TG: 10 vs 10         -> stabil

const mockAff = { id: 'O2', create_time: now() - 480, skus: [{ creator_username: 'kreator_x', estimated_paid_commission: { amount: '10000', currency: 'IDR' }, actual_paid_commission: {}, content_type: 'VIDEO' }] };
const txOf = id => ({ order_id: id, type: 'ORDER', settlement_amount: '88000', revenue_amount: '100000', fee_amount: '-12000', platform_commission_amount: '-5000', affiliate_commission_amount: '0', isr_income_tax_amount: '-500', shipping_cost_amount: '-2000' });
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), P = u.pathname, out = d => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code: 0, message: 'Success', data: d })); };
    const err = (code, message) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ code, message })); };
    if (P === '/api/v2/token/get') return out({ access_token: 'AT-PALSU', access_token_expire_in: now() + 3600, refresh_token: 'RT-PALSU', refresh_token_expire_in: now() + 86400 * 30 });
    if (!verify(u, b, req.headers)) return err(36004001, 'tanda tangan / token salah');
    if (P === '/authorization/202309/shops') return out({ shops: [{ id: 'S1', name: 'Toko Palsu TikTok', cipher: 'CIPHER1', region: 'ID' }] });
    if (P === '/order/202309/orders/search') return out({ orders: ORD, next_page_token: '', total_count: ORD.length });
    if (P === '/finance/202309/statements') return out({ statements: [{ id: 'ST1', statement_time: now() - 600 }], next_page_token: '' });
    if (P === '/finance/202309/statements/ST1/statement_transactions') {   // 20 per halaman, supaya penomoran halaman ikut teruji
      const off = Number(u.searchParams.get('page_token') || 0), page = SETTLED.slice(off, off + 20);
      return out({ statement_transactions: page.map(txOf), next_page_token: off + 20 < SETTLED.length ? String(off + 20) : '', total_count: SETTLED.length });
    }
    if (P === '/product/202309/products/search') return out({ products: [KP, OB, MT, TG].map((x, i) => ({ id: 'P' + i, title: x.t, skus: [{ id: 'ID-' + x.sku, seller_sku: x.sku, inventory: [{ quantity: 50 }] }] })), next_page_token: '' });
    const pm = /^\/product\/202309\/products\/P(\d)$/.exec(P);
    if (pm) { const x = [KP, OB, MT, TG][pm[1]]; return out({ id: 'P' + pm[1], title: x.t, skus: [{ id: 'ID-' + x.sku, seller_sku: x.sku, sales_attributes: [{ id: 'A', name: 'Varian', value_id: 'V', value_name: x.v }] }] }); }
    if (P === '/affiliate_seller/202410/orders/search') return out({ orders: [mockAff], total_count: 1, next_page_token: '' });
    if (P === '/analytics/202405/shop/performance') return out({ latest_available_date: '2026-11-30', performance: { intervals: [{ start_date: '2026-11-24', end_date: '2026-11-25', gmv: { amount: '2516391.00', currency: 'IDR' }, orders: 70, sku_orders: 75, units_sold: 80, buyers: 66, avg_product_page_visitors: 1200, product_impressions: 20000, product_page_views: 1500, refunds: { amount: '0.00', currency: 'IDR' }, cancellations_and_returns: 4,
      gmv_breakdowns: [{ type: 'LIVE', amount: '100.00' }, { type: 'VIDEO', amount: '2000000.00' }, { type: 'PRODUCT_CARD', amount: '416291.00' }] }] } });
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const API = `http://127.0.0.1:${mock.address().port}`, tdb = await createTestDb();
const srv = await startServer({ DATABASE_URL: tdb.url, APP_SECRET: secret(), APP_PASSWORD: 'rahasia123', TIKTOK_APP_KEY: KEY, TIKTOK_APP_SECRET: SECRET, TIKTOK_SERVICE_ID: '777', TIKTOK_API_BASE: API, TIKTOK_AUTH_BASE: API });
const base = srv.base; let n = 0, cookie = '';
const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', ...(o.cookie === false ? {} : { cookie }) } }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { s: r.status, j, raw, h: r.headers }; };
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 40000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi'); await sleep(300); } };
const q = async (sql, p) => (await tdb.query(sql, p)).rows;
try {
  console.log('Halaman Pesanan harian (server TikTok palsu)');
  await get('/api/setup', { method: 'POST', body: JSON.stringify({ kode: 'rahasia123', name: 'Pemilik', username: 'pemilik', password: 'KataSandiKuat123', password2: 'KataSandiKuat123' }) }).then(r => { cookie = r.h.get('set-cookie').split(';')[0]; });
  await get('/api/demo', { method: 'DELETE' });
  const st = new URL((await fetch(base + '/auth/tiktok/start', { headers: { cookie }, redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  await fetch(`${base}/auth/tiktok/callback?code=K&state=${st}`, { redirect: 'manual' });
  await until(async () => (await get('/api/connlog')).j.some(e => e.step.startsWith('afiliasi') && e.ok) && (await q('SELECT COUNT(*)::int AS n FROM shop_daily'))[0].n >= 1);
  await get('/api/products/KP-12', { method: 'PUT', body: JSON.stringify({ hpp: '40000' }) });   // modal KP-12; produk lain sengaja dikosongkan
  const R = (await get('/api/pesanan')).j, by = no => R.pesanan.find(o => o.no === no);

  await ok('tanpa login ditolak (401)', async () => assert.equal((await get('/api/pesanan', { cookie: false })).s, 401));
  await ok('ringkasan status: belum dibayar / belum diproses / diproses-dikirim / dibatalkan (+ sampel) dihitung benar', async () => {
    const s = R.ringkas; assert.equal(R.pesanan.length, 8); assert.deepEqual({ t: s.total, bd: s.belumDibayar, bp: s.belumDiproses, dp: s.diproses, bt: s.batal, sm: s.sampel }, { t: 8, bd: 1, bp: 1, dp: 4, bt: 2, sm: 1 });
    assert.equal(s.pesananJual, 4, 'dibatalkan, belum dibayar, dan sampel bukan penjualan'); assert.equal(s.omzet, 100000 + 200000 + 100000 + 50000);
  });
  await ok('pembatalan: pihak (pembeli / platform) dan alasan tercatat', async () => {
    assert.deepEqual(R.batal.pihak.map(p => [p.pihak, p.jumlah]).sort(), [['Pembeli', 1], ['Platform / sistem', 1]]);
    assert.ok(R.batal.alasan.some(a => a.alasan === 'Tidak perlu lagi' && a.pihak === 'Pembeli') && R.batal.alasan.some(a => a.alasan === 'Pembayaran tidak diterima' && a.pihak === 'Platform / sistem'));
    assert.equal(by('O4').batalOleh, 'Pembeli'); assert.equal(by('O4').alasan, 'Tidak perlu lagi');
  });
  await ok('pesanan SUDAH CAIR (O1): biaya aktual dari pencairan, rincian benar, untung = uang cair - modal = 88.000 - 40.000', async () => {
    const o = by('O1'); assert.equal(o.biayaAktual, true); assert.equal(o.biaya, 12000); assert.equal(o.diterima, 88000);
    assert.deepEqual(o.rinci, { komisi_platform: 5000, komisi_afiliasi: 0, pajak: 500, ongkir: 2000, layanan_lain: 4500 }); assert.equal(o.modal, 40000); assert.equal(o.untung, 48000); assert.equal(o.estimasi, false);
    assert.equal(o.hargaCoret, 150000, 'harga coret (sebelum diskon penjual) tersimpan');
  });
  await ok('pesanan BELUM CAIR diestimasi dari rata-rata 60 hari pesanan cair: biaya = 10% x harga + ongkir rata-rata 2.000 + komisi kreator, ditandai estimasi', async () => {
    assert.equal(R.rate.n, 26); assert.ok(Math.abs(R.rate.persenBiaya - 0.10) < 1e-9); assert.equal(R.rate.ongkirRata, 2000);
    const o2 = by('O2'); assert.equal(o2.biaya, 200000 * 0.10 + 2000 + 10000); assert.equal(o2.estimasi, true); assert.equal(o2.modal, 80000); assert.equal(o2.untung, 200000 - 32000 - 80000);
    const o3 = by('O3'); assert.equal(o3.biaya, 12000); assert.equal(o3.untung, 100000 - 12000 - 40000); assert.equal(o3.estimasi, true);
  });
  await ok('tanpa modal (HPP) untung TIDAK ditebak (O8), dan sampel / batal / belum dibayar tidak punya untung-rugi', async () => {
    const o8 = by('O8'); assert.equal(o8.untung, null); assert.equal(o8.modalKosong, true); assert.match(o8.tanpaUntung, /modal \(HPP\) belum diisi/); assert.equal(o8.cod, true);
    assert.match(by('O7').tanpaUntung, /sampel/); assert.match(by('O4').tanpaUntung, /dibatalkan/); assert.match(by('O6').tanpaUntung, /belum dibayar/); assert.equal(by('O7').harga, 0);
    for (const no of ['O4', 'O5', 'O6', 'O7']) { assert.equal(by(no).modal, null, `${no}: bukan penjualan, tidak ada modal yang keluar`); assert.equal(by(no).biaya, null); assert.equal(by(no).modalKosong, false); }
  });
  await ok('total untung hari itu = jumlah per pesanan (48.000 + 88.000 + 48.000), dengan hitungan estimasi dan yang tanpa modal', async () => {
    const s = R.ringkas; assert.equal(s.untung, 48000 + 88000 + 48000); assert.equal(s.untungDihitung, 3); assert.equal(s.untungEstimasi, 2); assert.equal(s.tanpaModal, 1);
  });
  await ok('asal pesanan: pesanan dari kreator (afiliator) vs lainnya; komisi kreator terisi', async () => {
    assert.deepEqual(by('O2').sumber, { tipe: 'affiliator', kreator: '@kreator_x' }); assert.equal(by('O2').komisiKreator, 10000); assert.equal(by('O1').sumber.tipe, 'lainnya');
    assert.equal(R.sumber.affiliator.n, 1); assert.equal(R.sumber.affiliator.omzet, 200000); assert.equal(R.sumber.lainnya.n, 3);
  });
  await ok('pembeli baru vs lama (definisi sama dengan Laporan): O2 adalah pesanan ke-2 BUYER-A pada HARI YANG SAMA, jadi tetap pembeli baru; dibatalkan tidak dihitung; ID pembeli asli tidak pernah keluar', async () => {
    assert.deepEqual([by('O1').pembeli.tipe, by('O1').pembeli.ke], ['baru', 1]); assert.deepEqual([by('O2').pembeli.tipe, by('O2').pembeli.ke], ['baru', 2]);
    assert.equal(by('O4').pembeli, null); assert.deepEqual({ b: R.pembeli.baru, r: R.pembeli.repeat }, { b: 4, r: 0 }); assert.equal(R.pembeli.persenBaru, 1); assert.equal(R.pembeli.repeat90, 1); assert.equal(R.pembeli.top[0].pesanan, 2);
    assert.equal(R.pembeli.top[0].kode.length, 6); assert.ok(!/BUYER-/.test(JSON.stringify(R)), 'ID pembeli asli bocor ke API');
    const dump = await tdb.dump(); assert.ok(!dump.includes('BUYER-A') && !dump.includes('BUYER-B'), 'ID pembeli asli tersimpan di database');
  });
  await ok('nama produk "Judul etalase · Varian" (dari pesanan dan katalog), supaya modal diisi per judul + varian', async () => {
    assert.equal(by('O1').barang[0].nama, 'Kunci Pas · 12 Pcs'); assert.equal(by('O8').barang[0].nama, 'Obeng Set · Biru');
    const pl = (await get('/api/products-list')).j; assert.ok(pl.some(p => p.sku === 'KP-12' && p.name === 'Kunci Pas · 12 Pcs'), JSON.stringify(pl.map(p => p.name)));
  });
  await ok('tren produk 7 hari vs 7 hari sebelumnya: naik / turun / stabil / hero (hanya yang modalnya diisi)', async () => {
    const pr = sku => R.produk.find(p => p.sku === sku);
    assert.deepEqual([pr('OB-BR').u7, pr('OB-BR').p7, pr('OB-BR').label], [6, 3, 'Naik']); assert.deepEqual([pr('MT-5').u7, pr('MT-5').p7, pr('MT-5').label], [3, 10, 'Turun']);
    assert.deepEqual([pr('TG-8').u7, pr('TG-8').p7, pr('TG-8').label], [10, 10, 'Stabil']);
    assert.equal(pr('KP-12').hero, true); assert.equal(pr('KP-12').label, 'Hero'); assert.equal(pr('KP-12').u7, 29, 'sampel & dibatalkan tidak dihitung'); assert.ok(R.produk.filter(p => p.hero).length === 1 && R.heroPerluModal === true);
  });
  await ok('analitik harian toko tersimpan (pengunjung, tayangan, GMV per jenis konten)', async () => {
    const d = (await q("SELECT * FROM shop_daily WHERE day='2026-11-24'"))[0]; assert.equal(d.gmv, 2516391); assert.equal(d.visitors, 1200); assert.equal(d.impressions, 20000); assert.equal(d.page_views, 1500); assert.equal(d.gmv_video, 2000000); assert.equal(d.gmv_card, 416291);
  });
  await ok('hari lain & filter: hari 3 hari lalu memuat pesanan cair; filter platform Shopee kosong', async () => {
    const d3 = new Date(Date.now() + 7 * 3600e3 - 3 * DAY * 1000).toISOString().slice(0, 10); const r = (await get('/api/pesanan?day=' + d3)).j; assert.ok(r.ringkas.total >= 25 && r.hariIni === false);
    assert.equal((await get('/api/pesanan?platform=shopee')).j.ringkas.total, 0);
  });
  await ok('rahasia (token, app secret) tidak bocor ke jawaban maupun log', async () => { const raw = (await get('/api/pesanan')).raw; assert.ok(!raw.includes('AT-PALSU') && !raw.includes(SECRET) && !srv.log.includes('AT-PALSU') && !srv.log.includes(SECRET)); });
} finally { await srv.stop(); mock.close(); await tdb.drop(); }
console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); process.exit(n ? 1 : 0);
