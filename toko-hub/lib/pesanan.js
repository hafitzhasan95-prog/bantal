// Laporan Pesanan harian: ringkasan status, pembatalan (pihak + alasan), untung/rugi per pesanan, asal pesanan (afiliator / organik),
// pembeli baru vs repeat, dan tren produk (naik / turun / stabil / hero). Semua angka dari data toko sendiri; asumsi ditandai "estimasi".
//
// Untung/rugi per pesanan:
//   pesanan sudah cair : untung = uang cair (settlement TikTok, sudah dipotong semua biaya) - modal (HPP) - alokasi iklan
//   pesanan belum cair : API TikTok tidak memberi biaya sebelum cair, jadi biaya DIESTIMASI dari rata-rata 60 hari pesanan yang sudah cair
//                        (persen biaya di luar ongkir & komisi kreator, dan ongkir rata-rata per pesanan) + komisi kreator yang diketahui dari data afiliasi.
//   tanpa modal (HPP)  : untung tidak dihitung (bukan ditebak) dan diberi tahu.
import { db, getSetting } from './db.js';
import { shopIds, inList, SELL } from './analytics.js';
import { today, addDays } from './dates.js';

const CAT = { UNPAID: 'belumDibayar', AWAITING_SHIPMENT: 'belumDiproses', ON_HOLD: 'belumDiproses', PARTIALLY_SHIPPING: 'diproses', AWAITING_COLLECTION: 'diproses', IN_TRANSIT: 'diproses', DELIVERED: 'diproses', COMPLETED: 'diproses', CANCELLED: 'batal' };
const LEGACY = { batal: 'batal', proses: 'belumDiproses', dikirim: 'diproses', selesai: 'diproses' };   // baris lama / impor Shopee yang belum punya status asli
// Komisi kreator yang benar-benar menjadi biaya toko = komisi biasa + komisi iklan toko (keduanya dipotong TikTok saat pencairan).
export const komisiTotal = o => (o.commission || 0) + (o.commission_ads || 0);
export const catOf = o => CAT[String(o.pstatus || '').toUpperCase()] || LEGACY[o.status] || 'belumDiproses';
const LEGACY_PS = { batal: 'CANCELLED', proses: 'AWAITING_SHIPMENT', dikirim: 'IN_TRANSIT', selesai: 'COMPLETED' };   // untuk data tanpa status asli (impor file)
const PIHAK = { BUYER: 'Pembeli', SELLER: 'Penjual', SYSTEM: 'Platform / sistem' };
const pihakOf = c => PIHAK[String(c || '').toUpperCase()] || 'Tidak diketahui';
const R = v => (v == null ? null : Math.round(v));
const hashShort = h => String(h || '').slice(0, 6);

export async function feeRates(L, day) {
  const r = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(gross),0) AS rev, COALESCE(SUM(fee_total),0) AS fee,
      COALESCE(SUM((fee_json::json->>'komisi_afiliasi')::float8),0) AS aff, COALESCE(SUM((fee_json::json->>'ongkir')::float8),0) AS ship
    FROM orders WHERE shop_id IN ${L} AND fee_total IS NOT NULL AND fee_json IS NOT NULL AND ${SELL()} AND gross > 0 AND day BETWEEN ? AND ?`, [addDays(day, -60), day]);
  if (r.n < 20 || r.rev <= 0) return null;   // data pencairan belum cukup untuk memperkirakan biaya
  return { n: r.n, other: (r.fee - r.aff - r.ship) / r.rev, ship: r.ship / r.n };
}

// Ekonomi satu pesanan: dipakai halaman Pesanan dan Analisa harian supaya rumusnya SAMA.
// ctx: { hpp: Map("shop|sku" -> modal), rates: hasil feeRates() atau null, ad: o => ({ spend, rev }) alokasi iklan (spend hari itu, total omzet hari itu) }
export function economics(o, its, ctx) {
  const kat = catOf(o), sell = kat !== 'batal' && kat !== 'belumDibayar' && !o.is_sample, revenue = sell ? o.gross : 0, key = i => o.shop_id + '|' + i.sku;
  const qty = its.reduce((a, i) => a + i.qty, 0);
  const noHpp = its.length === 0 || its.some(i => !ctx.hpp.has(key(i))), modal = its.reduce((a, i) => a + i.qty * (ctx.hpp.get(key(i)) || 0), 0);
  // biaya marketplace: aktual (sudah cair) atau estimasi
  let biaya = null, rinci = null, aktual = false, diterima = null;
  if (sell) {
    if (o.fee_total != null) { biaya = o.fee_total; try { rinci = JSON.parse(o.fee_json || '{}'); } catch { rinci = {}; } aktual = true; diterima = o.settled; }
    else if (ctx.rates) {
      const aff = komisiTotal(o), lain = revenue * ctx.rates.other;
      biaya = lain + ctx.rates.ship + aff; rinci = { biaya_platform_estimasi: lain, ongkir: ctx.rates.ship, komisi_afiliasi: aff }; diterima = revenue - biaya;
    }
  }
  const ad = ctx.ad ? ctx.ad(o) : { spend: 0, rev: 0 }, iklan = sell && ad.spend > 0 && ad.rev > 0 ? ad.spend * (revenue / ad.rev) : 0;
  let untung = null, alasanTanpa = null;
  if (!sell) alasanTanpa = o.is_sample ? 'pesanan sampel' : kat === 'batal' ? 'dibatalkan' : 'belum dibayar';
  else if (noHpp) alasanTanpa = 'modal (HPP) belum diisi';
  else if (biaya == null) alasanTanpa = 'biaya belum bisa diestimasi (data pencairan belum cukup)';
  else untung = diterima - modal - iklan;
  return { kat, sell, revenue, qty, noHpp, modal, biaya, rinci, aktual, diterima, iklan, untung, alasanTanpa };
}

export async function pesananReport(f, day) {
  day = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : today();
  const ids = await shopIds({ platform: f.platform, shop: f.shop }), L = inList(ids);
  const rows = await db.all(`SELECT o.id, o.shop_id, s.name AS shop, s.platform, o.order_no, o.day, o.ordered_at, o.status, o.pstatus, o.gross, o.list_value, o.settled, o.fee_total, o.fee_json,
        o.commission, o.commission_ads, o.creator_id, c.handle AS creator, o.cancel_reason, o.cancel_by, o.is_cod, o.pay_method, COALESCE(o.is_sample,0) AS is_sample, o.buyer_hash
      FROM orders o JOIN shops s ON s.id=o.shop_id LEFT JOIN creators c ON c.id=o.creator_id
      WHERE o.shop_id IN ${L} AND o.day = ? ORDER BY COALESCE(o.ordered_at, o.day) DESC, o.id DESC LIMIT 2000`, [day]);
  const oids = rows.map(r => r.id), hashes = [...new Set(rows.map(r => r.buyer_hash).filter(Boolean))];
  const d90 = addDays(day, -89), d6 = addDays(day, -6), d13 = addDays(day, -13);
  const [items, hppRows, adRows, rates, hist, rep90, trend, refreshedAt, webhookAt] = await Promise.all([
    oids.length ? db.all('SELECT order_id, sku, name, qty, price FROM order_items WHERE order_id = ANY(?::int[]) ORDER BY id', [oids]) : [],
    db.all(`SELECT shop_id, sku, hpp FROM products WHERE shop_id IN ${L}`),
    db.all(`SELECT shop_id, COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend FROM ad_spend WHERE shop_id IN ${L} AND day=? GROUP BY shop_id`, [day]),
    feeRates(L, day),
    hashes.length ? db.all(`SELECT id, buyer_hash, day, COALESCE(ordered_at, day) AS t FROM orders WHERE shop_id IN ${L} AND buyer_hash = ANY(?::text[]) AND ${SELL()} ORDER BY buyer_hash, COALESCE(ordered_at, day), id`, [hashes]) : [],
    db.all(`SELECT buyer_hash, COUNT(*) AS n, COALESCE(SUM(gross),0) AS rev, MIN(day) AS first, MAX(day) AS last FROM orders
      WHERE shop_id IN ${L} AND buyer_hash IS NOT NULL AND ${SELL()} AND day BETWEEN ? AND ? GROUP BY buyer_hash`, [d90, day]),
    db.all(`SELECT o.shop_id, i.sku, MAX(i.name) AS name,
        SUM(CASE WHEN o.day >= ? THEN i.qty ELSE 0 END) AS u7, SUM(CASE WHEN o.day < ? THEN i.qty ELSE 0 END) AS p7, SUM(CASE WHEN o.day >= ? THEN i.qty*i.price ELSE 0 END) AS rev7
      FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} GROUP BY o.shop_id, i.sku`, [d6, d6, d6, d13, day]),
    getSetting('live_refresh'), getSetting('tiktok_webhook_last'),
  ]);
  const hpp = new Map(hppRows.filter(h => h.hpp != null).map(h => [h.shop_id + '|' + h.sku, h.hpp]));
  const itemsBy = new Map(); for (const i of items) (itemsBy.get(i.order_id) || itemsBy.set(i.order_id, []).get(i.order_id)).push(i);

  // urutan pesanan tiap pembeli (hanya dari data yang kita simpan: sinkron TikTok 35-90 hari + impor Shopee)
  const histBy = new Map(); for (const h of hist) (histBy.get(h.buyer_hash) || histBy.set(h.buyer_hash, []).get(h.buyer_hash)).push(h);
  // Definisi SAMA dengan menu Laporan: pembeli "baru" bila belum pernah membeli pada HARI-HARI SEBELUMNYA (pesanan lain di hari yang sama tidak membuatnya "lama"); `ke` = urutan pesanan sepanjang riwayat.
  const priorDays = o => (histBy.get(o.buyer_hash) || []).filter(h => h.day < o.day).length;
  const priorCount = o => (histBy.get(o.buyer_hash) || []).filter(h => h.id !== o.id && (h.t < (o.ordered_at || o.day) || (h.t === (o.ordered_at || o.day) && h.id < o.id))).length;

  // revenue per toko hari itu (dasar alokasi iklan)
  const selling = o => catOf(o) !== 'batal' && catOf(o) !== 'belumDibayar' && !o.is_sample;
  const dayRev = new Map(); for (const o of rows) if (selling(o)) dayRev.set(o.shop_id, (dayRev.get(o.shop_id) || 0) + o.gross);
  const adBy = new Map(adRows.map(a => [a.shop_id, a.spend])), ctx = { hpp, rates, ad: o => ({ spend: adBy.get(o.shop_id) || 0, rev: dayRev.get(o.shop_id) || 0 }) };

  const out = [], S = { total: rows.length, belumDibayar: 0, belumDiproses: 0, diproses: 0, batal: 0, sampel: 0, sampelAktif: 0, omzet: 0, pesananJual: 0, untung: 0, untungDihitung: 0, untungEstimasi: 0, tanpaModal: 0, tanpaBiaya: 0, iklanTotal: 0 };
  const perStatus = {}, batalPihak = new Map(), batalAlasan = new Map(), sumber = { affiliator: { n: 0, omzet: 0 }, lainnya: { n: 0, omzet: 0 } }, pembeli = { baru: 0, repeat: 0, tidakDiketahui: 0 };
  for (const o of rows) {
    const kat = catOf(o); S[kat]++; if (o.is_sample) S.sampel++; if (o.is_sample && kat !== 'batal' && kat !== 'belumDibayar') S.sampelAktif++;   // total = batal + belumDibayar + sampelAktif + pesananJual
    perStatus[o.pstatus || LEGACY_PS[o.status] || 'LAINNYA'] = (perStatus[o.pstatus || LEGACY_PS[o.status] || 'LAINNYA'] || 0) + 1;
    const its = (itemsBy.get(o.id) || []).map(i => ({ nama: i.name || i.sku, qty: i.qty, harga: i.price, sku: i.sku }));
    const { sell, revenue, qty, noHpp, modal, biaya, rinci, aktual, diterima, iklan, untung, alasanTanpa } = economics(o, its, ctx);
    if (sell) { S.pesananJual++; S.omzet += revenue; S.iklanTotal += iklan; if (noHpp) S.tanpaModal++; if (biaya == null) S.tanpaBiaya++; }
    if (untung != null) { S.untung += untung; S.untungDihitung++; if (!aktual) S.untungEstimasi++; }
    // pembatalan
    if (kat === 'batal') { const p = pihakOf(o.cancel_by), a = o.cancel_reason || 'Tanpa alasan'; batalPihak.set(p, (batalPihak.get(p) || 0) + 1); const k = p + '|' + a; batalAlasan.set(k, (batalAlasan.get(k) || 0) + 1); }
    // asal pesanan
    if (sell) { const k = o.creator_id ? 'affiliator' : 'lainnya'; sumber[k].n++; sumber[k].omzet += revenue; }
    // pembeli baru / repeat
    let beli = null;
    // pembeli yang belum membayar belum jadi pelanggan, jadi tidak ikut dihitung baru/repeat
    if (o.buyer_hash && kat !== 'batal' && kat !== 'belumDibayar' && !o.is_sample) { const prior = priorCount(o); beli = { tipe: priorDays(o) > 0 ? 'repeat' : 'baru', ke: prior + 1, kode: hashShort(o.buyer_hash) }; pembeli[beli.tipe]++; } else if (!o.buyer_hash && sell) pembeli.tidakDiketahui++;
    out.push({
      id: o.id, no: o.order_no, waktu: o.ordered_at || null, tgl: o.day, toko: o.shop, platform: o.platform, kategori: kat, pstatus: o.pstatus || null, batalOleh: kat === 'batal' ? pihakOf(o.cancel_by) : null, alasan: o.cancel_reason || null,
      cod: !!o.is_cod, sampel: !!o.is_sample, barang: its, qty, hargaCoret: R(o.list_value), harga: R(revenue), diterima: R(diterima), biaya: R(biaya), biayaAktual: aktual,
      rinci: rinci ? Object.fromEntries(Object.entries(rinci).map(([k, v]) => [k, R(v)])) : null, komisiKreator: R(komisiTotal(o)), modal: sell && !noHpp ? R(modal) : null, modalKosong: sell && noHpp, iklan: R(iklan),   // modal hanya untuk pesanan yang benar-benar terjual
      untung: R(untung), estimasi: untung != null && !aktual, tanpaUntung: alasanTanpa, sumber: o.creator_id ? { tipe: 'affiliator', kreator: o.creator } : { tipe: 'lainnya' }, pembeli: beli,
    });
  }
  // pembeli: tingkat repeat 90 hari (dari data yang tersimpan)
  const rep = rep90.filter(x => x.n >= 2).sort((a, b) => b.n - a.n || b.rev - a.rev);
  const pembeliOut = { ...pembeli, persenBaru: pembeli.baru + pembeli.repeat ? pembeli.baru / (pembeli.baru + pembeli.repeat) : null, persenRepeat: pembeli.baru + pembeli.repeat ? pembeli.repeat / (pembeli.baru + pembeli.repeat) : null, total90: rep90.length, repeat90: rep.length, tingkatRepeat90: rep90.length ? rep.length / rep90.length : null,
    top: rep.slice(0, 15).map(x => ({ kode: hashShort(x.buyer_hash), pesanan: x.n, omzet: R(x.rev), pertama: x.first, terakhir: x.last })) };
  // tren produk 7 hari terakhir vs 7 hari sebelumnya
  const produk = trend.filter(t => t.u7 > 0 || t.p7 > 0).map(t => {
    const h = hpp.get(t.shop_id + '|' + t.sku), chg = t.p7 > 0 ? (t.u7 - t.p7) / t.p7 : null;
    let label = 'Stabil', tone = 'info';
    if (t.u7 < 3 && t.p7 < 3) { label = 'Sepi'; tone = ''; }
    else if (t.p7 === 0) { label = 'Baru laris'; tone = 'ok'; }
    else if (chg >= 0.2) { label = 'Naik'; tone = 'ok'; }
    else if (chg <= -0.2) { label = 'Turun'; tone = 'bad'; }
    return { sku: t.sku, nama: t.name, u7: t.u7, p7: t.p7, perubahan: chg, omzet7: R(t.rev7), kontribusi7: h == null ? null : R(t.rev7 - t.u7 * h), modalKosong: h == null, label, tone, hero: false };
  }).sort((a, b) => b.u7 - a.u7).slice(0, 40);
  const cand = produk.filter(p => p.u7 >= 5 && p.label !== 'Turun' && p.kontribusi7 != null && p.kontribusi7 > 0).sort((a, b) => b.kontribusi7 - a.kontribusi7).slice(0, 3);
  for (const p of cand) { p.hero = true; p.label = 'Hero'; p.tone = 'ok'; }
  return {
    day, hariIni: day === today(), ringkas: { ...S, omzet: R(S.omzet), untung: R(S.untung), iklanTotal: R(S.iklanTotal) },
    batal: { total: S.batal, pihak: [...batalPihak].map(([pihak, jumlah]) => ({ pihak, jumlah })).sort((a, b) => b.jumlah - a.jumlah),
      alasan: [...batalAlasan].map(([k, jumlah]) => { const [pihak, alasan] = k.split('|'); return { pihak, alasan, jumlah }; }).sort((a, b) => b.jumlah - a.jumlah).slice(0, 12) },
    sumber: { affiliator: { n: sumber.affiliator.n, omzet: R(sumber.affiliator.omzet) }, lainnya: { n: sumber.lainnya.n, omzet: R(sumber.lainnya.omzet) } },
    perStatus, pembeli: pembeliOut, produk, heroPerluModal: produk.filter(p => p.u7 >= 5).some(p => p.modalKosong), rate: rates ? { n: rates.n, persenBiaya: rates.other, ongkirRata: R(rates.ship) } : null,
    pesanan: out, refreshedAt, webhookAt, now: new Date().toISOString(),
  };
}
