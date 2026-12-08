// Laporan Kreator: performa per kreator & per video, kampanye, postingan, reward bulanan, laporan mingguan/bulanan, rekomendasi.
// Semua angka penjualan dari pesanan afiliasi yang disinkronkan (orders.creator_id / content_id). Untung memakai rumus yang SAMA dengan halaman Pesanan (economics()).
// money = false (peran tanpa izin keuangan): untung, modal, dan biaya turunannya tidak dikirim.
import { db, getSetting, setSetting } from './db.js';
import { shopIds, inList, SELL } from './analytics.js';
import { economics, feeRates, komisiTotal } from './pesanan.js';
import { today, addDays, daysBetween } from './dates.js';
import { iklanPerAkun } from './iklan.js';
import { tierOf, engagement, posisiEr, ratecard, cleanRule, cleanRewardConfig, aturanUntuk, targetBerikut, ruleKosong, hitungReward, rekomendasi, statVideo, toCsv } from './kreator-tools.js';

const R = v => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const lower = s => String(s || '').toLowerCase().replace(/^@/, '');

// Pesanan berkreator beserta ekonominya. Hanya penjualan (bukan batal / belum dibayar / sampel).
export async function ordersWithEcon(L, from, to, { creatorIds } = {}) {
  const cr = creatorIds ? ' AND o.creator_id = ANY(?::int[])' : '', par = creatorIds ? [from, to, creatorIds] : [from, to];
  const [orders, items, hppRows, rates] = await Promise.all([
    db.all(`SELECT o.id, o.shop_id, o.order_no, o.day, o.status, o.pstatus, o.gross, o.settled, o.fee_total, o.fee_json, o.commission, o.commission_ads, o.creator_id, o.content_id, o.content_type, COALESCE(o.is_sample,0) AS is_sample
      FROM orders o WHERE o.shop_id IN ${L} AND o.creator_id IS NOT NULL AND o.day BETWEEN ? AND ?${cr}`, par),
    db.all(`SELECT i.order_id, i.sku, i.qty FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shop_id IN ${L} AND o.creator_id IS NOT NULL AND o.day BETWEEN ? AND ?${cr}`, par),
    db.all(`SELECT shop_id, sku, hpp FROM products WHERE shop_id IN ${L}`), feeRates(L, to),
  ]);
  const hpp = new Map(hppRows.filter(h => h.hpp != null).map(h => [h.shop_id + '|' + h.sku, h.hpp])), by = new Map();
  for (const i of items) (by.get(i.order_id) || by.set(i.order_id, []).get(i.order_id)).push({ sku: i.sku, qty: i.qty });
  const out = [];
  for (const o of orders) { const e = economics(o, by.get(o.id) || [], { hpp, rates }); if (e.sell) out.push({ o, e }); }
  return out;
}
const sumEc = rows => {
  const a = { omzet: 0, pesanan: rows.length, komisi: 0, komisiIklan: 0, untung: 0, untungN: 0, tanpaModal: 0, estimasi: 0 };
  for (const { o, e } of rows) { a.omzet += e.revenue; a.komisi += komisiTotal(o); a.komisiIklan += o.commission_ads || 0; if (e.untung != null) { a.untung += e.untung; a.untungN++; if (!e.aktual) a.estimasi++; } else if (e.noHpp) a.tanpaModal++; }
  return a;
};
const stripMoney = (r, keys) => { for (const k of keys) delete r[k]; return r; };
const MONEY_KEYS = ['untung', 'untungN', 'tanpaModal', 'estimasi', 'bersih', 'untungBersih', 'margin'];

// Keterlibatan per username dari tabel videos (hanya video yang keterlibatannya sudah diambil)
async function videoStatsByUser(L) {
  const rows = await db.all(`SELECT lower(username) AS u, COUNT(*)::int AS n, COALESCE(SUM(views),0) AS views,
      COALESCE(SUM(CASE WHEN eng_at IS NOT NULL AND eng_views > 0 THEN COALESCE(likes,0)+COALESCE(comments,0)+COALESCE(shares,0) END),0) AS inter,
      COALESCE(SUM(CASE WHEN eng_at IS NOT NULL AND eng_views > 0 THEN eng_views END),0) AS engv
    FROM videos WHERE shop_id IN ${L} AND username IS NOT NULL GROUP BY lower(username)`);
  return new Map(rows.map(r => [r.u, { video30: r.n, tayangan30: Number(r.views), er: r.engv > 0 ? Number(r.inter) / Number(r.engv) : null }]));
}

// ---------- Performa per kreator ----------
export async function performaKreator(f, from, to, { money = true } = {}) {
  const ids = await shopIds(f), L = inList(ids);
  const [rows, creators, smp, posts, vstat] = await Promise.all([
    ordersWithEcon(L, from, to),
    db.all('SELECT * FROM creators ORDER BY name'),
    db.all(`SELECT creator_id AS id, COUNT(*)::int AS n, COALESCE(SUM(cost),0) AS cost, COALESCE(SUM(ship_cost),0) AS ship FROM samples WHERE sent_day BETWEEN ? AND ? GROUP BY creator_id`, [from, to]),
    db.all('SELECT creator_id AS id, COUNT(*)::int AS n FROM posts WHERE COALESCE(posted_day, created_at) BETWEEN ? AND ? GROUP BY creator_id', [from, to]),
    videoStatsByUser(L),
  ]);
  const byC = new Map(); for (const r of rows) (byC.get(r.o.creator_id) || byC.set(r.o.creator_id, []).get(r.o.creator_id)).push(r);
  const S = new Map(smp.map(x => [x.id, x])), P = new Map(posts.map(x => [x.id, x.n]));
  const out = creators.map(c => {
    const rs = byC.get(c.id) || [], a = sumEc(rs), s = S.get(c.id) || { n: 0, cost: 0, ship: 0 }, vs = vstat.get(lower(c.handle || c.name)) || {};
    const vids = new Set(rs.map(x => x.o.content_id).filter(Boolean)), sampelTotal = s.cost + s.ship;
    const last = rs.reduce((m, x) => (x.o.day > m ? x.o.day : m), '');
    return { id: c.id, name: c.name, handle: c.handle, kind: c.kind, tier: tierOf(c.followers), niche: c.niche, followers: c.followers, status: c.status, rate_card: c.rate_card, source: c.source,
      omzet: R(a.omzet), pesanan: a.pesanan, komisi: R(a.komisi), komisiIklan: R(a.komisiIklan), aov: a.pesanan ? R(a.omzet / a.pesanan) : null, video: vids.size, posting: P.get(c.id) || 0,
      tayangan30: vs.tayangan30 ?? null, er: vs.er ?? null, sampel: s.n, sampelBiaya: R(s.cost), sampelOngkir: R(s.ship), terakhirJual: last || null,
      untung: a.untungN ? R(a.untung) : null, untungN: a.untungN, tanpaModal: a.tanpaModal, estimasi: a.estimasi, bersih: a.untungN ? R(a.untung - sampelTotal) : null };
  });
  return money ? out : out.map(r => stripMoney(r, MONEY_KEYS));
}

// ---------- Performa per video ----------
export async function laporanVideo(f, from, to, { money = true, limit = 300 } = {}) {
  const ids = await shopIds(f), L = inList(ids);
  const [rows, vids, creators] = await Promise.all([ordersWithEcon(L, from, to), db.all(`SELECT * FROM videos WHERE shop_id IN ${L}`), db.all('SELECT id, name, handle FROM creators')]);
  const cName = new Map(creators.map(c => [c.id, c])), cByUser = new Map(); for (const c of creators) { if (c.handle) cByUser.set(lower(c.handle), c); cByUser.set(lower(c.name), c); }
  const agg = new Map();
  for (const r of rows) { if (!r.o.content_id) continue; const k = r.o.shop_id + '|' + r.o.content_id; (agg.get(k) || agg.set(k, { rows: [], creator: r.o.creator_id, tipe: r.o.content_type }).get(k)).rows.push(r); }
  const V = new Map(vids.map(v => [v.shop_id + '|' + v.video_id, v])), keys = new Set([...agg.keys(), ...vids.filter(v => v.gmv > 0).map(v => v.shop_id + '|' + v.video_id)]);
  const ers = vids.map(v => (v.eng_views > 0 ? ((v.likes || 0) + (v.comments || 0) + (v.shares || 0)) / v.eng_views : null));
  const out = [];
  for (const k of keys) {
    const a = agg.get(k), v = V.get(k), s = a ? sumEc(a.rows) : null, cr = (a && cName.get(a.creator)) || (v && cByUser.get(lower(v.username))) || null;
    const er = v && v.eng_views > 0 ? ((v.likes || 0) + (v.comments || 0) + (v.shares || 0)) / v.eng_views : null;
    out.push({ id: k.split('|')[1], shop_id: Number(k.split('|')[0]), judul: v?.title || null, username: v?.username || (cr ? cr.handle : null) || null, creator_id: cr?.id || null, kreator: cr ? cr.name : null, tipe: a?.tipe || 'VIDEO',
      tayang: v ? v.post_time : null, tayangan: v ? Number(v.views) : null, ctr: v?.ctr ?? null, er, erPosisi: er != null ? posisiEr(er, ers).label : null, suka: v?.likes ?? null, komentar: v?.comments ?? null, bagikan: v?.shares ?? null,
      gmv30: v ? R(v.gmv) : null, omzet: s ? R(s.omzet) : 0, pesanan: s ? s.pesanan : 0, komisi: s ? R(s.komisi) : 0, untung: s && s.untungN ? R(s.untung) : null, tanpaModal: s ? s.tanpaModal : 0, produk: v?.products ? JSON.parse(v.products).map(p => p.name).slice(0, 2) : [] });
  }
  out.sort((x, y) => (y.omzet - x.omzet) || ((y.gmv30 || 0) - (x.gmv30 || 0)));
  const res = { dari: from, sampai: to, total: out.length, rows: out.slice(0, limit), catatan: 'Omzet/pesanan/komisi = pesanan afiliasi pada periode yang dipilih, dicocokkan lewat id konten. Tayangan, CTR, dan keterlibatan = angka analitik TikTok untuk 30 hari terakhir saat sinkron.' };
  if (!money) res.rows = res.rows.map(r => stripMoney(r, ['untung', 'tanpaModal']));
  return res;
}

// ---------- Kampanye ----------
export async function kampanyeHasil(c, f, { money = true } = {}) {
  const ids = await shopIds(f), L = inList(ids), from = c.start_day || '2000-01-01', to = c.end_day && c.end_day < today() ? c.end_day : today();
  const [cc, smp, posts, others] = await Promise.all([
    db.all('SELECT cc.*, k.name, k.handle, k.contact, k.followers, k.rate_card FROM campaign_creators cc JOIN creators k ON k.id=cc.creator_id WHERE cc.campaign_id=? ORDER BY k.name', [c.id]),
    db.all('SELECT creator_id, COUNT(*)::int AS n, COALESCE(SUM(cost),0) AS cost, COALESCE(SUM(ship_cost),0) AS ship FROM samples WHERE campaign_id=? GROUP BY creator_id', [c.id]),
    db.all(`SELECT p.*, COALESCE(v.eng_views, v.views, p.views) AS v_views, COALESCE(v.likes, p.likes) AS v_likes, COALESCE(v.comments, p.comments) AS v_comments, COALESCE(v.shares, p.shares) AS v_shares
      FROM posts p LEFT JOIN videos v ON v.video_id = p.video_id AND v.shop_id IN ${L} WHERE p.campaign_id=?`, [c.id]),
    db.all('SELECT cc.creator_id, c.id, c.name, c.start_day, c.end_day FROM campaign_creators cc JOIN campaigns c ON c.id=cc.campaign_id WHERE c.id<>?', [c.id]),
  ]);
  const cids = cc.map(x => x.creator_id), rows = cids.length && from <= to ? await ordersWithEcon(L, from, to, { creatorIds: cids }) : [];
  const S = new Map(smp.map(x => [x.creator_id, x])), per = [];
  const clash = (o) => (o.start_day || '0') <= (c.end_day || '9999') && (c.start_day || '0') <= (o.end_day || '9999');
  for (const k of cc) {
    const rs = rows.filter(x => x.o.creator_id === k.creator_id), a = sumEc(rs), s = S.get(k.creator_id) || { n: 0, cost: 0, ship: 0 }, ps = posts.filter(p => p.creator_id === k.creator_id);
    const vids = new Set(rs.map(x => x.o.content_id).filter(Boolean)), biaya = (k.fee || 0) + s.cost + s.ship;
    const bentrok = others.filter(o => o.creator_id === k.creator_id && clash(o)).map(o => o.name);
    per.push({ creator_id: k.creator_id, name: k.name, handle: k.handle, contact: k.contact, followers: k.followers, rate_card: k.rate_card, stage: k.stage, fee: k.fee || 0, target_videos: k.target_videos, notes: k.notes,
      omzet: R(a.omzet), pesanan: a.pesanan, komisi: R(a.komisi), video: vids.size, posting: ps.length, sampel: s.n, sampelBiaya: R(s.cost), sampelOngkir: R(s.ship), biaya: R(biaya), bentrok,
      tayangan: ps.reduce((m, p) => m + (Number(p.v_views) || 0), 0), untung: a.untungN ? R(a.untung) : null, tanpaModal: a.tanpaModal, estimasi: a.estimasi, untungN: a.untungN,
      bersih: a.untungN ? R(a.untung - biaya) : null });
  }
  const t = per.reduce((a, r) => ({ omzet: a.omzet + r.omzet, pesanan: a.pesanan + r.pesanan, komisi: a.komisi + r.komisi, fee: a.fee + r.fee, sampel: a.sampel + (r.sampelBiaya || 0) + (r.sampelOngkir || 0), video: a.video + r.video, posting: a.posting + r.posting,
    untung: a.untung + (r.untung || 0), untungN: a.untungN + r.untungN, tanpaModal: a.tanpaModal + r.tanpaModal, estimasi: a.estimasi + r.estimasi, tayangan: a.tayangan + r.tayangan }), { omzet: 0, pesanan: 0, komisi: 0, fee: 0, sampel: 0, video: 0, posting: 0, untung: 0, untungN: 0, tanpaModal: 0, estimasi: 0, tayangan: 0 });
  const biayaTotal = t.fee + t.sampel + t.komisi, anggaranDipakai = t.fee + t.sampel;
  const hasil = { ...t, biayaTotal: R(biayaTotal), anggaranDipakai: R(anggaranDipakai), roas: biayaTotal > 0 ? t.omzet / biayaTotal : null,
    untungBersih: t.untungN ? R(t.untung - anggaranDipakai) : null, lengkap: t.tanpaModal === 0 && t.untungN > 0,
    progressOmzet: c.target_omzet > 0 ? t.omzet / c.target_omzet : null, progressPesanan: c.target_pesanan > 0 ? t.pesanan / c.target_pesanan : null, anggaranPersen: c.budget > 0 ? anggaranDipakai / c.budget : null };
  // Laporan keberhasilan: hanya pernyataan yang didukung data
  const catatan = [], ver = [];
  if (c.target_omzet > 0) ver.push(hasil.progressOmzet >= 1 ? `Target omzet tercapai (${Math.round(hasil.progressOmzet * 100)}%).` : `Target omzet baru ${Math.round(hasil.progressOmzet * 100)}%.`);
  if (c.target_pesanan > 0) ver.push(hasil.progressPesanan >= 1 ? `Target pesanan tercapai (${Math.round(hasil.progressPesanan * 100)}%).` : `Target pesanan baru ${Math.round(hasil.progressPesanan * 100)}%.`);
  if (hasil.untungBersih != null) ver.push(hasil.untungBersih >= 0 ? 'Sudah balik modal: untung setelah fee dan sampel positif.' : 'Belum balik modal: untung setelah fee dan sampel masih negatif.');
  else if (t.pesanan) ver.push('Untung belum bisa dinilai karena modal produk (HPP) belum terisi.');
  if (c.budget > 0 && hasil.anggaranPersen > 1) ver.push(`Anggaran terlampaui (${Math.round(hasil.anggaranPersen * 100)}%).`);
  if (!t.pesanan) ver.push('Belum ada pesanan dari kreator kampanye pada periode ini.');
  const lambat = per.filter(r => r.stage !== 'batal' && r.target_videos > 0 && Math.max(r.posting, r.video) < r.target_videos);
  if (lambat.length && c.end_day && c.end_day < today()) catatan.push(`${lambat.length} kreator belum mencapai target video: ${lambat.slice(0, 3).map(r => r.name).join(', ')}.`);
  if (per.some(r => r.bentrok.length)) catatan.push('Sebagian kreator juga ada di kampanye lain pada tanggal yang beririsan: penjualannya bisa terhitung di kedua kampanye.');
  if (c.start_day || c.end_day) catatan.push(`Penjualan dihitung dari pesanan afiliasi kreator kampanye pada ${c.start_day || '(awal)'} s/d ${c.end_day || '(hari ini)'}, semua produk.`);
  const out = { campaign: c, kreator: per, hasil, vonis: ver, catatan, posting: posts.map(p => ({ id: p.id, creator_id: p.creator_id, url: p.url, posted_day: p.posted_day, views: p.v_views, likes: p.v_likes, comments: p.v_comments, shares: p.v_shares, source: p.source })), dari: from, sampai: to };
  if (!money) { for (const r of out.kreator) stripMoney(r, MONEY_KEYS); stripMoney(out.hasil, [...MONEY_KEYS, 'lengkap']); out.vonis = out.vonis.filter(v => !/balik modal|modal produk/.test(v)); }
  return out;
}

// ---------- Reward bulanan ----------
export const getRewardRule = async () => { try { return cleanRewardConfig(JSON.parse((await getSetting('reward_rule')) || '{}')); } catch { return cleanRewardConfig({}); } };
export const setRewardRule = async r => { const c = cleanRewardConfig(r); await setSetting('reward_rule', JSON.stringify(c)); return c; };
export function monthRange(month) {
  if (!/^\d{4}-\d{2}$/.test(month || '')) month = today().slice(0, 7);
  const [y, m] = month.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { month, from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, berjalan: `${month}-${String(last).padStart(2, '0')}` > today() };
}
const SELESAI = x => ['DELIVERED', 'COMPLETED'].includes(String(x.o.pstatus || '').toUpperCase()) || (!x.o.pstatus && x.o.status === 'selesai');
export async function rewardReport(f, month) {
  const { from, to, berjalan, month: mo } = monthRange(month), ids = await shopIds(f), L = inList(ids), rule = await getRewardRule();
  const [rows, creators, pays, posts] = await Promise.all([ordersWithEcon(L, from, to), db.all('SELECT id, name, handle, contact, reward_level FROM creators ORDER BY name'), db.all('SELECT * FROM reward_payouts WHERE month=?', [mo]),
    db.all('SELECT creator_id, COUNT(*)::int AS n FROM posts WHERE COALESCE(posted_day, created_at) BETWEEN ? AND ? GROUP BY creator_id', [from, to])]);
  const byC = new Map(); for (const r of rows) (byC.get(r.o.creator_id) || byC.set(r.o.creator_id, []).get(r.o.creator_id)).push(r);
  const P = new Map(pays.map(p => [p.creator_id, p])), PO = new Map(posts.map(p => [p.creator_id, p.n]));
  const out = []; let diluarDasar = 0;
  for (const c of creators) {
    const all = byC.get(c.id) || [], rs = rule.dasar === 'selesai' ? all.filter(SELESAI) : all, p = P.get(c.id); if (!all.length && !p) continue;
    diluarDasar += all.length - rs.length;
    const a = sumEc(rs), videoAktif = new Set(rs.map(x => x.o.content_id).filter(Boolean)).size, { rule: eff, nama } = aturanUntuk(rule, c.reward_level), h = hitungReward(eff, { omzet: a.omzet, videoAktif });
    const penyesuaian = p ? R(p.adjust || 0) : 0, harusDibayar = Math.max(0, (h.bonus || 0) + penyesuaian), dibayar = p && p.status === 'dibayar' ? p.amount : 0;
    out.push({ creator_id: c.id, name: c.name, handle: c.handle, contact: c.contact, level: nama, levelDipilih: c.reward_level || null, omzet: R(a.omzet), pesanan: a.pesanan, komisi: R(a.komisi), videoAktif, posting: PO.get(c.id) || 0, ...h,
      targetBerikut: targetBerikut(eff, { omzet: a.omzet, videoAktif }), penyesuaian, catatanPenyesuaian: p ? p.adjust_note || null : null, harusDibayar, sisa: R(harusDibayar - dibayar),
      tercatat: p ? { amount: p.amount, status: p.status, paid_day: p.paid_day, note: p.note } : null, selisih: p ? R(p.amount - harusDibayar) : null });
  }
  out.sort((x, y) => y.omzet - x.omzet);
  const tot = out.reduce((a, r) => ({ omzet: a.omzet + r.omzet, komisi: a.komisi + r.komisi, bonus: a.bonus + (r.bonus || 0), penyesuaian: a.penyesuaian + r.penyesuaian, harusDibayar: a.harusDibayar + r.harusDibayar,
    dibayar: a.dibayar + (r.tercatat && r.tercatat.status === 'dibayar' ? r.tercatat.amount : 0), sisaBayar: a.sisaBayar + Math.max(0, r.sisa), perluDibayar: a.perluDibayar + (r.sisa > 0 ? 1 : 0) }),
    { omzet: 0, komisi: 0, bonus: 0, penyesuaian: 0, harusDibayar: 0, dibayar: 0, sisaBayar: 0, perluDibayar: 0 });
  const dasarTeks = rule.dasar === 'selesai' ? 'Omzet dihitung hanya dari pesanan afiliasi yang sudah diterima pembeli (status Terkirim/Selesai) pada bulan itu' + (diluarDasar ? `; ${diluarDasar} pesanan lain (belum sampai) belum ikut dihitung dan akan masuk bila statusnya sudah selesai.` : '.')
    : 'Omzet dihitung dari pesanan afiliasi berstatus bukan batal pada bulan itu; pesanan yang dibatalkan/diretur belakangan akan mengubah angka bila dihitung ulang, jadi catat pembayaran setelah angkanya final.';
  return { month: mo, from, to, berjalan, rule, aturanKosong: ruleKosong(rule), rows: out, total: { ...tot, biayaKreator: tot.komisi + tot.bonus, bonusPersenOmzet: tot.omzet ? tot.bonus / tot.omzet : null },
    catatan: [dasarTeks, ...(berjalan ? ['Bulan ini belum selesai: angka masih bisa berubah.'] : [])] };
}
// Catat pembayaran satu kreator untuk satu bulan. adjust / adjust_note hanya berubah bila dikirim (bila tidak, nilai lama dipertahankan).
export async function catatBayar(creatorId, month, { amount, status, note, adjust, adjust_note }) {
  const a = Math.max(0, Number(amount) || 0), st = status === 'dibayar' ? 'dibayar' : 'belum', old = await db.get('SELECT adjust, adjust_note FROM reward_payouts WHERE creator_id=? AND month=?', [creatorId, month]) || {};
  const given = adjust !== undefined && adjust !== null && adjust !== '', adj = given ? Math.max(-1e10, Math.min(1e10, Math.round(Number(adjust) || 0))) : (old.adjust || 0);
  const an = adjust_note !== undefined ? (adjust_note ? String(adjust_note).slice(0, 200) : null) : (old.adjust_note || null);
  await db.run(`INSERT INTO reward_payouts(creator_id, month, amount, status, paid_day, note, adjust, adjust_note) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(creator_id, month) DO UPDATE SET amount=excluded.amount, status=excluded.status, paid_day=excluded.paid_day, note=excluded.note, adjust=excluded.adjust, adjust_note=excluded.adjust_note`,
    [creatorId, month, a, st, st === 'dibayar' ? today() : null, note ? String(note).slice(0, 300) : null, adj, an]);
}
// Level reward kreator: nama level harus ada di aturan; kosong = Standar.
export async function setLevelKreator(creatorId, level) {
  const cfg = await getRewardRule(), nm = String(level || '').trim();
  if (nm && !cfg.levels.some(l => l.name === nm)) throw new Error('Level "' + nm + '" belum ada di aturan reward. Simpan levelnya dulu.');
  await db.run('UPDATE creators SET reward_level=? WHERE id=?', [nm || null, creatorId]);
}
// Tandai lunas semua yang masih ada sisanya: jumlah = harus dibayar. Hanya untuk bulan yang sudah selesai (angkanya final).
export async function bayarSemua(f, month) {
  const r = await rewardReport(f, month);
  if (r.berjalan) throw new Error('Bulan ini belum selesai, angkanya belum final. Catat per kreator, atau tunggu bulan berakhir.');
  const todo = r.rows.filter(x => x.sisa > 0); let jumlah = 0;
  for (const x of todo) { await catatBayar(x.creator_id, r.month, { amount: x.harusDibayar, status: 'dibayar', note: x.tercatat ? x.tercatat.note : null }); jumlah += x.sisa; }
  return { month: r.month, kreator: todo.length, jumlah: R(jumlah) };
}
// Rekap pembayaran (CSV, titik koma, BOM) untuk transfer. Hanya yang harus dibayar > 0 kecuali semua = true.
export async function eksporReward(f, month, { semua = false } = {}) {
  const r = await rewardReport(f, month), rows = r.rows.filter(x => semua || x.harusDibayar > 0 || x.sisa !== 0);
  return { month: r.month, csv: toCsv(rows, [['name', 'Kreator'], ['handle', 'Akun'], ['contact', 'Kontak / WhatsApp'], ['level', 'Level'], ['omzet', 'Omzet (Rp)'], ['pesanan', 'Pesanan'], ['videoAktif', 'Video berjualan'], ['bonusTier', 'Bonus tingkat (Rp)'], ['bonusVideo', 'Bonus video (Rp)'],
    ['bonus', 'Bonus hasil hitungan (Rp)'], ['penyesuaian', 'Penyesuaian (Rp)'], ['catatanPenyesuaian', 'Catatan penyesuaian'], ['harusDibayar', 'Harus dibayar (Rp)'], [x => (x.tercatat && x.tercatat.status === 'dibayar' ? 'Sudah dibayar' : 'Belum dibayar'), 'Status'],
    [x => (x.tercatat && x.tercatat.status === 'dibayar' ? x.tercatat.amount : 0), 'Sudah dibayar (Rp)'], ['sisa', 'Sisa (Rp)'], [x => (x.tercatat ? x.tercatat.paid_day : ''), 'Tanggal bayar'], [x => (x.tercatat ? x.tercatat.note : ''), 'Catatan']]) };
}

// ---------- Laporan mingguan / bulanan + rekomendasi ----------
export function periodeOf(type, anchor) {
  anchor = ok(anchor) ? anchor : today();
  let from, to;
  if (type === 'bulan') { const m = monthRange(anchor.slice(0, 7)); from = m.from; to = m.to; }
  else { const dow = new Date(anchor + 'T00:00:00Z').getUTCDay(); from = addDays(anchor, -((dow + 6) % 7)); to = addDays(from, 6); }
  const t = today(), berjalan = to > t, end = berjalan ? t : to, len = daysBetween(from, end) + 1;
  let pFrom, pTo;   // pembanding: periode sebelumnya, pada jumlah hari yang sama bila periode ini belum selesai
  if (type === 'bulan') { const pm = monthRange(addDays(from, -1).slice(0, 7)); pFrom = pm.from; pTo = berjalan ? addDays(pFrom, len - 1) : pm.to; }
  else { pFrom = addDays(from, -7); pTo = addDays(pFrom, len - 1); }
  return { type: type === 'bulan' ? 'bulan' : 'minggu', from, to, end, berjalan, hari: len, pFrom, pTo };
}
async function ringkasPeriode(f, from, to, money) {
  const ids = await shopIds(f), L = inList(ids);
  const [rows, smp, posts, dataStart] = await Promise.all([ordersWithEcon(L, from, to),
    db.get(`SELECT COUNT(*)::int AS n, COALESCE(SUM(cost),0) AS cost, COALESCE(SUM(ship_cost),0) AS ship FROM samples WHERE sent_day BETWEEN ? AND ?`, [from, to]),
    db.get('SELECT COUNT(*)::int AS n FROM posts WHERE COALESCE(posted_day, created_at) BETWEEN ? AND ?', [from, to]), db.get(`SELECT MIN(day) AS d FROM orders WHERE shop_id IN ${L}`)]);
  // Kreator baru: yang dicatat manual dihitung dari tanggal dibuat; yang dibuat otomatis dari TikTok dihitung dari hari pertama ia punya pesanan, dan hanya bila
  // hari itu lebih dari 30 hari setelah data pesanan paling awal (sebelum itu tidak bisa dibedakan dari kreator lama).
  const minNew = dataStart && dataStart.d ? addDays(dataStart.d, 30) : '9999-12-31';
  const [manual, auto] = await Promise.all([db.get("SELECT COUNT(*)::int AS n FROM creators WHERE demo=0 AND COALESCE(source,'manual') <> 'tiktok' AND created_at BETWEEN ? AND ?", [from, to]),
    db.get(`SELECT COUNT(*)::int AS n FROM (SELECT creator_id, MIN(day) AS d FROM orders WHERE shop_id IN ${L} AND creator_id IS NOT NULL AND ${SELL()} GROUP BY creator_id) f JOIN creators c ON c.id=f.creator_id
      WHERE c.source='tiktok' AND f.d BETWEEN ? AND ? AND f.d > ?`, [from, to, minNew])]);
  const a = sumEc(rows), byC = new Map(); for (const r of rows) byC.set(r.o.creator_id, (byC.get(r.o.creator_id) || 0) + r.e.revenue);
  const r = { omzet: R(a.omzet), pesanan: a.pesanan, komisi: R(a.komisi), komisiIklan: R(a.komisiIklan), kreatorAktif: byC.size, videoAktif: new Set(rows.map(x => x.o.content_id).filter(Boolean)).size, kreatorBaru: manual.n + auto.n, sampel: smp.n, sampelBiaya: R(smp.cost + smp.ship), posting: posts.n,
    untung: a.untungN ? R(a.untung) : null, tanpaModal: a.tanpaModal, estimasi: a.estimasi, margin: a.untungN && rows.length ? a.untung / rows.filter(x => x.e.untung != null).reduce((m, x) => m + x.e.revenue, 0) : null };
  if (!money) stripMoney(r, MONEY_KEYS);
  return { r, byC };
}
const frac = (c, p) => (p ? (c - p) / Math.abs(p) : null);
export async function laporanKreator(f, type, anchor, { money = true } = {}) {
  const P = periodeOf(type, anchor), [cur, prev, perf, perfPrev, vids, pipe] = await Promise.all([
    ringkasPeriode(f, P.from, P.end, money), ringkasPeriode(f, P.pFrom, P.pTo, money),
    performaKreator(f, P.from, P.end, { money }), performaKreator(f, P.pFrom, P.pTo, { money }),
    laporanVideo(f, P.from, P.end, { money, limit: 8 }), pipelineKreator(),
  ]);
  const prevBy = new Map(perfPrev.map(x => [x.id, x]));
  const top = [...perf].filter(x => x.omzet > 0).sort((a, b) => b.omzet - a.omzet).slice(0, 5).map(x => ({ id: x.id, name: x.name, handle: x.handle, omzet: x.omzet, pesanan: x.pesanan, komisi: x.komisi, untung: x.untung, video: x.video, sebelumnya: prevBy.get(x.id)?.omzet || 0 }));
  const gerak = perf.map(x => ({ id: x.id, name: x.name, handle: x.handle, omzet: x.omzet, sebelumnya: prevBy.get(x.id)?.omzet || 0 })).filter(x => x.omzet > 0 || x.sebelumnya > 0).map(x => ({ ...x, selisih: x.omzet - x.sebelumnya }));
  const naik = gerak.filter(x => x.selisih > 0).sort((a, b) => b.selisih - a.selisih).slice(0, 3), turun = gerak.filter(x => x.selisih < 0).sort((a, b) => a.selisih - b.selisih).slice(0, 3);
  const kampanye = (await db.all(`SELECT id, name, start_day, end_day, status FROM campaigns WHERE COALESCE(start_day,'0') <= ? AND COALESCE(end_day,'9999') >= ? ORDER BY id DESC LIMIT 10`, [P.end, P.from]));
  const rule = await getRewardRule();
  const ids = await shopIds(f), vs = await db.all(`SELECT ctr, gmv FROM videos WHERE shop_id IN ${inList(ids)} AND views >= 1000 AND ctr IS NOT NULL`);
  const reko = rekomendasi({ perf, perfPrev, vstat: statVideo(vs), pipe, cur: cur.r, money, rule, P });
  const d = { omzet: frac(cur.r.omzet, prev.r.omzet), pesanan: frac(cur.r.pesanan, prev.r.pesanan), komisi: frac(cur.r.komisi, prev.r.komisi), kreatorAktif: frac(cur.r.kreatorAktif, prev.r.kreatorAktif) };
  return { periode: P, sekarang: cur.r, sebelumnya: prev.r, delta: d, top, naik, turun, videoTop: vids.rows.slice(0, 5), kampanye, pipeline: pipe, rekomendasi: reko,
    catatan: [...(P.berjalan ? [`Periode ini belum selesai (${P.hari} hari berjalan); pembanding memakai ${P.hari} hari pertama periode sebelumnya.`] : []), 'Angka penjualan dari pesanan afiliasi TikTok yang tersinkron.'] };
}

// ---------- Pipeline (progres kerja sama) ----------
export async function pipelineKreator() {
  const [cnt, tunggu, kontak] = await Promise.all([
    db.all('SELECT status, COUNT(*)::int AS n FROM creators GROUP BY status'),
    db.all(`SELECT s.id, s.sent_day, s.product_name, c.id AS creator_id, c.name, c.handle FROM samples s JOIN creators c ON c.id=s.creator_id WHERE s.status IN ('dikirim','diterima') ORDER BY s.sent_day LIMIT 100`),
    db.all(`SELECT id, name, handle, last_contact, created_at FROM creators WHERE status IN ('prospek','dihubungi') ORDER BY COALESCE(last_contact, created_at) LIMIT 100`),
  ]);
  const t = today();
  return { status: Object.fromEntries(cnt.map(r => [r.status, r.n])), sampelMenunggu: tunggu.map(s => ({ ...s, hari: daysBetween(s.sent_day, t) })), perluDihubungi: kontak.map(k => ({ ...k, hari: daysBetween(k.last_contact || k.created_at, t) })).filter(k => k.hari >= 7) };
}

// ---------- Cek tarif untuk kreator tertentu ----------
// Dasar perkiraan: riwayat 90 hari kreator itu (omzet per video yang tercatat), margin toko dari pesanan 30 hari (untung sebelum fee endorse dibagi omzet).
export async function cekTarif(f, { creatorId, tarif, tayangan, omzetPerVideo, margin }) {
  const to = today(), from = addDays(to, -89), ids = await shopIds(f), L = inList(ids);
  let nVideo = null, dasar = {};
  if (creatorId) {
    const rows = await ordersWithEcon(L, from, to, { creatorIds: [Number(creatorId)] }), a = sumEc(rows), vids = new Set(rows.map(x => x.o.content_id).filter(Boolean));
    const c = await db.get('SELECT handle, name FROM creators WHERE id=?', [creatorId]);
    const vs = c ? (await videoStatsByUser(L)).get(lower(c.handle || c.name)) : null;
    nVideo = vids.size; dasar = { omzet90: R(a.omzet), videoBerjualan: vids.size, tayangan30: vs?.tayangan30 ?? null };
    if (omzetPerVideo == null || omzetPerVideo === '') omzetPerVideo = vids.size ? a.omzet / vids.size : null;
    if ((tayangan == null || tayangan === '') && vs && vs.video30) tayangan = vs.tayangan30 / vs.video30;
  }
  if (margin == null || margin === '') {
    const rows = await ordersWithEcon(L, addDays(to, -29), to), b = rows.filter(x => x.e.untung != null);
    const om = b.reduce((s, x) => s + x.e.revenue, 0), un = b.reduce((s, x) => s + x.e.untung, 0);
    margin = om > 0 && b.length >= 20 ? un / om : null; dasar.marginDari = b.length;
  } else margin = Number(margin) / 100;
  const r = ratecard({ tarif, tayangan, omzetPerVideo, margin, nVideo });
  return { ...r, dasar: { ...r.dasar, ...dasar } };
}

// Daftar pesanan per kampanye (untuk ekspor). Tanpa data pembeli.
export async function pesananKampanye(c, f, { money = true } = {}) {
  const ids = await shopIds(f), L = inList(ids), from = c.start_day || '2000-01-01', to = c.end_day && c.end_day < today() ? c.end_day : today();
  const cids = (await db.all('SELECT creator_id FROM campaign_creators WHERE campaign_id=?', [c.id])).map(x => x.creator_id);
  if (!cids.length || from > to) return [];
  const names = new Map((await db.all('SELECT id, name, handle FROM creators WHERE id = ANY(?::int[])', [cids])).map(x => [x.id, x]));
  return (await ordersWithEcon(L, from, to, { creatorIds: cids })).sort((a, b) => (a.o.day < b.o.day ? -1 : 1)).map(({ o, e }) => ({ order_no: o.order_no, day: o.day, kreator: names.get(o.creator_id)?.name, handle: names.get(o.creator_id)?.handle, content_id: o.content_id, omzet: R(e.revenue), komisi: R(komisiTotal(o)), untung: money && e.untung != null ? R(e.untung) : null }));
}

// ---------- Iklan video per kreator ----------
// Menggabungkan data iklan per video (file TikTok Ads, satu periode) dengan database kreator: akun pada file dicocokkan lewat handle.
// Dua angka sengaja TIDAK dijumlahkan: omzet iklan (atribusi TikTok Ads) dan omzet afiliasi (pesanan berkode kreator) bisa merujuk pesanan yang sama.
// Hanya untuk peran dengan izin keuangan (biaya iklan, ROAS, komisi).
export async function kreatorIklan(f) {
  const ia = await iklanPerAkun(f); if (!ia.ada) return { ada: false };
  const ids = await shopIds(f), L = inList(ids), P = ia.periode;
  const creators = await db.all('SELECT id, name, handle, status, kind, source FROM creators WHERE handle IS NOT NULL'), byH = new Map(creators.map(c => [lower(c.handle), c]));
  const dataStart = (await db.get(`SELECT MIN(day) AS d FROM orders WHERE shop_id IN ${L}`))?.d || null;
  const cids = ia.akun.map(a => byH.get(lower(a.akun))?.id).filter(Boolean);
  const win = !!(P && P.dari && P.sampai && P.dari <= P.sampai);   // tanpa periode yang jelas, komisi/omzet afiliasi tidak ditampilkan (bukan 0 yang menyesatkan)
  const rows = win && cids.length ? await ordersWithEcon(L, P.dari, P.sampai, { creatorIds: cids }) : [], by = new Map();
  for (const r of rows) (by.get(r.o.creator_id) || by.set(r.o.creator_id, []).get(r.o.creator_id)).push(r);
  const lengkap = !!(P && P.dari && dataStart && dataStart <= P.dari);   // pesanan afiliasi tersimpan sejak awal periode file?
  const out = ia.akun.map(a => {
    const c = byH.get(lower(a.akun)), rs = c && win ? by.get(c.id) || [] : null, e = rs ? sumEc(rs) : null;
    return { ...a, creator_id: c?.id || null, kreator: c?.name || null, status: c?.status || null, kind: c?.kind || null,
      omzetAfiliasi: e ? R(e.omzet) : null, pesananAfiliasi: e ? e.pesanan : null, komisi: e ? R(e.komisi) : null,
      biayaKreator: e ? R(e.komisi + a.biaya) : null };   // komisi + biaya iklan yang dikeluarkan untuk akun ini
  });
  const daftar = {
    boost: out.filter(x => x.label === 'boost').sort((a, b) => b.omzet - a.omzet).slice(0, 8),
    tinjau: out.filter(x => x.label === 'rugi' || x.label === 'boros' || (x.label === 'bawah' && ia.ringkas.biaya > 0 && x.biaya / ia.ringkas.biaya >= 0.01)).sort((a, b) => b.biaya - a.biaya).slice(0, 8),
  };
  const sum = (arr, k) => arr.reduce((t, x) => t + (x[k] || 0), 0);
  return { ada: true, periode: P, awalPesanan: dataStart, afiliasiLengkap: lengkap, batas: ia.batas, akun: out, daftar,
    ringkas: { ...ia.ringkas, terdaftar: out.filter(x => x.creator_id).length, belumTerdaftar: out.filter(x => !x.creator_id).length, boost: out.filter(x => x.label === 'boost').length, tinjau: out.filter(x => x.label === 'rugi' || x.label === 'boros').length,
      biayaTerdaftar: R(sum(out.filter(x => x.creator_id), 'biaya')), omzetTerdaftar: R(sum(out.filter(x => x.creator_id), 'omzet')) },
    catatan: ['Omzet iklan = angka atribusi TikTok Ads untuk video yang diiklankan; omzet afiliasi = pesanan berkode kreator di database. Keduanya bisa memuat pesanan yang sama, jadi jangan dijumlahkan.',
      ...(P && P.dari ? [`Periode data iklan video: ${P.dari} s/d ${P.sampai} (dari nama file).`] : ['Periode data iklan video tidak diketahui (nama file tidak memuat tanggal), jadi komisi/omzet afiliasi tidak ditampilkan.']),
      ...(P && P.dari && !lengkap ? [`Pesanan afiliasi di database baru tersimpan sejak ${dataStart}, lebih lambat dari awal periode iklan: omzet/komisi afiliasi di bawah hanya sebagian dari periode itu.`] : [])] };
}
