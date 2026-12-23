// Progressive monthly averages from the very same Energy Index daily values.
// The public chart exposes daily history even when the documented series API is not active.
const BASE = "https://energyindex.it";
const rome = new Intl.DateTimeFormat("en-CA", { timeZone:"Europe/Rome", year:"numeric", month:"2-digit", day:"2-digit" });
function marketDate(date) {
  const parts = rome.formatToParts(date);
  const part = key => parts.find(x => x.type === key)?.value;
  return [part("year"),part("month"),part("day")].join("-");
}
function validDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date+"T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === date;
}
function chartPoints(html) {
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = script[1].trim();
    // Decode the public Next.js chart payload as JSON, never execute embedded scripts.
    const match = body.match(/^self\.__next_f\.push\(([\s\S]+)\)\s*;?$/);
    if (!match) continue;
    let payload;
    try { payload = JSON.parse(match[1]); } catch { continue; }
    if (!Array.isArray(payload) || typeof payload[1] !== "string") continue;
    // The 1M chart's primary curve, not overlay (TTF) or forecast.
    const chart = payload[1].match(/"1M",\s*\{"points":\s*(\[[^\]]*\]),\s*"unit":\s*"€\/MWh"/);
    if (!chart) continue;
    let points;
    try { points = JSON.parse(chart[1]); } catch { continue; }
    if (!Array.isArray(points) || !points.length) continue;
    return points.flatMap(p => {
      if (typeof p?.observed_at !== "string" || typeof p.value !== "number" || !Number.isFinite(p.value)) return [];
      const date = new Date(p.observed_at);
      return Number.isFinite(date.getTime()) ? [{ date:marketDate(date), value:p.value }] : [];
    });
  }
  throw new Error("Serie giornaliera del grafico non disponibile");
}
async function request(url, accept) {
  const response = await fetch(url,{headers:{Accept:accept},signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error("Energy Index HTTP "+response.status);
  return response;
}
async function history(asset, from, to) {
  const page = BASE+"/it/indice/"+asset+"?tf=1M";
  try {
    const response = await request(page,"text/html");
    const html = await response.text();
    const points = chartPoints(html);
    if (!points.some(p=>p.date>=from&&p.date<=to)) throw new Error("Nessuna data del mese");
    return {points,source:page};
  } catch (chartError) {
    // Official API may become available in the future; only accept explicitly native units.
    const url = BASE+"/api/v1/prices/"+asset+"/series?from="+from+"&to="+to+"&unit=mwh";
    const response = await request(url,"application/json");
    const data = await response.json();
    if (data?.unit !== "€/MWh" || String(data.asset).toLowerCase() !== asset || !Array.isArray(data.points)) throw chartError;
    return {points:data.points,source:url};
  }
}
function progressive(points, latest, from, to) {
  const dates = new Map();
  for (const p of points) {
    if (validDate(p?.date) && p.date >= from && p.date <= to && typeof p.value === "number" && Number.isFinite(p.value)) dates.set(p.date,p.value);
  }
  if (!dates.size) throw new Error("Nessun giorno storico valido");
  // For the latest available day use exactly the snapshot also shown in the daily card.
  // Never count tomorrow's value, a missing day, or a duplicate date.
  if (validDate(latest?.date) && latest.date>=from && latest.date<=to &&
      latest.unit_native === "€/MWh" && typeof latest.value_native === "number" && Number.isFinite(latest.value_native)) {
    dates.set(latest.date,latest.value_native);
  }
  const days = [...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}));
  return {average:days.reduce((sum,p)=>sum+p.value,0)/days.length,days:days.length,through:days[days.length-1].date,points:days};
}
export default async function handler(req,res) {
  res.setHeader("Cache-Control","s-maxage=180, stale-while-revalidate=60");
  const to = marketDate(new Date());
  const from = to.slice(0,7)+"-01";
  const [snapshot,pun,psv] = await Promise.allSettled([
    request(BASE+"/api/v1/today","application/json").then(r=>r.json()),
    history("pun",from,to),history("psv",from,to)
  ]);
  const values = snapshot.status === "fulfilled" ? snapshot.value?.values || {} : {};
  const monthly = {}, errors = {};
  for (const [asset,result] of [["pun",pun],["psv",psv]]) {
    try {
      if (result.status !== "fulfilled") throw result.reason;
      monthly[asset] = {...progressive(result.value.points,values[asset.toUpperCase()],from,to),source:result.value.source};
    } catch (error) {
      errors[asset] = error instanceof Error ? error.message : "Serie non disponibile";
    }
  }
  if (!values.PUN && !values.PSV && !monthly.pun && !monthly.psv) {
    return res.status(502).json({error:"Energy Index non raggiungibile",month:to.slice(0,7),errors});
  }
  return res.status(200).json({month:to.slice(0,7),values,monthly,errors,source:BASE});
}
