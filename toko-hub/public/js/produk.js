import { $, esc, ic, api, S, rp, num, pctS, dec, qs, head, badge, empty } from './core.js';

const st = { sort: 'cair', dir: -1, q: '', ads: true, samples: true };
let data = null;
export function prodBadges(p) {
  const b = [];
  if (p.tanpaHpp && p.hpp === 0) { b.push(badge('Modal kosong', 'warn')); if (p.stokMenipis) b.push(badge('Stok menipis', 'warn')); return b.join(' '); }
  if (p.rugi && p.qty >= 3) b.push(badge('Rugi', 'bad')); else if (p.margin >= 0.3) b.push(badge('Untung bagus', 'ok')); else if (!p.rugi) b.push(badge('Tipis', 'info'));
  if (p.tanpaHpp) b.push(badge('Modal kosong', 'warn'));
  if (p.stokMenipis) b.push(badge('Stok menipis', 'warn'));
  return b.join(' ');
}
export async function pageProduk() {
  data = await api('/api/products' + qs() + `&ads=${st.ads ? 1 : 0}&samples=${st.samples ? 1 : 0}`);
  return head('Laba per produk', 'box', `Uang yang benar-benar cair, dikurangi modal barang${st.ads ? ', iklan' : ''}${st.samples ? ' dan sampel kreator' : ''}.`, `<button class="btn" id="expProd">${ic('download', 16)} Unduh CSV</button>`) + `
  <div class="card"><div class="toolbar"><div class="search">${ic('search', 16)}<input id="pq" placeholder="Cari nama produk atau SKU" value="${esc(st.q)}"></div>
    <label class="chk"><input type="checkbox" id="pAds" ${st.ads ? 'checked' : ''}> Hitung biaya iklan</label><label class="chk"><input type="checkbox" id="pSmp" ${st.samples ? 'checked' : ''}> Hitung sampel kreator</label></div><div id="prodTable"></div></div>`;
}
export function prodTable() {
  if (!data) return; const q = st.q.toLowerCase();
  const rows = data.rows.filter(p => !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)).sort((a, b) => ((a[st.sort] ?? -Infinity) - (b[st.sort] ?? -Infinity)) * st.dir);
  const th = (k, l, cls = 'n') => `<th class="${cls}" data-sort="${k}">${l}${st.sort === k ? (st.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`, T = data.totals;
  $('#prodTable').innerHTML = `<div class="tw"><table><thead><tr><th>Produk</th>${th('qty', 'Terjual')}${th('cair', 'Uang cair')}${th('hpp', 'Modal', 'n adv')}${th('iklan', 'Iklan', 'n adv')}${th('sampel', 'Sampel', 'n adv')}${th('laba', 'Laba')}${th('margin', 'Untung %', 'n adv')}${th('roas', 'ROAS', 'n adv')}<th>Kondisi</th></tr></thead><tbody>
    ${rows.map(p => `<tr><td>${esc(p.name)}<span class="sub">${p.sku !== p.name ? esc(p.sku) : ''}${p.stok != null ? ' · stok ' + num(p.stok) : ''}</span></td><td class="n">${num(p.qty)}</td><td class="n">${rp(p.cair)}</td><td class="n adv">${rp(p.hpp)}</td><td class="n adv">${rp(p.iklan)}</td><td class="n adv">${rp(p.sampel)}</td><td class="n ${p.tanpaHpp ? 'mut' : p.laba < 0 ? 'down' : 'up'}"><b>${p.tanpaHpp ? '—' : rp(p.laba)}</b></td><td class="n adv">${p.tanpaHpp ? '—' : pctS(p.margin)}</td><td class="n adv">${p.roas != null ? dec(p.roas) + 'x' : '-'}</td><td>${prodBadges(p)}</td></tr>`).join('') || `<tr><td colspan="10">${empty('Tidak ada produk yang cocok')}</td></tr>`}</tbody>
    <tfoot><tr><td>Total</td><td class="n">${num(T.qty)}</td><td class="n">${rp(T.cair)}</td><td class="n adv">${rp(T.hpp)}</td><td class="n adv">${rp(T.iklan)}</td><td class="n adv">${rp(T.sampel)}</td><td class="n ${T.laba < 0 ? 'down' : 'up'}">${rp(T.laba)}</td><td class="adv"></td><td class="adv"></td><td></td></tr></tfoot></table></div>`;
}
function exportCsv() {
  const head = ['SKU', 'Produk', 'Terjual', 'Uang cair', 'Modal', 'Iklan', 'Sampel', 'Laba', 'Untung %', 'ROAS'];
  const csv = [head, ...data.rows.map(p => [p.sku, p.name, p.qty, Math.round(p.cair), Math.round(p.hpp), Math.round(p.iklan), Math.round(p.sampel), Math.round(p.laba), (p.margin * 100).toFixed(1), p.roas != null ? p.roas.toFixed(2) : ''])].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `laba-produk-${S.me.today}.csv`; a.click();
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-sort],#expProd'); if (!t || !$('#prodTable')) return;
  if (t.id === 'expProd') return exportCsv();
  const k = t.dataset.sort; st.dir = st.sort === k ? -st.dir : -1; st.sort = k; prodTable();
});
document.addEventListener('change', e => { if (e.target.id === 'pAds' || e.target.id === 'pSmp') { st.ads = $('#pAds').checked; st.samples = $('#pSmp').checked; S.refresh(); } });
document.addEventListener('input', e => { if (e.target.id === 'pq') { st.q = e.target.value; prodTable(); } });
