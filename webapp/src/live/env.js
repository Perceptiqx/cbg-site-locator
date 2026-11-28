// Free, key-less environmental lookups: 10-year rainfall (Open-Meteo archive) and soil (ISRIC SoilGrids).
const cache = new Map();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch(e => { cache.delete(k); throw e; })); return cache.get(k); };

export function rainfall([lon, lat],{signal}={}) {
  return (signal?(_k,f)=>f():memo)(`rain:${lon.toFixed(2)},${lat.toFixed(2)}`, async () => {
    const end = new Date().getFullYear() - 1, start = end - 9;
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}-01-01&end_date=${end}-12-31&daily=precipitation_sum,et0_fao_evapotranspiration&timezone=Asia%2FKolkata`;
    const j = await fetch(u,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000)}).then(r => { if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status); return r.json(); });
    const byYear = {}, et = {}, mon = Array(12).fill(0), etMon = Array(12).fill(0);
    j.daily.time.forEach((d, i) => {
      const y = d.slice(0, 4), m = +d.slice(5, 7) - 1, p = j.daily.precipitation_sum[i] || 0;
      byYear[y] = (byYear[y] || 0) + p; et[y] = (et[y] || 0) + (j.daily.et0_fao_evapotranspiration[i] || 0); mon[m] += p; etMon[m] += j.daily.et0_fao_evapotranspiration[i] || 0;
    });
    const ys = Object.values(byYear), mean = ys.reduce((a, b) => a + b, 0) / ys.length;
    return { mean, min: Math.min(...ys), max: Math.max(...ys), et0: Object.values(et).reduce((a, b) => a + b, 0) / ys.length,
      monthly: mon.map(v => v / ys.length), monthlyEt0: etMon.map(v => v / ys.length), years: `${start}-${end}`, cv: Math.sqrt(ys.reduce((a, b) => a + (b - mean) ** 2, 0) / ys.length) / mean };
  });
}

export function soil([lon, lat],{signal}={}) {
  return (signal?(_k,f)=>f():memo)(`soil:${lon.toFixed(3)},${lat.toFixed(3)}`, async () => {
    const props = ['clay', 'sand', 'silt', 'phh2o', 'soc'].map(p => `property=${p}`).join('&');
    const u = `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}&${props}&depth=0-5cm&depth=15-30cm&value=mean`;
    const j = await fetch(u,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000)}).then(r => { if (!r.ok) throw new Error('SoilGrids HTTP ' + r.status); return r.json(); });
    const o = {};
    for (const l of j.properties.layers) {
      const d = l.unit_measure?.d_factor || 1;
      const v = l.depths.map(x => x.values.mean).filter(x => x != null);
      o[l.name] = v.length ? v.reduce((a, b) => a + b, 0) / v.length / d : null;
    }
    // after dividing by d_factor: clay/sand/silt are in %, phh2o is pH, soc is g/kg
    if (o.clay == null && o.sand == null) throw new Error('no SoilGrids values at this point');
    o.texture = texture(o.sand, o.clay);
    return o;
  });
}

function texture(sand, clay) {
  if (sand == null || clay == null) return 'unknown';
  if (clay >= 40) return 'Clay (black/vertisol-type: good water holding, heavy)';
  if (clay >= 27) return sand > 45 ? 'Sandy clay loam' : 'Clay loam';
  if (sand >= 70) return 'Sandy / loamy sand (needs more irrigation)';
  return 'Loam / sandy loam (good for Napier)';
}

export const clearEnvCache=()=>cache.clear();
