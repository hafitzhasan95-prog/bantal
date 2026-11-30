import { esc, ic, api, head, badge, empty } from './core.js';
export async function pageAlerts() {
  const a = await api('/api/alerts'), lv = { bahaya: ['Segera', 'bad'], perhatian: ['Perlu dicek', 'warn'], info: ['Info', 'info'] };
  return head('Peringatan', 'bell', 'Aplikasi memeriksa tokomu setiap kali dibuka dan memberi tahu jika ada yang tidak beres.') +
    (a.length ? a.map(x => `<div class="alert ${x.level}"><span class="ti ${lv[x.level][1]}">${ic(x.icon, 18)}</span><div class="ab"><div class="at"><b>${esc(x.title)}</b>${badge(lv[x.level][0], lv[x.level][1])}</div><p>${esc(x.detail)}</p><p class="act">${esc(x.action)}</p></div>${x.link ? `<a class="btn sm" href="${esc(x.link)}">Buka</a>` : ''}</div>`).join('') : `<div class="card">${empty('Tidak ada masalah. Semua terlihat baik.')}</div>`);
}
