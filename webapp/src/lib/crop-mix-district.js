/**
 * Map Nominatim place.district names to crop_mix/manifest.json keys (AP+TG). Browser-safe.
 */
const DISTRICT_KEY_ALIASES = {
  ap_ntr_district: 'ap_ntr',
  ap_guntur_district: 'ap_guntur',
  ap_krishna_district: 'ap_krishna',
  ap_kurnool_district: 'ap_kurnool',
  ap_kadapa: 'ap_ysr_kadapa',
  ap_anantapur: 'ap_ananthapuramu',
  ap_east_godavari: 'ap_east_godavari',
  ap_west_godavari: 'ap_west_godavari',
  tg_warangal_urban: 'tg_warangal',
  tg_warangal_rural: 'tg_warangal',
  tg_hanamkonda: 'tg_hanumakonda',
  tg_medchal_malkajgiri: 'tg_medchal',
  tg_jagtial: 'tg_jagitial',
  tg_jangaon: 'tg_jangoan',
  tg_komaram_bheem_asifabad: 'tg_kumuram_bheem_asifabad',
  ap_konaseema: 'ap_dr_br_ambedkar_konaseema',
  ap_nellore: 'ap_sri_potti_sriramulu_nellore',
  ap_sri_potti_sriramulu_nellore: 'ap_sri_potti_sriramulu_nellore',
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

/** Resolve manifest row; manifest keys always match themselves first. */
export function resolveCropMixDistrict(state, district, manifest) {
  const key = districtKeyFromPlace(state, district);
  const districts = manifest?.districts || [];
  let entry = districts.find((row) => row.key === key);
  if (!entry && key.endsWith('_district')) {
    entry = districts.find((row) => row.key === key.replace(/_district$/, ''));
  }
  const missing = !entry?.file;
  return { key, entry: entry || null, missing, resolvedKey: entry?.key || null };
}