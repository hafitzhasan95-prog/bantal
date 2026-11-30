import { db } from './db.js';
import { today, addDays } from './dates.js';
import { productReport, core } from './analytics.js';

const rp = n => 'Rp ' + Math.round(n).toLocaleString('id-ID');
const d1 = n => Number(n).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rank = { bahaya: 0, perhatian: 1, info: 2 };

export async function buildAlerts() {
  const T = today();
  const out = [];
  const add = (level, icon, title, detail, action, link) => out.push({ level, icon, title, detail, action, link });
  const f14 = { from: addDays(T, -13), to: T, platform: 'all', shop: 0 };

  const [realShops, pr, noHpp, low, allShops, stuck, waiting, bad] = await Promise.all([
    db.all('SELECT * FROM shops WHERE demo=0 ORDER BY id'),
    productReport(f14),
    db.all(`SELECT p.sku, MAX(p.name) AS name FROM products p WHERE p.hpp IS NULL AND EXISTS (SELECT 1 FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.sku=p.sku AND o.shop_id=p.shop_id AND o.day>=?) GROUP BY p.sku`, [addDays(T, -30)]),
    db.all('SELECT sku, MAX(name) AS name, SUM(stock) AS stock, MIN(min_stock) AS mn FROM products WHERE stock IS NOT NULL AND stock<=min_stock GROUP BY sku ORDER BY SUM(stock)'),
    db.all('SELECT id,name FROM shops ORDER BY id'),
    db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(gross),0) AS g FROM orders WHERE status='selesai' AND settled IS NULL AND day<=?`, [addDays(T, -14)]),
    db.all(`SELECT s.*, c.name AS cname FROM samples s JOIN creators c ON c.id=s.creator_id WHERE s.status IN ('dikirim','diterima') AND s.sent_day<=? ORDER BY s.sent_day`, [addDays(T, -14)]),
    db.all(`SELECT c.name, COUNT(s.id) AS n, SUM(s.cost) AS cost FROM creators c JOIN samples s ON s.creator_id=c.id WHERE c.status!='berhenti' GROUP BY c.id HAVING COUNT(s.id)>=3 AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.creator_id=c.id)`),
  ]);

  // 1. Koneksi toko bermasalah
  for (const s of realShops) {
    const stale = s.last_sync && (Date.now() - Date.parse(s.last_sync)) > 26 * 3600 * 1000;
    if (s.last_error) add('bahaya', 'plug', `Toko "${s.name}" gagal sinkron`, s.last_error, 'Buka menu Toko lalu hubungkan ulang toko ini.', '#/toko');
    else if (stale) add('perhatian', 'plug', `Data toko "${s.name}" sudah lama tidak diperbarui`, `Terakhir sinkron: ${s.last_sync.slice(0, 16).replace('T', ' ')}`, 'Tekan tombol "Sinkronkan sekarang" di menu Toko.', '#/toko');
  }
  // 2. Produk rugi
  for (const p of pr.rows.filter(p => p.rugi && p.qty >= 5).sort((a, b) => a.laba - b.laba).slice(0, 5)) {
    add('bahaya', 'down', `${p.name} sedang rugi`, `Dalam 14 hari terakhir, setelah dikurangi modal dan iklan, produk ini rugi ${rp(-p.laba)} (terjual ${p.qty} pcs).`, 'Naikkan harga, kurangi iklan produk ini, atau periksa lagi modal (HPP).', '#/produk');
  }
  // 3. Modal belum diisi
  if (noHpp.length) add('perhatian', 'tag', `${noHpp.length} produk belum ada modal (HPP)`, 'Tanpa modal, laba bersih terlihat lebih besar dari kenyataan: ' + noHpp.slice(0, 4).map(p => p.name).join(', ') + (noHpp.length > 4 ? ', dll.' : '.'), 'Isi modal per produk di menu Toko → Modal Produk.', '#/toko');
  // 4. Stok menipis
  for (const s of low.slice(0, 4)) add(s.stock <= s.mn / 2 ? 'bahaya' : 'perhatian', 'box', `Stok ${s.name} hampir habis`, `Sisa ${s.stock} pcs di semua toko.`, 'Segera restok supaya penjualan dan peringkat produk tidak turun.', '#/produk');
  // 5. ROAS iklan
  const roas = await Promise.all(allShops.map(async s => [s, await core({ ...f14, from: addDays(T, -6), shop: s.id }, [s.id]), await core({ ...f14, from: addDays(T, -13), to: addDays(T, -7), shop: s.id }, [s.id])]));
  for (const [s, a, b] of roas) {
    if (a.iklan > 200000 && a.roas != null) {
      if (a.roas < 3) add('bahaya', 'megaphone', `Iklan ${s.name} kurang efisien`, `ROAS 7 hari terakhir hanya ${d1(a.roas)}x (setiap Rp 1 iklan hanya jadi Rp ${d1(a.roas)} omzet).`, 'Matikan iklan produk yang ROAS-nya rendah (lihat menu Iklan).', '#/iklan');
      else if (b.roas && a.roas < b.roas * 0.75) add('perhatian', 'megaphone', `ROAS ${s.name} turun`, `Turun dari ${d1(b.roas)}x menjadi ${d1(a.roas)}x dibanding minggu sebelumnya.`, 'Cek iklan mana yang paling boros di menu Iklan.', '#/iklan');
    }
  }
  // 6. Belum cair terlalu lama
  if (stuck.n) add('perhatian', 'clock', `${stuck.n} pesanan selesai belum cair`, `Nilai kira-kira ${rp(stuck.g * 0.9)} sudah lebih dari 14 hari belum masuk.`, 'Cek pesanan tersebut di Seller Center; bisa jadi ada penahanan dana atau sengketa.', '#/dashboard');
  // 7. Sampel belum posting
  if (waiting.length) {
    const cost = waiting.reduce((a, s) => a + (s.cost || 0), 0);
    add('perhatian', 'gift', `${waiting.length} sampel belum diposting kreator`, `Sudah lebih dari 14 hari. Contoh: ${[...new Set(waiting.map(w => w.cname))].slice(0, 3).join(', ')}. Modal tertahan ${rp(cost)}.`, 'Ingatkan kreator lewat WhatsApp, atau tandai "tidak posting".', '#/kreator');
  }
  // 8. Kreator boros sampel
  if (bad.length) add('info', 'users', `${bad.length} kreator sudah dapat banyak sampel tanpa penjualan`, bad.slice(0, 3).map(b => `${b.name} (${b.n} sampel)`).join(', '), 'Pertimbangkan berhenti mengirim sampel ke mereka.', '#/kreator');

  out.sort((a, b) => rank[a.level] - rank[b.level]);
  return out;
}

// Ringkasan bahasa sederhana untuk Beranda
export async function buildAdvice(f, sum) {
  const alerts = await buildAlerts();
  const t = sum.totals, d = sum.delta;
  const status = alerts.some(a => a.level === 'bahaya') ? 'bahaya' : alerts.some(a => a.level === 'perhatian') ? 'waspada' : 'sehat';
  const headline = { sehat: 'Toko Anda dalam kondisi sehat', waspada: 'Toko Anda baik, tapi ada hal yang perlu dicek', bahaya: 'Ada masalah yang perlu segera ditangani' }[status];
  const lines = [];
  if (t.hppKosong > 0 && t.hpp === 0) lines.push(`Dalam ${sum.days} hari, uang yang benar-benar cair ${rp(t.cair)}. Laba bersih BELUM bisa dihitung karena modal produk belum diisi (menu Toko).`);
  else lines.push(`Dalam ${sum.days} hari, uang yang benar-benar cair ${rp(t.cair)}. Setelah modal barang dan iklan, laba bersih Anda ${rp(t.laba)} (${d1(t.margin * 100)}% dari uang cair).${t.hppKosong ? ' Ada barang yang modalnya belum diisi, jadi angka ini masih terlalu tinggi.' : ''}`);
  if (d.laba != null && !(t.hppKosong > 0 && t.hpp === 0)) lines.push(d.laba >= 0 ? `Laba naik ${(d.laba * 100).toFixed(0)}% dibanding periode sebelumnya.` : `Laba turun ${(-d.laba * 100).toFixed(0)}% dibanding periode sebelumnya.`);
  if (t.belumCair) lines.push(`Masih ada kira-kira ${rp(t.belumCair)} dari ${t.belumCairPesanan} pesanan yang belum cair (perkiraan).`);
  if (t.iklanDipotong > 0 && !t.iklanLaporan) lines.push(`Biaya iklan baru terbaca sebagian (${rp(t.iklanDipotong)} isi saldo otomatis yang dipotong dari pencairan). Impor laporan iklan Shopee untuk melihat ROAS.`);
  if (t.roas != null) lines.push(t.roas >= 5 ? `Iklan efisien: setiap Rp 1 iklan menghasilkan Rp ${d1(t.roas)} omzet.` : `Iklan perlu diperhatikan: setiap Rp 1 iklan hanya menghasilkan Rp ${d1(t.roas)} omzet.`);
  return { status, headline, lines, todo: alerts.slice(0, 4), alertCount: alerts.length };
}
