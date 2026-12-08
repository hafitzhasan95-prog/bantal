// Iklan: impor ekspor TikTok Ads / laporan iklan (CSV, Excel) dan laporan per periode + analisa materi video.
//
// Sumber data: biaya iklan TikTok TIDAK tersedia lewat API toko, jadi datanya masuk dari file ekspor (Ads Manager / Seller Center) atau catatan manual.
// Dua jenis file dikenali otomatis:
//   harian : satu baris per hari (Tanggal, Biaya, Pesanan SKU, Penghasilan bruto, ...) -> tabel ad_spend (tingkat toko)
//   video  : satu baris per video x produk untuk SATU periode (ID video, Biaya, Penghasilan bruto, Impresi, Klik, ...) -> tabel ad_videos (gambaran periode, bukan per hari)
// Nama kolom TIDAK dijamin sama di tiap ekspor; kolom dikenali lewat daftar nama alternatif dan hasil pengenalannya ditampilkan ke pengguna.
//
// Definisi (supaya tidak ambigu):
//   ROAS = omzet iklan / biaya iklan. Di ekspor TikTok kolom ini bernama "ROI" tetapi rumusnya sama (Penghasilan bruto / Biaya).
//           Omzet iklan = angka atribusi dari platform, bisa tumpang tindih dengan penjualan organik.
//   Margin sebelum iklan = untung / omzet dari pesanan 30 hari yang untungnya bisa dihitung (per produk bila datanya cukup, kalau tidak margin toko)
//   Titik impas ROAS = 1 / margin sebelum iklan. Di bawahnya iklan merugi, di atasnya untung.
//   Untung iklan (estimasi) = omzet iklan x margin - biaya iklan
//   biaya per pesanan = biaya iklan / jumlah pesanan dari iklan
import { db, tx, insertMany } from './db.js';
import { shopIds, inList, adsReport, SELL } from './analytics.js';
import { economics, feeRates } from './pesanan.js';
import { num, dateStr } from './csv.js';
import { today, addDays, eachDay } from './dates.js';

const norm = s => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const R = v => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const fr = (a, b) => (b > 0 ? (a - b) / b : null);
const N = v => Number(v) || 0;

// Nama kolom alternatif (sudah dinormalkan: huruf kecil, simbol -> "_"). Urutan = prioritas.
export const ALIAS = {
  day: ['tanggal', 'date', 'day', 'stat_time_day', 'by_day', 'report_date', 'tanggal_laporan', 'waktu', 'time'],
  campaign: ['campaign_name', 'nama_kampanye', 'kampanye', 'campaign', 'nama_campaign'],
  creative: ['ad_name', 'creative_name', 'nama_iklan', 'creative', 'materi', 'materi_iklan', 'nama_materi', 'video_title', 'video_name', 'judul_video', 'ad', 'creative_id', 'video_id'],
  spend: ['cost', 'spend', 'biaya', 'biaya_iklan', 'amount_spent', 'total_cost', 'expense', 'spent'],
  impressions: ['impressions', 'impression', 'tayangan', 'impresi'],
  clicks: ['clicks', 'click', 'klik', 'jumlah_klik'],
  orders: ['orders_sku', 'sku_orders', 'orders', 'pesanan', 'jumlah_pesanan', 'purchases', 'total_orders', 'paid_orders', 'pesanan_sku_toko_saat_ini', 'pesanan_sku'],
  revenue: ['gross_revenue', 'revenue', 'omzet_iklan', 'ad_revenue', 'gmv', 'total_revenue', 'purchase_value', 'omzet', 'sales', 'total_purchase_value', 'penghasilan_bruto_toko_saat_ini', 'penghasilan_bruto'],
};
// Kolom file data-per-video. Judul berbahasa Indonesia dari ekspor TikTok; padanan Inggris adalah dugaan (belum diuji dengan file asli).
export const VIDEO_ALIAS = {
  video_id: ['id_video', 'video_id'], product_id: ['id_produk', 'product_id'], title: ['judul_video', 'video_title', 'video_name'],
  username: ['nama_pengguna', 'username', 'tiktok_account', 'akun'], product_name: ['nama_produk', 'product_name'],
  auth_type: ['jenis_otorisasi', 'authorization_type'], auth_status: ['status_otorisasi', 'authorization_status'],
  posted: ['waktu_posting', 'posting_time', 'post_time', 'posted_time'], revenue: ['penghasilan_bruto', 'gross_revenue'], orders: ['pesanan_sku', 'sku_orders'],
  spend: ['biaya', 'cost'], impressions: ['impresi_iklan_produk', 'product_ad_impressions', 'impresi', 'impressions'], clicks: ['jumlah_klik_iklan_produk', 'product_ad_clicks', 'klik', 'clicks'],
  view2: ['rasio_tayang_video_iklan_2_detik', '2_second_ad_video_view_rate'], view6: ['rasio_tayang_video_iklan_6_detik', '6_second_ad_video_view_rate'], source: ['sumber_video', 'video_source'],
};
const pick = (headers, table, key) => { for (const a of table[key]) if (headers.includes(a)) return a; return null; };
const pickCol = (headers, key) => pick(headers, ALIAS, key);
const serialDay = v => (typeof v === 'number' && v > 20000 && v < 80000 ? new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10) : null);
const toDay = v => serialDay(v) || dateStr(v);
const TOTAL = /^\s*(total|grand total|jumlah|subtotal|sum)\b/i;
const isTotalDay = v => { const s = String(v ?? '').trim(); return s === '-' || TOTAL.test(s); };   // ekspor TikTok menaruh "-" di kolom tanggal pada baris total

// Jenis file dari judul kolomnya: ada ID video dan ID produk = data per video; selain itu laporan harian/umum.
export function jenisFile(headers) {
  const h = headers.map(norm);
  return pick(h, VIDEO_ALIAS, 'video_id') && pick(h, VIDEO_ALIAS, 'product_id') && pick(h, VIDEO_ALIAS, 'spend') ? 'video' : 'harian';
}

// rows: array objek dengan kunci sudah dinormalkan. Mengembalikan item per (hari, kampanye, materi) dan laporan pengenalan kolom.
export function mapRows(rows, { defaultDay } = {}) {
  const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const col = Object.fromEntries(Object.keys(ALIAS).map(k => [k, pickCol(headers, k)]));
  const dikenali = Object.fromEntries(Object.entries(col).filter(([, v]) => v));
  const pakai = new Set(Object.values(dikenali)), tidakDikenali = headers.filter(h => h && !pakai.has(h));
  if (!col.spend) return { error: 'Kolom biaya iklan tidak ditemukan. Judul kolom yang dikenali: ' + ALIAS.spend.join(', ') + '.', dikenali, tidakDikenali, items: [], dilewati: rows.length };
  if (!col.day && !defaultDay) return { error: 'Kolom tanggal tidak ditemukan. Kalau file ini ringkasan satu periode, isi "Tanggal untuk semua baris".', dikenali, tidakDikenali, items: [], dilewati: rows.length };
  const acc = new Map(); let skip = 0, total = 0, totalFile = null;
  for (const r of rows) {
    const isTot = (col.campaign || col.creative) && (TOTAL.test(String(r[col.creative] ?? '')) || TOTAL.test(String(r[col.campaign] ?? ''))) || (col.day && isTotalDay(r[col.day]));
    if (isTot) {   // baris "Total" tidak boleh ikut dijumlahkan; angkanya disimpan untuk mengecek hasil penjumlahan kita
      total++; totalFile ||= { spend: num(r[col.spend]), orders: col.orders ? num(r[col.orders]) : null, revenue: col.revenue ? num(r[col.revenue]) : null }; continue;
    }
    const day = col.day ? toDay(r[col.day]) : defaultDay, spend = num(r[col.spend]);
    if (!day || spend == null || spend < 0) { skip++; continue; }
    const campaign = String(r[col.campaign] ?? '').trim().slice(0, 200), creative = String(r[col.creative] ?? '').trim().slice(0, 200), k = day + '|' + campaign + '|' + creative;
    const a = acc.get(k) || { day, campaign, creative, spend: 0, impressions: 0, clicks: 0, orders: 0, revenue: 0 };
    a.spend += spend; for (const [f, c] of [['impressions', col.impressions], ['clicks', col.clicks], ['orders', col.orders], ['revenue', col.revenue]]) if (c) a[f] += Math.max(0, num(r[c]) || 0);
    acc.set(k, a);
  }
  const items = [...acc.values()], jumlah = items.reduce((s, x) => ({ spend: s.spend + x.spend, orders: s.orders + x.orders, revenue: s.revenue + x.revenue }), { spend: 0, orders: 0, revenue: 0 });
  // Cocok dengan baris total di file? (null = file tidak punya baris total)
  const cocok = totalFile && totalFile.spend != null ? Math.abs(jumlah.spend - totalFile.spend) <= 1 && (totalFile.orders == null || Math.abs(jumlah.orders - totalFile.orders) < 0.5) && (totalFile.revenue == null || Math.abs(jumlah.revenue - totalFile.revenue) <= 1) : null;
  return { items, dilewati: skip, barisTotalDiabaikan: total, dikenali, tidakDikenali, jumlah, totalFile, cocok };
}

// ---- data per video ----
const txt = (v, n) => { const s = String(v ?? '').trim(); return s === '-' ? '' : s.slice(0, n); };
const rate = v => { if (v == null || v === '') return null; const x = typeof v === 'number' ? v : num(v); if (x == null) return null; const f = typeof v === 'string' && v.includes('%') ? x / 100 : x > 1 ? x / 100 : x; return f >= 0 && f <= 1 ? f : null; };
const bigId = (v, kosong) => { if (typeof v === 'number') return Number.isSafeInteger(v) ? String(v) : (kosong ? '' : null); const s = String(v ?? '').trim(); return /^\d{5,30}$/.test(s) ? s : (kosong && !s ? '' : null); };

export function mapVideos(rows) {
  const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const col = Object.fromEntries(Object.keys(VIDEO_ALIAS).map(k => [k, pick(headers, VIDEO_ALIAS, k)]));
  const dikenali = Object.fromEntries(Object.entries(col).filter(([, v]) => v)), pakai = new Set(Object.values(dikenali)), tidakDikenali = headers.filter(h => h && !pakai.has(h));
  if (!col.video_id || !col.spend) return { error: 'Kolom ID video dan Biaya tidak ditemukan.', dikenali, tidakDikenali, items: [], dilewati: rows.length };
  const acc = new Map(); let skip = 0, rusak = 0;
  for (const r of rows) {
    const vid = bigId(r[col.video_id]), pid = col.product_id ? bigId(r[col.product_id], true) : '', spend = num(r[col.spend]);
    if (vid == null || pid == null) { if (String(r[col.video_id] ?? '').trim() !== '' && !TOTAL.test(String(r[col.video_id]))) rusak++; skip++; continue; }
    if (spend == null || spend < 0) { skip++; continue; }
    const k = vid + '|' + pid, imp = Math.max(0, Math.round(num(r[col.impressions]) || 0)), v2 = rate(r[col.view2]), v6 = rate(r[col.view6]);
    const a = acc.get(k) || { video_id: vid, product_id: pid, title: txt(r[col.title], 400), username: txt(r[col.username], 80), product_name: txt(r[col.product_name], 250), auth_type: txt(r[col.auth_type], 80), auth_status: txt(r[col.auth_status], 60),
      posted: col.posted ? dateStr(r[col.posted]) : null, spend: 0, revenue: 0, orders: 0, impressions: 0, clicks: 0, w2: 0, w6: 0, i2: 0, i6: 0, auto_made: col.source && txt(r[col.source], 80) ? 1 : 0 };
    a.spend += spend; a.revenue += Math.max(0, num(r[col.revenue]) || 0); a.orders += Math.max(0, Math.round(num(r[col.orders]) || 0)); a.impressions += imp; a.clicks += Math.max(0, Math.round(num(r[col.clicks]) || 0));
    if (v2 != null) { a.w2 += v2 * imp; a.i2 += imp; } if (v6 != null) { a.w6 += v6 * imp; a.i6 += imp; }
    acc.set(k, a);
  }
  const items = [...acc.values()].map(({ w2, w6, i2, i6, ...x }) => ({ ...x, view2: i2 > 0 ? w2 / i2 : null, view6: i6 > 0 ? w6 / i6 : null }));
  const jumlah = items.reduce((s, x) => ({ spend: s.spend + x.spend, revenue: s.revenue + x.revenue, orders: s.orders + x.orders, impressions: s.impressions + x.impressions, clicks: s.clicks + x.clicks }), { spend: 0, revenue: 0, orders: 0, impressions: 0, clicks: 0 });
  return { items, dilewati: skip, idRusak: rusak, dikenali, tidakDikenali, jumlah };
}

// Periode dari nama file ekspor TikTok, mis. "..._20261001_-_20261206.xlsx"
export function periodeDariNama(nama) {
  const m = String(nama || '').match(/(\d{4})(\d{2})(\d{2})_-_(\d{4})(\d{2})(\d{2})/); if (!m) return null;
  const a = dateStr(`${m[1]}-${m[2]}-${m[3]}`), b = dateStr(`${m[4]}-${m[5]}-${m[6]}`);
  return a && b && a <= b && !Number.isNaN(Date.parse(a)) && !Number.isNaN(Date.parse(b)) ? { dari: a, sampai: b } : null;
}

// Mencari tabel di lembar Excel: baris judul = baris (dalam 15 baris pertama) dengan kolom biaya dan paling banyak kolom dikenali.
export function sheetsToObjects(sheets) {
  let best = null;
  for (const sh of sheets) {
    for (let i = 0; i < Math.min(15, sh.rows.length); i++) {
      const hs = (sh.rows[i] || []).map(norm); if (!hs.some(h => ALIAS.spend.includes(h))) continue;
      const score = Object.keys(ALIAS).filter(k => pickCol(hs, k)).length + Object.keys(VIDEO_ALIAS).filter(k => pick(hs, VIDEO_ALIAS, k)).length;
      if (!best || score > best.score) best = { score, sh, i, hs };
    }
  }
  if (!best) return [];
  return best.sh.rows.slice(best.i + 1).filter(r => r.some(c => c !== '' && c != null)).map(r => Object.fromEntries(best.hs.map((h, j) => [h || 'kolom_' + j, r[j] ?? ''])));
}

// Menyimpan hasil pemetaan. Baris tingkat-materi masuk ad_creatives lalu total harian ad_spend(sku='') dihitung ulang dari situ;
// baris tanpa kampanye/materi (total harian) langsung ke ad_spend. Impor ulang file yang sama menimpa, tidak menggandakan.
// opt.replace: hapus dulu SEMUA data iklan harian & per materi toko ini (ganti total, bukan gabung).
export async function importIklan(shopId, items, opt = {}) {
  const cre = items.filter(x => x.campaign || x.creative), tot = items.filter(x => !x.campaign && !x.creative), days = [...new Set(cre.map(x => x.day))], semua = items.map(x => x.day).sort();
  await tx(async t => {
    if (opt.replace) { await t.run('DELETE FROM ad_spend WHERE shop_id=?', [shopId]); await t.run('DELETE FROM ad_creatives WHERE shop_id=?', [shopId]); }
    for (const x of tot) await t.run(`INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,orders,impressions,clicks,source) VALUES(?,?,'',?,?,?,?,?,'file')
      ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue, orders=excluded.orders, impressions=excluded.impressions, clicks=excluded.clicks, source='file'`, [shopId, x.day, x.spend, x.revenue, Math.round(x.orders), Math.round(x.impressions), Math.round(x.clicks)]);
    for (const x of cre) await t.run(`INSERT INTO ad_creatives(shop_id,day,campaign,creative,spend,impressions,clicks,orders,revenue) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(shop_id,day,campaign,creative) DO UPDATE SET spend=excluded.spend, impressions=excluded.impressions, clicks=excluded.clicks, orders=excluded.orders, revenue=excluded.revenue`, [shopId, x.day, x.campaign, x.creative, x.spend, Math.round(x.impressions), Math.round(x.clicks), Math.round(x.orders), x.revenue]);
    if (days.length) await t.run(`INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,orders,impressions,clicks,source)
      SELECT shop_id, day, '', SUM(spend), SUM(revenue), SUM(orders), SUM(impressions), SUM(clicks), 'file' FROM ad_creatives WHERE shop_id=? AND day = ANY(?::text[]) GROUP BY shop_id, day
      ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue, orders=excluded.orders, impressions=excluded.impressions, clicks=excluded.clicks, source='file'`, [shopId, days]);
    await t.run('INSERT INTO ad_imports(shop_id,kind,day_from,day_to,n_rows,file,user_name) VALUES(?,?,?,?,?,?,?)', [shopId, 'harian', semua[0] || null, semua[semua.length - 1] || null, items.length, opt.file || null, opt.user || null]);
  });
  return { hari: new Set(items.map(x => x.day)).size, baris: items.length, tingkatMateri: cre.length, dari: semua[0] || null, sampai: semua[semua.length - 1] || null };
}

// Data per video = gambaran SATU periode, jadi selalu mengganti data video lama toko ini (menggabung dua periode akan menggandakan angka).
export async function importVideos(shopId, items, { dari = null, sampai = null, file = null, user = null } = {}) {
  const cols = ['shop_id', 'video_id', 'product_id', 'title', 'username', 'product_name', 'auth_type', 'auth_status', 'posted', 'spend', 'revenue', 'orders', 'impressions', 'clicks', 'view2', 'view6', 'auto_made'];
  await tx(async t => {
    await t.run('DELETE FROM ad_videos WHERE shop_id=?', [shopId]);
    await insertMany(t, 'ad_videos', cols, items.map(x => ({ ...x, shop_id: shopId })));
    await t.run('INSERT INTO ad_imports(shop_id,kind,day_from,day_to,n_rows,file,user_name) VALUES(?,?,?,?,?,?,?)', [shopId, 'video', dari, sampai, items.length, file, user]);
  });
  return { video: items.length, produk: new Set(items.map(x => x.product_id)).size, akun: new Set(items.map(x => x.username.toLowerCase())).size };
}

// Menghapus data iklan (satu toko, atau semua toko bila shopId kosong). Mengembalikan jumlah baris yang terhapus per jenis.
export async function hapusDataIklan(shopId) {
  const w = shopId ? ' WHERE shop_id=?' : '', p = shopId ? [shopId] : [];
  return tx(async t => { const o = {}; for (const [k, tb] of [['harian', 'ad_spend'], ['materi', 'ad_creatives'], ['video', 'ad_videos'], ['catatan', 'ad_imports']]) o[k] = (await t.run(`DELETE FROM ${tb}${w}`, p)).changes; return o; });
}

// ---------- Laporan ----------
const sumAd = rows => {
  const a = { spend: 0, rev: 0, orders: 0, clicks: 0, impressions: 0 };
  for (const r of rows) { a.spend += N(r.spend); a.rev += N(r.rev); a.orders += N(r.orders); a.clicks += N(r.clicks); a.impressions += N(r.impressions); }
  return a;
};
const metrics = (a, omzetToko, margin) => ({
  biaya: R(a.spend), omzetIklan: R(a.rev), pesanan: a.orders, klik: a.clicks, tayangan: a.impressions, omzetToko: R(omzetToko),
  roas: a.spend > 0 && a.rev > 0 ? a.rev / a.spend : null, biayaPerPesanan: a.spend > 0 && a.orders > 0 ? a.spend / a.orders : null,
  roi: margin != null && a.spend > 0 ? (a.rev * margin - a.spend) / a.spend : null, labaIklan: margin != null && (a.spend > 0 || a.rev > 0) ? R(a.rev * margin - a.spend) : null,
  persenOmzet: omzetToko > 0 && a.spend > 0 ? a.spend / omzetToko : null, porsiOmzetIklan: omzetToko > 0 && a.rev > 0 ? a.rev / omzetToko : null,
});

// Nama produk dibandingkan tanpa tanda baca dan tanpa bagian variasi (" · ...") supaya judul etalase di file iklan cocok dengan nama di pesanan.
const keyName = s => String(s ?? '').split(' · ')[0].toLowerCase().replace(/[^a-z0-9]+/g, '');

// Margin toko sebelum iklan: untung (rumus yang sama dengan halaman Pesanan, tanpa alokasi iklan) / omzet, dari pesanan 30 hari yang untungnya bisa dihitung.
// `produk` = hal yang sama per judul etalase (pesanan berisi beberapa etalase dibagi menurut nilai barangnya).
async function marginToko(L, to) {
  const from = addDays(to, -29);
  const [orders, items, hppRows, rates] = await Promise.all([
    db.all(`SELECT id, shop_id, day, status, pstatus, gross, settled, fee_total, fee_json, commission, commission_ads, COALESCE(is_sample,0) AS is_sample FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ?`, [from, to]),
    db.all(`SELECT i.order_id, i.sku, i.qty, i.name, i.price FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ?`, [from, to]),
    db.all(`SELECT shop_id, sku, hpp FROM products WHERE shop_id IN ${L}`), feeRates(L, to)]);
  const hpp = new Map(hppRows.filter(h => h.hpp != null).map(h => [h.shop_id + '|' + h.sku, h.hpp])), by = new Map(), produk = new Map();
  for (const i of items) (by.get(i.order_id) || by.set(i.order_id, []).get(i.order_id)).push({ sku: i.sku, qty: i.qty, name: i.name, price: N(i.price) });
  let om = 0, un = 0, n = 0;
  for (const o of orders) {
    const its = by.get(o.id) || [], e = economics(o, its, { hpp, rates });
    if (!(e.sell && e.untung != null)) continue;
    om += e.revenue; un += e.untung; n++;
    const nilai = its.reduce((a, i) => a + i.price * i.qty, 0) || 1, share = new Map();
    for (const i of its) share.set(keyName(i.name), (share.get(keyName(i.name)) || 0) + i.price * i.qty / nilai);
    for (const [k, w] of share) { const x = produk.get(k) || produk.set(k, { om: 0, un: 0, n: 0 }).get(k); x.om += e.revenue * w; x.un += e.untung * w; x.n++; }
  }
  return { nilai: n >= 20 && om > 0 ? un / om : null, n, rates, produk };
}
function marginEtalase(produk, judul) {
  const k = keyName(judul); if (!k) return null; let x = produk.get(k);
  if (!x && k.length >= 40) for (const [kk, v] of produk) { const [a, b] = kk.length < k.length ? [kk, k] : [k, kk]; if (a.length >= 40 && a.length / b.length >= 0.85 && b.startsWith(a)) { x = v; break; } }   // judul terpotong di salah satu sisi
  return x && x.n >= 15 && x.om > 0 ? { margin: x.un / x.om, n: x.n } : null;
}

const MIN_BIAYA = 10000, MIN_KLIK = 50, MIN_PESANAN_VONIS = 10;
const dec = v => v.toFixed(1).replace('.', ','), num0 = v => Math.round(v).toLocaleString('id-ID');
// Penilaian satu video: dibandingkan dengan ROAS rata-rata etalase produknya sendiri (bukan seluruh toko) dan, bila ada, titik impasnya.
function nilaiVideo(v, avg, impas) {
  if (v.spend < MIN_BIAYA && v.clicks < MIN_KLIK) return ['data-sedikit', `biaya < Rp ${num0(MIN_BIAYA)} dan klik < ${MIN_KLIK}: belum dinilai`];
  if (v.orders === 0) return ['boros', `${v.spend > 0 ? 'Rp ' + num0(v.spend) + ' biaya, ' : ''}${num0(v.clicks)} klik, tanpa pesanan`];
  const roas = v.spend > 0 ? v.revenue / v.spend : null; if (roas == null) return ['rata-rata', ''];
  if (impas && roas < impas) return ['rugi', `ROAS ${dec(roas)}x di bawah titik impas ${dec(impas)}x`];
  if (avg && roas >= avg * 1.25 && v.orders >= 3) return ['unggul', `ROAS ${dec(roas)}x, ≥ 1,25× rata-rata produk (${dec(avg)}x)`];
  if (avg && roas <= avg * 0.75) return ['bawah', `ROAS ${dec(roas)}x, ≤ 0,75× rata-rata produk (${dec(avg)}x)`];
  return ['rata-rata', ''];
}
function vonisProduk(p) {
  if (p.biaya <= 0) return ['pantau', 'Belum ada biaya'];
  if (p.margin == null) return ['pantau', 'Margin belum bisa dihitung (modal produk atau data pencairan belum cukup)'];
  if (p.margin <= 0) return ['rugi', 'Margin produk ≤ 0: iklan pasti rugi'];
  if (p.pesanan === 0) return ['pantau', 'Belum ada pesanan dari iklan'];
  if (p.pesanan < MIN_PESANAN_VONIS) return ['pantau', `Data masih sedikit (${p.pesanan} pesanan): belum dinilai`];
  if (p.roas >= p.roasImpas * 1.5) return ['untung', 'Untung. Boleh tambah anggaran'];
  if (p.roas < p.roasImpas) return ['rugi', 'Di bawah titik impas. Kurangi atau hentikan iklan'];
  return ['pantau', 'Untung tipis, terus dipantau'];
}

// Memuat semua video toko, menilainya, dan menyusun ringkasan per produk, kreator, jenis akun, corong, dan daftar tindakan.
async function muatMateri(L, mg) {
  const raw = await db.all(`SELECT video_id, product_id, title, username, product_name, auth_type, auth_status, posted, spend, revenue, orders, impressions, clicks, view2, view6, auto_made FROM ad_videos WHERE shop_id IN ${L}`);
  if (!raw.length) return null;
  const V = raw.map(r => ({ id: r.video_id, pid: r.product_id, judul: r.title, akun: r.username, produk: r.product_name, jenis: r.auth_type, statusOtor: r.auth_status, posted: r.posted, spend: N(r.spend), revenue: N(r.revenue), orders: N(r.orders), impressions: N(r.impressions), clicks: N(r.clicks), view2: r.view2, view6: r.view6, auto: !!r.auto_made }));
  const totSpend = V.reduce((s, v) => s + v.spend, 0), totRev = V.reduce((s, v) => s + v.revenue, 0), totOrd = V.reduce((s, v) => s + v.orders, 0), totClk = V.reduce((s, v) => s + v.clicks, 0), totImp = V.reduce((s, v) => s + v.impressions, 0);
  // per etalase produk
  const PM = new Map();
  for (const v of V) {
    const k = v.pid || 'n:' + keyName(v.produk), p = PM.get(k) || PM.set(k, { pid: v.pid, nama: v.produk || '(tanpa nama produk)', video: 0, biaya: 0, omzet: 0, pesanan: 0, klik: 0, tayang: 0 }).get(k);
    p.video++; p.biaya += v.spend; p.omzet += v.revenue; p.pesanan += v.orders; p.klik += v.clicks; p.tayang += v.impressions; v._k = k;
  }
  for (const p of PM.values()) {
    const m = marginEtalase(mg.produk, p.nama); p.margin = m ? m.margin : mg.nilai; p.marginSumber = m ? 'produk' : mg.nilai != null ? 'toko' : null; p.marginN = m ? m.n : mg.n;
    p.roas = p.biaya > 0 && p.omzet > 0 ? p.omzet / p.biaya : (p.biaya > 0 ? 0 : null); p.roasImpas = p.margin > 0 ? 1 / p.margin : null;
    p.labaEst = p.margin != null ? R(p.omzet * p.margin - p.biaya) : null; p.biayaPerPesanan = p.pesanan > 0 ? p.biaya / p.pesanan : null;
    p.porsiBiaya = totSpend > 0 ? p.biaya / totSpend : 0; p.porsiOmzet = totRev > 0 ? p.omzet / totRev : 0; [p.vonis, p.vonisTeks] = vonisProduk(p);
  }
  // penilaian per video
  const rows = V.map(v => {
    const p = PM.get(v._k), [label, alasan] = nilaiVideo(v, p.roas, p.roasImpas);
    return { id: v.id, pid: v.pid, produk: v.produk, judul: v.judul, akun: v.akun, jenis: v.jenis, posted: v.posted, auto: v.auto, biaya: R(v.spend), omzet: R(v.revenue), pesanan: v.orders, klik: v.clicks, tayang: v.impressions,
      roas: v.spend > 0 ? v.revenue / v.spend : null, ctr: v.impressions > 0 ? v.clicks / v.impressions : null, cvr: v.clicks > 0 ? v.orders / v.clicks : null, cpc: v.clicks > 0 && v.spend > 0 ? v.spend / v.clicks : null,
      biayaPerPesanan: v.orders > 0 ? v.spend / v.orders : null, hook2: v.view2, hook6: v.view6, porsiBiaya: totSpend > 0 ? v.spend / totSpend : 0, label, alasan, impas: p.roasImpas, margin: p.margin };
  });
  // ringkasan per label
  const segmen = {}; for (const l of ['unggul', 'rata-rata', 'bawah', 'rugi', 'boros', 'data-sedikit']) segmen[l] = { n: 0, biaya: 0, omzet: 0, pesanan: 0 };
  for (const r of rows) { const s = segmen[r.label]; s.n++; s.biaya += r.biaya; s.omzet += r.omzet; s.pesanan += r.pesanan; }
  // kreator / akun
  const KM = new Map();
  for (const v of V) { const k = (v.akun || '(tanpa akun)').toLowerCase(), a = KM.get(k) || KM.set(k, { akun: v.akun || '(tanpa akun)', video: 0, biaya: 0, omzet: 0, pesanan: 0, jenis: new Map() }).get(k); a.video++; a.biaya += v.spend; a.omzet += v.revenue; a.pesanan += v.orders; a.jenis.set(v.jenis, (a.jenis.get(v.jenis) || 0) + v.spend + 1); }
  const known = new Map((await db.all(`SELECT id, name, lower(ltrim(handle,'@')) AS h FROM creators WHERE handle IS NOT NULL`)).map(c => [c.h, c]));
  const kreator = [...KM.entries()].map(([k, a]) => ({ akun: a.akun, video: a.video, biaya: R(a.biaya), omzet: R(a.omzet), pesanan: a.pesanan, roas: a.biaya > 0 && a.omzet > 0 ? a.omzet / a.biaya : (a.biaya > 0 ? 0 : null),
    jenis: [...a.jenis.entries()].sort((x, y) => y[1] - x[1])[0][0] || '', terdaftar: known.has(k) ? known.get(k).name : null })).sort((a, b) => b.omzet - a.omzet);
  // jenis akun / otorisasi
  const OM = new Map();
  for (const v of V) { const k = v.jenis || '(tanpa keterangan)', o = OM.get(k) || OM.set(k, { jenis: k, video: 0, biaya: 0, omzet: 0, pesanan: 0 }).get(k); o.video++; o.biaya += v.spend; o.omzet += v.revenue; o.pesanan += v.orders; }
  const otorisasi = [...OM.values()].map(o => ({ ...o, biaya: R(o.biaya), omzet: R(o.omzet), roas: o.biaya > 0 && o.omzet > 0 ? o.omzet / o.biaya : (o.biaya > 0 ? 0 : null) })).sort((a, b) => b.biaya - a.biaya);
  // pemusatan
  const byOmzet = [...rows].sort((a, b) => b.omzet - a.omzet), share = n => (totRev > 0 ? byOmzet.slice(0, n).reduce((s, r) => s + r.omzet, 0) / totRev : null);
  const wAvg = (f, w) => { let a = 0, b = 0; for (const v of V) if (v[f] != null) { a += v[f] * v[w]; b += v[w]; } return b > 0 ? a / b : null; };
  const top5Akun = totRev > 0 ? kreator.slice(0, 5).reduce((s, k) => s + k.omzet, 0) / totRev : null;
  const auto = V.filter(v => v.auto), autoSum = auto.reduce((s, v) => ({ video: s.video + 1, biaya: s.biaya + v.spend, omzet: s.omzet + v.revenue, pesanan: s.pesanan + v.orders }), { video: 0, biaya: 0, omzet: 0, pesanan: 0 });
  const avgAll = totSpend > 0 ? totRev / totSpend : null;
  // daftar tindakan
  const terbaik = byOmzet.filter(r => r.omzet > 0).slice(0, 8);
  const potensi = rows.filter(r => r.biaya >= MIN_BIAYA && r.pesanan >= 3 && r.porsiBiaya < 0.01 && r.roas != null && avgAll && r.roas >= avgAll * 1.5 && (r.label === 'unggul' || r.label === 'rata-rata')).sort((a, b) => b.roas - a.roas).slice(0, 6);   // biaya sangat kecil dengan ROAS ratusan kali hanyalah derau, jadi hanya video yang sudah cukup data
  const tinjau = rows.filter(r => r.label === 'boros' || r.label === 'rugi' || (r.label === 'bawah' && r.porsiBiaya >= 0.01)).sort((a, b) => b.biaya - a.biaya).slice(0, 8);
  const produk = [...PM.values()].filter(p => p.biaya > 0).sort((a, b) => b.biaya - a.biaya).map(p => ({ ...p, biaya: R(p.biaya), omzet: R(p.omzet), labaEst: p.labaEst }));
  return {
    rows,
    ringkas: { video: V.length, denganBiaya: V.filter(v => v.spend > 0).length, denganPesanan: V.filter(v => v.orders > 0).length, biaya: R(totSpend), omzet: R(totRev), pesanan: totOrd, roas: avgAll, biayaPerPesanan: totOrd > 0 ? totSpend / totOrd : null,
      top10Omzet: share(10), top50Omzet: share(50), akun: kreator.length, akunDenganPesanan: kreator.filter(k => k.pesanan > 0).length, top5AkunOmzet: top5Akun, auto: { ...autoSum, biaya: R(autoSum.biaya), omzet: R(autoSum.omzet) }, produkTanpaBiaya: [...PM.values()].filter(p => p.biaya <= 0).length },
    produk, kreator: kreator.slice(0, 15), otorisasi,
    corong: { tayang: totImp, klik: totClk, pesanan: totOrd, ctr: totImp > 0 ? totClk / totImp : null, cvr: totClk > 0 ? totOrd / totClk : null, cpm: totImp > 0 ? totSpend / totImp * 1000 : null, cpc: totClk > 0 ? totSpend / totClk : null, hook2: wAvg('view2', 'impressions'), hook6: wAvg('view6', 'impressions') },
    segmen: Object.fromEntries(Object.entries(segmen).map(([k, s]) => [k, { ...s, biaya: R(s.biaya), omzet: R(s.omzet) }])), daftar: { terbaik, potensi, tinjau },
    batas: { biaya: MIN_BIAYA, klik: MIN_KLIK, pesananVonis: MIN_PESANAN_VONIS },
  };
}

// Biaya/omzet/pesanan iklan tingkat toko dalam satu rentang (sama dengan KPI: angka tingkat-toko bila ada, kalau tidak jumlah per produk).
const AD_DAY = `SELECT day, COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend,
    COALESCE(NULLIF(MAX(CASE WHEN sku='' THEN ad_revenue END),0), SUM(CASE WHEN sku!='' THEN ad_revenue END), 0) AS rev,
    COALESCE(MAX(CASE WHEN sku='' THEN orders END), SUM(orders), 0) AS orders, COALESCE(MAX(CASE WHEN sku='' THEN clicks END), SUM(clicks), 0) AS clicks, COALESCE(MAX(CASE WHEN sku='' THEN impressions END), SUM(impressions), 0) AS impressions
  FROM ad_spend WHERE shop_id IN %L AND day BETWEEN ? AND ? GROUP BY shop_id, day`;

export async function iklanReport(f) {
  const ids = await shopIds(f), L = inList(ids), t = today(), W = [f.from, f.to];
  const n = eachDay(f.from, f.to).length, pTo = addDays(f.from, -1), pFrom = addDays(pTo, -(n - 1)), lo = [f.from, pFrom, addDays(t, -89)].sort()[0], hi = f.to > t ? f.to : t;
  const [base, mg, perDay, omzetDay, kre, meta, awal] = await Promise.all([
    adsReport(f), marginToko(L, t),
    db.all(AD_DAY.replace('%L', L), [lo, hi]),
    db.all(`SELECT day, SUM(gross) AS omzet FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND ${SELL()} GROUP BY day`, [lo, hi]),
    db.all(`SELECT campaign, creative, SUM(spend) AS spend, SUM(impressions) AS impressions, SUM(clicks) AS clicks, SUM(orders) AS orders, SUM(revenue) AS rev, COUNT(DISTINCT day)::int AS hari FROM ad_creatives WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY campaign, creative`, W),
    db.all(`SELECT DISTINCT ON (kind) kind, day_from, day_to, n_rows, file, at FROM ad_imports WHERE shop_id IN ${L} ORDER BY kind, id DESC`),
    db.get(`SELECT MIN(day) AS d FROM orders WHERE shop_id IN ${L}`),
  ]);
  // Perbandingan dengan omzet toko hanya masuk akal bila pesanan toko tersimpan sejak awal periode (riwayat pesanan baru mulai dari sinkron pertama).
  const lengkap = a => !!awal?.d && a >= awal.d;
  const omzetBy = new Map(omzetDay.map(r => [r.day, N(r.omzet)])), adBy = new Map(perDay.map(r => [r.day, r]));
  const adIn = (a, b) => perDay.filter(r => r.day >= a && r.day <= b), omzetIn = (a, b) => [...omzetBy].filter(([d]) => d >= a && d <= b).reduce((s, [, v]) => s + v, 0);
  const win = (label, a, b) => ({ label, dari: a, sampai: b, ...metrics(sumAd(adIn(a, b)), lengkap(a) ? omzetIn(a, b) : null, mg.nilai) });
  const periode = [win('Hari ini', t, t), win('Kemarin', addDays(t, -1), addDays(t, -1)), win('7 hari', addDays(t, -6), t), win('30 hari', addDays(t, -29), t), win('3 bulan', addDays(t, -89), t)];
  const pilih = metrics(sumAd(adIn(f.from, f.to)), lengkap(f.from) ? omzetIn(f.from, f.to) : null, mg.nilai), sebelumnya = metrics(sumAd(adIn(pFrom, pTo)), lengkap(pFrom) ? omzetIn(pFrom, pTo) : null, mg.nilai);
  const adaSebelumnya = sebelumnya.biaya > 0 || sebelumnya.omzetIklan > 0;
  const delta = adaSebelumnya ? { biaya: fr(pilih.biaya, sebelumnya.biaya), omzetIklan: fr(pilih.omzetIklan, sebelumnya.omzetIklan), pesanan: fr(pilih.pesanan, sebelumnya.pesanan), roas: fr(pilih.roas, sebelumnya.roas), biayaPerPesanan: fr(pilih.biayaPerPesanan, sebelumnya.biayaPerPesanan) } : null;
  // Materi lama (ad_creatives, per hari): dibandingkan dengan rata-rata tertimbang SEMUA materi pada periode yang sama; materi dengan porsi biaya < 3% tidak dinilai (terlalu sedikit data).
  const totSpend = kre.reduce((s, r) => s + N(r.spend), 0), totRev = kre.reduce((s, r) => s + N(r.rev), 0), roas0 = totSpend > 0 ? totRev / totSpend : null;
  const kreatif = kre.map(r => {
    const spend = N(r.spend), rev = N(r.rev), orders = N(r.orders), clicks = N(r.clicks), imp = N(r.impressions), roas = spend > 0 && rev > 0 ? rev / spend : (spend > 0 ? 0 : null), porsi = totSpend > 0 ? spend / totSpend : 0;
    let label = 'rata-rata', alasan = '';
    if (porsi < 0.03) { label = 'data-sedikit'; alasan = 'porsi biaya < 3%: belum dinilai'; }
    else if (clicks >= 50 && orders === 0) { label = 'lemah'; alasan = `${num0(clicks)} klik tanpa pesanan`; }
    else if (roas0 && roas != null && roas >= roas0 * 1.25) { label = 'unggul'; alasan = `ROAS ${dec(roas)}x, ≥ 1,25× rata-rata (${dec(roas0)}x)`; }
    else if (roas0 && roas != null && roas <= roas0 * 0.75) { label = 'lemah'; alasan = `ROAS ${dec(roas)}x, ≤ 0,75× rata-rata (${dec(roas0)}x)`; }
    return { campaign: r.campaign, creative: r.creative, biaya: R(spend), omzetIklan: R(rev), pesanan: orders, klik: clicks, tayangan: imp, hari: r.hari, ctr: imp > 0 ? clicks / imp : null, cpc: clicks > 0 ? spend / clicks : null, cvr: clicks > 0 ? orders / clicks : null,
      biayaPerPesanan: orders > 0 ? spend / orders : null, roas, porsiBiaya: porsi, label, alasan };
  }).sort((a, b) => b.biaya - a.biaya);
  // Titik impas per produk (data per SKU yang dicatat manual) dengan biaya platform NYATA (rata-rata pesanan cair), bukan angka tebakan.
  const fr0 = mg.rates, products = base.products.map(p => {
    if (!fr0 || p.hpp == null || !p.price) return { ...p, breakEven: null, verdict: 'pantau', verdictText: !fr0 ? 'Belum cukup data biaya untuk menilai' : 'Modal produk belum diisi', hppKosong: p.hpp == null };
    const unit = p.price * (1 - fr0.other) - fr0.ship - p.hpp, be = unit > 0 ? p.price / unit : null;
    let verdict = 'pantau', text = 'Cukup, terus dipantau';
    if (be == null) { verdict = 'rugi'; text = 'Modal + biaya terlalu tinggi, iklan pasti rugi'; }
    else if (p.roas != null && p.roas >= be * 1.5) { verdict = 'untung'; text = 'Untung. Boleh tambah anggaran'; }
    else if (p.roas != null && p.roas < be) { verdict = 'rugi'; text = 'Rugi. Kurangi atau hentikan iklan'; }
    return { ...p, breakEven: be, verdict, verdictText: text };
  });
  // Grafik harian memakai definisi yang SAMA dengan KPI: ROAS = omzet iklan / biaya iklan (bukan omzet seluruh toko / biaya iklan)
  const daily = eachDay(f.from, f.to).map(d => { const r = adBy.get(d), sp = r ? N(r.spend) : 0, rv = r ? N(r.rev) : 0; return { day: d, iklan: sp, omzetIklan: rv, pesanan: r ? N(r.orders) : 0, omzet: omzetBy.get(d) || 0, roas: sp > 0 && rv > 0 ? rv / sp : null }; });
  const adaData = (await db.get(`SELECT 1 AS x FROM ad_spend WHERE shop_id IN ${L} AND spend > 0 LIMIT 1`)) != null;
  // Materi video (data per periode file) + cakupannya terhadap total harian pada periode yang sama
  const materi = await muatMateri(L, mg), mv = meta.find(x => x.kind === 'video'), mh = meta.find(x => x.kind === 'harian');
  let cakupan = null;
  if (materi && mv?.day_from && mv?.day_to) { const h = sumAd(await db.all(AD_DAY.replace('%L', L), [mv.day_from, mv.day_to])); cakupan = { biayaHarian: R(h.spend), omzetHarian: R(h.rev), pesananHarian: h.orders, persenBiaya: h.spend > 0 ? materi.ringkas.biaya / h.spend : null, persenOmzet: h.rev > 0 ? materi.ringkas.omzet / h.rev : null }; }
  const { rows: _semua, ...materiOut } = materi || {};
  return { ...base, products, adaData, awalPesanan: awal?.d || null, omzetTokoLengkap: lengkap(f.from), pilih: { dari: f.from, sampai: f.to, ...pilih }, sebelumnya: { dari: pFrom, sampai: pTo, ...sebelumnya }, delta, periode, roasRata: roas0,
    margin: { nilai: mg.nilai, n: mg.n, roasImpas: mg.nilai > 0 ? 1 / mg.nilai : null, biayaPlatform: fr0 ? { persen: fr0.other, ongkirRata: R(fr0.ship), pesanan: fr0.n } : null },
    kreatif: { rows: kreatif, total: { biaya: R(totSpend), omzetIklan: R(totRev), roas: roas0 } }, daily,
    sumber: { harian: mh ? { dari: mh.day_from, sampai: mh.day_to, baris: mh.n_rows, file: mh.file, at: mh.at } : null, video: mv ? { dari: mv.day_from, sampai: mv.day_to, baris: mv.n_rows, file: mv.file, at: mv.at } : null },
    materi: materi ? { ...materiOut, cakupan } : null };
}

// Daftar video (tabel yang bisa diurutkan, disaring, dan dibagi halaman). Tidak mengikuti filter tanggal: data video adalah gambaran satu periode file.
const SORT = { biaya: 'biaya', omzet: 'omzet', pesanan: 'pesanan', roas: 'roas', klik: 'klik', tayang: 'tayang', ctr: 'ctr', cvr: 'cvr', hook2: 'hook2', posted: 'posted' };
export async function daftarVideo(f, q = {}) {
  const ids = await shopIds(f), L = inList(ids), mg = await marginToko(L, today()), m = await muatMateri(L, mg);
  if (!m) return { total: 0, rows: [], jumlah: 0 };
  const s = String(q.q || '').trim().toLowerCase(), key = SORT[q.sort] || 'omzet', dir = q.dir === 'asc' ? 1 : -1;
  let rows = m.rows;
  if (q.label) rows = rows.filter(r => r.label === q.label);
  if (q.produk) rows = rows.filter(r => (r.pid || '') === q.produk);
  if (q.akun) rows = rows.filter(r => String(r.akun).toLowerCase() === String(q.akun).toLowerCase());
  if (s) rows = rows.filter(r => (r.judul || '').toLowerCase().includes(s) || (r.akun || '').toLowerCase().includes(s) || (r.id || '') === s);
  rows = [...rows].sort((a, b) => { const x = a[key], y = b[key]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * dir || b.biaya - a.biaya; });
  const limit = Math.min(200, Math.max(1, Math.round(Number(q.limit)) || 25)), offset = Math.max(0, Math.round(Number(q.offset)) || 0);
  return { total: rows.length, jumlah: m.rows.length, rows: q.all ? rows : rows.slice(offset, offset + limit), batas: m.batas };
}

// ---------- Per akun / kreator (dipakai halaman Kreator) ----------
// Penilaian akun memakai ambang yang sama dengan video: titik impas dihitung dari etalase video-videonya (berbobot biaya), pembanding = ROAS rata-rata seluruh file.
function nilaiAkun(a, avg) {
  if (a.biaya < MIN_BIAYA && a.klik < MIN_KLIK) return ['data-sedikit', `biaya < Rp ${num0(MIN_BIAYA)} dan klik < ${MIN_KLIK}: belum dinilai`];
  if (a.pesanan === 0) return ['boros', `Rp ${num0(a.biaya)} biaya iklan, ${num0(a.klik)} klik, tanpa pesanan`];
  if (a.impas && a.roas < a.impas) return ['rugi', `ROAS ${dec(a.roas)}x di bawah titik impas ${dec(a.impas)}x`];
  if (a.pesanan < MIN_PESANAN_VONIS) return ['data-sedikit', `${a.pesanan} pesanan: belum cukup untuk dinilai (minimal ${MIN_PESANAN_VONIS})`];
  if (avg && a.roas >= avg * 1.25 && (!a.impas || a.roas >= a.impas * 1.5)) return ['boost', `ROAS ${dec(a.roas)}x, ≥ 1,25× rata-rata file (${dec(avg)}x)${a.impas ? ` dan ≥ 1,5× titik impas (${dec(a.impas)}x)` : ''}`];
  if (avg && a.roas <= avg * 0.75) return ['bawah', `ROAS ${dec(a.roas)}x, ≤ 0,75× rata-rata file (${dec(avg)}x)`];
  return ['rata-rata', ''];
}
export async function iklanPerAkun(f) {
  const ids = await shopIds(f), L = inList(ids), mg = await marginToko(L, today()), m = await muatMateri(L, mg);
  if (!m) return { ada: false, akun: [] };
  const mv = await db.get(`SELECT day_from, day_to FROM ad_imports WHERE kind='video' AND shop_id IN ${L} ORDER BY id DESC LIMIT 1`);
  const A = new Map();
  for (const r of m.rows) {
    const k = String(r.akun || '(tanpa akun)').toLowerCase().replace(/^@/, ''), a = A.get(k) || A.set(k, { akun: r.akun || '(tanpa akun)', jenis: new Map(), video: 0, biaya: 0, omzet: 0, pesanan: 0, klik: 0, tayang: 0, impasB: 0, impasD: 0, laba: 0, labaN: 0, label: {}, produk: new Map(), top: null }).get(k);
    a.video++; a.biaya += r.biaya; a.omzet += r.omzet; a.pesanan += r.pesanan; a.klik += r.klik; a.tayang += r.tayang; a.jenis.set(r.jenis || '', (a.jenis.get(r.jenis || '') || 0) + r.biaya);
    if (r.impas) { a.impasB += r.biaya * r.impas; a.impasD += r.biaya; }
    if (r.margin != null) { a.laba += r.omzet * r.margin - r.biaya; a.labaN++; }
    a.label[r.label] = (a.label[r.label] || 0) + 1; a.produk.set(r.produk || '', (a.produk.get(r.produk || '') || 0) + r.biaya);
    if (!a.top || r.omzet > a.top.omzet) a.top = { judul: r.judul, omzet: r.omzet, roas: r.roas, pesanan: r.pesanan };
  }
  const avg = m.ringkas.roas, akun = [...A.values()].map(a => {
    const roas = a.biaya > 0 ? a.omzet / a.biaya : null, impas = a.impasD > 0 ? a.impasB / a.impasD : null, x = { ...a, roas, impas };
    const [label, alasan] = nilaiAkun(x, avg), top = (e) => [...e.entries()].sort((p, q) => q[1] - p[1])[0]?.[0] || '';
    return { akun: a.akun, jenis: top(a.jenis), video: a.video, biaya: R(a.biaya), omzet: R(a.omzet), pesanan: a.pesanan, klik: a.klik, tayang: a.tayang, roas, impas, labaEst: a.labaN === a.video ? R(a.laba) : null,
      biayaPerPesanan: a.pesanan > 0 ? a.biaya / a.pesanan : null, label, alasan, videoUnggul: a.label.unggul || 0, videoRugi: (a.label.rugi || 0) + (a.label.boros || 0), produk: top(a.produk), top: a.top };
  }).sort((x, y) => y.biaya - x.biaya);
  return { ada: true, periode: mv && mv.day_from && mv.day_to ? { dari: mv.day_from, sampai: mv.day_to } : null, akun, ringkas: { akun: akun.length, biaya: m.ringkas.biaya, omzet: m.ringkas.omzet, pesanan: m.ringkas.pesanan, roas: avg }, batas: m.batas };
}
