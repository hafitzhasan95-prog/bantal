// Masuk, pengaturan awal, akun saya, dan halaman Tim & Keamanan.
import { $, esc, ic, api, S, toast, fail, openModal, closeModal, head, badge, empty, tgl } from './core.js';

const form = d => Object.fromEntries(new FormData(d));
const cardTop = (title, sub) => `<div class="logo">${ic('chart', 24)}</div><h1>${title}</h1><p class="mut">${sub}</p>`;

export async function showLogin(msg = '') {
  $('#app').classList.add('hidden'); const box = $('#login'); box.classList.remove('hidden');
  let need = false; try { need = (await (await fetch('/api/setup-state')).json()).needSetup; } catch {}
  box.innerHTML = need
    ? `<form id="setupForm" class="login-card">${cardTop('Pengaturan awal', 'Buat akun Pemilik pertama. Akun ini mengelola tim dan keamanan.')}
        <label class="f">Kode pengaturan awal<small>Nilai APP_PASSWORD yang Anda isi di Environment Variables Vercel (di komputer sendiri: tertulis di terminal)</small><input name="kode" autocomplete="off" required></label>
        <label class="f">Nama Anda<input name="name" autocomplete="name" required></label>
        <label class="f">Nama pengguna<small>Huruf kecil, angka, titik, strip. Contoh: budi</small><input name="username" autocomplete="username" required></label>
        <label class="f">Kata sandi<small>Minimal 10 karakter, bukan hanya angka</small><input name="password" type="password" autocomplete="new-password" required></label>
        <label class="f">Ulangi kata sandi<input name="password2" type="password" autocomplete="new-password" required></label>
        <button class="btn primary lg" type="submit">Buat akun & masuk</button><div class="err" id="loginErr">${esc(msg)}</div></form>`
    : `<form id="loginForm" class="login-card">${cardTop('Masuk ke Toko Hub', 'Khusus tim internal.')}
        <label class="f">Nama pengguna<input name="username" id="lu" autocomplete="username" autofocus required></label>
        <label class="f">Kata sandi<input name="password" type="password" autocomplete="current-password" required></label>
        <label class="f hidden" id="lcWrap">Kode 6 angka<small>Dari aplikasi autentikator di HP Anda</small><input name="code" id="lc" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label>
        <button class="btn primary lg" type="submit">Masuk</button><div class="err" id="loginErr">${esc(msg)}</div></form>`;
}
export function showMustChange() {
  $('#app').classList.add('hidden'); const box = $('#login'); box.classList.remove('hidden');
  box.innerHTML = `<form id="mustForm" class="login-card">${cardTop('Ganti kata sandi', 'Demi keamanan, buat kata sandi baru Anda sendiri sebelum melanjutkan.')}
    <label class="f">Kata sandi saat ini<input name="old" type="password" autocomplete="current-password" required></label>
    <label class="f">Kata sandi baru<small>Minimal 10 karakter, bukan hanya angka</small><input name="new" type="password" autocomplete="new-password" required></label>
    <label class="f">Ulangi kata sandi baru<input name="new2" type="password" autocomplete="new-password" required></label>
    <button class="btn primary lg" type="submit">Simpan & lanjut</button><div class="err" id="loginErr"></div></form>`;
}

document.addEventListener('submit', async e => {
  const f = e.target; if (!['loginForm', 'setupForm', 'mustForm', 'pwForm', 'tfaOnForm', 'tfaOffForm', 'userForm', 'resetForm'].includes(f.id)) return;
  e.preventDefault(); const d = form(f), err = $('#loginErr');
  try {
    if (f.id === 'loginForm') {
      try { await api('/api/login', { method: 'POST', body: d }); document.dispatchEvent(new CustomEvent('th:loggedin')); }
      catch (er) { if (er.data?.need2fa) { $('#lcWrap').classList.remove('hidden'); $('#lc').focus(); err.textContent = er.message; } else err.textContent = er.message; }
    } else if (f.id === 'setupForm') {
      try { await api('/api/setup', { method: 'POST', body: d }); document.dispatchEvent(new CustomEvent('th:loggedin')); } catch (er) { err.textContent = er.message; }
    } else if (f.id === 'mustForm') {
      try { await api('/api/account/password', { method: 'POST', body: d }); document.dispatchEvent(new CustomEvent('th:loggedin')); } catch (er) { err.textContent = er.message; }
    } else if (f.id === 'pwForm') { await api('/api/account/password', { method: 'POST', body: d }); toast('Kata sandi diganti. Sesi di perangkat lain otomatis keluar.'); closeModal(); }
    else if (f.id === 'tfaOnForm') { await api('/api/account/2fa/enable', { method: 'POST', body: d }); S.user.totp = true; toast('Verifikasi 2 langkah aktif.'); openAccount(); }
    else if (f.id === 'tfaOffForm') { await api('/api/account/2fa/disable', { method: 'POST', body: d }); S.user.totp = false; toast('Verifikasi 2 langkah dimatikan.'); openAccount(); }
    else if (f.id === 'userForm') { const id = f.dataset.id; await api(id ? `/api/users/${id}` : '/api/users', { method: id ? 'PUT' : 'POST', body: id ? { name: d.name, role: d.role, active: d.active === '1' } : d }); closeModal(); toast(id ? 'Pengguna diperbarui.' : 'Pengguna ditambahkan. Mereka diminta mengganti kata sandi saat masuk pertama.'); S.refresh(); }
    else if (f.id === 'resetForm') { await api(`/api/users/${f.dataset.id}/reset`, { method: 'POST', body: d }); closeModal(); toast('Kata sandi sementara diatur. Pengguna wajib menggantinya saat masuk.'); S.refresh(); }
  } catch (er) { fail(er); }
});

// ---------- Akun saya ----------
export function openAccount() {
  const u = S.user;
  openModal(`<h2>Akun saya</h2><p class="mut small" style="margin:4px 0 14px">${esc(u.name)} · ${esc(u.username)} · ${esc(u.roleLabel)}</p>
    <h3>Ganti kata sandi</h3>
    <form id="pwForm" style="margin-top:10px"><label class="f">Kata sandi saat ini<input name="old" type="password" autocomplete="current-password" required></label>
    <div class="form2"><label class="f">Kata sandi baru<input name="new" type="password" autocomplete="new-password" required></label><label class="f">Ulangi<input name="new2" type="password" autocomplete="new-password" required></label></div>
    <div class="actions"><button class="btn primary">Simpan</button></div></form>
    <hr class="sep-line"><h3>Verifikasi 2 langkah ${u.totp ? badge('Aktif', 'ok') : badge('Belum aktif', 'warn')}</h3>
    <p class="mut small" style="margin:6px 0 10px">Menambah kode 6 angka dari aplikasi autentikator (Google Authenticator, Microsoft Authenticator, dll.) saat masuk. Sangat disarankan, terutama untuk Pemilik dan Admin.</p>
    <div id="tfaArea">${u.totp ? `<form id="tfaOffForm"><label class="f">Kata sandi (untuk mematikan)<input name="password" type="password" required></label><div class="actions"><button class="btn danger">Matikan</button></div></form>` : `<button class="btn" data-act="tfa-start">${ic('shield', 16)} Aktifkan</button>`}</div>
    <div class="actions" style="margin-top:16px"><button class="btn" data-act="logout">${ic('logout', 15)} Keluar</button><button class="btn primary" data-close>Tutup</button></div>`);
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  try {
    if (t.dataset.act === 'tfa-start') {
      const r = await api('/api/account/2fa/start', { method: 'POST' });
      $('#tfaArea').innerHTML = `<ol class="aksi"><li>Buka aplikasi autentikator di HP, pilih tambah akun, lalu <b>masukkan kunci ini secara manual</b>:</li></ol>
        <div class="keybox">${esc(r.secret.match(/.{1,4}/g).join(' '))}</div><p class="small mut" style="margin:6px 0 10px">Jenis: berbasis waktu · 6 digit · 30 detik. Simpan kunci ini di tempat aman sebagai cadangan.</p>
        <form id="tfaOnForm"><label class="f">Kode 6 angka yang tampil di aplikasi<input name="code" inputmode="numeric" maxlength="8" required></label><div class="actions"><button class="btn primary">Aktifkan</button></div></form>`;
    }
    if (t.dataset.act === 'user-new') userModal();
    if (t.dataset.act === 'user-edit') userModal(S.users.find(x => x.id == t.dataset.id));
    if (t.dataset.act === 'user-reset') openModal(`<h2>Atur ulang kata sandi</h2><p class="mut small">Buat kata sandi sementara untuk <b>${esc(t.dataset.name)}</b>. Mereka wajib menggantinya saat masuk, dan semua sesi lamanya akan keluar.</p><form id="resetForm" data-id="${t.dataset.id}"><label class="f">Kata sandi sementara<small>Minimal 10 karakter</small><input name="password" required></label><div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Atur</button></div></form>`);
    if (t.dataset.act === 'user-2fa') { if (confirm('Matikan verifikasi 2 langkah pengguna ini? (misalnya HP-nya hilang)')) { await api(`/api/users/${t.dataset.id}/reset2fa`, { method: 'POST' }); toast('Verifikasi 2 langkah dimatikan untuk pengguna itu.'); S.refresh(); } }
  } catch (er) { fail(er); }
});

// ---------- Halaman Tim & Keamanan ----------
const ROLE_TONE = { pemilik: 'info', admin: 'ok', pembaca: '', staf_kreator: 'warn' };
function userModal(u) {
  const roles = Object.entries(S.me.roles);
  openModal(`<h2>${u ? 'Ubah pengguna' : 'Tambah pengguna'}</h2><form id="userForm" data-id="${u ? u.id : ''}">
    <label class="f">Nama<input name="name" value="${esc(u?.name)}" required></label>
    ${u ? '' : `<label class="f">Nama pengguna<small>Huruf kecil, angka, titik, strip</small><input name="username" required></label>`}
    <label class="f">Peran<select name="role">${roles.map(([k, v]) => `<option value="${k}" ${(u?.role || 'pembaca') === k ? 'selected' : ''}>${esc(v.label)}: ${esc(v.desc)}</option>`).join('')}</select></label>
    ${u ? `<label class="f">Status<select name="active"><option value="1" ${u.active ? 'selected' : ''}>Aktif</option><option value="0" ${u.active ? '' : 'selected'}>Nonaktif (tidak bisa masuk)</option></select></label>`
        : `<label class="f">Kata sandi sementara<small>Minimal 10 karakter. Bagikan lewat kanal pribadi; mereka wajib menggantinya saat masuk pertama.</small><input name="password" required></label>`}
    <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div></form>`);
}
export async function pageTim() {
  const [users, audit] = await Promise.all([api('/api/users'), api('/api/audit')]); S.users = users;
  const roles = Object.entries(S.me.roles);
  return head('Tim & keamanan', 'shield', 'Atur siapa yang boleh melihat dan mengubah apa. Semua tindakan penting tercatat.', `<button class="btn primary" data-act="user-new">${ic('plus', 16)} Tambah pengguna</button>`) + `
  ${S.me.httpWarn ? `<div class="notice">Aplikasi ini dibuka lewat alamat tanpa HTTPS. Untuk dipakai tim di luar komputer ini, pasang HTTPS (lihat DEPLOY.md) agar kata sandi tidak terkirim terbuka.</div>` : ''}
  <div class="card"><div class="tw"><table><thead><tr><th>Pengguna</th><th>Peran</th><th>Status</th><th>2 langkah</th><th>Terakhir masuk</th><th></th></tr></thead><tbody>
  ${users.map(u => `<tr><td><b>${esc(u.name)}</b><span class="sub">${esc(u.username)}${u.id === S.user.id ? ' · Anda' : ''}</span></td><td>${badge(esc(S.me.roles[u.role]?.label || u.role), ROLE_TONE[u.role])}</td>
    <td>${u.active ? badge('Aktif', 'ok') : badge('Nonaktif', 'bad')}${u.must_change ? ' ' + badge('Belum ganti sandi', 'warn') : ''}</td><td>${u.totp_on ? badge('Aktif', 'ok') : badge('Tidak', '')}</td><td>${u.last_login ? esc(u.last_login.slice(0, 16).replace('T', ' ')) + ' UTC' : '-'}</td>
    <td class="right nowrap"><button class="btn sm" data-act="user-edit" data-id="${u.id}">${ic('edit', 14)} Ubah</button> <button class="btn sm" data-act="user-reset" data-id="${u.id}" data-name="${esc(u.name)}">${ic('key', 14)} Sandi</button>${u.totp_on ? ` <button class="btn sm" data-act="user-2fa" data-id="${u.id}">Reset 2 langkah</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card"><h3>Apa yang boleh dilakukan tiap peran</h3><div class="tw"><table style="min-width:0"><thead><tr><th>Peran</th><th>Hak</th></tr></thead><tbody>${roles.map(([k, v]) => `<tr><td>${badge(esc(v.label), ROLE_TONE[k])}</td><td>${esc(v.desc)}</td></tr>`).join('')}</tbody></table></div>
    <p class="small mut" style="margin:10px 0 0">Prinsip: beri peran sekecil mungkin. Kunci marketplace dan token toko tidak pernah ditampilkan di layar siapa pun, dan tersimpan terenkripsi.</p></div>
  <div class="card"><details><summary>Catatan aktivitas (200 terakhir)</summary><div class="tw" style="margin-top:10px"><table><thead><tr><th>Waktu (UTC)</th><th>Pengguna</th><th>Tindakan</th><th>Rincian</th><th>Alamat IP</th></tr></thead><tbody>
  ${audit.map(a => `<tr><td class="nowrap">${esc(a.at)}</td><td>${esc(a.username || '-')}</td><td>${badge(esc(a.action), /gagal|ditolak/.test(a.action) ? 'bad' : '')}</td><td class="small">${esc(a.detail || '')}</td><td class="small mut">${esc(a.ip || '')}</td></tr>`).join('') || `<tr><td colspan="5">${empty('Belum ada catatan.')}</td></tr>`}</tbody></table></div></details></div>`;
}
