// Data contoh supaya aplikasi bisa langsung dicoba. Semua nama & angka FIKTIF.
import { db, tx, insertMany, analyzeTables } from './db.js';
import { today, addDays } from './dates.js';

export const DEMO_CREATOR_NAMES = ['Dinda Rahma', 'Fajar Ramadhan', 'Siti Nurhaliza', 'Bima Pratama', 'Anisa Putri', 'Rizky Maulana', 'Laila Safitri', 'Tegar Wibowo', 'Mega Lestari', 'Yusuf Hakim', 'Nabila Azzahra', 'Reza Kurnia', 'Putri Ayu', 'Gilang Saputra', 'Citra Dewi'];
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }

export async function seedDemo() {
  if ((await db.get('SELECT COUNT(*) AS c FROM shops')).c > 0) return false;
  const r = rng(42);
  const pick = a => a[Math.floor(r() * a.length)];
  const T = today(), nowIso = new Date().toISOString();

  const seeded = await tx(async t => {
    await t.query('SELECT pg_advisory_xact_lock(727302)');   // dua permintaan bersamaan tidak membuat data contoh ganda
    if ((await t.get('SELECT COUNT(*) AS c FROM shops')).c > 0) return false;

    const shopDefs = [
      { platform: 'tiktok', name: 'Toko Berkah (TikTok)', external_id: 'demo-tt-1', mult: 1.0 },
      { platform: 'tiktok', name: 'Toko Sejahtera (TikTok)', external_id: 'demo-tt-2', mult: 0.6 },
      { platform: 'shopee', name: 'Toko Berkah (Shopee)', external_id: 'demo-sp-1', mult: 0.8 },
    ];
    const got = await insertMany(t, 'shops', ['platform', 'name', 'external_id', 'demo', 'last_sync'], shopDefs.map(s => ({ ...s, demo: 1, last_sync: nowIso })), { returning: 'id, external_id' });
    const shops = shopDefs.map(s => ({ ...s, id: got.find(g => g.external_id === s.external_id).id }));

    const catalog = [
      { sku: 'MKN-01', name: 'Mukena Katun Premium', price: 189000, hpp: 82000, w: 5 },
      { sku: 'SJD-02', name: 'Sajadah Travel Lipat', price: 59000, hpp: 21000, w: 6 },
      { sku: 'QRN-03', name: 'Al-Quran A5 Custom Nama', price: 135000, hpp: 52000, w: 7 },
      { sku: 'TSB-04', name: 'Tasbih Digital', price: 35000, hpp: 9500, w: 4 },
      { sku: 'GMS-05', name: 'Gamis Syari Set Khimar', price: 245000, hpp: 128000, w: 3 },
      { sku: 'PKM-06', name: 'Paket Hampers Lebaran', price: 175000, hpp: 138000, w: 2 },   // margin tipis -> rugi setelah iklan
      { sku: 'KRD-07', name: 'Kerudung Instan Pashmina', price: 69000, hpp: 28000, w: 5 },
      { sku: 'KPY-08', name: 'Peci Rajut Pria', price: 39000, hpp: null, w: 2 },            // HPP belum diisi
      { sku: 'BKU-09', name: 'Buku Doa Harian Anak', price: 45000, hpp: 14000, w: 3 },
      { sku: 'PRF-10', name: 'Parfum Non-Alkohol 30ml', price: 79000, hpp: 26000, w: 3 },
    ];
    const prodRows = [];
    for (const s of shops) for (const p of catalog) {
      const stock = p.sku === 'QRN-03' ? 6 : Math.floor(20 + r() * 300);   // QRN-03 stok menipis
      prodRows.push({ shop_id: s.id, sku: p.sku, name: p.name, hpp: p.hpp, stock, min_stock: 15 });
    }
    await insertMany(t, 'products', ['shop_id', 'sku', 'name', 'hpp', 'stock', 'min_stock'], prodRows);

    // Kreator
    const niches = ['Fashion muslim', 'Review produk', 'Ibu & anak', 'Gaya hidup', 'Religi', 'Hampers & hadiah'];
    const statuses = ['aktif', 'aktif', 'aktif', 'sampel_dikirim', 'sampel_dikirim', 'sudah_posting', 'sudah_posting', 'dihubungi', 'dihubungi', 'prospek', 'prospek', 'aktif', 'sampel_dikirim', 'aktif', 'berhenti'];
    const crDefs = DEMO_CREATOR_NAMES.map((n, i) => ({
      name: n, handle: '@' + n.toLowerCase().replace(/\s+/g, '.'), platform: 'tiktok', followers: Math.floor(5000 + r() * 400000), niche: pick(niches),
      contact: '08' + Math.floor(1e9 + r() * 8e9), status: statuses[i], commission_pct: pick([8, 10, 12, 15]), notes: null, demo: 1,
    }));
    const crGot = await insertMany(t, 'creators', ['name', 'handle', 'platform', 'followers', 'niche', 'contact', 'status', 'commission_pct', 'notes', 'demo'], crDefs, { returning: 'id, handle' });
    const creators = crDefs.map(c => ({ id: crGot.find(g => g.handle === c.handle).id, status: c.status }));
    const activeCreators = creators.filter(c => ['aktif', 'sudah_posting'].includes(c.status));

    // Pesanan
    const weights = catalog.flatMap(p => Array(p.w).fill(p));
    const orders = []; let no = 100000;
    for (let back = 120; back >= 0; back--) {
      const day = addDays(T, -back);
      const dow = new Date(day + 'T00:00:00Z').getUTCDay();
      const trend = 1 + (120 - back) / 240;             // pelan-pelan naik
      for (const s of shops) {
        const n = Math.floor((10 + r() * 22) * s.mult * trend * (dow === 5 || dow === 6 ? 1.25 : 1));
        for (let i = 0; i < n; i++) {
          const lines = []; const k = r() < 0.25 ? 2 : 1;
          for (let j = 0; j < k; j++) { const p = pick(weights); lines.push({ p, qty: r() < 0.15 ? 2 : 1 }); }
          const gross = lines.reduce((a, l) => a + l.p.price * l.qty, 0);
          const cancelled = r() < 0.05;
          const affiliate = s.platform === 'tiktok' && !cancelled && r() < 0.3 && activeCreators.length;
          const cr = affiliate ? pick(activeCreators) : null;
          const commission = cr ? Math.round(gross * 0.1) : 0;
          let status = 'selesai', settled = null, sday = null;
          if (cancelled) status = 'batal';
          else if (back <= 2) status = 'proses';
          else if (back <= 8) status = 'dikirim';
          else {
            sday = addDays(day, 7 + Math.floor(r() * 3));
            const feePct = s.platform === 'shopee' ? 0.115 : 0.095;
            settled = Math.round(gross * (1 - feePct) - 1500 - commission);
          }
          orders.push({ shop_id: s.id, order_no: `${s.platform === 'tiktok' ? 'TT' : 'SP'}${no++}`, day, status, gross, settled, settled_day: sday, creator_id: cr?.id ?? null, commission, lines });
        }
      }
    }
    const oGot = await insertMany(t, 'orders', ['shop_id', 'order_no', 'day', 'status', 'gross', 'settled', 'settled_day', 'creator_id', 'commission'], orders, { returning: 'id, order_no' });
    const oid = new Map(oGot.map(o => [o.order_no, o.id]));
    await insertMany(t, 'order_items', ['order_id', 'sku', 'name', 'qty', 'price'], orders.flatMap(o => o.lines.map(l => ({ order_id: oid.get(o.order_no), sku: l.p.sku, name: l.p.name, qty: l.qty, price: l.p.price }))));

    // Iklan (tingkat toko + beberapa produk)
    const ads = [];
    for (let back = 120; back >= 0; back--) {
      const day = addDays(T, -back);
      for (const s of shops) {
        const base = 650000 * s.mult * (1 + (120 - back) / 300);
        ads.push({ shop_id: s.id, day, sku: '', spend: Math.round(base * (0.7 + r() * 0.6)), ad_revenue: 0, source: 'demo' });
        // Paket hampers: iklan boros (ROAS rendah)
        ads.push({ shop_id: s.id, day, sku: 'PKM-06', spend: Math.round(120000 * s.mult * (0.5 + r())), ad_revenue: Math.round(300000 * s.mult * (0.5 + r())), source: 'demo' });
        ads.push({ shop_id: s.id, day, sku: 'QRN-03', spend: Math.round(90000 * s.mult * (0.6 + r() * 0.8)), ad_revenue: Math.round(900000 * s.mult * (0.6 + r() * 0.8)), source: 'demo' });
      }
    }
    await insertMany(t, 'ad_spend', ['shop_id', 'day', 'sku', 'spend', 'ad_revenue', 'source'], ads);

    // Sampel kreator
    const samples = [];
    for (const c of creators) {
      if (c.status === 'prospek' || c.status === 'dihubungi') continue;
      const nSamples = 1 + Math.floor(r() * 4);
      for (let i = 0; i < nSamples; i++) {
        const p = pick(catalog.filter(x => x.hpp));
        const sent = addDays(T, -Math.floor(3 + r() * 100));
        let st = 'dikirim', url = null, pd = null;
        if (c.status === 'sampel_dikirim') st = (i === 0 ? 'diterima' : 'dikirim');
        else { st = r() < 0.8 ? 'sudah_posting' : 'tidak_posting'; }
        if (st === 'sudah_posting') { url = 'https://www.tiktok.com/@demo/video/' + Math.floor(r() * 1e12); pd = addDays(sent, 4 + Math.floor(r() * 5)); }
        samples.push({ creator_id: c.id, shop_id: shops[0].id, sku: p.sku, product_name: p.name, qty: 1, cost: p.hpp, sent_day: sent, status: st, post_url: url, posted_day: pd });
      }
    }
    await insertMany(t, 'samples', ['creator_id', 'shop_id', 'sku', 'product_name', 'qty', 'cost', 'sent_day', 'status', 'post_url', 'posted_day'], samples);
    return true;
  });
  if (seeded) await analyzeTables('shops', 'products', 'creators', 'orders', 'order_items', 'ad_spend', 'samples');
  return seeded;
}

export async function deleteDemo() {
  await tx(async t => {
    await t.run('DELETE FROM shops WHERE demo=1');
    // kreator contoh (yang bertanda demo, atau bernama sama dengan data contoh dari versi lama) ikut dihapus beserta sampelnya
    await t.run('DELETE FROM creators WHERE demo=1 OR name = ANY(?::text[])', [DEMO_CREATOR_NAMES]);
  });
}
