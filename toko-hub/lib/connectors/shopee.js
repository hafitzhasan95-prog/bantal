// Shopee Open Platform API v2.
// PENTING: Kode ini ditulis berdasarkan dokumentasi publik, BELUM diuji dengan akun toko asli.
// Bagian yang paling mungkin perlu disesuaikan diberi tanda  // CEK:
import crypto from 'node:crypto';
import { cfg } from '../env.js';
import { getJson, sleep } from './http.js';
import { toDay, addDays, today } from '../dates.js';

export const configured = () => !!(cfg.shopee.partnerId && cfg.shopee.partnerKey);
const hmac = s => crypto.createHmac('sha256', cfg.shopee.partnerKey).update(s).digest('hex');

export function authUrl() {
  const path = '/api/v2/shop/auth_partner', ts = Math.floor(Date.now() / 1000);
  const sign = hmac(`${cfg.shopee.partnerId}${path}${ts}`);
  return `${cfg.shopee.host}${path}?partner_id=${cfg.shopee.partnerId}&timestamp=${ts}&sign=${sign}&redirect=${encodeURIComponent(cfg.baseUrl + '/auth/shopee/callback')}`;
}

async function publicPost(path, body) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = hmac(`${cfg.shopee.partnerId}${path}${ts}`);
  const j = await getJson(`${cfg.shopee.host}${path}?partner_id=${cfg.shopee.partnerId}&timestamp=${ts}&sign=${sign}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, partner_id: Number(cfg.shopee.partnerId) }) });
  if (j.error) throw new Error(`Shopee menolak permintaan: ${j.message || j.error} (${j.error})`);
  return j;
}
const tokens = (j, shopId) => ({ access: j.access_token, refresh: j.refresh_token, expires: Math.floor(Date.now() / 1000) + Number(j.expire_in || 14400), refreshExpires: Math.floor(Date.now() / 1000) + 30 * 86400, shopId });
export async function exchangeCode(code, shopId) { return tokens(await publicPost('/api/v2/auth/token/get', { code, shop_id: Number(shopId) }), shopId); }
export async function refresh(t) { return tokens(await publicPost('/api/v2/auth/access_token/get', { refresh_token: t.refresh, shop_id: Number(t.shopId) }), t.shopId); }

async function call(t, method, path, query = {}, body) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = hmac(`${cfg.shopee.partnerId}${path}${ts}${t.access}${t.shopId}`);
  const qs = new URLSearchParams({ partner_id: cfg.shopee.partnerId, timestamp: ts, access_token: t.access, shop_id: t.shopId, sign, ...query }).toString();
  const j = await getJson(`${cfg.shopee.host}${path}?${qs}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (j.error) throw new Error(`Shopee menolak "${path}": ${j.message || j.error} (${j.error})`);
  return j.response || {};
}

export async function shopName(t) {
  const r = await call(t, 'GET', '/api/v2/shop/get_shop_info');
  return r.shop_name || 'Toko Shopee';
}

const STATUS = { COMPLETED: 'selesai', SHIPPED: 'dikirim', TO_CONFIRM_RECEIVE: 'dikirim', READY_TO_SHIP: 'proses', PROCESSED: 'proses', IN_CANCEL: 'proses', UNPAID: 'batal', CANCELLED: 'batal', INVOICE_PENDING: 'proses' };

export async function fetchAll(t, shop, from, to) {
  const out = { orders: [], products: [], ads: [] };
  const t0 = Math.floor(Date.parse(from + 'T00:00:00+07:00') / 1000), t1 = Math.floor(Date.parse(to + 'T23:59:59+07:00') / 1000);

  // 1) Daftar pesanan (Shopee membatasi rentang maksimal 15 hari per permintaan)
  const sns = [];
  for (let a = t0; a < t1; a += 14 * 86400) {
    const b = Math.min(a + 14 * 86400, t1);
    let cursor = '', more = true;
    while (more) {
      const r = await call(t, 'GET', '/api/v2/order/get_order_list', { time_range_field: 'create_time', time_from: a, time_to: b, page_size: 100, ...(cursor ? { cursor } : {}) });
      sns.push(...(r.order_list || []).map(o => o.order_sn));
      more = !!r.more; cursor = r.next_cursor || ''; await sleep(120);
    }
  }
  // 2) Detail pesanan (maks. 50 per permintaan)
  for (let i = 0; i < sns.length; i += 50) {
    const r = await call(t, 'GET', '/api/v2/order/get_order_detail', { order_sn_list: sns.slice(i, i + 50).join(','), response_optional_fields: 'item_list,total_amount' });
    for (const o of r.order_list || []) {
      out.orders.push({
        order_no: o.order_sn, day: toDay(new Date(o.create_time * 1000)), status: STATUS[o.order_status] || 'proses',
        gross: (o.item_list || []).reduce((a, i) => a + Number(i.model_discounted_price ?? i.model_original_price ?? 0) * Number(i.model_quantity_purchased || 1), 0),
        settled: null, settled_day: null,
        items: (o.item_list || []).map(i => ({ sku: i.model_sku || i.item_sku || String(i.item_id), name: i.item_name, qty: Number(i.model_quantity_purchased || 1), price: Number(i.model_discounted_price ?? i.model_original_price ?? 0) })),
      });
    }
    await sleep(120);
  }
  // 3) Pencairan per pesanan selesai (escrow). CEK: nama field tanggal rilis dana
  try {
    const done = out.orders.filter(o => o.status === 'selesai').slice(0, 300);
    for (const o of done) {
      const r = await call(t, 'GET', '/api/v2/payment/get_escrow_detail', { order_sn: o.order_no });
      const amt = r.order_income?.escrow_amount;
      if (amt != null) { o.settled = Number(amt); o.settled_day = r.escrow_release_time ? toDay(new Date(r.escrow_release_time * 1000)) : today(); }
      await sleep(120);
    }
  } catch (e) { out.warning = 'Data pencairan Shopee belum bisa dibaca: ' + e.message; }

  // 4) Produk & stok. CEK: stok per variasi memakai get_model_list
  try {
    const ids = []; let offset = 0, more = true;
    while (more && ids.length < 500) {
      const r = await call(t, 'GET', '/api/v2/product/get_item_list', { offset, page_size: 100, item_status: 'NORMAL' });
      ids.push(...(r.item || []).map(i => i.item_id)); more = !!r.has_next_page; offset = r.next_offset || offset + 100;
    }
    for (let i = 0; i < ids.length; i += 50) {
      const r = await call(t, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: ids.slice(i, i + 50).join(',') });
      for (const it of r.item_list || []) {
        if (it.has_model) {
          const m = await call(t, 'GET', '/api/v2/product/get_model_list', { item_id: it.item_id });
          for (const mo of m.model || []) out.products.push({ sku: mo.model_sku || String(mo.model_id), name: it.item_name, stock: mo.stock_info_v2?.summary_info?.total_available_stock ?? 0 });
          await sleep(100);
        } else out.products.push({ sku: it.item_sku || String(it.item_id), name: it.item_name, stock: it.stock_info_v2?.summary_info?.total_available_stock ?? 0 });
      }
    }
  } catch (e) { out.warning = (out.warning ? out.warning + ' | ' : '') + 'Produk/stok: ' + e.message; }

  // 5) Iklan (tingkat toko, per hari). CEK: format tanggal DD-MM-YYYY
  try {
    const fmt = d => d.split('-').reverse().join('-');
    for (let a = from; a <= to; a = addDays(a, 30)) {
      const b = addDays(a, 29) > to ? to : addDays(a, 29);
      const r = await call(t, 'GET', '/api/v2/ads/get_all_cpc_ads_daily_performance', { start_date: fmt(a), end_date: fmt(b) });
      // Jika API mengembalikan baris per kampanye, jumlahkan per tanggal (jangan saling menimpa)
      const perDay = new Map();
      for (const d of Array.isArray(r) ? r : []) { const k = d.date.split('-').reverse().join('-'), v = perDay.get(k) || { spend: 0, rev: 0 }; v.spend += Number(d.expense || 0); v.rev += Number(d.broad_gmv || d.direct_gmv || 0); perDay.set(k, v); }
      for (const [day, v] of perDay) out.ads.push({ day, sku: '', spend: v.spend, ad_revenue: v.rev });
    }
  } catch (e) { out.warning = (out.warning ? out.warning + ' | ' : '') + 'Iklan: ' + e.message; }
  return out;
}
