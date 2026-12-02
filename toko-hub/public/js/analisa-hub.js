// Analisa: satu menu dengan dua tab. "Periode & tren" (hari ini sampai 3 bulan: GMV, pesanan, pengunjung, untung) dan "Saran & evaluasi" (ke mana uang pergi + rekomendasi).
import { head } from './core.js';
import { S } from './core.js';
import { pageAnalisaHarian } from './analisa-harian.js';
import { pageAnalisa } from './analisa.js';

const A = { tab: 'periode' };
export const setAnalisaTab = t => { A.tab = t; };
export async function pageAnalisaHub() {
  const body = A.tab === 'saran' ? await pageAnalisa({ embed: true }) : await pageAnalisaHarian({ embed: true });
  return head('Analisa', 'chart', '') + `<div class="tabs"><button data-atab="periode" class="${A.tab === 'periode' ? 'on' : ''}">Periode & tren</button><button data-atab="saran" class="${A.tab === 'saran' ? 'on' : ''}">Saran & evaluasi</button></div>` + body;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-atab]'); if (!b) return; A.tab = b.dataset.atab; S.refresh(); });
