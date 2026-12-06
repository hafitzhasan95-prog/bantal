// Toko Hub: pintu masuk. Router, navigasi berizin, akun, tema.
import { $, $$, S, api, ic, esc, can, saveState, filterHtml, loading, closeModal, toast } from './js/core.js';
import { showLogin, showMustChange, openAccount, pageTim } from './js/auth.js';
import { pageHome, startLive, stopLive } from './js/home.js';
import { pagePesanan, startPesanan, stopPesanan } from './js/pesanan.js';
import { pageLaporan } from './js/laporan.js';
import { fx, initMotion } from './js/charts.js';
import { pageAnalisaHub, setAnalisaTab } from './js/analisa-hub.js';
import { pageProduk, prodTable } from './js/produk.js';
import { pageIklan, afterIklan } from './js/iklan.js';
import { pageKreator, kreatorBody } from './js/kreator.js';
import { pageAlerts } from './js/alerts.js';
import { pageToko } from './js/toko.js';

const KEU = ['keuangan:lihat'];
const PAGES = {
  dashboard: { label: 'Ringkasan', icon: 'grid', fn: pageHome, filter: true, after: startLive, perm: KEU, group: 'Utama' },
  pesanan: { label: 'Pesanan', icon: 'cart', fn: pagePesanan, after: startPesanan, perm: KEU, group: 'Utama' },
  laporan: { label: 'Laporan', icon: 'file', fn: pageLaporan, perm: KEU, group: 'Utama' },
  analisa: { label: 'Analisa', icon: 'chart', fn: pageAnalisaHub, perm: KEU, group: 'Utama' },
  produk: { label: 'Produk', icon: 'box', fn: pageProduk, filter: true, after: prodTable, perm: KEU, group: 'Penjualan' },
  iklan: { label: 'Iklan', icon: 'megaphone', fn: pageIklan, after: afterIklan, filter: true, perm: KEU, group: 'Penjualan' },
  kreator: { label: 'Kreator', icon: 'users', fn: pageKreator, filter: true, after: kreatorBody, perm: ['kreator:lihat'], group: 'Penjualan' },
  toko: { label: 'Toko', icon: 'store', fn: pageToko, perm: ['toko:kelola', 'data:ubah'], group: 'Kelola' },
  tim: { label: 'Tim & keamanan', icon: 'shield', fn: pageTim, perm: ['tim:kelola'], group: 'Kelola' },
  peringatan: { label: 'Peringatan', icon: 'bell', fn: pageAlerts, perm: KEU, group: 'Utama', hidden: true },   // tidak di menu: ringkasannya ada di Ringkasan ("Perlu ditindaklanjuti")
};
const OLD = { analisaharian: 'analisa' };   // tautan lama
const visible = k => PAGES[k].perm.some(can);
let alertCount = 0;

function nav(cur) {
  const groups = {};
  for (const [k, p] of Object.entries(PAGES)) if (visible(k) && !p.hidden) (groups[p.group] ||= []).push([k, p]);
  $('#nav').innerHTML = Object.entries(groups).map(([g, items]) => `<div class="navgrp">${g}</div>${items.map(([k, p]) => `<a href="#/${k}" class="${k === cur ? 'on' : ''}" title="${p.label}">${ic(p.icon, 18)}<span>${p.label}</span>${k === 'dashboard' && alertCount ? `<span class="nb" title="Perlu ditindaklanjuti">${alertCount}</span>` : ''}</a>`).join('')}`).join('');
}
async function render() {
  if (!S.user) return;
  let key = (location.hash.replace(/^#\/?/, '').split('?')[0]) || '';
  if (OLD[key]) { setAnalisaTab('periode'); key = OLD[key]; history.replaceState(null, '', '#/' + key); }
  if (!PAGES[key] || !visible(key)) key = Object.keys(PAGES).find(visible);
  stopLive(); stopPesanan();
  const page = PAGES[key], my = ++S.token;
  nav(key); $('#view').innerHTML = loading();
  try {
    if (!S.shops.length) S.shops = await api('/api/shops');
    let html = await page.fn(); if (my !== S.token) return;
    html = html.replace('<!--FILTERS-->', page.filter ? filterHtml() : '');
    fx($('#view')); $('#view').innerHTML = html; page.after?.(); window.scrollTo(0, 0);
    if (can('keuangan:lihat')) api('/api/alerts').then(a => { alertCount = a.filter(x => x.level !== 'info').length; if (my === S.token) nav(key); }).catch(() => {});
  } catch (e) { if (!['login', 'ganti-sandi'].includes(e.message)) $('#view').innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`; }
}
S.refresh = render;

function applyChrome() {
  document.body.classList.toggle('simple', S.simple);
  $$('#modeSeg button').forEach(b => b.classList.toggle('on', (b.dataset.mode === 'simple') === S.simple));
  const p = window.__theme.get(); $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.themeSet === p));
}
async function boot() {
  $('#brandLogo').innerHTML = $('#brandLogoM').innerHTML = ic('chart', 18); $('#themeM').innerHTML = ic('bulb', 18); $('#modeM').innerHTML = ic('layers', 18); $('#acctM').innerHTML = ic('user', 18);
  try { S.me = await api('/api/me'); S.user = S.me.user; }
  catch (e) { if (e.message === 'ganti-sandi') return showMustChange(); return showLogin(e.message === 'login' ? '' : e.message); }
  if (S.user.mustChange) return showMustChange();
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#acctName').textContent = S.user.name; $('#acctRole').textContent = S.user.roleLabel; $('#acctAv').textContent = S.user.name.trim().slice(0, 1).toUpperCase();
  $('#warn').innerHTML = S.me.httpWarn && can('tim:kelola') ? '<div class="notice">Aplikasi dibuka lewat alamat tanpa HTTPS. Untuk dipakai tim di luar komputer ini, pasang HTTPS (lihat DEPLOY.md).</div>' : '';
  applyChrome(); initMotion(); S.shops = []; render();
}
document.addEventListener('th:login', () => showLogin());
document.addEventListener('th:mustchange', () => showMustChange());
document.addEventListener('th:loggedin', () => { S.shops = []; boot(); });
window.addEventListener('hashchange', render);

document.addEventListener('click', async e => {
  const t = e.target.closest('button,a'); if (!t) return;
  if (t.dataset.close !== undefined) return closeModal();
  if (t.dataset.mode) { S.simple = t.dataset.mode === 'simple'; saveState(); return applyChrome(); }
  if (t.dataset.themeSet) { window.__theme.set(t.dataset.themeSet); return applyChrome(); }
  if (t.id === 'themeM') { const n = window.__theme.cycle(); applyChrome(); return toast({ light: 'Mode terang', dark: 'Mode gelap', auto: 'Warna ikut pengaturan perangkat' }[n]); }
  if (t.id === 'modeM') { S.simple = !S.simple; saveState(); applyChrome(); return toast(S.simple ? 'Tampilan mudah' : 'Tampilan lengkap'); }
  if (t.id === 'acctBtn' || t.id === 'acctM') return openAccount();
  if (t.dataset.act === 'logout') { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.reload(); }
});
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
boot();
