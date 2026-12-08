// Analisa harian / periode (hari ini, kemarin, 7 hari, 30 hari, 3 bulan): pesanan, pengunjung, CTR, konversi, GMV, dan untung.
//  - GMV, pesanan, pembeli, pengunjung, tayangan, dilihat: langsung dari analitik TikTok (tabel shop_daily), supaya SAMA dengan Seller Center.
//    Analitik TikTok untuk hari berjalan biasanya belum terbit (tertunda sekitar sehari): hari itu ditandai dan memakai angka aplikasi.
//  - Omzet bersih, biaya, modal, untung: dari pesanan di database dengan rumus yang sama dengan halaman Pesanan (economics()).
//  - CTR = dilihat / tayangan; konversi = pesanan / pengunjung (pengunjung = jumlah pengunjung harian, jadi orang yang sama di hari berbeda dihitung lagi).
import { db } from './db.js';
import { shopIds, inList } from './analytics.js';
import { economics, feeRates } from './pesanan.js';
import { today, addDays, eachDay, daysBetween } from './dates.js';

const R = v => (v == null ? null : Math.round(v));
const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const frac = (cur, prev) => (prev ? (cur - prev) / Math.abs(prev) : null);
const avgFrac = (c, ch, p, ph) => (ch > 0 && ph > 0 ? frac(c / ch, p / ph) : null);
const WIB_H = iso => (new Date(Date.parse(iso)).getUTCHours() + 7) % 24;

async function ttRange(L, from, to) {
  return db.all(`SELECT day, COALESCE(SUM(gmv),0) AS gmv, COALESCE(SUM(orders),0)::int AS orders, COALESCE(SUM(sku_orders),0)::int AS sku_orders, COALESCE(SUM(units),0)::int AS units, COALESCE(SUM(buyers),0)::int AS buyers,
      COALESCE(SUM(visitors),0)::int AS visitors, COALESCE(SUM(impressions),0)::int AS impressions, COALESCE(SUM(page_views),0)::int AS page_views, COALESCE(SUM(refunds),0) AS refunds,
      COALESCE(SUM(cancel_returns),0)::int AS cancel_returns, COALESCE(SUM(gmv_live),0) AS gmv_live, COALESCE(SUM(gmv_video),0) AS gmv_video, COALESCE(SUM(gmv_card),0) AS gmv_card
    FROM shop_daily WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY day ORDER BY day`, [from, to]);
}
const tadaTT = r => !!r && (r.gmv > 0 || r.visitors > 0 || r.impressions > 0 || r.orders > 0);
const sumTT = rows => {
  const t = { gmv: 0, orders: 0, sku_orders: 0, units: 0, buyers: 0, visitors: 0, impressions: 0, page_views: 0, refunds: 0, cancel_returns: 0, gmv_live: 0, gmv_video: 0, gmv_card: 0, hari: 0 };
  for (const r of rows) if (tadaTT(r)) { t.hari++; for (const k of Object.keys(t)) if (k !== 'hari') t[k] += Number(r[k]) || 0; }
  return { ...t, ctr: t.impressions ? t.page_views / t.impressions : null, konversi: t.visitors ? t.orders / t.visitors : null, aov: t.orders ? t.gmv / t.orders : null };
};

export async function analisaHarian(f, from, to) {
  to = ok(to) ? to : today(); from = ok(from) ? from : to; if (from > to) from = to; if (daysBetween(from, to) > 119) from = addDays(to, -119);
  const ids = await shopIds({ platform: f.platform, shop: f.shop }), L = inList(ids), len = daysBetween(from, to) + 1, pFrom = addDays(from, -len), pTo = addDays(from, -1);
  const [orders, items, hppRows, adRows, rates, tt, ttPrev] = await Promise.all([
    db.all(`SELECT id, shop_id, day, ordered_at, status, pstatus, gross, settled, fee_total, fee_json, commission, commission_ads, COALESCE(is_sample,0) AS is_sample FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ?`, [from, to]),
    db.all(`SELECT i.order_id, i.sku, i.qty FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ?`, [from, to]),
    db.all(`SELECT shop_id, sku, hpp FROM products WHERE shop_id IN ${L}`),
    db.all(`SELECT shop_id, day, COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day`, [from, to]),
    feeRates(L, to), ttRange(L, from, to), ttRange(L, pFrom, pTo),
  ]);
  const hpp = new Map(hppRows.filter(h => h.hpp != null).map(h => [h.shop_id + '|' + h.sku, h.hpp]));
  const itemsBy = new Map(); for (const i of items) (itemsBy.get(i.order_id) || itemsBy.set(i.order_id, []).get(i.order_id)).push({ sku: i.sku, qty: i.qty });
  const adBy = new Map(adRows.map(a => [a.shop_id + '|' + a.day, a.spend])), dayRev = new Map();
  const isSell = o => !o.is_sample && !['CANCELLED', 'UNPAID'].includes(String(o.pstatus || '').toUpperCase()) && !(o.pstatus == null && o.status === 'batal');
  for (const o of orders) if (isSell(o)) dayRev.set(o.shop_id + '|' + o.day, (dayRev.get(o.shop_id + '|' + o.day) || 0) + o.gross);
  const ctx = { hpp, rates, ad: o => ({ spend: adBy.get(o.shop_id + '|' + o.day) || 0, rev: dayRev.get(o.shop_id + '|' + o.day) || 0 }) };

  const days = new Map(eachDay(from, to).map(d => [d, { day: d, pesananApp: 0, pesananJual: 0, batal: 0, omzet: 0, omzetHit: 0, biaya: 0, modal: 0, iklan: 0, untung: 0, untungDihitung: 0, tanpaModal: 0, estimasi: 0 }]));
  const jam = new Array(24).fill(0);
  for (const o of orders) {
    const d = days.get(o.day); if (!d) continue;
    const e = economics(o, itemsBy.get(o.id) || [], ctx); d.pesananApp++;
    if (e.kat === 'batal') d.batal++;
    if (!e.sell) continue;
    d.pesananJual++; d.omzet += e.revenue; d.iklan += e.iklan; if (o.ordered_at) jam[WIB_H(o.ordered_at)]++;
    if (e.noHpp) d.tanpaModal++; else d.modal += e.modal;
    if (e.biaya != null) d.biaya += e.biaya;
    if (e.untung != null) { d.untung += e.untung; d.untungDihitung++; d.omzetHit += e.revenue; if (!e.aktual) d.estimasi++; }   // omzetHit: dasar margin (hanya pesanan yang untungnya bisa dihitung)
  }
  const ttBy = new Map(tt.map(r => [r.day, r])), hari = [];
  for (const d of days.values()) {
    const r = ttBy.get(d.day), ada = tadaTT(r);
    hari.push({ ...d, omzet: R(d.omzet), biaya: R(d.biaya), modal: R(d.modal), iklan: R(d.iklan), untung: d.untungDihitung ? R(d.untung) : null,
      analitik: ada, gmv: ada ? R(r.gmv) : null, pesananTT: ada ? r.orders : null, pembeli: ada ? r.buyers : null, pengunjung: ada ? r.visitors : null, tayangan: ada ? r.impressions : null, dilihat: ada ? r.page_views : null,
      ctr: ada && r.impressions ? r.page_views / r.impressions : null, konversi: ada && r.visitors ? r.orders / r.visitors : null, batalRetur: ada ? r.cancel_returns : null });
  }
  const T = sumTT(tt), P = sumTT(ttPrev);
  const app = hari.reduce((a, d) => ({ pesananApp: a.pesananApp + d.pesananApp, pesananJual: a.pesananJual + d.pesananJual, batal: a.batal + d.batal, omzet: a.omzet + d.omzet, omzetHit: a.omzetHit + d.omzetHit, biaya: a.biaya + d.biaya, modal: a.modal + d.modal, iklan: a.iklan + d.iklan,
    untung: a.untung + (d.untung || 0), untungDihitung: a.untungDihitung + d.untungDihitung, tanpaModal: a.tanpaModal + d.tanpaModal, estimasi: a.estimasi + d.estimasi }),
    { pesananApp: 0, pesananJual: 0, batal: 0, omzet: 0, omzetHit: 0, biaya: 0, modal: 0, iklan: 0, untung: 0, untungDihitung: 0, tanpaModal: 0, estimasi: 0 });
  const hariTanpaAnalitik = hari.filter(d => !d.analitik).map(d => d.day);
  return {
    from, to, hari: len, harian: hari, rate: rates ? { n: rates.n, persenBiaya: rates.other, ongkirRata: R(rates.ship) } : null, jam,
    tiktok: { ...T, gmv: R(T.gmv), refunds: R(T.refunds), aov: R(T.aov), gmv_live: R(T.gmv_live), gmv_video: R(T.gmv_video), gmv_card: R(T.gmv_card), tersedia: T.hari > 0, hariTanpaAnalitik },
    sebelumnya: { from: pFrom, to: pTo, hari: P.hari, gmv: R(P.gmv), orders: P.orders, visitors: P.visitors, impressions: P.impressions, ctr: P.ctr, konversi: P.konversi, buyers: P.buyers },
    // Hari berjalan belum punya analitik, jadi periode ini bisa punya lebih sedikit hari beranalitik daripada periode sebelumnya: perubahan dihitung dari RATA-RATA PER HARI supaya setara.
    deltaPerHari: T.hari > 0 && P.hari > 0 && T.hari !== P.hari,
    delta: { gmv: avgFrac(T.gmv, T.hari, P.gmv, P.hari), orders: avgFrac(T.orders, T.hari, P.orders, P.hari), visitors: avgFrac(T.visitors, T.hari, P.visitors, P.hari), buyers: avgFrac(T.buyers, T.hari, P.buyers, P.hari), ctrPoin: T.ctr != null && P.ctr != null ? T.ctr - P.ctr : null, konversiPoin: T.konversi != null && P.konversi != null ? T.konversi - P.konversi : null },
    app: { ...app, omzet: R(app.omzet), biaya: R(app.biaya), modal: R(app.modal), iklan: R(app.iklan), untung: app.untungDihitung ? R(app.untung) : null, margin: app.untungDihitung && app.omzetHit ? app.untung / app.omzetHit : null,
      tingkatBatal: app.pesananApp ? app.batal / app.pesananApp : null },
  };
}
