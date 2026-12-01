// Iklan: impor laporan iklan (CSV / Excel) dengan pengenalan kolom yang fleksibel, dan laporan per periode (biaya, omzet iklan, pesanan, biaya per pesanan, ROAS, ROI) + analisa materi.
//
// Sumber data: biaya iklan TikTok TIDAK tersedia lewat API toko, jadi datanya masuk dari file ekspor (Ads Manager / Seller Center) atau catatan manual.
// Nama kolom di ekspor TIDAK dijamin sama; karena itu kolom dikenali lewat daftar nama alternatif dan hasil pengenalannya ditampilkan ke pengguna.
//
// Definisi (supaya tidak ambigu):
//   ROAS = omzet iklan / biaya iklan                       (omzet iklan = angka atribusi dari platform, bisa tumpang tindih dengan penjualan organik)
//   ROI  = (omzet iklan x margin - biaya iklan) / biaya iklan   (margin = untung sebelum iklan / omzet, dari pesanan 30 hari yang untungnya bisa dihitung; kosong bila belum cukup data)
//   biaya per pesanan = biaya iklan / jumlah pesanan dari iklan
import { db, tx } from './db.js';
import { shopIds, inList, adsReport } from './analytics.js';
import { economics, feeRates } from './pesanan.js';
import { num, dateStr } from './csv.js';
import { today, addDays, eachDay } from './dates.js';

const norm = s => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const R = v => (v == null || !Number.isFinite(v) ? null : Math.round(v));

// Nama kolom alternatif (sudah dinormalkan: huruf kecil, simbol -> "_"). Urutan = prioritas.
export const ALIAS = {
  day: ['tanggal', 'date', 'day', 'stat_time_day', 'by_day', 'report_date', 'tanggal_laporan', 'waktu', 'time'],
  campaign: ['campaign_name', 'nama_kampanye', 'kampanye', 'campaign', 'nama_campaign'],
  creative: ['ad_name', 'creative_name', 'nama_iklan', 'creative', 'materi', 'materi_iklan', 'nama_materi', 'video_title', 'video_name', 'judul_video', 'ad', 'creative_id', 'video_id'],
  spend: ['cost', 'spend', 'biaya', 'biaya_iklan', 'amount_spent', 'total_cost', 'expense', 'spent'],
  impressions: ['impressions', 'impression', 'tayangan', 'impresi'],
  clicks: ['clicks', 'click', 'klik', 'jumlah_klik'],
  orders: ['orders_sku', 'sku_orders', 'orders', 'pesanan', 'jumlah_pesanan', 'purchases', 'total_orders', 'paid_orders'],
  revenue: ['gross_revenue', 'revenue', 'omzet_iklan', 'ad_revenue', 'gmv', 'total_revenue', 'purchase_value', 'omzet', 'sales', 'total_purchase_value'],
};
const pickCol = (headers, key) => { for (const a of ALIAS[key]) if (headers.includes(a)) return a; return null; };
const serialDay = v => (typeof v === 'number' && v > 20000 && v < 80000 ? new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10) : null);
const toDay = v => serialDay(v) || dateStr(v);
const TOTAL = /^\s*(total|grand total|jumlah|subtotal|sum)\b/i;

// rows: array objek dengan kunci sudah dinormalkan. Mengembalikan item per (hari, kampanye, materi) dan laporan pengenalan kolom.
export function mapRows(rows, { defaultDay } = {}) {
  const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const col = Object.fromEntries(Object.keys(ALIAS).map(k => [k, pickCol(headers, k)]));
  const dikenali = Object.fromEntries(Object.entries(col).filter(([, v]) => v));
  const pakai = new Set(Object.values(dikenali)), tidakDikenali = headers.filter(h => h && !pakai.has(h));
  if (!col.spend) return { error: 'Kolom biaya iklan tidak ditemukan. Judul kolom yang dikenali: ' + ALIAS.spend.join(', ') + '.', dikenali, tidakDikenali, items: [], dilewati: rows.length };
  if (!col.day && !defaultDay) return { error: 'Kolom tanggal tidak ditemukan. Kalau file ini ringkasan satu periode, isi "Tanggal untuk semua baris".', dikenali, tidakDikenali, items: [], dilewati: rows.length };
  const acc = new Map(); let skip = 0, total = 0;
  for (const r of rows) {
    if ((col.campaign || col.creative) && (TOTAL.test(String(r[col.creative] ?? '')) || TOTAL.test(String(r[col.campaign] ?? '')))) { total++; continue; }   // baris "Total" tidak boleh ikut dijumlahkan
    const day = col.day ? toDay(r[col.day]) : defaultDay, spend = num(r[col.spend]);
    if (!day || spend == null || spend < 0) { skip++; continue; }
    const campaign = String(r[col.campaign] ?? '').trim().slice(0, 200), creative = String(r[col.creative] ?? '').trim().slice(0, 200), k = day + '|' + campaign + '|' + creative;
    const a = acc.get(k) || { day, campaign, creative, spend: 0, impressions: 0, clicks: 0, orders: 0, revenue: 0 };
    a.spend += spend; for (const [f, c] of [['impressions', col.impressions], ['clicks', col.clicks], ['orders', col.orders], ['revenue', col.revenue]]) if (c) a[f] += Math.max(0, num(r[c]) || 0);
    acc.set(k, a);
  }
  return { items: [...acc.values()], dilewati: skip, barisTotalDiabaikan: total, dikenali, tidakDikenali };
}

// Mencari tabel di lembar Excel: baris judul = baris (dalam 15 baris pertama) dengan kolom biaya dan paling banyak kolom dikenali.
export function sheetsToObjects(sheets) {
  let best = null;
  for (const sh of sheets) {
    for (let i = 0; i < Math.min(15, sh.rows.length); i++) {
      const hs = (sh.rows[i] || []).map(norm); if (!hs.some(h => ALIAS.spend.includes(h))) continue;
      const score = Object.keys(ALIAS).filter(k => pickCol(hs, k)).length;
      if (!best || score > best.score) best = { score, sh, i, hs };
    }
  }
  if (!best) return [];
  return best.sh.rows.slice(best.i + 1).filter(r => r.some(c => c !== '' && c != null)).map(r => Object.fromEntries(best.hs.map((h, j) => [h || 'kolom_' + j, r[j] ?? ''])));
}

// Menyimpan hasil pemetaan. Baris tingkat-materi masuk ad_creatives lalu total harian ad_spend(sku='') dihitung ulang dari situ;
// baris tanpa kampanye/materi (total harian) langsung ke ad_spend. Impor ulang file yang sama menimpa, tidak menggandakan.
export async function importIklan(shopId, items) {
  const cre = items.filter(x => x.campaign || x.creative), tot = items.filter(x => !x.campaign && !x.creative), days = [...new Set(cre.map(x => x.day))];
  await tx(async t => {
    for (const x of tot) await t.run(`INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,orders,impressions,clicks,source) VALUES(?,?,'',?,?,?,?,?,'file')
      ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue, orders=excluded.orders, impressions=excluded.impressions, clicks=excluded.clicks, source='file'`, [shopId, x.day, x.spend, x.revenue, Math.round(x.orders), Math.round(x.impressions), Math.round(x.clicks)]);
    for (const x of cre) await t.run(`INSERT INTO ad_creatives(shop_id,day,campaign,creative,spend,impressions,clicks,orders,revenue) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(shop_id,day,campaign,creative) DO UPDATE SET spend=excluded.spend, impressions=excluded.impressions, clicks=excluded.clicks, orders=excluded.orders, revenue=excluded.revenue`, [shopId, x.day, x.campaign, x.creative, x.spend, Math.round(x.impressions), Math.round(x.clicks), Math.round(x.orders), x.revenue]);
    if (days.length) await t.run(`INSERT INTO ad_spend(shop_id,day,sku,spend,ad_revenue,orders,impressions,clicks,source)
      SELECT shop_id, day, '', SUM(spend), SUM(revenue), SUM(orders), SUM(impressions), SUM(clicks), 'file' FROM ad_creatives WHERE shop_id=? AND day = ANY(?::text[]) GROUP BY shop_id, day
      ON CONFLICT(shop_id,day,sku) DO UPDATE SET spend=excluded.spend, ad_revenue=excluded.ad_revenue, orders=excluded.orders, impressions=excluded.impressions, clicks=excluded.clicks, source='file'`, [shopId, days]);
  });
  return { hari: new Set(items.map(x => x.day)).size, baris: items.length, tingkatMateri: cre.length };
}

// ---------- Laporan ----------
const sumAd = rows => {
  const a = { spend: 0, rev: 0, orders: 0, clicks: 0, impressions: 0 };
  for (const r of rows) { a.spend += Number(r.spend) || 0; a.rev += Number(r.rev) || 0; a.orders += Number(r.orders) || 0; a.clicks += Number(r.clicks) || 0; a.impressions += Number(r.impressions) || 0; }
  return a;
};
const metrics = (a, omzetToko, margin) => ({
  biaya: R(a.spend), omzetIklan: R(a.rev), pesanan: a.orders, klik: a.clicks, tayangan: a.impressions, omzetToko: R(omzetToko),
  roas: a.spend > 0 && a.rev > 0 ? a.rev / a.spend : null, biayaPerPesanan: a.spend > 0 && a.orders > 0 ? a.spend / a.orders : null,
  roi: margin != null && a.spend > 0 ? (a.rev * margin - a.spend) / a.spend : null,
  persenOmzet: omzetToko > 0 && a.spend > 0 ? a.spend / omzetToko : null, porsiOmzetIklan: omzetToko > 0 && a.rev > 0 ? a.rev / omzetToko : null,
});

// Margin toko sebelum iklan: untung (rumus yang sama dengan halaman Pesanan, tanpa alokasi iklan) / omzet, dari pesanan 30 hari yang untungnya bisa dihitung.
async function marginToko(L, to) {
  const from = addDays(to, -29);
  const [orders, items, hppRows, rates] = await Promise.all([
    db.all(`SELECT id, shop_id, day, status, pstatus, gross, settled, fee_total, fee_json, commission, COALESCE(is_sample,0) AS is_sample FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ?`, [from, to]),
    db.all(`SELECT i.order_id, i.sku, i.qty FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ?`, [from, to]),
    db.all(`SELECT shop_id, sku, hpp FROM products WHERE shop_id IN ${L}`), feeRates(L, to)]);
  const hpp = new Map(hppRows.filter(h => h.hpp != null).map(h => [h.shop_id + '|' + h.sku, h.hpp])), by = new Map();
  for (const i of items) (by.get(i.order_id) || by.set(i.order_id, []).get(i.order_id)).push({ sku: i.sku, qty: i.qty });
  let om = 0, un = 0, n = 0;
  for (const o of orders) { const e = economics(o, by.get(o.id) || [], { hpp, rates }); if (e.sell && e.untung != null) { om += e.revenue; un += e.untung; n++; } }
  return { nilai: n >= 20 && om > 0 ? un / om : null, n, rates };
}

export async function iklanReport(f) {
  const ids = await shopIds(f), L = inList(ids), t = today(), W = [f.from, f.to];
  const [base, mg, perDay, omzetDay, kre] = await Promise.all([
    adsReport(f), marginToko(L, t),
    db.all(`SELECT day, COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend,
        COALESCE(NULLIF(MAX(CASE WHEN sku='' THEN ad_revenue END),0), SUM(CASE WHEN sku!='' THEN ad_revenue END), 0) AS rev,
        COALESCE(MAX(CASE WHEN sku='' THEN orders END), SUM(orders), 0) AS orders, COALESCE(MAX(CASE WHEN sku='' THEN clicks END), SUM(clicks), 0) AS clicks, COALESCE(MAX(CASE WHEN sku='' THEN impressions END), SUM(impressions), 0) AS impressions
      FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day`, [addDays(t, -89), t]),
    db.all(`SELECT day, SUM(gross) AS omzet FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND status!='batal' AND COALESCE(is_sample,0)=0 GROUP BY day`, [addDays(t, -89), t]),
    db.all(`SELECT campaign, creative, SUM(spend) AS spend, SUM(impressions) AS impressions, SUM(clicks) AS clicks, SUM(orders) AS orders, SUM(revenue) AS rev, COUNT(DISTINCT day)::int AS hari FROM ad_creatives WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY campaign, creative`, W),
  ]);
  const omzetBy = new Map(omzetDay.map(r => [r.day, Number(r.omzet)])), adIn = (a, b) => perDay.filter(r => r.day >= a && r.day <= b), omzetIn = (a, b) => [...omzetBy].filter(([d]) => d >= a && d <= b).reduce((s, [, v]) => s + v, 0);
  const win = (label, a, b) => ({ label, dari: a, sampai: b, ...metrics(sumAd(adIn(a, b)), omzetIn(a, b), mg.nilai) });
  const periode = [win('Hari ini', t, t), win('Kemarin', addDays(t, -1), addDays(t, -1)), win('7 hari', addDays(t, -6), t), win('30 hari', addDays(t, -29), t), win('3 bulan', addDays(t, -89), t)];
  const pilih = metrics(sumAd(adIn(f.from, f.to)), omzetIn(f.from, f.to), mg.nilai);
  // Materi: dibandingkan dengan rata-rata tertimbang SEMUA materi pada periode yang sama; materi dengan porsi biaya < 3% tidak dinilai (terlalu sedikit data).
  const totSpend = kre.reduce((s, r) => s + Number(r.spend), 0), totRev = kre.reduce((s, r) => s + Number(r.rev), 0), roas0 = totSpend > 0 ? totRev / totSpend : null;
  const kreatif = kre.map(r => {
    const spend = Number(r.spend), rev = Number(r.rev), orders = Number(r.orders), clicks = Number(r.clicks), imp = Number(r.impressions), roas = spend > 0 && rev > 0 ? rev / spend : (spend > 0 ? 0 : null), porsi = totSpend > 0 ? spend / totSpend : 0;
    let label = 'rata-rata', alasan = '';
    if (porsi < 0.03) { label = 'data-sedikit'; alasan = 'porsi biaya < 3%: belum dinilai'; }
    else if (clicks >= 50 && orders === 0) { label = 'lemah'; alasan = `${num0(clicks)} klik tanpa pesanan`; }
    else if (roas0 && roas != null && roas >= roas0 * 1.25) { label = 'unggul'; alasan = `ROAS ${dec(roas)}x, ≥ 1,25× rata-rata (${dec(roas0)}x)`; }
    else if (roas0 && roas != null && roas <= roas0 * 0.75) { label = 'lemah'; alasan = `ROAS ${dec(roas)}x, ≤ 0,75× rata-rata (${dec(roas0)}x)`; }
    return { campaign: r.campaign, creative: r.creative, biaya: R(spend), omzetIklan: R(rev), pesanan: orders, klik: clicks, tayangan: imp, hari: r.hari, ctr: imp > 0 ? clicks / imp : null, cpc: clicks > 0 ? spend / clicks : null, cvr: clicks > 0 ? orders / clicks : null,
      biayaPerPesanan: orders > 0 ? spend / orders : null, roas, porsiBiaya: porsi, label, alasan };
  }).sort((a, b) => b.biaya - a.biaya);
  // Titik impas per produk dengan biaya platform NYATA (rata-rata pesanan cair), bukan angka tebakan.
  const fr = mg.rates, products = base.products.map(p => {
    if (!fr || p.hpp == null || !p.price) return { ...p, breakEven: null, verdict: 'pantau', verdictText: !fr ? 'Belum cukup data biaya untuk menilai' : 'Modal produk belum diisi', hppKosong: p.hpp == null };
    const unit = p.price * (1 - fr.other) - fr.ship - p.hpp, be = unit > 0 ? p.price / unit : null;
    let verdict = 'pantau', text = 'Cukup, terus dipantau';
    if (be == null) { verdict = 'rugi'; text = 'Modal + biaya terlalu tinggi, iklan pasti rugi'; }
    else if (p.roas != null && p.roas >= be * 1.5) { verdict = 'untung'; text = 'Untung. Boleh tambah anggaran'; }
    else if (p.roas != null && p.roas < be) { verdict = 'rugi'; text = 'Rugi. Kurangi atau hentikan iklan'; }
    return { ...p, breakEven: be, verdict, verdictText: text };
  });
  // Grafik harian memakai definisi yang SAMA dengan KPI: ROAS = omzet iklan / biaya iklan (bukan omzet seluruh toko / biaya iklan)
  const inW = new Map(perDay.filter(r => r.day >= f.from && r.day <= f.to).map(r => [r.day, r]));
  const wide = f.from < addDays(t, -89) ? await db.all(`SELECT day, COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend, COALESCE(NULLIF(MAX(CASE WHEN sku='' THEN ad_revenue END),0), SUM(CASE WHEN sku!='' THEN ad_revenue END), 0) AS rev FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day`, W) : [];
  for (const r of wide) { const k = inW.get(r.day) || { spend: 0, rev: 0 }; inW.set(r.day, { day: r.day, spend: Number(k.spend) + Number(r.spend), rev: Number(k.rev) + Number(r.rev) }); }
  const daily = eachDay(f.from, f.to).map(d => { const r = inW.get(d), sp = r ? Number(r.spend) : 0, rv = r ? Number(r.rev) : 0; return { day: d, iklan: sp, omzet: omzetBy.get(d) || 0, roas: sp > 0 && rv > 0 ? rv / sp : null }; });
  const adaData = perDay.some(r => Number(r.spend) > 0);
  return { ...base, products, adaData, pilih: { dari: f.from, sampai: f.to, ...pilih }, periode, roasRata: roas0,
    margin: { nilai: mg.nilai, n: mg.n, roasImpas: mg.nilai > 0 ? 1 / mg.nilai : null, biayaPlatform: fr ? { persen: fr.other, ongkirRata: R(fr.ship), pesanan: fr.n } : null },
    kreatif: { rows: kreatif, total: { biaya: R(totSpend), omzetIklan: R(totRev), roas: roas0 } }, daily };
}
const dec = v => v.toFixed(1).replace('.', ','), num0 = v => Math.round(v).toLocaleString('id-ID');
