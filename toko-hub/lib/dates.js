// Semua tanggal dihitung dalam WIB (UTC+7) supaya cocok dengan Seller Center
const WIB = 7 * 3600 * 1000;
export const toDay = (d = new Date()) => new Date(d.getTime() + WIB).toISOString().slice(0, 10);
export const today = () => toDay();
export function addDays(day, n) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
export function eachDay(from, to) {
  const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out;
}
export const hourOf = (d = new Date()) => new Date(d.getTime() + WIB).getUTCHours();
