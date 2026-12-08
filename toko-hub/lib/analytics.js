import { db, getSetting } from './db.js';
import { today, addDays, daysBetween, eachDay } from './dates.js';

// ---------- Filter ----------
export function parseFilter(q) {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : today();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : addDays(to, -29);
  return { from, to, platform: ['tiktok', 'shopee'].includes(q.platform) ? q.platform : 'all', shop: Number(q.shop) || 0 };
}
export async function shopIds(f) {
  let sql = 'SELECT id FROM shops WHERE 1=1'; const p = [];
  if (f.platform !== 'all') { sql += ' AND platform=?'; p.push(f.platform); }
  if (f.shop) { sql += ' AND id=?'; p.push(f.shop); }
  return (await db.all(sql, p)).map(r => r.id);
}
export const inList = ids => `(${ids.length ? ids.map(Number).join(',') : 0})`;
// DEFINISI PENJUALAN (satu-satunya, dipakai semua halaman): pesanan yang BUKAN sampel, BUKAN batal, dan BUKAN belum dibayar. Status asli TikTok (pstatus) yang dipakai;
// untuk data tanpa pstatus (impor file Shopee) dipakai status lama. Pesanan batal setelah dibayar tidak ikut, walau sudah ada transaksi pencairan/refund.
export const SELL = a => { const x = a ? a + '.' : ''; return `(COALESCE(${x}is_sample,0)=0 AND COALESCE(${x}pstatus, CASE WHEN ${x}status='batal' THEN 'CANCELLED' ELSE 'X' END) NOT IN ('CANCELLED','UNPAID'))`; };
const pct = (a, b) => (b ? (a - b) / Math.abs(b) : null);

// Biaya iklan per toko per hari: angka tingkat-toko ('' ) bila ada, kalau tidak jumlah per produk
const AD_DAILY = L => `SELECT shop_id, day,
        COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend,
        COALESCE(NULLIF(MAX(CASE WHEN sku='' THEN ad_revenue END),0), SUM(CASE WHEN sku!='' THEN ad_revenue END), 0) AS rev
      FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day`;

// ---------- Total ----------
function adTotals(ids, from, to) {
  return db.get(`SELECT COALESCE(SUM(spend),0) AS spend, COALESCE(SUM(rev),0) AS rev FROM (${AD_DAILY(inList(ids))}) ad`, [from, to]);
}
function sampleCost(ids, from, to, f) {
  // sampel tanpa toko (shop_id NULL) ikut dihitung hanya jika tidak difilter per toko/platform
  const noFilter = f.platform === 'all' && !f.shop;
  return db.get(`SELECT COALESCE(SUM(cost),0) AS c, COUNT(*) AS n FROM samples WHERE sent_day BETWEEN ? AND ? AND (shop_id IN ${inList(ids)} ${noFilter ? 'OR shop_id IS NULL' : ''})`, [from, to]);
}

export async function core(f, ids) {
  ids ??= await shopIds(f);
  const L = inList(ids), W = [f.from, f.to];
  const [ord, cair, hpp, ads, ded, sm, pending, ratio] = await Promise.all([
    db.get(`SELECT COALESCE(SUM(gross),0) AS omzet, COUNT(*) AS n FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND ${SELL()}`, W),
    db.get(`SELECT COALESCE(SUM(settled),0) AS cair, COUNT(*) AS n FROM orders WHERE shop_id IN ${L} AND settled_day BETWEEN ? AND ?`, W),
    db.get(`SELECT COALESCE(SUM(i.qty*p.hpp),0) AS hpp, COALESCE(SUM(CASE WHEN p.hpp IS NULL THEN i.qty ELSE 0 END),0) AS missing
      FROM orders o JOIN order_items i ON i.order_id=o.id
      LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku
      WHERE o.shop_id IN ${L} AND o.settled_day BETWEEN ? AND ?`, W),
    adTotals(ids, f.from, f.to),
    db.get(`SELECT COALESCE(SUM(ad_deduct),0) AS d FROM orders WHERE shop_id IN ${L} AND settled_day BETWEEN ? AND ?`, W),
    sampleCost(ids, f.from, f.to, f),
    db.get(`SELECT COALESCE(SUM(gross),0) AS g, COUNT(*) AS n FROM orders WHERE shop_id IN ${L} AND settled IS NULL AND ${SELL()}`),
    db.get(`SELECT COALESCE(SUM(settled),0) AS s, COALESCE(SUM(gross),0) AS g, COUNT(*)::int AS n FROM orders WHERE shop_id IN ${L} AND settled IS NOT NULL AND day >= ? AND ${SELL()}`, [addDays(today(), -60)]),
  ]);
  // Isi saldo iklan otomatis (Shopee) sudah dipotong dari uang cair. Biaya iklan yang tampil = yang terbesar antara data iklan dan potongan itu;
  // yang mengurangi laba hanya kelebihannya, supaya tidak terhitung dua kali.
  const dd = ded.d, iklan = Math.max(ads.spend, dd), iklanTambahan = Math.max(0, ads.spend - dd);
  return {
    omzet: ord.omzet, pesanan: ord.n, cair: cair.cair, pesananCair: cair.n,
    hpp: hpp.hpp, hppKosong: hpp.missing, iklan, iklanOmzet: ads.rev,
    sampel: sm.c, sampelJumlah: sm.n,
    // Perkiraan belum cair = nilai barang x rasio pencairan NYATA 60 hari terakhir (uang cair / nilai barang pesanan yang sudah cair); kosong bila belum ada >= 20 pesanan cair
    belumCair: ratio.n >= 20 && ratio.g > 0 ? Math.round(pending.g * (ratio.s / ratio.g)) : null, belumCairPesanan: pending.n, rasioCair: ratio.n >= 20 && ratio.g > 0 ? ratio.s / ratio.g : null,
    iklanDipotong: dd, iklanTambahan,
    laba: cair.cair - hpp.hpp - iklanTambahan - sm.c,
    labaTanpaSampel: cair.cair - hpp.hpp - iklanTambahan,
    margin: cair.cair ? (cair.cair - hpp.hpp - iklanTambahan - sm.c) / cair.cair : 0,
    iklanLaporan: ads.spend,
    roas: ads.spend ? ord.omzet / ads.spend : null,
  };
}

export async function series(f, ids) {
  ids ??= await shopIds(f);
  const L = inList(ids), W = [f.from, f.to];
  const days = eachDay(f.from, f.to);
  const m = Object.fromEntries(days.map(d => [d, { day: d, omzet: 0, cair: 0, hpp: 0, iklan: 0, ded: 0, laba: 0 }]));
  const [omzet, cair, hpp, iklan, ded] = await Promise.all([
    db.all(`SELECT day, SUM(gross) AS v FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND ${SELL()} GROUP BY day`, W),
    db.all(`SELECT settled_day AS day, SUM(settled) AS v FROM orders WHERE shop_id IN ${L} AND settled_day BETWEEN ? AND ? GROUP BY settled_day`, W),
    db.all(`SELECT o.settled_day AS day, SUM(i.qty*COALESCE(p.hpp,0)) AS v FROM orders o JOIN order_items i ON i.order_id=o.id LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku WHERE o.shop_id IN ${L} AND o.settled_day BETWEEN ? AND ? GROUP BY o.settled_day`, W),
    db.all(`SELECT day, SUM(spend) AS v FROM (SELECT shop_id, day, COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day) ad GROUP BY day`, W),
    db.all(`SELECT settled_day AS day, SUM(ad_deduct) AS v FROM orders WHERE shop_id IN ${L} AND settled_day BETWEEN ? AND ? GROUP BY settled_day`, W),
  ]);
  for (const r of omzet) m[r.day].omzet = r.v;
  for (const r of cair) m[r.day].cair = r.v;
  for (const r of hpp) m[r.day].hpp = r.v;
  for (const r of iklan) m[r.day].iklan = r.v;
  for (const r of ded) m[r.day].ded = r.v || 0;
  for (const d of days) { const x = m[d]; x.laba = x.cair - x.hpp - Math.max(0, x.iklan - x.ded); x.iklan = Math.max(x.iklan, x.ded); }
  return days.map(d => m[d]);
}

export async function summary(f) {
  const ids = await shopIds(f);
  const len = daysBetween(f.from, f.to) + 1;
  const prevF = { ...f, to: addDays(f.from, -1), from: addDays(f.from, -len) };
  const showPf = f.platform === 'all' && !f.shop;
  const [cur, prev, firstRow, ser, pfs, shops] = await Promise.all([
    core(f, ids), core(prevF, ids),
    db.get(`SELECT MIN(day) AS d FROM orders WHERE shop_id IN ${inList(ids)} AND COALESCE(source,'api')!='file-sebagian'`),
    series(f, ids),
    showPf ? Promise.all(['tiktok', 'shopee'].map(async pf => { const pids = await shopIds({ ...f, platform: pf }); return pids.length ? [pf, await core({ ...f, platform: pf }, pids)] : null; })) : [],
    db.all(`SELECT id, platform, name FROM shops WHERE id IN ${inList(ids)} ORDER BY id`),
  ]);
  // Bandingkan dengan periode sebelumnya hanya jika datanya sudah ada sejak awal periode itu (bukan sekadar sisa pesanan lama)
  const hasPrev = !!firstRow.d && firstRow.d <= prevF.from;
  const delta = {}; for (const k of ['omzet', 'cair', 'laba', 'iklan', 'pesanan']) delta[k] = hasPrev ? pct(cur[k], prev[k]) : null;
  const byPlatform = Object.fromEntries(pfs.filter(Boolean));
  const byShop = await Promise.all(shops.map(async s => ({ ...s, ...(await core({ ...f, shop: s.id }, [s.id])) })));
  return { filter: f, totals: cur, previous: prev, delta, byPlatform, byShop, series: ser, days: len };
}

// ---------- Laba per produk ----------
export async function productReport(f, opt = {}) {
  const incAds = opt.includeAds !== false, incSamples = opt.includeSamples !== false;
  const ids = await shopIds(f), L = inList(ids), W = [f.from, f.to];
  const [rows, skuAds, spendAllR, dedAllR, smp, stock] = await Promise.all([
    db.all(`SELECT o.shop_id, o.settled, i.sku, i.name, i.qty, i.price, p.hpp,
        (SELECT SUM(price*qty) FROM order_items WHERE order_id=o.id) AS tot
      FROM orders o JOIN order_items i ON i.order_id=o.id
      LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku
      WHERE o.shop_id IN ${L} AND o.settled_day BETWEEN ? AND ?`, W),
    db.all(`SELECT sku, SUM(spend) AS s, SUM(ad_revenue) AS r FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND sku!='' GROUP BY sku`, W),
    adTotals(ids, f.from, f.to),
    db.get(`SELECT COALESCE(SUM(ad_deduct),0) AS d FROM orders WHERE shop_id IN ${L} AND settled_day BETWEEN ? AND ?`, W),
    db.all(`SELECT sku, SUM(cost) AS c FROM samples WHERE sent_day BETWEEN ? AND ? AND sku IS NOT NULL GROUP BY sku`, W),
    db.all(`SELECT sku, SUM(stock) AS s, MAX(CASE WHEN stock<=min_stock THEN 1 ELSE 0 END) AS low FROM products WHERE shop_id IN ${L} GROUP BY sku`),
  ]);
  const map = new Map();
  for (const r of rows) {
    let p = map.get(r.sku);
    if (!p) map.set(r.sku, p = { sku: r.sku, name: r.name, qty: 0, omzet: 0, cair: 0, hpp: 0, hppKosongQty: 0, iklan: 0, adRevenue: 0, sampel: 0 });
    const line = r.price * r.qty;
    p.qty += r.qty; p.omzet += line; p.cair += r.tot ? r.settled * line / r.tot : 0;
    if (r.hpp == null) p.hppKosongQty += r.qty; else p.hpp += r.qty * r.hpp;
  }
  // Iklan: yang tercatat per produk + sisa iklan toko dibagi sesuai omzet (perkiraan)
  let attributed = 0;
  for (const a of skuAds) { attributed += a.s; const p = map.get(a.sku); if (p) { p.iklan += a.s; p.adRevenue += a.r; } else attributed -= a.s; }
  const spendAll = spendAllR.spend, dedAll = dedAllR.d;
  const totalSpend = Math.max(spendAll, dedAll), extraRatio = totalSpend ? Math.max(0, spendAll - dedAll) / totalSpend : 0;
  const rest = Math.max(0, totalSpend - attributed);
  const totalOmzet = [...map.values()].reduce((a, p) => a + p.omzet, 0) || 1;
  for (const p of map.values()) p.iklan += rest * p.omzet / totalOmzet;
  for (const s of smp) { const p = map.get(s.sku); if (p) p.sampel = s.c; }
  const st = Object.fromEntries(stock.map(s => [s.sku, s]));
  const out = [...map.values()].map(p => {
    const iklan = incAds ? p.iklan : 0, sampel = incSamples ? p.sampel : 0;
    const laba = p.cair - p.hpp - iklan * extraRatio - sampel;
    return {
      ...p, iklan, sampel, laba,
      margin: p.cair ? laba / p.cair : 0,
      roas: p.iklan ? p.omzet / p.iklan : null,
      stok: st[p.sku]?.s ?? null, stokMenipis: !!st[p.sku]?.low,
      tanpaHpp: p.hppKosongQty > 0,
      rugi: laba < 0,
    };
  });
  out.sort((a, b) => b.cair - a.cair);
  const sum = k => out.reduce((a, p) => a + p[k], 0);
  return { filter: f, rows: out, totals: { cair: sum('cair'), omzet: sum('omzet'), hpp: sum('hpp'), iklan: sum('iklan'), sampel: sum('sampel'), laba: sum('laba'), qty: sum('qty') } };
}

// ---------- Iklan ----------
export async function adsReport(f) {
  const ids = await shopIds(f), L = inList(ids), W = [f.from, f.to];
  const [c, perSku, priceRows, hppRows, shops, ser] = await Promise.all([
    core(f, ids),
    db.all(`SELECT sku, SUM(spend) AS spend, SUM(ad_revenue) AS rev FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? AND sku!='' GROUP BY sku`, W),
    db.all(`SELECT i.sku, AVG(i.price) AS price, MAX(i.name) AS name FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? GROUP BY i.sku`, W),
    db.all(`SELECT sku, AVG(hpp) AS hpp FROM products WHERE shop_id IN ${L} GROUP BY sku`),
    db.all(`SELECT id, name, platform FROM shops WHERE id IN ${L} ORDER BY id`),
    series(f, ids),
  ]);
  const price = Object.fromEntries(priceRows.map(r => [r.sku, r]));
  const hpps = Object.fromEntries(hppRows.map(r => [r.sku, r.hpp]));
  const products = perSku.map(a => {
    const pr = price[a.sku]?.price ?? 0, h = hpps[a.sku];
    const unit = pr * 0.9 - (h ?? pr * 0.6);              // untung per unit sebelum iklan (anggap biaya platform ~10%)
    const breakEven = unit > 0 ? pr / unit : null;
    const roas = a.spend ? a.rev / a.spend : null;
    let verdict = 'pantau', text = 'Cukup, terus dipantau';
    if (breakEven == null) { verdict = 'rugi'; text = 'Modal terlalu tinggi, iklan pasti rugi'; }
    else if (roas != null && roas >= breakEven * 1.5) { verdict = 'untung'; text = 'Untung. Boleh tambah anggaran'; }
    else if (roas != null && roas < breakEven) { verdict = 'rugi'; text = 'Rugi. Kurangi atau hentikan iklan'; }
    return { sku: a.sku, name: price[a.sku]?.name ?? a.sku, spend: a.spend, adRevenue: a.rev, roas, breakEven, verdict, verdictText: text, hppKosong: h == null, price: pr, hpp: h ?? null };
  }).sort((a, b) => b.spend - a.spend);
  const perShop = await Promise.all(shops.map(async s => { const k = await core({ ...f, shop: s.id }, [s.id]); return { ...s, spend: k.iklan, omzet: k.omzet, roas: k.roas }; }));
  const daily = ser.map(d => ({ day: d.day, iklan: d.iklan, omzet: d.omzet, roas: d.iklan ? d.omzet / d.iklan : null }));
  return { filter: f, totals: { iklan: c.iklan, omzet: c.omzet, roas: c.roas, iklanPersenOmzet: c.omzet ? c.iklan / c.omzet : 0, adRevenue: c.iklanOmzet, iklanDipotong: c.iklanDipotong }, products, perShop, daily };
}

// ---------- Kreator ----------
export async function creatorsReport(f) {
  const ids = await shopIds(f), L = inList(ids), W = [f.from, f.to];
  const [base, smpR, allR, perR, un] = await Promise.all([
    db.all('SELECT * FROM creators ORDER BY name'),
    db.all(`SELECT creator_id AS id, COUNT(*) AS n, SUM(cost) AS cost, SUM(CASE WHEN status='sudah_posting' THEN 1 ELSE 0 END) AS posted, SUM(CASE WHEN status='tidak_posting' THEN 1 ELSE 0 END) AS nopost, SUM(CASE WHEN status IN ('dikirim','diterima') THEN 1 ELSE 0 END) AS waiting, MAX(sent_day) AS last_day FROM samples GROUP BY creator_id`),
    db.all(`SELECT creator_id AS id, SUM(gross) AS omzet, SUM(commission + COALESCE(commission_ads,0)) AS kom, COUNT(*) AS n FROM orders WHERE creator_id IS NOT NULL AND ${SELL()} AND shop_id IN ${L} GROUP BY creator_id`),
    db.all(`SELECT creator_id AS id, SUM(gross) AS omzet, SUM(commission + COALESCE(commission_ads,0)) AS kom, COUNT(*) AS n FROM orders WHERE creator_id IS NOT NULL AND ${SELL()} AND shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY creator_id`, W),
    db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(gross),0) AS omzet, COALESCE(SUM(commission + COALESCE(commission_ads,0)),0) AS kom FROM orders WHERE creator_id IS NULL AND commission>0 AND ${SELL()} AND shop_id IN ${L} AND day BETWEEN ? AND ?`, W),
  ]);
  const byId = r => Object.fromEntries(r.map(x => [x.id, x]));
  const smp = byId(smpR), allT = byId(allR), perT = byId(perR);
  const rows = base.map(c => {
    const s = smp[c.id] || {}, a = allT[c.id] || {}, p = perT[c.id] || {};
    const cost = s.cost || 0, omzetAll = a.omzet || 0;
    const perRupiah = cost > 0 ? omzetAll / cost : null;
    let label = 'baru', labelText = 'Belum ada data';
    if (c.status === 'berhenti') { label = 'berhenti'; labelText = 'Tidak dilanjutkan'; }
    else if ((s.n || 0) >= 1) {
      if (omzetAll === 0 && (s.n >= 2 || (s.waiting === 0))) { label = 'rugi'; labelText = 'Sampel sudah keluar, belum ada penjualan'; }
      else if (omzetAll === 0) { label = 'menunggu'; labelText = 'Menunggu posting / penjualan'; }
      else if (perRupiah >= 20) { label = 'bintang'; labelText = 'Sangat menguntungkan'; }
      else if (perRupiah >= 5) { label = 'baik'; labelText = 'Menguntungkan'; }
      else { label = 'pantau'; labelText = 'Hasil masih kecil dibanding modal sampel'; }
    }
    return {
      ...c, sampelJumlah: s.n || 0, sampelBiaya: cost, sudahPosting: s.posted || 0, tidakPosting: s.nopost || 0, menunggu: s.waiting || 0, sampelTerakhir: s.last_day || null,
      omzetTotal: omzetAll, komisiTotal: a.kom || 0, pesananTotal: a.n || 0,
      omzetPeriode: p.omzet || 0, komisiPeriode: p.kom || 0, pesananPeriode: p.n || 0,
      perRupiahHpp: perRupiah, label, labelText,
      persenPosting: (s.n || 0) ? (s.posted || 0) / s.n : null,
    };
  });
  const t = rows.reduce((a, r) => ({ omzet: a.omzet + r.omzetPeriode, komisi: a.komisi + r.komisiPeriode, biayaSampel: a.biayaSampel + r.sampelBiaya, n: a.n + r.sampelJumlah }), { omzet: 0, komisi: 0, biayaSampel: 0, n: 0 });
  return { filter: f, tanpaNama: { pesanan: un.n, omzet: un.omzet, komisi: un.kom }, rows, totals: { ...t, kreator: rows.length, aktif: rows.filter(r => ['aktif', 'sudah_posting'].includes(r.status)).length } };
}

// ---------- Tampilan pesanan realtime (panel di atas Ringkasan) ----------
// Hanya membaca database; datanya diisi webhook TikTok / penyegaran cepat (lihat sync.js). "Hari ini" mengikuti WIB, sama seperti kartu lain.
export async function liveReport(f) {
  const ids = await shopIds({ platform: f.platform, shop: f.shop }), L = inList(ids), day = today();
  const [tot, st, latest, refreshedAt, webhookAt] = await Promise.all([
    db.get(`SELECT COUNT(*)::int AS semua, COUNT(*) FILTER (WHERE ${SELL()})::int AS jual, COALESCE(SUM(gross) FILTER (WHERE ${SELL()}),0) AS omzet,
        COUNT(*) FILTER (WHERE COALESCE(pstatus, CASE WHEN status='batal' THEN 'CANCELLED' ELSE 'X' END)='CANCELLED')::int AS batal,
        COUNT(*) FILTER (WHERE COALESCE(is_sample,0)=1 AND COALESCE(pstatus,'X') NOT IN ('CANCELLED','UNPAID'))::int AS sampel
      FROM orders WHERE shop_id IN ${L} AND day=?`, [day]),
    db.all(`SELECT COALESCE(pstatus, CASE status WHEN 'batal' THEN 'CANCELLED' WHEN 'selesai' THEN 'COMPLETED' WHEN 'dikirim' THEN 'IN_TRANSIT' ELSE 'AWAITING_SHIPMENT' END) AS st, COUNT(*)::int AS n FROM orders WHERE shop_id IN ${L} AND day=? GROUP BY 1`, [day]),
    db.all(`SELECT o.order_no, o.day, o.ordered_at, o.status, o.pstatus, COALESCE(o.is_sample,0) AS is_sample, o.gross, s.name AS shop, s.platform,
              (SELECT json_agg(json_build_object('name', i.name, 'qty', i.qty) ORDER BY i.id) FROM order_items i WHERE i.order_id=o.id) AS items
            FROM orders o JOIN shops s ON s.id=o.shop_id
            WHERE o.shop_id IN ${L} AND o.day >= ?
            ORDER BY COALESCE(o.ordered_at, o.day) DESC, o.id DESC LIMIT 15`, [addDays(day, -1)]),
    getSetting('live_refresh'), getSetting('tiktok_webhook_last'),
  ]);
  // count/omzet = penjualan (definisi SELL); semua/batal/sampel dipakai untuk rekonsiliasi: semua = jumlah pesanan yang juga terlihat di Seller Center TikTok hari itu
  return { today: day, count: tot.jual, omzet: tot.omzet, semua: tot.semua, batal: tot.batal, sampel: tot.sampel, perStatus: Object.fromEntries(st.map(r => [r.st, r.n])), latest, refreshedAt, webhookAt, now: new Date().toISOString() };
}
