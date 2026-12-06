// Komponen grafik ringan (HTML + SVG murni, tanpa pustaka): batang dengan pembanding periode sebelumnya, donat, batang mendatar, peta panas, sparkline, dan animasi angka.
// Animasi hanya diputar saat halaman baru dibuka (kelas .fx pada #view, ±1,4 detik) supaya penyegaran otomatis tidak berkedip, dan mati otomatis bila perangkat meminta gerak dikurangi.
import { esc, num, rp, rpS, pctS, dec } from './core.js';

const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
export function fx(el, ms = 1400) { if (!el) return; el.classList.add('fx'); clearTimeout(el._fx); el._fx = setTimeout(() => el.classList.remove('fx'), ms); }

// ---------- Angka menghitung naik ----------
const FMT = { rp, rpS, num, pct: v => dec(v * 100, 1) + '%', x: v => dec(v, 1) + 'x' };
export function countUp(root = document) {
  if (reduced()) return;
  root.querySelectorAll('[data-to]:not([data-done])').forEach(el => {
    el.dataset.done = '1';
    const to = Number(el.dataset.to), f = FMT[el.dataset.k] || FMT.num, final = el.textContent;
    if (!Number.isFinite(to) || to === 0) return;
    const t0 = performance.now(), D = 750;
    const step = t => { const p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = p < 1 ? f(to * e) : final; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
let motionOn = false;
export function initMotion() {
  const v = document.getElementById('view'); if (!v || motionOn) return; motionOn = true;
  new MutationObserver(() => { if (v.classList.contains('fx')) requestAnimationFrame(() => countUp(v)); }).observe(v, { childList: true, subtree: true });
}

function nice(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));

// ---------- Batang vertikal + penanda periode sebelumnya ----------
// items: [{ l: label sumbu, t: label tooltip, v: nilai, p: nilai periode sebelumnya (opsional) }]
export function bars(items, { fmt = rpS, h = 176, legend = ['Periode ini', 'Periode sebelumnya'], unit = '', pLabel = 'sebelumnya', cap = 0 } = {}) {   // cap = batas atas sumbu: batang di atasnya dipotong (kelas 'cut'); item.c = kelas tambahan batang (mis. 'neg' = merah); pLabel = sebutan penanda di tooltip
  if (!items.length) return '';
  const n = items.length, hi = Math.max(1, ...items.map(i => Math.max(i.v || 0, i.p || 0))), top = nice(cap > 0 && cap < hi ? cap : hi), every = Math.ceil(n / (typeof innerWidth === 'number' && innerWidth < 640 ? 5 : 12));
  const hasP = items.some(i => i.p > 0), best = items.reduce((b, x, i) => ((x.v || 0) > (items[b].v || 0) ? i : b), 0), ticks = [top, top / 2, 0];
  const tip = x => `${x.t || x.l} · ${fmt(x.v || 0)}${unit}${x.p != null ? ` (${pLabel} ${fmt(x.p)}${unit})` : ''}`;
  return `<div class="bch" style="--h:${h}px"><div class="by">${ticks.map(t => `<span style="bottom:${t / top * 100}%">${esc(fmt(t).replace('Rp ', ''))}</span>`).join('')}</div>
    <div class="bplot">${ticks.map(t => `<i class="bg" style="bottom:${t / top * 100}%"></i>`).join('')}
    <div class="bcols">${items.map((x, i) => `<div class="bcol${i === best && x.v > 0 ? ' best' : ''}" style="--i:${i}" data-tip="${esc(tip(x))}" title="${esc(tip(x))}" tabindex="0" role="img" aria-label="${esc(tip(x))}">
      <b class="bv${x.c ? ' ' + x.c : ''}${x.v > top ? ' cut' : ''}" style="height:${x.v > 0 ? `max(2px,${clamp(x.v / top * 100)}%)` : '0'}"></b>${x.p > 0 ? `<u class="bp" style="bottom:${clamp(x.p / top * 100)}%"></u>` : ''}<span class="bl">${i % every === 0 ? esc(x.l) : ''}</span></div>`).join('')}</div></div></div>
    <div class="legend2"><span><i class="lk a"></i>${esc(legend[0])}</span>${hasP ? `<span><i class="lk p"></i>${esc(legend[1])}</span>` : ''}</div>`;
}

// ---------- Donat ----------
// parts: [{ l, v, c: 'c1'|'c2'|'c3'|'c4' }]; tengah = teks besar, sub = keterangan kecil
export function donut(parts, { center = '', sub = '', size = 132 } = {}) {
  const tot = parts.reduce((a, p) => a + (p.v || 0), 0);
  if (!tot) return `<div class="donut" style="--sz:${size}px"><svg viewBox="0 0 42 42" aria-hidden="true"><circle class="dtrack" cx="21" cy="21" r="15.9155"/></svg><div class="dc"><b>—</b><span>${esc(sub)}</span></div></div>`;
  let acc = 0;
  const segs = parts.filter(p => p.v > 0).map(p => {
    const pc = p.v / tot * 100, a = pc.toFixed(3), b = (100 - pc).toFixed(3), s = `<circle class="dseg ${p.c}" cx="21" cy="21" r="15.9155" style="stroke-dasharray:${a} ${b};stroke-dashoffset:${(25 - acc).toFixed(3)}"><title>${esc(p.l)}: ${pctS(p.v / tot)}</title></circle>`;
    acc += pc; return s;
  }).join('');
  return `<div class="donut" style="--sz:${size}px" role="img" aria-label="${esc(parts.map(p => `${p.l} ${pctS(tot ? p.v / tot : 0)}`).join(', '))}"><svg viewBox="0 0 42 42" aria-hidden="true"><circle class="dtrack" cx="21" cy="21" r="15.9155"/>${segs}</svg><div class="dc"><b>${center}</b><span>${esc(sub)}</span></div></div>`;
}

// ---------- Batang mendatar ----------
// rows: [{ l: judul, s: keterangan kecil, v: nilai batang, r: teks kanan (HTML), c: kelas warna }]
export function hbars(rows, { max, stack: st } = {}) {
  if (!rows.length) return '';
  const mx = max ?? Math.max(1e-9, ...rows.map(r => r.v || 0));
  return `<div class="hbs${st ? ' st' : ''}">${rows.map((r, i) => `<div class="hb" style="--i:${i}"><div class="hbl"><b title="${esc(r.l)}">${esc(r.l)}</b>${r.s ? `<span class="sub">${r.s}</span>` : ''}</div><div class="hbt"><i class="${r.c || ''}" style="--w:${clamp((r.v || 0) / mx * 100)}%"></i></div><div class="hbv">${r.r ?? ''}</div></div>`).join('')}</div>`;
}

// ---------- Satu batang bertumpuk (bagian dari 100%) ----------
export function stack(parts) {
  const tot = parts.reduce((a, p) => a + (p.v || 0), 0); if (!tot) return '';
  return `<div class="stk" role="img" aria-label="${esc(parts.map(p => `${p.l} ${pctS(p.v / tot)}`).join(', '))}">${parts.filter(p => p.v > 0).map(p => `<i class="${p.c}" style="flex:${p.v / tot}" title="${esc(p.l)}: ${pctS(p.v / tot)}"></i>`).join('')}</div>`;
}

// ---------- Peta panas hari x jam ----------
const HR = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
export function heat(m, unit = 'pesanan') {
  const mx = Math.max(0, ...m.flat()); if (!mx) return '';
  const hd = Array.from({ length: 24 }, (_, h) => `<span>${h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>`).join('');
  return `<div class="heat" role="img" aria-label="Peta panas pesanan per hari dan jam"><div class="hr hh"><span></span>${hd}</div>${m.map((row, d) => `<div class="hr"><span class="hd">${HR[d]}</span>${row.map((v, h) => `<i class="hc${v ? '' : ' z'}" style="--a:${(v / mx).toFixed(2)}" title="${HR[d]} ${String(h).padStart(2, '0')}:00 WIB · ${num(v)} ${unit}"></i>`).join('')}</div>`).join('')}</div>
    <div class="legend2"><span class="mut">Sedikit</span><span class="hscale"><i style="--a:.1"></i><i style="--a:.35"></i><i style="--a:.6"></i><i style="--a:.85"></i><i style="--a:1"></i></span><span class="mut">Ramai</span></div>`;
}

// ---------- Sparkline ----------
export function spark(vals) {
  const n = vals.length; if (n < 4 || !vals.some(v => v > 0)) return '';
  const mx = Math.max(...vals), mn = Math.min(...vals), rg = mx - mn || 1, pts = vals.map((v, i) => `${(i / (n - 1) * 100).toFixed(2)},${(25 - (v - mn) / rg * 21).toFixed(2)}`);
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,28 ${pts.join(' ')} 100,28" class="sa"/><polyline points="${pts.join(' ')}" class="sl" pathLength="1" vector-effect="non-scaling-stroke"/></svg>`;
}

// ---------- Batang kemajuan (target) ----------
export const progress = (frac, mark) => `<div class="prog"><i style="--w:${clamp(frac * 100)}%"></i>${mark != null ? `<u style="left:${clamp(mark * 100)}%" title="Proyeksi akhir bulan"></u>` : ''}</div>`;
