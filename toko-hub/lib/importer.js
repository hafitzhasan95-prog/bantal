// Impor ekspor Seller Center (Excel). Saat ini: Shopee (Pesanan Saya + Penghasilan Saya / Income Dilepas).
// Dibuat berdasarkan contoh file asli (Nov 2026). Jika Shopee mengubah format, bagian detect()/kolom di sini yang disesuaikan.
import crypto from 'node:crypto';
import { db, tx, insertMany, chunks, buyerKey, analyzeTables } from './db.js';
import { readXlsx } from './xlsx.js';
import { today } from './dates.js';

// ---------- util ----------
const clean = v => (v == null ? '' : String(v)).trim();
// Angka format Indonesia di sel teks: "69.000" -> 69000, "1.250,50" -> 1250.5. Sel angka asli dipakai apa adanya.
export function idr(v) {
  if (typeof v === 'number') return v;
  const t = clean(v).replace(/[^\d.,-]/g, ''); if (!t || t === '-') return 0;
  const n = Number(t.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0;
}
function dayOf(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);   // serial Excel
  const m = clean(v).match(/^(\d{4})-(\d{2})-(\d{2})/) || clean(v).match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (!m) return null;
  return m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`;
}
const STATUS = { selesai: 'selesai', batal: 'batal', 'belum bayar': 'batal', 'sedang dikirim': 'dikirim', 'telah dikirim': 'dikirim', 'perlu dikirim': 'proses', 'pengembalian': 'batal' };
const mapStatus = s => STATUS[clean(s).toLowerCase()] || (/batal|cancel/i.test(s) ? 'batal' : 'proses');

// Pesanan Shopee tidak punya SKU (di contoh kolomnya kosong), jadi produk dikenali dari 5 kata pertama judul + variasi.
export function productKey(title, variation, sku) {
  const s = clean(sku); if (s) return { key: s, name: clean(title).split(/\s+/).slice(0, 6).join(' ') + (variation ? ' · ' + clean(variation) : '') };
  const base = clean(title).split(/\s+/).slice(0, 5).join(' ') || 'Produk tanpa nama';
  const v = clean(variation);
  return { key: v ? `${base} · ${v}` : base, name: v ? `${base} · ${v}` : base };
}

// ---------- deteksi jenis file ----------
function findHeader(rows, mustHave) {
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const h = rows[i].map(clean);
    if (mustHave.every(m => h.includes(m))) return { idx: i, map: Object.fromEntries(h.map((x, j) => [x, j]).filter(([x]) => x)) };
  }
  return null;
}
export function detect(sheets) {
  for (const s of sheets) {
    const o = findHeader(s.rows, ['No. Pesanan', 'Status Pesanan', 'Waktu Pesanan Dibuat', 'Nama Produk']);
    if (o) return { kind: 'shopee-pesanan', sheet: s, ...o };
  }
  for (const s of sheets) {
    const o = findHeader(s.rows, ['No. Pesanan', 'Tanggal Dana Dilepaskan', 'Total Penghasilan']);
    if (o) return { kind: 'shopee-penghasilan', sheet: s, sheets, ...o };
  }
  return null;
}

// ---------- toko ----------
async function resolveShop({ shopId, shopName }, username) {
  if (shopId && shopId !== 'new') {
    const id = Number(shopId);
    const s = Number.isInteger(id) ? await db.get("SELECT * FROM shops WHERE id=? AND platform='shopee' AND demo=0", [id]) : null;
    if (!s) throw new Error('Toko Shopee yang dipilih tidak ditemukan.');
    return s;
  }
  const name = clean(shopName) || (username ? `${username} (Shopee)` : 'Toko Shopee');
  const ext = 'file:shopee:' + (username || name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await db.run("INSERT INTO shops(platform,name,external_id,demo,last_sync) VALUES('shopee',?,?,0,?) ON CONFLICT(platform, external_id) DO NOTHING", [name, ext, new Date().toISOString()]);
  return db.get("SELECT * FROM shops WHERE platform='shopee' AND external_id=?", [ext]);
}

const lastBy = (arr, key) => [...new Map(arr.map(x => [key(x), x])).values()];   // Postgres menolak baris kembar dalam satu perintah ON CONFLICT DO UPDATE

// ---------- Pesanan Saya ----------
async function importPesanan(d, shop) {
  const H = d.map, rows = d.sheet.rows.slice(d.idx + 1).filter(r => clean(r[H['No. Pesanan']]));
  const buyerCol = Object.keys(H).find(h => /(username|nama pengguna).*pembeli|pembeli.*(username|nama pengguna)/i.test(h));   // opsional
  const hashBuyer = v => { const t = clean(v).toLowerCase(); return t ? crypto.createHmac('sha256', buyerKey()).update(t).digest('hex').slice(0, 16) : null; };
  const orders = new Map();
  for (const r of rows) {
    const no = clean(r[H['No. Pesanan']]);
    const o = orders.get(no) || { no, day: dayOf(r[H['Waktu Pesanan Dibuat']]), hour: (clean(r[H['Waktu Pesanan Dibuat']]).match(/\s(\d{1,2}):/) || [])[1] ?? null, status: mapStatus(r[H['Status Pesanan']]), items: new Map(), gross: 0, list: 0, pay: clean(r[H['Metode Pembayaran']]), reason: clean(r[H['Alasan Pembatalan']]), buyer: buyerCol ? hashBuyer(r[H[buyerCol]]) : null };
    const qty = Math.max(1, idr(r[H['Jumlah']]));
    const price = idr(r[H['Harga Setelah Diskon']]);
    const line = H['Subtotal Pesanan'] != null && clean(r[H['Subtotal Pesanan']]) !== '' ? idr(r[H['Subtotal Pesanan']]) : price * qty;
    const { key, name } = productKey(r[H['Nama Produk']], r[H['Nama Variasi']], r[H['Nomor Referensi SKU']] || r[H['SKU Induk']]);
    const listP = idr(r[H['Harga Awal']]);
    const it = o.items.get(key) || { sku: key, name, qty: 0, price, list: listP };
    it.qty += qty; o.items.set(key, it); o.gross += line; o.list += (listP || price) * qty; orders.set(no, o);
  }
  const valid = [...orders.values()].filter(o => o.day), bad = orders.size - valid.length;
  let minD = '9999', maxD = '0000'; const st = {};
  for (const o of valid) { minD = o.day < minD ? o.day : minD; maxD = o.day > maxD ? o.day : maxD; st[o.status] = (st[o.status] || 0) + 1; }
  await tx(async t => {
    const got = await insertMany(t, 'orders', ['shop_id', 'order_no', 'day', 'status', 'gross', 'source', 'hour', 'pay_method', 'cancel_reason', 'list_value', 'buyer_hash'],
      valid.map(o => ({ shop_id: shop.id, order_no: o.no, day: o.day, status: o.status, gross: o.gross, source: 'file', hour: o.hour == null ? null : Number(o.hour), pay_method: o.pay || null, cancel_reason: o.reason || null, list_value: o.list || null, buyer_hash: o.buyer || null })),
      { conflict: `ON CONFLICT(shop_id,order_no) DO UPDATE SET day=excluded.day, status=excluded.status, gross=excluded.gross, source='file', hour=excluded.hour, pay_method=excluded.pay_method, cancel_reason=excluded.cancel_reason, list_value=excluded.list_value, buyer_hash=COALESCE(excluded.buyer_hash, orders.buyer_hash)`, returning: 'id, order_no' });
    const id = new Map(got.map(g => [g.order_no, g.id]));
    for (const part of chunks([...id.values()], 5000)) await t.run('DELETE FROM order_items WHERE order_id = ANY(?::int[])', [part]);
    const items = valid.flatMap(o => [...o.items.values()].map(it => ({ order_id: id.get(o.no), sku: it.sku, name: it.name, qty: it.qty, price: it.price, list_price: it.list || null })));
    await insertMany(t, 'order_items', ['order_id', 'sku', 'name', 'qty', 'price', 'list_price'], items);
    await insertMany(t, 'products', ['shop_id', 'sku', 'name'], lastBy(items, i => i.sku).map(i => ({ shop_id: shop.id, sku: i.sku, name: i.name })), { conflict: 'ON CONFLICT(shop_id,sku) DO NOTHING' });
  });
  return { jenis: 'Pesanan Shopee', pesanan: orders.size - bad, dilewati: bad, dari: minD, sampai: maxD, status: st, produk: new Set([...orders.values()].flatMap(o => [...o.items.keys()])).size, adaPembeli: !!buyerCol };
}

// ---------- Penghasilan Saya (Income, sudah dilepas) ----------
async function importPenghasilan(d, shop) {
  const H = d.map, rows = d.sheet.rows.slice(d.idx + 1);
  const g = (r, k) => (H[k] == null ? 0 : idr(r[H[k]]));
  // kolom rincian: dari 'Jumlah Pengembalian Dana ke Pembeli' sampai 'PPh 22' (menjumlah dengan Harga Produk = Total Penghasilan)
  const hdr = rows.length ? d.sheet.rows[d.idx].map(clean) : [], i0 = hdr.indexOf('Jumlah Pengembalian Dana ke Pembeli'), i1 = hdr.indexOf('PPh 22');
  const feeCols = i0 >= 0 && i1 >= i0 ? hdr.slice(i0, i1 + 1).map((h, k) => [h, i0 + k]).filter(([h]) => h) : [];
  const feesOf = r => { const o = {}; for (const [h, i] of feeCols) { const v = idr(r[i]); if (v) o[h] = v; } return Object.keys(o).length ? JSON.stringify(o) : null; };
  const orderRows = rows.filter(r => clean(r[H['Lihat berdasarkan']]) === 'Order' && clean(r[H['No. Pesanan']]));
  const skuRows = new Map();
  for (const r of rows) if (clean(r[H['Lihat berdasarkan']]) === 'Sku') { const k = clean(r[H['No. Pesanan']]); (skuRows.get(k) || skuRows.set(k, []).get(k)).push(r); }
  let total = 0, ams = 0, amsN = 0, topup = 0, minD = '9999', maxD = '0000';
  const parsed = orderRows.map(r => {
    const no = clean(r[H['No. Pesanan']]), rel = dayOf(r[H['Tanggal Dana Dilepaskan']]) || today(), settled = g(r, 'Total Penghasilan');
    const com = Math.abs(Math.min(0, g(r, 'Biaya Komisi AMS'))), ad = Math.abs(Math.min(0, g(r, 'Biaya Isi Saldo Otomatis (dari Penghasilan)')));
    total += settled; ams += com; amsN += com > 0 ? 1 : 0; topup += ad;
    minD = rel < minD ? rel : minD; maxD = rel > maxD ? rel : maxD;
    return { no, rel, settled, com, ad, fees: feesOf(r), day: dayOf(r[H['Waktu Pesanan Dibuat']]) || rel, gross: g(r, 'Harga Produk') };
  });
  const uniq = lastBy(parsed, x => x.no);
  let cocok = 0, baru = 0, baruNilai = 0;
  await tx(async t => {
    const exist = new Set();
    for (const part of chunks(uniq.map(x => x.no), 5000)) for (const e of await t.all('SELECT order_no FROM orders WHERE shop_id=? AND order_no = ANY(?::text[])', [shop.id, part])) exist.add(e.order_no);
    const upd = uniq.filter(x => exist.has(x.no)), ins = uniq.filter(x => !exist.has(x.no));
    for (const part of chunks(upd, 5000)) {
      await t.run(`UPDATE orders o SET settled=v.settled, settled_day=v.sday, commission=v.com, ad_deduct=v.ad, fees=v.fees,
          status=CASE WHEN o.status IN ('proses','dikirim') THEN 'selesai' ELSE o.status END
        FROM unnest(?::text[], ?::float8[], ?::text[], ?::float8[], ?::float8[], ?::text[]) AS v(ono, settled, sday, com, ad, fees)
        WHERE o.shop_id=? AND o.order_no=v.ono`, [part.map(x => x.no), part.map(x => x.settled), part.map(x => x.rel), part.map(x => x.com), part.map(x => x.ad), part.map(x => x.fees), shop.id]);
    }
    cocok = upd.length;
    // Pesanan dibuat sebelum rentang file pesanan: rincian variasi tidak tersedia, jadi dicatat sebagian
    const got = await insertMany(t, 'orders', ['shop_id', 'order_no', 'day', 'status', 'gross', 'settled', 'settled_day', 'commission', 'ad_deduct', 'fees', 'source'],
      ins.map(x => ({ shop_id: shop.id, order_no: x.no, day: x.day, status: 'selesai', gross: x.gross, settled: x.settled, settled_day: x.rel, commission: x.com, ad_deduct: x.ad, fees: x.fees, source: 'file-sebagian' })),
      { conflict: 'ON CONFLICT(shop_id,order_no) DO NOTHING', returning: 'id, order_no' });
    const id = new Map(got.map(o => [o.order_no, o.id]));
    const items = [];
    for (const x of ins) { if (!id.has(x.no)) continue; for (const s of skuRows.get(x.no) || []) { const { key, name } = productKey(s[H['Nama Produk']], 'variasi belum diketahui', ''); items.push({ order_id: id.get(x.no), sku: key, name, qty: 1, price: g(s, 'Harga Produk') }); } }
    await insertMany(t, 'order_items', ['order_id', 'sku', 'name', 'qty', 'price'], items);
    await insertMany(t, 'products', ['shop_id', 'sku', 'name'], lastBy(items, i => i.sku).map(i => ({ shop_id: shop.id, sku: i.sku, name: i.name })), { conflict: 'ON CONFLICT(shop_id,sku) DO NOTHING' });
    for (const x of ins) if (id.has(x.no)) { baru++; baruNilai += x.settled; }
  });
  // cocokkan dengan Ringkasan Shopee bila ada
  let ringkasan = null;
  for (const s of d.sheets || []) if (/summary|ringkasan/i.test(s.name)) for (const r of s.rows) if (/Total yang Dilepas/i.test(clean(r[0]))) ringkasan = idr(r[3]) || idr(r[2]) || idr(r[1]);
  const username = (() => { for (const s of d.sheets || []) if (/summary|ringkasan/i.test(s.name)) for (const r of s.rows) if (/Username/i.test(clean(r[0]))) return clean(r[1]); return ''; })();
  return { jenis: 'Penghasilan Shopee (dana dilepas)', pesananCair: orderRows.length, cocokDenganPesanan: cocok, tanpaRincianProduk: baru, nilaiTanpaRincian: baruNilai, totalDilepas: total, ringkasanShopee: ringkasan, cocokRingkasan: ringkasan == null ? null : Math.abs(ringkasan - total) < 1, komisiAfiliasi: ams, pesananAfiliasi: amsN, isiSaldoIklan: topup, dari: minD, sampai: maxD, username };
}

// ---------- pintu masuk ----------
export async function importShopeeFile(buf, opt = {}) {
  const sheets = readXlsx(buf);
  const d = detect(sheets);
  if (!d) throw new Error('Format file tidak dikenali. Gunakan ekspor "Pesanan Saya" atau "Penghasilan Saya → Sudah Dilepas" dari Shopee Seller Centre (.xlsx).');
  let username = '';
  if (d.kind === 'shopee-penghasilan') for (const s of sheets) if (/summary|ringkasan/i.test(s.name)) for (const r of s.rows) if (/Username/i.test(clean(r[0]))) username = clean(r[1]);
  const shop = await resolveShop(opt, username);
  const rep = d.kind === 'shopee-pesanan' ? await importPesanan(d, shop) : await importPenghasilan(d, shop);
  // rapikan produk sementara (dari pesanan sebagian) yang sudah tidak dipakai & belum diisi modal
  // NOT IN (bukan NOT EXISTS berkorelasi): tetap cepat tepat setelah muat massal, saat Postgres belum punya statistik tabel baru. order_items.sku NOT NULL, jadi NOT IN aman.
  await db.run(`DELETE FROM products WHERE shop_id=? AND hpp IS NULL AND stock IS NULL AND sku NOT IN (SELECT i.sku FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id=?)`, [shop.id, shop.id]);
  await db.run('UPDATE shops SET last_sync=?, last_error=NULL WHERE id=?', [new Date().toISOString(), shop.id]);
  await analyzeTables('orders', 'order_items', 'products');
  return { ...rep, tokoId: shop.id, tokoNama: shop.name };
}
