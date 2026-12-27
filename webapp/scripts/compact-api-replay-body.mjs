/**
 * Shrink raw preview API bodies for committed api-replay (parity needs summaries, not full telemetry grids).
 */
export function compactReplayBody(k, body) {
  if (!body || typeof body !== 'object') return body;
  if (k.includes('/api/groundwater')) return compactGroundwater(body);
  if (k.includes('/api/landcover') && k.includes('spatial=1')) return compactLandcoverSpatial(body);
  if (k.includes('/api/osm') && k.includes('parts=') && !k.includes('livestock')) return compactOsm(body);
  if (k === 'POST /api/refresh') return null;
  return body;
}

function stripGeom(row) {
  if (!row || typeof row !== 'object') return row;
  const { geometry, geoms, nodes, members, ...rest } = row;
  return rest;
}

function slimOsmParts(parts) {
  if (!parts || typeof parts !== 'object') return parts;
  const out = {};
  for (const [name, p] of Object.entries(parts)) {
    if (!p || typeof p !== 'object') { out[name] = p; continue; }
    out[name] = {
      ok: p.ok,
      fromSnapshot: p.fromSnapshot,
      source: p.source,
      step: p.step,
      error: p.error,
      limited: p.limited,
    };
  }
  return out;
}

function compactOsm(body) {
  const cap = (arr, n = 400) => (Array.isArray(arr) ? arr.slice(0, n).map(stripGeom) : arr);
  return {
    source: body.source,
    step: body.step,
    fetched: body.fetched,
    parts: slimOsmParts(body.parts),
    industryCount: body.industryCount,
    industryTruncated: body.industryTruncated,
    substations: cap(body.substations, 80),
    powerLines: cap(body.powerLines, 60),
    roads: cap(body.roads, 40),
    places: cap(body.places, 60),
    industries: cap(body.industries, 120),
    water: cap(body.water, 40),
    residential: body.residential,
    livestock: body.livestock,
  };
}

function compactGroundwater(body) {
  const out = { ...body };
  if (Array.isArray(out.stations)) {
    out.stations = out.stations.map((s) => {
      const { raw, history, series, readings, ...rest } = s || {};
      return rest;
    });
  }
  delete out.wells;
  return out;
}

function compactLandcoverSpatial(body) {
  const { byRadius, near1500Builtup, resM, radii, year, schema, source, source_url, checked_at, class_note, providerFailures, grid } = body;
  const out = {
    schema, source, source_url, year, checked_at, class_note, providerFailures,
    byRadius, near1500Builtup, resM, radii,
  };
  if (grid?.data && grid?.W && grid?.H) out.grid = grid;
  return out;
}

export function previewOriginFromEnv(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    u.search = '';
    u.hash = '';
    return u.origin;
  } catch {
    return null;
  }
}