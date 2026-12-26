/**
 * Map Nominatim place.district names to crop_mix/manifest.json keys (AP+TG).
 */
import fs from 'node:fs';
import path from 'node:path';

const DISTRICT_KEY_ALIASES = {
  ap_ntr_district: 'ap_ntr',
  ap_guntur_district: 'ap_guntur',
  ap_krishna_district: 'ap_krishna',
  ap_kurnool_district: 'ap_kurnool',
  ap_ysr_kadapa: 'ap_ysr',
  ap_ysr: 'ap_ysr_kadapa',
  ap_sri_sathya_sai: 'ap_sri_sathya_sai',
  ap_east_godavari: 'ap_east_godavari',
  ap_west_godavari: 'ap_west_godavari',
  tg_warangal_urban: 'tg_warangal',
  tg_warangal_rural: 'tg_warangal',
  tg_hanamkonda: 'tg_hanumakonda',
  tg_medchal_malkajgiri: 'tg_medchal',
  ap_sri_potti_sriramulu_nellore: 'ap_sri_potti_sriramulu_nellore',
  ap_dr_br_ambedkar_konaseema: 'ap_dr_br_ambedkar_konaseema',
  ap_alluri_sitharama_raju: 'ap_alluri_sitharama_raju',
  ap_parvathipuram_manyam: 'ap_parvathipuram_manyam',
  ap_srikakulam: 'ap_srikakulam',
  ap_vizianagaram: 'ap_vizianagaram',
  ap_visakhapatnam: 'ap_visakhapatnam',
  ap_anakapalli: 'ap_anakapalli',
  ap_kakinada: 'ap_kakinada',
  ap_konaseema: 'ap_dr_br_ambedkar_konaseema',
  ap_tirupati: 'ap_tirupati',
  ap_chittoor: 'ap_chittoor',
  ap_prakasam: 'ap_prakasam',
  ap_nandyal: 'ap_nandyal',
  ap_nellore: 'ap_sri_potti_sriramulu_nellore',
};

export function districtKeyFromPlace(state, district) {
  const s = String(state || '').trim().toLowerCase();
  const d = String(district || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/[^\w]/g, '');
  const st = /telangana/i.test(s) ? 'tg' : /andhra/i.test(s) ? 'ap' : 'ap';
  let key = `${st}_${d || 'unknown'}`;
  if (DISTRICT_KEY_ALIASES[key]) key = DISTRICT_KEY_ALIASES[key];
  if (!DISTRICT_KEY_ALIASES[key] && key.endsWith('_district')) {
    const short = key.replace(/_district$/, '');
    if (DISTRICT_KEY_ALIASES[short]) key = DISTRICT_KEY_ALIASES[short];
    else key = short;
  }
  return key;
}

export function resolveCropMixDistrict(state, district, manifest) {
  const key = districtKeyFromPlace(state, district);
  const districts = manifest?.districts || [];
  let entry = districts.find((row) => row.key === key);
  if (!entry && key.endsWith('_district')) {
    entry = districts.find((row) => row.key === key.replace(/_district$/, ''));
  }
  return { key, entry: entry || null, missing: !entry?.file };
}

/** Node: list manifest districts with no file on disk (for audits). */
export function listDistrictsWithoutCropFile(webRoot, manifest, districtCatalog) {
  const keys = new Set((manifest.districts || []).map((d) => d.key));
  const missing = [];
  for (const d of districtCatalog) {
    const key = districtKeyFromPlace(d.state, d.name);
    if (!keys.has(key) && !keys.has(DISTRICT_KEY_ALIASES[key])) {
      missing.push({ state: d.state, district: d.name, key });
    }
  }
  return missing.sort((a, b) => a.state.localeCompare(b.state) || a.district.localeCompare(b.district));
}

export function readManifestFromWebRoot(webRoot) {
  return JSON.parse(fs.readFileSync(path.join(webRoot, 'public/data/crop_mix/manifest.json'), 'utf8'));
}