// AI research agent: Claude with web search looks up feedstock, crops, water and power facts for a point.
// POST /api/research  { lat, lon, tpd, place: {village, mandal, district, state}, context }
// Needs ANTHROPIC_API_KEY and RESEARCH_PASSCODE (sent by the browser as x-research-passcode).
import { json, fail, fetchT } from './_lib/util.js';

const API = 'https://api.anthropic.com/v1';
const HEADERS = () => ({ 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' });
let cachedModel = null;

async function pickModel() {
  if (process.env.ANTHROPIC_MODEL) return process.env.ANTHROPIC_MODEL;
  if (cachedModel) return cachedModel;
  const r = await fetchT(`${API}/models?limit=50`, { headers: HEADERS() }, 10000);
  if (!r.ok) throw new Error(`Anthropic models list: HTTP ${r.status}`);
  const ids = ((await r.json()).data || []).map(m => m.id);
  cachedModel = ids.find(id => /sonnet/.test(id)) || ids[0];
  if (!cachedModel) throw new Error('No Anthropic model available for this key');
  return cachedModel;
}

const SYSTEM = `You are a field researcher for a compressed biogas (CBG) plant developer in Andhra Pradesh and Telangana, India.
You get a candidate site (coordinates, village, mandal, district) and must find the most recent, specific, verifiable facts on the web.
Prefer official sources: CGWB and state Ground Water Departments, India-WRIS, state agriculture departments and DES crop statistics, TSTRANSCO / APTRANSCO and DISCOMs (TGSPDCL, TGNPDCL, APSPDCL, APCPDCL, APEPDCL), sugar commissionerates, MNRE / GOBARdhan, and reputable news.
Rules: cite a source URL for every fact; give the data year or season; estimate distances from the site in km as straight-line and say they are estimates; never invent names, capacities or numbers. If you cannot find something, say "not found".
Finish with ONE fenced \`\`\`json block that follows the schema in the user message exactly. Keep text outside the JSON short and keep each text field to one or two sentences, so the JSON is complete.`;

function prompt({ lat, lon, tpd, place = {}, context = '' }) {
  return `Candidate CBG site: ${(+lat).toFixed(5)}, ${(+lon).toFixed(5)}
Village: ${place.village || 'unknown'} · Mandal: ${place.mandal || 'unknown'} · District: ${place.district || 'unknown'} · State: ${place.state || 'unknown'}
Planned plant size: ${tpd} tonnes of CBG per day. The main feedstock is Napier grass (about 22 t fresh Napier per t CBG), plus any industrial or agri residue within 50 km.

Already known from map data (do not repeat unless you can correct it):
${String(context).slice(0, 3000) || 'nothing'}

Research, focusing on the mandal and district, within 25 km and 50 km of the site:
1. Crops grown now: main kharif and rabi crops and their area in the mandal or district (latest season), irrigation sources (canal command such as Nagarjuna Sagar, tanks, borewells).
2. Groundwater: latest depth to water level for the mandal or nearest station (pre/post monsoon), and the CGWB / state block or mandal category (safe, semi-critical, critical, over-exploited).
3. Power: names of 33/11 kV and 132/33 kV substations near the site, and any HT-connected factories nearby.
4. Feedstock sources within 50 km: sugar mills (crushing capacity TCD; press mud is about 4% of cane crushed), distilleries, rice mills clusters, oil palm mills, dairies, poultry clusters, other agri-industries. Give capacity and an estimated residue tonnes per day where possible.
5. Land: availability of fallow, barren or government land, and typical lease rates for farmland near the site.
6. Risks or opportunities: other CBG or biogas projects nearby, Napier cultivation programmes, floods, local issues.
7. Score inputs (judgements from what you found, with one source): the groundwater category from point 2; how much of the cropland within 25 km is high-value cash crops that would out-compete Napier (chilli, cotton, sugarcane, banana, horticulture): low, medium or high; the typical annual lease rate for farmland in the mandal or district, in rupees per acre per year (number only). Use null if you only found a state-wide average.

JSON schema:
{
  "summary": "3-5 sentences for the developer",
  "crops": [{"crop": "", "season": "", "area": "", "year": "", "source": "url"}],
  "irrigation": {"summary": "", "source": "url"},
  "score_inputs": {"groundwater_category": "safe | semi-critical | critical | over-exploited | not found", "competing_cash_crops": "low | medium | high | not found", "lease_rate_inr_per_acre_yr": null, "source": "url"},
  "groundwater": {"depth_m": "", "season_or_date": "", "category": "", "summary": "", "source": "url"},
  "power": [{"name": "", "voltage": "", "distance_km_est": "", "source": "url"}],
  "feedstock_sources": [{"name": "", "type": "", "capacity": "", "residue": "", "est_residue_tpd": "", "distance_km_est": "", "source": "url"}],
  "land": {"summary": "", "lease_rate": "", "source": "url"},
  "risks": [{"text": "", "source": "url"}],
  "opportunities": [{"text": "", "source": "url"}]
}`;
}

function collectSources(content) {
  const out = new Map();
  for (const b of content) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.url) out.set(r.url, { url: r.url, title: r.title || r.url, page_age: r.page_age || '' });
    if (b.type === 'text') for (const c of b.citations || []) if (c.url) out.set(c.url, { url: c.url, title: c.title || c.url, page_age: '' });
  }
  return [...out.values()];
}

function parseJSON(text) {
  const m = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/(\{[\s\S]*\})\s*$/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

export async function POST(request) {
  if (!process.env.ANTHROPIC_API_KEY) return fail('The research agent is not set up: ANTHROPIC_API_KEY is missing on the server.', 503);
  if (!process.env.RESEARCH_PASSCODE) return fail('The research agent is not set up: RESEARCH_PASSCODE is missing on the server.', 503);
  if (request.headers.get('x-research-passcode') !== process.env.RESEARCH_PASSCODE) return fail('Wrong or missing passcode.', 401);

  let input;
  try { input = await request.json(); } catch { return fail('Body must be JSON'); }
  if (!isFinite(+input.lat) || !isFinite(+input.lon)) return fail('lat and lon are required');
  const tpd = Math.min(200, Math.max(1, +input.tpd || 15));

  const started = Date.now();
  try {
    const model = await pickModel();
    const tools = [{
      type: 'web_search_20250305', name: 'web_search', max_uses: 10,
      user_location: { type: 'approximate', country: 'IN', region: input.place?.state || undefined, city: input.place?.district || undefined, timezone: 'Asia/Kolkata' },
    }];
    const messages = [{ role: 'user', content: prompt({ ...input, tpd }) }];
    let content = [], usage = null;
    // Server-side web search can pause long turns; continue up to 3 times.
    for (let turn = 0; turn < 4; turn++) {
      const r = await fetchT(`${API}/messages`, { method: 'POST', headers: HEADERS(), body: JSON.stringify({ model, max_tokens: 16000, system: SYSTEM, messages, tools }) }, 240000);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || `Anthropic HTTP ${r.status}`);
      content = content.concat(d.content || []); usage = d.usage;
      if (d.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: d.content });
    }
    const text = content.filter(b => b.type === 'text').map(b => b.text).join('');
    return json({
      model, seconds: Math.round((Date.now() - started) / 1000), usage,
      result: parseJSON(text), raw: parseJSON(text) ? undefined : text.slice(-6000),
      sources: collectSources(content), searched_at: new Date().toISOString(),
    });
  } catch (e) {
    return fail(`Research failed: ${e.message}`, 502);
  }
}
