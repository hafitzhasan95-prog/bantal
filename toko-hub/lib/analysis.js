// Analisa toko & rekomendasi. Semua angka berasal dari data toko sendiri; asumsi ditandai jelas.
// Rumus lengkap: RUMUS-DAN-STRATEGI.md
import { db } from './db.js';
import { shopIds, inList, SELL } from './analytics.js';

const sum = (a, f = x => x) => a.reduce((s, x) => s + (f(x) || 0), 0);
const rpf = n => 'Rp ' + Math.round(n).toLocaleString('id-ID');
const pc = (n, d = 1) => (n * 100).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';

// Pengelompokan kolom rincian biaya Shopee (urutan penting: aturan pertama yang cocok dipakai)
const GROUPS = [
  ['refund', 'Refund ke pembeli', /Pengembalian Dana/i],
  ['xtra', 'Gratis Ongkir XTRA', /Gratis Ongkir XTRA/i],
  ['ams', 'Komisi afiliasi (AMS)', /Komisi AMS/i],
  ['topup', 'Isi saldo iklan otomatis', /Isi Saldo/i],
  ['kampanye', 'Biaya kampanye', /Kampanye/i],
  ['layanan', 'Layanan program (Promo XTRA+, Video XTRA)', /Biaya Transaksi|Layanan/i],
  ['platform', 'Biaya platform (administrasi + proses pesanan)', /Administrasi|Proses Pesanan/i],
  ['tetap', 'Biaya tetap lain per pesanan', /Premi|FBS|Hemat Biaya Kirim/i],
  ['pajak', 'Pajak (PPh)', /PPh|Pajak/i],
  ['voucher', 'Voucher & subsidi dari penjual', /Voucher|Cashback|Diskon Produk/i],
  ['ongkir', 'Ongkir bersih', /Ongkir|Ongkos Kirim|Biaya Kirim|Return to Seller/i],
];
const groupOf = h => GROUPS.find(g => g[2].test(h));
const FLAT = /Proses Pesanan|Premi|FBS|Hemat Biaya Kirim/i;   // biaya tetap per pesanan (tidak naik dengan harga)

export async function analyze(f) {
  const ids = await shopIds(f), L = inList(ids), W = [f.from, f.to];
  const [settled, createdAll, items, hppSettled, adRow] = await Promise.all([
    db.all(`SELECT id, gross, settled, fees, commission, ad_deduct, list_value FROM orders WHERE shop_id IN ${L} AND settled_day BETWEEN ? AND ?`, W),
    db.all(`SELECT id, day, hour, status, pstatus, COALESCE(is_sample,0) AS is_sample, gross, pay_method, cancel_reason, commission, buyer_hash, COALESCE(source,'api') AS source FROM orders WHERE shop_id IN ${L} AND day BETWEEN ? AND ?`, W),
    db.all(`SELECT i.sku, i.name, i.qty, i.price, i.list_price, p.hpp FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku WHERE o.shop_id IN ${L} AND o.day BETWEEN ? AND ? AND ${SELL('o')} AND COALESCE(o.source,'api')!='file-sebagian'`, W),
    db.get(`SELECT COALESCE(SUM(i.qty*p.hpp),0) AS h, COALESCE(SUM(CASE WHEN p.hpp IS NULL THEN i.qty ELSE 0 END),0) AS miss, COALESCE(SUM(i.qty),0) AS q FROM orders o JOIN order_items i ON i.order_id=o.id LEFT JOIN products p ON p.shop_id=o.shop_id AND p.sku=i.sku WHERE o.shop_id IN ${L} AND o.settled_day BETWEEN ? AND ?`, W),
    db.get(`SELECT COALESCE(SUM(spend),0) AS s FROM (SELECT COALESCE(MAX(CASE WHEN sku='' THEN spend END), SUM(spend)) AS spend FROM ad_spend WHERE shop_id IN ${L} AND day BETWEEN ? AND ? GROUP BY shop_id, day) ad`, W),
  ]);
  const created = createdAll.filter(o => o.source !== 'file-sebagian');   // pesanan 'sebagian' (hanya dikenal dari file penghasilan) tidak dipakai untuk metrik per-pesanan: pesanan batal tidak ada di sana, jadi akan menyesatkan
  // definisi yang sama dengan seluruh aplikasi (lihat SELL di analytics.js): batal = status asli CANCELLED; sampel dan belum-dibayar bukan penjualan
  const isBatal = o => (o.pstatus ? o.pstatus === 'CANCELLED' : o.status === 'batal'), isSell = o => !o.is_sample && !isBatal(o) && o.pstatus !== 'UNPAID';
  const live = created.filter(isSell);
  const adSpend = adRow.s;

  const out = { filter: f, cukup: settled.length >= 20 && live.length >= 20, jumlah: { dibuat: created.length, aktif: live.length, cair: settled.length } };
  const hppLengkap = hppSettled.q ? 1 - hppSettled.miss / hppSettled.q : 0;
  out.hppLengkap = hppLengkap;

  // ---------- 1. Ke mana uang pergi (pesanan yang sudah cair) ----------
  const G = sum(settled, o => o.gross), C = sum(settled, o => o.settled);
  const grp = Object.fromEntries(GROUPS.map(g => [g[0], 0])); const sub = {};
  let withFees = 0, withFeesGross = 0, flatTotal = 0;
  for (const o of settled) {
    if (!o.fees) continue;
    withFees++; withFeesGross += o.gross;
    for (const [h, v] of Object.entries(JSON.parse(o.fees))) { const g = groupOf(h); if (!g) continue; grp[g[0]] += v; sub[h] = (sub[h] || 0) + v; if (FLAT.test(h)) flatTotal += -v; }
  }
  const undetailed = sum(settled.filter(o => !o.fees), o => o.gross - o.settled);
  const hpp = hppSettled.h, iklanTambahan = Math.max(0, adSpend - sum(settled, o => o.ad_deduct)), laba = C - hpp - iklanTambahan;
  const row = (kunci, label, nilai) => ({ kunci, label, nilai, persen: G ? nilai / G : 0 });
  out.aliran = {
    omzet: G, cair: C, hpp, hppLengkap, iklanTambahan, laba, labaBisaDihitung: hppLengkap > 0.98,
    rincianTersedia: settled.length ? withFees / settled.length : 0,
    baris: [...GROUPS.map(g => row(g[0], g[1], grp[g[0]])).filter(r => Math.abs(r.nilai) > 0), ...(undetailed ? [row('lain', 'Potongan lain (tidak diperinci oleh sumber data)', -undetailed)] : [])],
    sub: Object.entries(sub).map(([h, v]) => ({ nama: h, nilai: v, persen: G ? v / G : 0 })).sort((a, b) => a.nilai - b.nilai),
  };
  const takeRate = G ? (G - C) / G : 0;
  const flatPerOrder = withFees ? flatTotal / withFees : 0;
  const potonganDetail = withFeesGross - sum(settled.filter(o => o.fees), o => o.settled);
  const variableRate = withFeesGross ? Math.max(0, (potonganDetail - flatTotal) / withFeesGross) : takeRate;

  // ---------- 2. Metrik kesehatan penjualan ----------
  const Gl = sum(live, o => o.gross), qtyAll = sum(items, i => i.qty);
  const aov = live.length ? Gl / live.length : 0, ipo = live.length ? qtyAll / live.length : 0;
  const cancelled = created.filter(isBatal);
  const byPay = {}; for (const o of created) { const k = o.pay_method || 'Tidak diketahui'; (byPay[k] ||= { metode: k, pesanan: 0, batal: 0 }); byPay[k].pesanan++; if (isBatal(o)) byPay[k].batal++; }
  const reasonOf = r => !r ? 'Tidak dicatat' : /belum d(i)?bayar|belum dibayar/i.test(r) ? 'Tidak dibayar (batal otomatis)' : /pengiriman gagal|gagal/i.test(r) ? 'Pengiriman gagal / tidak diterima' : /oleh Pembeli/i.test(r) ? 'Dibatalkan pembeli' : /penjual/i.test(r) ? 'Dibatalkan penjual' : 'Lainnya';
  const reasons = {}; for (const o of cancelled) { const k = reasonOf(o.cancel_reason); reasons[k] = (reasons[k] || 0) + 1; }
  const cod = created.filter(o => /COD/i.test(o.pay_method || ''));
  const codCancel = cod.filter(isBatal).length;
  const nonCod = created.filter(o => o.pay_method && !/COD/i.test(o.pay_method));
  const nonCodCancel = nonCod.filter(isBatal).length;
  let listSum = 0, netSum = 0; for (const i of items) if (i.list_price > 0) { listSum += i.list_price * i.qty; netSum += i.price * i.qty; }
  const fam = {}; for (const i of items) { const k = String(i.name || i.sku).split(' · ')[0]; fam[k] = (fam[k] || 0) + i.price * i.qty; }
  const famSorted = Object.entries(fam).sort((a, b) => b[1] - a[1]); const famTot = sum(famSorted, x => x[1]);
  const aff = settled.filter(o => o.commission > 0);
  const hours = Array(24).fill(0), dows = Array(7).fill(0);
  for (const o of live) { if (o.hour != null) hours[o.hour]++; dows[new Date(o.day + 'T00:00:00Z').getUTCDay()]++; }
  out.metrik = {
    aov, itemPerPesanan: ipo,
    takeRate, biayaTetapPerPesanan: flatPerOrder, biayaTetapPersenAov: aov ? flatPerOrder / aov : 0, biayaVariabel: variableRate,
    batal: { jumlah: cancelled.length, persen: created.length ? cancelled.length / created.length : 0, cod: cod.length ? codCancel / cod.length : null, nonCod: nonCod.length ? nonCodCancel / nonCod.length : null, porsiCod: (cod.length + nonCod.length) ? cod.length / (cod.length + nonCod.length) : 0, perMetode: Object.values(byPay).sort((a, b) => b.pesanan - a.pesanan), alasan: Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([alasan, n]) => ({ alasan, jumlah: n })) },
    kedalamanDiskon: listSum ? 1 - netSum / listSum : null,
    afiliasi: { persenPesanan: settled.length ? aff.length / settled.length : 0, persenOmzet: G ? sum(aff, o => o.gross) / G : 0, komisiRata: sum(aff, o => o.gross) ? sum(aff, o => o.commission) / sum(aff, o => o.gross) : 0, komisiTotal: sum(aff, o => o.commission), pesanan: aff.length },
    konsentrasi: { top1: famTot ? famSorted[0][1] / famTot : 0, top1Nama: famSorted[0]?.[0] || null, top3: famTot ? sum(famSorted.slice(0, 3), x => x[1]) / famTot : 0, jumlahProduk: famSorted.length },
    jam: hours, hari: dows,
    pembeli: (() => {   // tingkat beli ulang dalam periode ini (memakai sidik hash pembeli; nama asli tidak disimpan)
      const wb = live.filter(o => o.buyer_hash);
      if (wb.length < 20 || wb.length / Math.max(1, live.length) < 0.3) return { tersedia: false };
      const cnt = new Map(); for (const o of wb) cnt.set(o.buyer_hash, (cnt.get(o.buyer_hash) || 0) + 1);
      const buyers = cnt.size, rep = [...cnt.values()].filter(c => c >= 2).length, repOrders = [...cnt.values()].filter(c => c >= 2).reduce((a, c) => a + c, 0);
      return { tersedia: true, pembeli: buyers, beliUlang: buyers ? rep / buyers : 0, pesananDariUlang: wb.length ? repOrders / wb.length : 0, rataPesanan: buyers ? wb.length / buyers : 0, cakupan: wb.length / Math.max(1, live.length) };
    })(),
  };

  // ---------- 3. Ekonomi per varian ----------
  const V = {};
  for (const i of items) { const v = (V[i.sku] ||= { sku: i.sku, nama: i.name, qty: 0, omzet: 0, list: 0, hpp: i.hpp }); v.qty += i.qty; v.omzet += i.price * i.qty; v.list += (i.list_price || i.price) * i.qty; if (v.hpp == null) v.hpp = i.hpp; }
  out.varian = Object.values(V).filter(v => v.qty > 0).map(v => {
    const harga = v.omzet / v.qty, tetap = flatPerOrder / Math.max(1, ipo);
    const cm = v.hpp != null ? harga * (1 - variableRate) - tetap - v.hpp : null;
    return { sku: v.sku, nama: v.nama, qty: v.qty, omzet: v.omzet, harga, hargaCoret: v.list / v.qty, hpp: v.hpp, kontribusiUnit: cm, kontribusiPersen: cm != null ? cm / harga : null,
      roasImpas: cm != null && cm > 0 ? harga / cm : null, hargaImpas: v.hpp != null ? (v.hpp + tetap) / (1 - variableRate) : null, kontribusiTotal: cm != null ? cm * v.qty : null };
  }).sort((a, b) => b.omzet - a.omzet);

  out.rekomendasi = rekomendasi(out, { G, C, hpp, iklanTambahan, laba, withFees, flatTotal, settled, adSpend, takeRate, variableRate, flatPerOrder });
  return out;
}

// ---------- Rekomendasi (berbasis aturan; setiap butir memuat bukti, aksi, dan rumus) ----------
function rekomendasi(a, x) {
  const R = [], m = a.metrik, add = r => R.push({ prioritas: 2, rp: null, ...r });
  const K = x.laba + 0;                                   // kontribusi sesudah semua biaya & modal (periode ini)
  const hppOk = a.aliran.labaBisaDihitung;
  const kontribusiPerPesanan = a.jumlah.cair ? (hppOk ? x.laba : x.C) / a.jumlah.cair : 0;

  if (!hppOk) add({ id: 'hpp', prioritas: 1, judul: 'Isi modal (HPP) semua produk dulu', bukti: [`Modal baru terisi untuk ${pc(a.hppLengkap, 0)} barang terjual.`, 'Tanpa modal, laba, titik impas iklan, dan batas aman harga tidak bisa dihitung. Rekomendasi bergantung-modal di bawah ditahan.'], aksi: ['Menu Toko → Modal produk (HPP). Isi harga beli/produksi per pcs, termasuk kemasan.'], rumus: 'Laba = Uang cair − Modal − Iklan tambahan − Sampel' });

  // 1) Biaya platform & program berbayar
  if (a.aliran.rincianTersedia > 0.5 && x.G) {
    const progs = a.aliran.sub.filter(s => /XTRA|Kampanye/i.test(s.nama) && -s.nilai / x.G >= 0.01).slice(0, 3);
    for (const p of progs) {
      const cost = -p.nilai, batas = hppOk ? cost / (K + cost) : null;
      add({ id: 'program-' + p.nama, prioritas: 2, rp: cost, judul: `Uji manfaat program berbayar: ${p.nama}`,
        bukti: [`Biaya ${rpf(cost)} = ${pc(cost / x.G)} dari omzet pada periode ini.`, hppOk ? `Mematikannya hanya menguntungkan jika pesanan turun kurang dari ${pc(batas)} (batas aman).` : 'Batas aman belum bisa dihitung sampai modal diisi.'],
        aksi: ['Cek di Seller Centre apakah program ini opsional untuk toko Anda (tidak semua bisa dimatikan).', 'Uji 14 hari: matikan/kurangi, bandingkan pesanan per hari dengan 14 hari sebelumnya pada hari-jam yang sama.', 'Jika penurunan pesanan di bawah batas aman, biarkan mati dan alihkan dananya ke iklan produk berlaba tinggi.'],
        rumus: 'Batas aman penurunan pesanan = Biaya program ÷ (Kontribusi sekarang + Biaya program)', dampak: `Hemat maksimal ${rpf(cost)} per periode ini jika pesanan tidak turun` });
    }
  }
  // 2) Afiliasi / komisi
  if (m.afiliasi.persenPesanan >= 0.3) add({ id: 'afiliasi', prioritas: 1, rp: m.afiliasi.komisiTotal, judul: 'Afiliasi menyumbang banyak pesanan: atur komisi menurut margin produk',
    bukti: [`${pc(m.afiliasi.persenPesanan, 0)} pesanan cair memakai komisi afiliasi (${m.afiliasi.pesanan} pesanan), rata-rata ${pc(m.afiliasi.komisiRata)} dari nilai pesanan, total ${rpf(m.afiliasi.komisiTotal)}.`, 'Jika pesanan itu akan terjadi juga tanpa afiliasi, komisi ini adalah biaya yang bisa dihemat; jika tidak, komisi adalah biaya akuisisi yang wajar.'],
    aksi: ['Komisi per produk jangan melebihi 50% dari margin kontribusi sebelum komisi (aturan aman).', 'Tinggikan komisi hanya untuk produk berkontribusi tinggi/stok banyak; turunkan untuk produk tipis.', 'Bandingkan pesanan harian saat komisi diturunkan 1-2 poin selama 7-14 hari untuk melihat seberapa sensitif volumenya.'],
    rumus: 'Komisi maksimum aman = 50% × (Kontribusi unit sebelum komisi ÷ Harga)', dampak: `Tiap turun 1 poin komisi menghemat ≈ ${rpf(0.01 * sum(x.settled.filter(o => o.commission > 0), o => o.gross))} per periode ini` });
  // 3) Pembatalan
  if (m.batal.persen > 0.08) {
    const rec = Math.round(m.batal.jumlah * 0.25), nilai = rec * kontribusiPerPesanan;
    const top = m.batal.alasan[0];
    add({ id: 'batal', prioritas: 1, rp: nilai, judul: `Tekan pembatalan (${pc(m.batal.persen)} pesanan batal)`,
      bukti: [`${m.batal.jumlah} dari ${a.jumlah.dibuat} pesanan dibatalkan.`, m.batal.cod != null && m.batal.nonCod != null ? `COD batal ${pc(m.batal.cod)} vs non-COD ${pc(m.batal.nonCod)} (COD = ${pc(m.batal.porsiCod, 0)} pesanan).` : 'Metode bayar tidak tersedia pada data ini.', top ? `Alasan terbanyak: ${top.alasan} (${top.jumlah}).` : ''].filter(Boolean),
      aksi: ['Non-COD batal karena tidak dibayar: kirim pesan pengingat bayar otomatis (chat Shopee/TikTok) beberapa jam sebelum batas waktu.', 'COD: konfirmasi alamat dan nomor lewat chat sebelum kirim untuk menekan "pengiriman gagal".', 'Tampilkan estimasi tiba dan stok yang akurat agar pembeli tidak mengubah pesanan.'],
      rumus: 'Nilai pulih = Pesanan batal × 25% (asumsi) × Kontribusi per pesanan', dampak: `Mengembalikan 25% (asumsi) ≈ ${rec} pesanan ≈ ${rpf(nilai)} per periode ini${hppOk ? '' : ' (batas atas: modal belum diisi)'}` });
  }
  // 4) Kedalaman diskon & uji harga naik kecil
  if (m.kedalamanDiskon != null && m.kedalamanDiskon >= 0.5) {
    const top = a.varian.find(v => v.kontribusiPersen != null && v.kontribusiUnit > 0);
    const dp = 0.05, delta = top ? dp * top.harga * (1 - x.variableRate) : 0, bep = top ? delta / (top.kontribusiUnit + delta) : null;
    add({ id: 'diskon', prioritas: 2, rp: null, judul: 'Harga coret sangat tinggi: jangan turunkan harga lagi, uji kenaikan kecil',
      bukti: [`Rata-rata diskon dari harga coret ${pc(m.kedalamanDiskon, 0)}. Harga coret sudah tidak menambah daya tarik jika pembeli terbiasa dengan harga jual sekarang.`, top ? `Contoh ${top.nama}: harga jual ${rpf(top.harga)}, kontribusi ${rpf(top.kontribusiUnit)}/pcs (${pc(top.kontribusiPersen)}). Naik ${pc(dp, 0)} tetap untung selama volume turun kurang dari ${pc(bep)}.` : 'Uji harga butuh modal terisi.'],
      aksi: ['Naikkan harga jual 3-5% pada satu varian saja selama 7-14 hari, sambil menambah nilai (hadiah kecil, panduan pemakaian, garansi).', 'Pantau pesanan per hari dan konversi, lalu putuskan memakai batas volume di samping.', 'Jangan menurunkan harga untuk mengejar pesaing; kompetisi harga menggerus kontribusi lebih cepat daripada menaikkan volume.'],
      rumus: 'Batas penurunan volume = Δ ÷ (Kontribusi unit + Δ), dengan Δ = Δharga% × Harga × (1 − biaya variabel%)', dampak: top ? `Bila volume bertahan, naik ${pc(dp, 0)} ≈ +${rpf(delta * top.qty)} kontribusi pada varian itu per periode (batas atas)` : null });
  }
  // 5) Nilai pesanan & paket
  if (m.itemPerPesanan < 1.15 && a.jumlah.aktif >= 30) {
    const avgCm = a.varian.filter(v => v.kontribusiUnit > 0).slice(0, 3);
    const unit = avgCm.length ? sum(avgCm, v => v.kontribusiUnit) / avgCm.length : 0, nilai = 0.1 * a.jumlah.aktif * unit;
    add({ id: 'paket', prioritas: 2, rp: nilai || null, judul: 'Naikkan nilai per pesanan lewat paket, bukan potongan harga',
      bukti: [`Rata-rata ${m.itemPerPesanan.toLocaleString('id-ID', { maximumFractionDigits: 2 })} pcs per pesanan; nilai rata-rata ${rpf(m.aov)}.`, `Biaya tetap per pesanan ${rpf(m.biayaTetapPerPesanan)} (${pc(m.biayaTetapPersenAov)} dari nilai pesanan) tidak turun saat nilai pesanan kecil.`],
      aksi: ['Buat paket 2-3 pcs atau kombinasi varian dengan harga per-pcs sedikit lebih hemat dari satuan.', 'Diskon paket maksimum = biaya tetap per pesanan yang dihemat + ongkir yang Anda subsidi.', 'Letakkan paket di foto pertama dan judul produk, dengan keterangan "lebih hemat".'],
      rumus: 'Diskon paket maksimum per tambahan pcs ≈ Biaya tetap per pesanan + subsidi ongkir per pesanan', dampak: nilai ? `Jika 10% pesanan (asumsi) naik 1 pcs ≈ +${rpf(nilai)} per periode` : null });
  }
  // 6) Varian: dorong yang berkontribusi tinggi
  const vs = a.varian.filter(v => v.kontribusiUnit != null && v.qty >= 10);
  if (vs.length >= 2) { const best = [...vs].sort((p, q) => q.kontribusiUnit - p.kontribusiUnit)[0], worst = [...vs].sort((p, q) => p.kontribusiUnit - q.kontribusiUnit)[0];
    if (best.sku !== worst.sku && best.kontribusiUnit > worst.kontribusiUnit * 1.3) add({ id: 'varian', prioritas: 2, rp: (best.kontribusiUnit - worst.kontribusiUnit) * 0.1 * worst.qty, judul: 'Arahkan pembeli ke varian yang paling menguntungkan',
      bukti: [`${best.nama}: kontribusi ${rpf(best.kontribusiUnit)}/pcs; ${worst.nama}: ${rpf(worst.kontribusiUnit)}/pcs.`], aksi: ['Jadikan varian terbaik varian pertama/bawaan, dan tampilkan di foto utama.', 'Arahkan iklan dan afiliasi ke varian terbaik.', 'Pertimbangkan menaikkan harga varian terlemah atau menghentikannya jika kontribusinya ≤ 0.'],
      rumus: 'Kontribusi unit = Harga × (1 − biaya variabel%) − biaya tetap per pcs − Modal', dampak: `Memindahkan 10% (asumsi) pembeli varian terlemah ≈ +${rpf((best.kontribusiUnit - worst.kontribusiUnit) * 0.1 * worst.qty)} per periode` }); }
  // 7) Iklan
  if (!x.adSpend) add({ id: 'iklan-data', prioritas: 2, judul: 'Impor laporan iklan agar ROAS & titik impas bisa dipakai',
    bukti: ['Belum ada data biaya iklan lengkap; yang terbaca hanya isi saldo otomatis yang dipotong dari pencairan.'], aksi: ['Menu Iklan → impor laporan harian dari Shopee Ads / TikTok Ads.', 'Setelah ada data, aplikasi memberi saran naik/turun anggaran per produk memakai titik impas.'], rumus: 'ROAS impas = Harga ÷ Kontribusi unit sebelum iklan' });
  else { const bad = a.varian.filter(v => v.roasImpas).slice(0, 3); if (bad.length) add({ id: 'iklan-impas', prioritas: 2, judul: 'Gunakan ROAS impas per produk sebagai batas iklan',
    bukti: bad.map(v => `${v.nama}: ROAS impas ${v.roasImpas.toLocaleString('id-ID', { maximumFractionDigits: 1 })}x (harga ${rpf(v.harga)}, kontribusi ${rpf(v.kontribusiUnit)}).`),
    aksi: ['Hentikan iklan yang ROAS-nya di bawah ROAS impas selama 7 hari.', 'Naikkan anggaran 20% setiap 3 hari hanya untuk iklan dengan ROAS ≥ 1,5× ROAS impas.'], rumus: 'ROAS impas = Harga ÷ Kontribusi unit sebelum iklan' }); }
  // 8) Waktu
  const hSum = sum(m.jam), top3h = m.jam.map((n, h) => [h, n]).sort((p, q) => q[1] - p[1]).slice(0, 3);
  if (hSum >= 50) { const share = sum(top3h, t => t[1]) / hSum; add({ id: 'waktu', prioritas: 3, judul: 'Fokuskan iklan, live, dan voucher di jam ramai',
    bukti: [`3 jam teratas (${top3h.map(t => String(t[0]).padStart(2, '0') + ':00').join(', ')}) menyumbang ${pc(share, 0)} pesanan.`, `Hari terbanyak: ${['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][m.hari.indexOf(Math.max(...m.hari))]}.`],
    aksi: ['Jadwalkan live/voucher/iklan 1-2 jam sebelum jam ramai.', 'Kurangi anggaran iklan di jam sepi (jam dengan pesanan terendah).'], rumus: 'Porsi jam = Pesanan di jam itu ÷ Total pesanan' }); }
  // 8b) Retensi (butuh data pembeli)
  if (m.pembeli?.tersedia && m.pembeli.beliUlang < 0.12) { const d = 0.05, nilai = m.pembeli.pembeli * d * kontribusiPerPesanan; add({ id: 'retensi', prioritas: 2, rp: nilai || null, judul: 'Beli ulang masih rendah: bangun alasan untuk kembali tanpa diskon',
    bukti: [`Hanya ${pc(m.pembeli.beliUlang)} pembeli yang membeli lebih dari sekali pada periode ini (${m.pembeli.pembeli} pembeli, ${m.pembeli.rataPesanan.toLocaleString('id-ID', { maximumFractionDigits: 2 })} pesanan per pembeli).`, 'Periode pendek bisa menurunkan angka ini untuk produk yang habis dalam waktu lama; bandingkan dengan siklus pemakaian produk.'],
    aksi: ['Kirim chat ucapan terima kasih + panduan pemakaian setelah pesanan selesai, dan pengingat isi ulang mendekati produk habis.', 'Tawarkan paket isi ulang atau gratis ongkir untuk pesanan berikutnya, bukan potongan harga.', 'Minta ulasan beserta foto agar produk lebih meyakinkan pembeli baru dan lama.'],
    rumus: 'Nilai tambah = Pembeli × Kenaikan beli ulang (asumsi 5 poin) × Kontribusi per pesanan', dampak: `Naik 5 poin (asumsi) ≈ +${rpf(nilai)} per periode${hppOk ? '' : ' (batas atas: modal belum diisi)'}` }); }
  // 9) Konsentrasi produk
  if (m.konsentrasi.top1 > 0.5 && m.konsentrasi.jumlahProduk >= 2) add({ id: 'konsentrasi', prioritas: 3, judul: 'Ketergantungan pada satu produk tinggi',
    bukti: [`${m.konsentrasi.top1Nama}: ${pc(m.konsentrasi.top1, 0)} omzet; 3 teratas ${pc(m.konsentrasi.top3, 0)}.`], aksi: ['Tambah produk pelengkap yang dibeli bersama produk utama (mis. aksesori/paket).', 'Pantau pesaing langsung produk utama; satu perubahan di sana berdampak besar ke omzet Anda.'], rumus: 'Porsi produk = Omzet produk ÷ Omzet total' });
  return R.sort((p, q) => p.prioritas - q.prioritas || (q.rp || 0) - (p.rp || 0));
}
