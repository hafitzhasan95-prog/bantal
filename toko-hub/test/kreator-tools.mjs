// Menguji alat hitung Kreator (fungsi murni): kelompok, keterlibatan, cek tarif, tautan, template, WhatsApp, reward, SPK, CSV.
import assert from 'node:assert/strict';
import { tierOf, engagement, posisiEr, ratecard, parsePostUrl, hostTikTokOk, renderTemplate, waNumber, waLink, cleanRule, hitungReward, buatSpk, toCsv } from '../lib/kreator-tools.js';
import { resolveShort } from '../lib/routes-kreator.js';

let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; });
console.log('Alat hitung Kreator');

await ok('kelompok kreator menurut pengikut (batas 10 rb, 100 rb, 1 jt) dan data kosong', () => {
  assert.equal(tierOf(9999), 'nano'); assert.equal(tierOf(10000), 'mikro'); assert.equal(tierOf(99999), 'mikro'); assert.equal(tierOf(100000), 'makro'); assert.equal(tierOf(1e6), 'mega');
  assert.equal(tierOf(null), null); assert.equal(tierOf(''), null); assert.equal(tierOf(-5), null); assert.equal(tierOf('abc'), null);
});
await ok('keterlibatan: ER per tayangan & per pengikut dihitung dari suka+komentar+bagikan', () => {
  const r = engagement({ views: 1000, likes: 50, comments: 10, shares: 5, followers: 5000 });
  assert.equal(r.ok, true); assert.equal(r.interaksi, 65); assert.equal(r.erTayang, 0.065); assert.equal(r.erPengikut, 0.013); assert.deepEqual(r.catatan, []);
});
await ok('keterlibatan: data kurang diberi catatan, bukan angka karangan; interaksi > tayangan diperingatkan; semua kosong ditolak', () => {
  const a = engagement({ likes: 10 }); assert.equal(a.erTayang, null); assert.equal(a.erPengikut, null); assert.equal(a.catatan.length, 2);
  const b = engagement({ views: 10, likes: 50 }); assert.ok(b.catatan.some(c => /lebih besar dari tayangan/.test(c)));
  assert.equal(engagement({ views: 1000 }).ok, false); assert.equal(engagement({}).ok, false);
  assert.equal(engagement({ views: 0, likes: 5 }).erTayang, null, 'tayangan 0 tidak boleh membagi dengan nol');
});
await ok('posisi ER dibanding video toko sendiri; kurang dari 5 data tidak diberi label', () => {
  const all = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1];
  assert.equal(posisiEr(0.1, all).label, 'di atas rata-rata toko'); assert.equal(posisiEr(0.01, all).label, 'di bawah rata-rata toko'); assert.equal(posisiEr(0.05, all).label, 'sekitar rata-rata toko');
  assert.equal(posisiEr(0.05, [0.01, 0.02]).label, null); assert.equal(posisiEr(null, all).label, null);
});
await ok('cek tarif: titik impas, untung diharapkan, dan tiga vonis (layak / tipis / tidak layak)', () => {
  const layak = ratecard({ tarif: 500000, omzetPerVideo: 5e6, margin: 0.2, tayangan: 100000, nVideo: 5 });
  assert.equal(layak.titikImpasOmzet, 2500000); assert.equal(layak.untungDiharapkan, 500000); assert.equal(layak.rasio, 2); assert.equal(layak.vonis, 'layak'); assert.equal(layak.cpm, 5000);
  const tipis = ratecard({ tarif: 500000, omzetPerVideo: 3e6, margin: 0.2, nVideo: 5 }); assert.equal(tipis.vonis, 'tipis'); assert.equal(tipis.untungDiharapkan, 100000); assert.equal(tipis.roi, 0.2);
  const rugi = ratecard({ tarif: 500000, omzetPerVideo: 2e6, margin: 0.2, nVideo: 5 }); assert.equal(rugi.vonis, 'tidak-layak'); assert.equal(rugi.untungDiharapkan, -100000);
});
await ok('cek tarif: tanpa dasar tidak dinilai (bukan ditebak); data historis sedikit diberi catatan; tarif wajib', () => {
  assert.equal(ratecard({ tarif: 1000, omzetPerVideo: null, margin: 0.2 }).vonis, 'tidak-bisa-dinilai');
  assert.equal(ratecard({ tarif: 1000, omzetPerVideo: 5000, margin: null }).vonis, 'tidak-bisa-dinilai');
  assert.match(ratecard({ tarif: 1000, omzetPerVideo: 5000, margin: 0 }).alasan, /nol atau negatif/);
  assert.equal(ratecard({ tarif: 1000, omzetPerVideo: 5000, margin: -0.1 }).vonis, 'tidak-bisa-dinilai');
  assert.ok(ratecard({ tarif: 1000, omzetPerVideo: 9000, margin: 0.5, nVideo: 2 }).catatan.some(c => /2 video/.test(c)));
  assert.equal(ratecard({}).ok, false); assert.equal(ratecard({ tarif: 0 }).ok, false);
});
await ok('tautan postingan: video panjang, tautan pendek, profil, Instagram, host lain, dan masukan tidak valid', () => {
  const a = parsePostUrl('https://www.tiktok.com/@dinda.rahma/video/7123456789012345678?is_from_webapp=1'); assert.deepEqual([a.platform, a.username, a.videoId, a.pendek], ['tiktok', 'dinda.rahma', '7123456789012345678', false]);
  assert.equal(parsePostUrl('https://vt.tiktok.com/ZSabc123/').pendek, true); assert.equal(parsePostUrl('https://vm.tiktok.com/ZSabc123/').pendek, true); assert.equal(parsePostUrl('https://www.tiktok.com/t/ZSabc123/').pendek, true);
  assert.deepEqual([parsePostUrl('https://www.tiktok.com/@dinda').profil, parsePostUrl('https://www.tiktok.com/@dinda').videoId], [true, null]);
  assert.equal(parsePostUrl('https://www.instagram.com/reel/abc/').platform, 'instagram'); assert.equal(parsePostUrl('https://contoh.com/x').platform, 'lain');
  for (const bad of ['', null, 'bukan url', 'javascript:alert(1)', 'ftp://tiktok.com/@a/video/1234567890']) assert.equal(parsePostUrl(bad), null, String(bad));
});
await ok('hanya host TikTok yang boleh diikuti saat membuka tautan pendek', () => {
  for (const h of ['vm.tiktok.com', 'vt.tiktok.com', 'www.tiktok.com', 'tiktok.com', 'm.tiktok.com']) assert.equal(hostTikTokOk(h), true, h);
  for (const h of ['evil.com', 'tiktok.com.evil.com', 'xtiktok.com', 'tiktok.co', '', null, '127.0.0.1', 'vm.tiktok.com.evil.com']) assert.equal(hostTikTokOk(h), false, String(h));
});
await ok('membuka tautan pendek: mengikuti pengalihan ke video; menolak alamat non-TikTok, http, dan tanpa tujuan', async () => {
  const mk = map => async url => { const loc = map[url]; return { headers: { get: k => (k === 'location' ? loc : null) } }; };
  const r = await resolveShort('https://vt.tiktok.com/ZSabc/', mk({ 'https://vt.tiktok.com/ZSabc/': 'https://www.tiktok.com/@dinda/video/7123456789012345678?x=1' }));
  assert.equal(r.videoId, '7123456789012345678'); assert.equal(r.username, 'dinda');
  assert.equal(await resolveShort('https://vt.tiktok.com/ZSabc/', mk({ 'https://vt.tiktok.com/ZSabc/': 'https://evil.com/@a/video/7123456789012345678' })), null);
  assert.equal(await resolveShort('https://vt.tiktok.com/ZSabc/', mk({ 'https://vt.tiktok.com/ZSabc/': 'http://www.tiktok.com/@a/video/7123456789012345678' })), null);
  assert.equal(await resolveShort('https://vt.tiktok.com/ZSabc/', mk({})), null);
  assert.equal(await resolveShort('http://vt.tiktok.com/ZSabc/', mk({})), null);
  const loop = { 'https://vt.tiktok.com/a': 'https://vt.tiktok.com/b', 'https://vt.tiktok.com/b': 'https://vt.tiktok.com/a' }; assert.equal(await resolveShort('https://vt.tiktok.com/a', mk(loop)), null, 'pengalihan berputar harus berhenti');
  assert.equal(await resolveShort('https://vt.tiktok.com/a', async () => { throw new Error('jaringan'); }), null);
});
await ok('template: variabel diisi; yang kosong dan yang tidak dikenal dilaporkan, tidak diganti diam-diam', () => {
  const r = renderTemplate('Halo {nama}, {foo} komisi {komisi} {NAMA}', { nama: 'Dinda' });
  assert.equal(r.text, 'Halo Dinda, {foo} komisi {komisi} Dinda'); assert.deepEqual(r.kosong, ['komisi']); assert.deepEqual(r.tidakDikenal, ['foo']);
  assert.equal(renderTemplate('tanpa variabel', {}).text, 'tanpa variabel');
});
await ok('nomor WhatsApp: berbagai format Indonesia dinormalkan; yang tidak masuk akal ditolak', () => {
  for (const x of ['0812-3456-7890', '+62 812 3456 7890', '6281234567890', '081234567890', '+6281234567890', '0062 812 3456 7890']) assert.equal(waNumber(x), '6281234567890', x);
  assert.equal(waNumber('812345678'), '62812345678');
  for (const x of ['', null, '123', 'abc', '0']) assert.equal(waNumber(x), null, String(x));
  assert.equal(waLink('08123456789', 'Halo & selamat'), 'https://wa.me/628123456789?text=Halo%20%26%20selamat'); assert.equal(waLink('abc', 'x'), null);
});
await ok('reward: tingkat tertinggi yang tercapai, bonus per video, syarat minimal video, batas maksimal', () => {
  const rule = cleanRule({ tiers: [{ min: 5e6, bonus: 100000, persen: 2 }, { min: 1e6, bonus: 50000 }], bonusPerVideo: 10000, minVideo: 2, maks: 400000 });
  assert.deepEqual(rule.tiers.map(t => t.min), [1e6, 5e6], 'tingkat diurutkan naik');
  const a = hitungReward(rule, { omzet: 6e6, videoAktif: 3 }); assert.deepEqual([a.tier, a.bonusTier, a.bonusVideo, a.bonus, a.layak, a.dipotongMaks], [5e6, 220000, 30000, 250000, true, false]);
  const b = hitungReward(rule, { omzet: 6e6, videoAktif: 1 }); assert.deepEqual([b.layak, b.bonus], [false, 0]);
  const c = hitungReward(rule, { omzet: 500000, videoAktif: 5 }); assert.deepEqual([c.tier, c.bonus], [null, 50000]);
  const d = hitungReward(rule, { omzet: 6e6, videoAktif: 30 }); assert.deepEqual([d.bonus, d.dipotongMaks], [400000, true]);
  const e = hitungReward(rule, { omzet: 1e6, videoAktif: 2 }); assert.equal(e.tier, 1e6, 'tepat di batas termasuk tingkat itu'); assert.equal(e.bonus, 70000);
});
await ok('aturan reward: persen > 100 ditolak; tingkat tanpa bonus dibuang; masukan sampah jadi aturan kosong', () => {
  assert.throws(() => cleanRule({ tiers: [{ min: 1, persen: 150 }] }), /100/);
  assert.equal(cleanRule({ tiers: [{ min: 1000, bonus: 0, persen: 0 }, { min: 'x', bonus: 5 }] }).tiers.length, 0);
  assert.deepEqual(cleanRule(null), { tiers: [], bonusPerVideo: 0, minVideo: 0, maks: 0 }); assert.deepEqual(cleanRule('abc'), { tiers: [], bonusPerVideo: 0, minVideo: 0, maks: 0 });
});
await ok('SPK: memuat para pihak, fee, komisi, periode, dan catatan bukan nasihat hukum', () => {
  const s = buatSpk({ pihak1: 'Toko Maju', creator: { name: 'Dinda', handle: '@dinda', address: 'Jl. Mawar 1' }, campaign: { name: 'Promo Akhir Tahun', start_day: '2026-12-01', end_day: '2026-12-31' }, tarif: 500000, komisiPersen: 12, jumlahVideo: 3, pembayaran: 'setelah posting', tanggal: '2026-11-30' });
  const t = JSON.stringify(s); assert.match(t, /Toko Maju/); assert.match(t, /Dinda \(@dinda\)/); assert.match(t, /Jl\. Mawar 1/); assert.match(t, /Promo Akhir Tahun/); assert.match(t, /500[.,]000/); assert.match(t, /12%/); assert.match(t, /3 konten video/);
  assert.match(t, /1 Desember 2026 sampai 31 Desember 2026/); assert.match(s.catatan, /bukan nasihat hukum/); assert.equal(s.tanggal, '30 November 2026'); assert.ok(s.pasal.length >= 8);
  const k = buatSpk({ creator: { name: 'X' }, tarif: null }); assert.match(JSON.stringify(k), /Fee tetap: tidak ada/);
});
await ok('CSV: titik koma + BOM, kutip bila perlu, angka bulat, desimal koma, dan penangkal injeksi rumus', () => {
  const c = toCsv([{ a: 'Dinda; "Rahma"', b: 1500, c: 0.5, d: '=HYPERLINK("x")', e: null, f: '@sum', g: '-1+1' }], [['a', 'Nama'], ['b', 'Omzet'], ['c', 'Rasio'], ['d', 'Rumus'], ['e', 'Kosong'], ['f', 'At'], ['g', 'Min']]);
  assert.ok(c.startsWith('﻿')); const [h, r] = c.slice(1).trim().split('\r\n'); assert.equal(h, 'Nama;Omzet;Rasio;Rumus;Kosong;At;Min');
  assert.equal(r, '"Dinda; ""Rahma""";1500;0,5;"\'=HYPERLINK(""x"")";;\'@sum;\'-1+1');
});
console.log(n ? `\n${n} tes gagal` : 'Semua tes lulus'); process.exit(n ? 1 : 0);
