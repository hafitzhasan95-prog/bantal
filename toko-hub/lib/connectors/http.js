export async function getJson(url, opt = {}) {
  let res;
  try { res = await fetch(url, { ...opt, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw new Error('Tidak bisa menghubungi server marketplace: ' + (e.cause?.code || e.message)); }
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { throw new Error(`Balasan tidak dikenali (HTTP ${res.status}): ${text.slice(0, 120)}`); }
  return json;
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
