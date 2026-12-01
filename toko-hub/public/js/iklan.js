import { $, esc, ic, api, S, can, rp, rpS, num, pctS, dec, pfDot, qs, kpi, chart, head, badge, empty, openModal, closeModal, toast, fail } from './core.js';

export function sumberNote(jenis) {
  const demo = S.shops.some(x => x.demo), real = S.shops.some(x => !x.demo);
  const tk = S.shops.some(x => x.platform === 'tiktok' && !x.demo), sp = S.shops.some(x => x.platform === 'shopee' && !x.demo), n = [];
  if (demo && real) n.push('<b>Data contoh masih ikut terhitung</b> di halaman ini. Hapus lewat Toko, tombol "Hapus data contoh".');
  if (jenis === 'iklan') { if (tk) n.push('TikTok Shop: biaya iklan <b>tidak</b> tersinkron lewat API toko (API iklannya terpisah). Isi lewat "Catat biaya iklan" atau impor di bawah.'); if (sp) n.push('Shopee: dari file Penghasilan hanya terbaca <b>isi saldo iklan otomatis</b>. Biaya iklan lengkap perlu laporan Shopee Ads (impor) atau API iklan.'); }
  if (jenis === 'kreator') { if (tk) n.push('TikTok Shop: nama kreator dan komisi terbaca <b>otomatis</b> dari pesanan afiliasi setiap sinkron. Kreator yang belum muncul biasanya belum punya pesanan afiliasi; cek Catatan koneksi di menu Toko bila ada yang janggal.'); if (sp) n.push('Shopee: komisi afiliasi (AMS) terbaca per pesanan, tetapi file tidak memuat nama kreatornya.'); }
  return n.length ? `<div class="note">${ic('info', 16)}<div>${n.join('<br>')}</div></div>` : '';
}
const VB = { untung: 'ok', pantau: 'warn', rugi: 'bad' };
export async function pageIklan() {
  const d = await api('/api/ads' + qs()), t = d.totals, edit = can('data:ubah');
  return head('Iklan', 'megaphone', 'Apakah uang iklan menghasilkan untung? ROAS = omzet ÷ biaya iklan.', edit ? `<button class="btn primary" data-act="ad-new">${ic('plus', 16)} Catat biaya iklan</button>` : '') + sumberNote('iklan') + `
  <div class="grid g3">
    ${kpi('Total biaya iklan', rpS(t.iklan), 'selama periode ini', null, { icon: 'megaphone', full: rp(t.iklan) })}
    ${kpi('ROAS', t.roas != null ? dec(t.roas) + 'x' : '-', t.roas != null ? `Rp 1 iklan → Rp ${dec(t.roas)} omzet` : 'belum bisa dihitung: laporan iklan belum diimpor', null, { icon: 'up' })}
    ${kpi('Iklan dibanding omzet', pctS(t.iklanPersenOmzet), 'di bawah 15% biasanya sehat', null, { icon: 'receipt' })}
  </div>
  ${t.iklanDipotong ? `<div class="note">${ic('info', 16)}<div>${rp(t.iklanDipotong)} adalah isi saldo iklan otomatis yang sudah dipotong dari pencairan. Itu tidak dihitung dua kali di laba.</div></div>` : ''}
  <div class="card"><div class="ch"><h3>Biaya iklan dan ROAS per hari</h3></div>${chart(d.daily, { area: 'iklan', line: 'roas', areaLabel: 'Biaya iklan', lineLabel: 'ROAS', lineOwnScale: true })}</div>
  <div class="card"><div class="ch"><h3>Iklan per produk</h3></div><p class="mut small" style="margin:0 0 10px">Hanya produk yang biaya iklannya tercatat per produk. "Titik impas" adalah ROAS minimum agar tidak rugi.</p>
  <div class="tw"><table><thead><tr><th>Produk</th><th class="n">Biaya iklan</th><th class="n">Omzet iklan</th><th class="n">ROAS</th><th class="n adv">Titik impas</th><th>Saran</th></tr></thead><tbody>
  ${d.products.map(p => `<tr><td>${esc(p.name)}<span class="sub">${p.sku !== p.name ? esc(p.sku) : ''}</span></td><td class="n">${rp(p.spend)}</td><td class="n">${rp(p.adRevenue)}</td><td class="n">${p.roas != null ? dec(p.roas) + 'x' : '-'}</td><td class="n adv">${p.breakEven ? dec(p.breakEven) + 'x' : '-'}</td><td>${badge(esc(p.verdictText), VB[p.verdict])}</td></tr>`).join('') || `<tr><td colspan="6">${empty('Belum ada biaya iklan per produk.')}</td></tr>`}</tbody></table></div></div>
  <div class="card"><div class="ch"><h3>Iklan per toko</h3></div><div class="tw"><table><thead><tr><th>Toko</th><th class="n">Biaya iklan</th><th class="n">Omzet</th><th class="n">ROAS</th></tr></thead><tbody>
  ${d.perShop.map(s => `<tr><td>${pfDot(s.platform)}${esc(s.name)}</td><td class="n">${rp(s.spend)}</td><td class="n">${rp(s.omzet)}</td><td class="n">${s.roas != null ? dec(s.roas) + 'x' : '-'}</td></tr>`).join('')}</tbody></table></div></div>
  ${edit ? `<div class="card"><div class="ch"><h3>Impor biaya iklan dari file</h3></div><p class="mut small" style="margin:0 0 10px">Salin tabel dari Excel/CSV dengan judul kolom <code>tanggal, biaya</code> (opsional: <code>sku, omzet_iklan</code>).</p>
  <div class="grid g2"><label class="f">Untuk toko<select id="impAdShop">${S.shops.filter(s => !s.demo || !S.shops.some(x => !x.demo)).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label class="f">Atau pilih file<input type="file" id="impAdFile" accept=".csv,.txt,.tsv"></label></div>
  <label class="f" style="margin-top:10px">Tempel isi tabel di sini<textarea id="impAdText" placeholder="tanggal;biaya&#10;2026-11-25;350000"></textarea></label><div class="actions" style="margin-top:10px"><button class="btn primary" id="impAdGo">Impor</button></div></div>` : ''}`;
}
function adModal() {
  openModal(`<h2>Catat biaya iklan</h2><form id="adForm"><label class="f">Toko<select name="shop_id">${S.shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
  <div class="form2"><label class="f">Tanggal<input type="date" name="day" value="${S.me.today}" required></label><label class="f">Biaya iklan (Rp)<input name="spend" inputmode="numeric" placeholder="350000" required></label></div>
  <div class="form2 adv"><label class="f">SKU produk<small>Kosongkan untuk seluruh toko</small><input name="sku"></label><label class="f">Omzet dari iklan (Rp)<small>Opsional</small><input name="ad_revenue" inputmode="numeric"></label></div>
  <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act="ad-new"],#impAdGo'); if (!t) return;
  try {
    if (t.dataset.act === 'ad-new') return adModal();
    const r = await api('/api/import/ads', { method: 'POST', body: { shop_id: $('#impAdShop').value, text: $('#impAdText').value } }); toast(`Masuk ${r.masuk} baris, dilewati ${r.dilewati}`); S.refresh();
  } catch (er) { fail(er); }
});
document.addEventListener('change', async e => { if (e.target.id === 'impAdFile') { const txt = await e.target.files[0]?.text(); if (txt != null) $('#impAdText').value = txt; } });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'adForm') return; e.preventDefault();
  try { await api('/api/ads', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); toast('Biaya iklan tersimpan'); S.refresh(); } catch (er) { fail(er); }
});
