// Cow-dung source classifier for OpenStreetMap features: goshalas, dairy farms and cattle sheds.
// Shared by api/osm.js (server) and the tests. A mapped site proves a place exists, never a herd size or a supply agreement.

const GOSHALA = /gau\s?-?\s?shala|gau\s?-?\s?shaala|go\s?-?\s?shala|go\s?-?\s?sala|gosala|goshalla|gau\s?sadan|gau\s?seva|gau\s?samrakshan|go\s?samrakshan|gosamrakshan|gaushalaa|gaushaalaa|pinjra\s?pol|panjrapol|cow\s+(shelter|protection|home)|\u0c17\u0c4b\u0c36\u0c3e\u0c32|\u0c17\u0c4b\u0c36\u0c3e\u0c32\u0c32|\u0917\u094c\u0936\u093e\u0932\u093e|\u0917\u094b\u0936\u093e\u0932\u093e/i;
const DAIRY_FARM = /(dairy|diary|milk|cow|buffalo|cattle|gir|hf)\s+farm|farm\s+dairy|dairy\s+unit|cattle\s+(unit|yard)|cow\s+unit|\u0c21\u0c46\u0c2f\u0c3f\u0c30\u0c40\s?\u0c2b\u0c3e\u0c30\u0c4d\u0c2e/i;
// Processors, collection centres, shops and sweet makers are demand-side or industry leads, not herds.
const PROCESSOR = /milk\s+(chilling|collection|union|plant|products|parlou?r|booth|centre|center|dairy)|dairy\s+(plant|products|industr|processing|cooperative|co-?operative|development|department|museum|institute)|chilling\s+cent|creamery|ice\s?cream|sweets?|bakery|cafe|restaurant|hotel|veterinary|vet\s+(hospital|clinic)|hospital|school|college|temple\s+trust\s+office/i;
const FOOD_AMENITY = /^(restaurant|cafe|fast_food|food_court|bar|pub|marketplace|school|college|hospital|clinic|veterinary|bank)$/;
const NOT_LIVESTOCK_NAME = /hotel|restaurant|cafe|sweets?|bakery|ice\s?cream|hospital|school|college/i;

const num = v => { const n = parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10); return Number.isFinite(n) && n > 0 && n < 100000 ? n : null; };

/** Returns { kind, head } for a livestock source, or null. kind: goshala | dairy_farm | cattle_shed. head is only set when OSM tags a number. */
export function classifyLivestock(tags = {}) {
  const t = tags || {};
  const name = [t.name, t['name:en'], t['name:te'], t['name:hi'], t.operator, t.description].filter(Boolean).join(' ');
  const animal = String(t.animal || t.livestock || t['animal_shelter:animal'] || t.animals || '').toLowerCase();
  const cattleTag = /cow|cattle|buffalo|bovine|ox|bull/.test(animal);
  if (FOOD_AMENITY.test(t.amenity || '') || t.shop || t.highway || NOT_LIVESTOCK_NAME.test(name)) return null;
  if (PROCESSOR.test(name) && !GOSHALA.test(name)) return null;
  const head = num(t.capacity) ?? num(t['animals:count']) ?? num(t.animal_count) ?? num(t.count);
  if (GOSHALA.test(name)) return { kind: 'goshala', head };
  // OSM places an animal shelter at a goshala as often as at a dog pound: it needs a cattle hint.
  if (t.amenity === 'animal_shelter' && (cattleTag || /cow|cattle|gau|go\b|bovine/i.test(name))) return { kind: 'goshala', head };
  if (t.craft === 'dairy' || t.industrial === 'dairy' || t.man_made === 'works') return null;
  if (DAIRY_FARM.test(name) || t.farm === 'dairy' || /dairy|milk/.test(String(t.produce || t.product || '')) && t.landuse === 'farmyard') return { kind: 'dairy_farm', head };
  if (t.amenity === 'animal_breeding' && (cattleTag || !animal)) return { kind: 'dairy_farm', head };
  if (t.building === 'cowshed' || (t.landuse === 'farmyard' && cattleTag) || (t.building === 'farm_auxiliary' && cattleTag)) return { kind: 'cattle_shed', head };
  return null;
}

export const LIVESTOCK_LABEL = { goshala: 'Goshala (cow shelter)', dairy_farm: 'Dairy / cattle farm', cattle_shed: 'Cattle shed' };
