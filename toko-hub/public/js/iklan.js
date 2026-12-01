import { $, esc, ic, api, S, can, rp, rpS, num, pctS, dec, tgl, pfDot, qs, kpi, chart, head, badge, empty, openModal, closeModal, toast, fail } from './core.js';

export function sumberNote(jenis) {
  const demo = S.shops.some(x => x.demo), real = S.shops.some(x => !x.demo);
  const tk = S.shops.some(x => x.platform === 'tiktok' && !x.demo), sp = S.shops.some(x => x.platform === 'shopee' && !x.demo), n = [];
  if (demo && real) n.push('<b>Data contoh masih ikut terhitung</b> di halaman ini. Hapus lewat Toko, tombol "Hapus data contoh".');
  if (jenis === 'iklan') { if (tk) n.push('TikTok Shop: biaya iklan <b>tidak</b> tersinkron lewat API toko (API iklannya terpisah). Isi lewat "Catat biaya iklan" atau impor di bawah.'); if (sp) n.push('Shopee: dari file Penghasilan hanya terbaca <b>isi saldo iklan otomatis</b>. Biaya iklan lengkap perlu laporan Shopee Ads (impor) atau API iklan.'); }
  if (jenis === 'kreator') { if (tk) n.push('TikTok Shop: nama kreator dan komisi terbaca <b>otomatis</b> dari pesanan afiliasi setiap sinkron. Kreator yang belum muncul biasanya belum punya pesanan afiliasi; cek Catatan koneksi di menu Toko bila ada yang janggal.'); if (sp) n.push('Shopee: komisi afiliasi (AMS) terbaca per pesanan, tetapi file tidak memuat nama kreatornya.'); }
  return n.length ? `<div class="note">${ic('info', 16)}<div>${n.join('<br>')}</div></div>` : '';
}
const VB = { untung: 'ok', pantau: 'warn', rugi: 'bad' };
const LAB = { unggul: ['Unggul', 'ok'], lemah: ['Lemah', 'bad'], 'rata-rata': ['Rata-rata', ''], 'data-sedikit': ['Data sedikit', ''] };
const dash = '—', mx = v => (v == null ? dash : dec(v) + 'x'), rpN = v => (v == null ? dash : rp(v));
export async function pageIklan() {
  const d = await api('/api/ads' + qs()), t = d.totals, p = d.pilih, edit = can('data:ubah'), m = d.margin, roiTxt = v => (v == null ? dash : (v >= 0 ? '+' : '−') + dec(Math.abs(v) * 100, 0) + '%');
  const per = d.periode.map(x => `<tr><td><b>${x.label}</b><span class="sub">${x.dari === x.sampai ? tgl(x.dari) : tgl(x.dari) + ' – ' + tgl(x.sampai)}</span></td><td class="n">${rpN(x.biaya)}</td><td class="n">${rpN(x.omzetIklan)}</td><td class="n">${x.pesanan ? num(x.pesanan) : dash}</td><td class="n">${rpN(x.biayaPerPesanan == null ? null : Math.round(x.biayaPerPesanan))}</td><td class="n">${mx(x.roas)}</td><td class="n">${roiTxt(x.roi)}</td><td class="n adv">${x.persenOmzet == null ? dash : pctS(x.persenOmzet)}</td></tr>`).join('');
  const kr = d.kreatif.rows.map(r => { const l = LAB[r.label]; return `<tr><td>${esc(r.creative || '(tanpa nama materi)')}<span class="sub">${esc(r.campaign || '')}</span><span class="sub mo">${rp(r.biaya)} · ${num(r.pesanan)} pesanan · ROAS ${mx(r.roas)}</span></td><td class="n">${rp(r.biaya)}</td><td class="n">${rpN(r.omzetIklan)}</td><td class="n">${num(r.pesanan)}</td><td class="n">${rpN(r.biayaPerPesanan == null ? null : Math.round(r.biayaPerPesanan))}</td><td class="n">${mx(r.roas)}</td><td class="n adv">${r.ctr == null ? dash : pctS(r.ctr)}</td><td class="n adv">${r.cvr == null ? dash : pctS(r.cvr)}</td><td>${badge(l[0], l[1])}<span class="sub">${esc(r.alasan)}</span></td></tr>`; }).join('');
  return head('Iklan', 'megaphone', 'Apakah uang iklan menghasilkan untung? ROAS = omzet iklan ÷ biaya iklan. ROI memperhitungkan margin tokomu.', edit ? `<button class="btn primary" data-act="ad-new">${ic('plus', 16)} Catat biaya iklan</button>` : '') + sumberNote('iklan') + (d.adaData ? '' : `<div class="note">${ic('info', 16)}<div><b>Belum ada data iklan.</b> Impor laporan iklan dari file di bagian bawah halaman (ekspor dari TikTok Ads Manager atau Seller Center), atau catat biayanya manual.</div></div>`) + `
  <div class="card"><div class="ch"><h3>Ringkasan per periode</h3><span class="mut small">tidak mengikuti filter tanggal di atas</span></div><div class="tw"><table class="ptbl"><thead><tr><th>Periode</th><th class="n">Biaya iklan</th><th class="n">Omzet iklan</th><th class="n">Pesanan iklan</th><th class="n">Biaya / pesanan</th><th class="n">ROAS</th><th class="n">ROI</th><th class="n adv">Biaya ÷ omzet toko</th></tr></thead><tbody>${per}</tbody></table></div></div>
  <div class="sech"><h2>${tgl(p.dari)}${p.dari === p.sampai ? '' : ' s/d ' + tgl(p.sampai)}</h2></div>
  <div class="grid g3">
    ${kpi('Total biaya iklan', rpS(p.biaya), 'selama periode ini', null, { icon: 'megaphone', full: rp(p.biaya) })}
    ${kpi('Omzet iklan', rpS(p.omzetIklan), p.porsiOmzetIklan != null ? `${pctS(p.porsiOmzetIklan)} dari omzet toko` : 'angka atribusi platform', null, { icon: 'wallet', full: rp(p.omzetIklan) })}
    ${kpi('ROAS', mx(p.roas), p.roas != null ? `Rp 1 iklan → Rp ${dec(p.roas)} omzet` : 'belum bisa dihitung: omzet iklan belum ada', null, { icon: 'up' })}
    ${kpi('Biaya per pesanan', p.biayaPerPesanan == null ? dash : rpS(p.biayaPerPesanan), p.pesanan ? `${num(p.pesanan)} pesanan dari iklan` : 'jumlah pesanan iklan belum ada', null, { icon: 'cart', full: p.biayaPerPesanan == null ? '' : rp(p.biayaPerPesanan) })}
    ${kpi('ROI', roiTxt(p.roi), p.roi == null ? (m.nilai == null ? 'margin belum bisa dihitung (modal produk / pencairan belum cukup)' : 'belum ada biaya iklan') : `margin ${pctS(m.nilai)} · impas di ROAS ${dec(m.roasImpas)}x`, null, { icon: 'receipt', cls: p.roi != null && p.roi < 0 ? 'down' : '' })}
    ${kpi('Biaya ÷ omzet toko', p.persenOmzet == null ? dash : pctS(p.persenOmzet), m.nilai != null ? `margin sebelum iklan ${pctS(m.nilai)}` : 'bandingkan dengan margin tokomu', null, { icon: 'receipt' })}
  </div>
  <div class="note">${ic('info', 16)}<div><b>Omzet iklan</b> adalah angka atribusi dari platform dan bisa tumpang tindih dengan penjualan organik, jadi ROAS cenderung optimistis. <b>ROI</b> = (omzet iklan × margin − biaya) ÷ biaya, dengan margin tokomu${m.nilai != null ? ` ${pctS(m.nilai)} (dari ${num(m.n)} pesanan 30 hari yang untungnya bisa dihitung)` : ' <i>yang belum bisa dihitung</i>'}.</div></div>
  ${t.iklanDipotong ? `<div class="note">${ic('info', 16)}<div>${rp(t.iklanDipotong)} adalah isi saldo iklan otomatis yang sudah dipotong dari pencairan. Itu tidak dihitung dua kali di laba.</div></div>` : ''}
  <div class="card"><div class="ch"><h3>Biaya iklan dan ROAS per hari</h3></div>${chart(d.daily, { area: 'iklan', line: 'roas', areaLabel: 'Biaya iklan', lineLabel: 'ROAS', lineOwnScale: true })}</div>
  <div class="card"><div class="ch"><h3>Analisa materi iklan</h3><span class="mut small">dibandingkan dengan rata-rata semua materi (ROAS ${mx(d.roasRata)})</span></div>
  <p class="mut small" style="margin:0 0 10px">Materi dinilai <b>unggul</b> bila ROAS ≥ 1,25× rata-rata, <b>lemah</b> bila ≤ 0,75× rata-rata atau ≥ 50 klik tanpa pesanan. Materi dengan porsi biaya &lt; 3% belum dinilai. Aturan sederhana buatan aplikasi, bukan standar industri.</p>
  <div class="tw"><table class="ptbl"><thead><tr><th>Materi / kampanye</th><th class="n">Biaya</th><th class="n">Omzet iklan</th><th class="n">Pesanan</th><th class="n">Biaya / pesanan</th><th class="n">ROAS</th><th class="n adv">CTR</th><th class="n adv">Klik → pesanan</th><th>Penilaian</th></tr></thead><tbody>${kr || `<tr><td colspan="9">${empty('Belum ada data per materi. Impor file yang memuat kolom nama iklan / materi / kampanye.')}</td></tr>`}</tbody></table></div></div>
  <div class="card"><div class="ch"><h3>Iklan per produk</h3></div><p class="mut small" style="margin:0 0 10px">Hanya produk yang biaya iklannya tercatat per produk. "Titik impas" = ROAS minimum agar tidak rugi, dihitung dari harga, modal, dan biaya platform rata-rata tokomu${m.biayaPlatform ? ` (${pctS(m.biayaPlatform.persen)} dari harga + ongkir rata-rata ${rp(m.biayaPlatform.ongkirRata)}, dari ${num(m.biayaPlatform.pesanan)} pesanan cair)` : ''}.</p>
  <div class="tw"><table><thead><tr><th>Produk</th><th class="n">Biaya iklan</th><th class="n">Omzet iklan</th><th class="n">ROAS</th><th class="n adv">Titik impas</th><th>Saran</th></tr></thead><tbody>
  ${d.products.map(x => `<tr><td>${esc(x.name)}<span class="sub">${x.sku !== x.name ? esc(x.sku) : ''}</span></td><td class="n">${rp(x.spend)}</td><td class="n">${rp(x.adRevenue)}</td><td class="n">${mx(x.roas)}</td><td class="n adv">${x.breakEven ? dec(x.breakEven) + 'x' : dash}</td><td>${badge(esc(x.verdictText), VB[x.verdict])}</td></tr>`).join('') || `<tr><td colspan="6">${empty('Belum ada biaya iklan per produk.')}</td></tr>`}</tbody></table></div></div>
  <div class="card"><div class="ch"><h3>Iklan per toko</h3></div><div class="tw"><table><thead><tr><th>Toko</th><th class="n">Biaya iklan</th><th class="n">Omzet toko</th><th class="n" title="Seluruh omzet toko dibagi biaya iklan (bukan hanya omzet dari iklan)">Omzet toko ÷ iklan</th></tr></thead><tbody>
  ${d.perShop.map(s => `<tr><td>${pfDot(s.platform)}${esc(s.name)}</td><td class="n">${rp(s.spend)}</td><td class="n">${rp(s.omzet)}</td><td class="n">${s.roas != null ? dec(s.roas) + 'x' : '-'}</td></tr>`).join('')}</tbody></table></div></div>
  ${edit ? `<div class="card"><div class="ch"><h3>Impor laporan iklan dari file</h3></div>
  <p class="mut small" style="margin:0 0 10px">File CSV atau Excel (.xlsx) dari TikTok Ads Manager / Seller Center. Kolom dikenali dari judulnya: <code>tanggal</code> (date), <code>biaya</code> (cost, spend), <code>omzet</code> (gross revenue, revenue, gmv), <code>pesanan</code> (orders, orders sku), <code>klik</code> (clicks), <code>tayangan</code> (impressions), <code>nama iklan / materi / kampanye</code> (ad name, creative, campaign name). Hanya biaya yang wajib. Hasil pengenalan kolom ditampilkan setelah impor; impor ulang file yang sama menimpa, tidak menggandakan. File Excel maksimal sekitar 3 MB.</p>
  <div class="grid g2"><label class="f">Untuk toko<select id="impAdShop">${S.shops.filter(s => !s.demo || !S.shops.some(x => !x.demo)).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label class="f">Pilih file<input type="file" id="impAdFile" accept=".csv,.txt,.tsv,.xlsx"></label></div>
  <div class="grid g2" style="margin-top:10px"><label class="f">Tanggal untuk semua baris <small>hanya jika file tidak punya kolom tanggal (ringkasan satu periode)</small><input type="date" id="impAdDay"></label><div></div></div>
  <label class="f" style="margin-top:10px">Atau tempel isi tabel di sini<textarea id="impAdText" placeholder="tanggal;nama iklan;biaya;omzet;pesanan&#10;2026-11-25;Video A;350000;1400000;7"></textarea></label><div class="actions" style="margin-top:10px"><button class="btn primary" id="impAdGo">Impor</button></div><div id="impAdOut" style="margin-top:10px"></div></div>` : ''}`;
}
function adModal() {
  openModal(`<h2>Catat biaya iklan</h2><form id="adForm"><label class="f">Toko<select name="shop_id">${S.shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
  <div class="form2"><label class="f">Tanggal<input type="date" name="day" value="${S.me.today}" required></label><label class="f">Biaya iklan (Rp)<input name="spend" inputmode="numeric" placeholder="350000" required></label></div>
  <div class="form2 adv"><label class="f">SKU produk<small>Kosongkan untuk seluruh toko</small><input name="sku"></label><label class="f">Omzet dari iklan (Rp)<small>Opsional</small><input name="ad_revenue" inputmode="numeric"></label></div>
  <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
const b64 = async file => { const u = new Uint8Array(await file.arrayBuffer()); let x = ''; for (let i = 0; i < u.length; i += 0x8000) x += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(x); };
const KOL = { day: 'Tanggal', campaign: 'Kampanye', creative: 'Materi / iklan', spend: 'Biaya', impressions: 'Tayangan', clicks: 'Klik', orders: 'Pesanan', revenue: 'Omzet iklan' };
const kolHtml = d => `<div class="mut small">Kolom dikenali: ${Object.entries(d.dikenali || {}).map(([k, v]) => `<b>${KOL[k]}</b> ← <code>${esc(v)}</code>`).join(', ') || 'tidak ada'}.${(d.tidakDikenali || []).length ? ` Tidak dipakai: ${(d.tidakDikenali || []).slice(0, 12).map(x => `<code>${esc(x)}</code>`).join(', ')}.` : ''}</div>`;
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act="ad-new"],#impAdGo'); if (!t) return;
  try {
    if (t.dataset.act === 'ad-new') return adModal();
    const out = $('#impAdOut'); out.innerHTML = '<span class="mut small">Mengimpor…</span>';
    try {
      const r = await api('/api/import/iklan', { method: 'POST', body: { shop_id: $('#impAdShop').value, text: $('#impAdText').value, file_b64: window.__adXlsx || undefined, default_day: $('#impAdDay').value || undefined } });
      toast(`Masuk ${r.baris} baris untuk ${r.hari} hari`); out.innerHTML = `<div class="note">${ic('info', 16)}<div><b>Berhasil:</b> ${num(r.baris)} baris (${num(r.hari)} hari), ${num(r.tingkatMateri)} di antaranya per materi/kampanye; ${num(r.dilewati)} dilewati${r.barisTotalDiabaikan ? `, ${num(r.barisTotalDiabaikan)} baris "Total" diabaikan` : ''}.${kolHtml(r)}</div></div>`;
      setTimeout(() => S.refresh(), 2500);
    } catch (er) { out.innerHTML = `<div class="note">${ic('info', 16)}<div><b class="down">Gagal:</b> ${esc(er.message)}${er.data ? kolHtml(er.data) : ''}</div></div>`; }
  } catch (er) { fail(er); }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'impAdFile') return; const f = e.target.files[0]; if (!f) return;
  if (/\.xlsx$/i.test(f.name)) { if (f.size > 3.2e6) { window.__adXlsx = null; return toast('File Excel terlalu besar (maks. sekitar 3 MB). Ekspor per rentang tanggal yang lebih pendek.', true); } window.__adXlsx = await b64(f); $('#impAdText').value = ''; $('#impAdText').placeholder = `File Excel dipilih: ${f.name}`; }
  else { window.__adXlsx = null; const txt = await f.text(); $('#impAdText').value = txt; }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'adForm') return; e.preventDefault();
  try { await api('/api/ads', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); toast('Biaya iklan tersimpan'); S.refresh(); } catch (er) { fail(er); }
});
