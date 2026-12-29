// Village / mandal / district / state for a point (Nominatim reverse geocoding).
// GET /api/place?lat=..&lon=..
// GET /api/place?kind=mandal&lat=..&lon=..  — CGWB mandal PIP + GW category (Hobby: no extra function).
import { json, fail, fetchJSON, pointFrom } from './_lib/util.js';
import { mandalGET } from './_lib/mandal-lookup.js';

export async function GET(request) {
  if (new URL(request.url).searchParams.get('kind') === 'mandal') return mandalGET(request);
  const pt = pointFrom(request.url);
  if (!pt) return fail('lat and lon are required');
  const q = new URLSearchParams({ lat: pt[1], lon: pt[0], format: 'jsonv2', zoom: '14', addressdetails: '1', 'accept-language': 'en' });
  try {
    const d = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?${q}`, {}, 12000);
    const a = d.address || {};
    return json({
      source: 'OpenStreetMap Nominatim',
      village: a.village || a.hamlet || a.town || a.suburb || a.city || d.name || '',
      mandal: (a.county || a.subdistrict || '').replace(/ mandal$/i, ''),
      district: a.state_district || a.district || '',
      state: a.state || '', postcode: a.postcode || '',
      display: d.display_name || '',
    }, { cache: 604800 });
  } catch (e) {
    return fail(`Reverse geocoding failed: ${e.message}`, 502);
  }
}
