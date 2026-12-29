/**
 * T1.2 item 5: mandal vertices + polygon/tile overlap vs S2 L4 tokens (2 km margin).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { loadAptgPolygon, tilesForBuildCoverage, tileBounds, pointInGeometry } from './lib/aptg-coverage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'data/s2-mandal-token-audit.json');

const TOKENS = ['3a3', '3a5', '3bb', '3bd', '3b9', '3a1', '3b1', '3b3', '3bf', '3a7', '3bc', '3cb'];

function s2TokenL4(lat, lon) {
  // Level-4 parent of leaf cell at this point (Google Open Buildings shard level).
  const x = Math.floor((lon + 180) / 360 * (1 << 31));
  const y = Math.floor((lat + 90) / 180 * (1 << 31));
  // Use Google s2 sphere if available via python fallback in post-process
  return null;
}

async function main() {
  const cov = loadAptgPolygon(2);
  const mandPath = path.resolve(HERE, '../../data/mandals_ap_tg.geojson');
  const mand = JSON.parse(fs.readFileSync(mandPath, 'utf8'));
  const feats = mand.features.filter(f => ['Andhra Pradesh', 'Telangana'].includes(f.properties?.state));

  const py = await import('node:child_process').then(({ spawnSync }) => {
    const script = `
import json, s2sphere
from pathlib import Path
cov=json.loads(Path('${path.join(HERE, 'data/.cov-bbox.json')}').read_text()) if False else None
mand=json.loads(Path('${mandPath}').read_text())
feats=[f for f in mand['features'] if f['properties'].get('state') in ('Andhra Pradesh','Telangana')]
def tok(lat,lon):
  ll=s2sphere.LatLng.from_degrees(lat,lon)
  return s2sphere.CellId.from_lat_lng(ll).parent(4).to_token()
verts=set()
for f in feats:
  g=f['geometry']
  rings=g['coordinates'] if g['type']=='Polygon' else [r for p in g['coordinates'] for r in [p[0]]]
  if g['type']=='Polygon': rings=[g['coordinates'][0]]
  else:
    rings=[]
    for p in g['coordinates']: rings.append(p[0])
  for ring in rings:
    for lon,lat in ring:
      verts.add(tok(lat,lon))
print(json.dumps({'vertexTokensL4':sorted(verts)}))
`;
    const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    return JSON.parse(r.stdout);
  });

  const vertexTokens = new Set(py.vertexTokensL4);
  const required = tilesForBuildCoverage(cov);
  const tokenLandTiles = Object.fromEntries(TOKENS.map(t => [t, 0]));
  const tokenAnyTiles = Object.fromEntries(TOKENS.map(t => [t, 0]));

  const pyTiles = await import('node:child_process').then(({ spawnSync }) => {
    const ids = JSON.stringify(required);
    const script = `
import json, s2sphere
from pathlib import Path
mand=json.loads(Path('${mandPath}').read_text())
feats=[f for f in mand['features'] if f['properties'].get('state') in ('Andhra Pradesh','Telangana')]
def pip(lon,lat,ring):
 inside=False
 for i in range(len(ring)):
  x1,y1=ring[i]; x2,y2=ring[(i+1)%len(ring)]
  if ((y1>lat)!=(y2>lat)) and lon<((x2-x1)*(lat-y1)/(y2-y1+1e-15)+x1): inside=not inside
 return inside
def mandal(lon,lat):
 for f in feats:
  g=f['geometry']
  if g['type']!='Polygon': continue
  if not pip(lon,lat,g['coordinates'][0]): continue
  if any(pip(lon,lat,h) for h in g['coordinates'][1:]): continue
  return True
 return False
def tok(lat,lon):
 return s2sphere.CellId.from_lat_lng(s2sphere.LatLng.from_degrees(lat,lon)).parent(4).to_token()
ids=${ids}
TILE=0.05
land={t:0 for t in ${JSON.stringify(TOKENS)}}
overlap={t:0 for t in ${JSON.stringify(TOKENS)}}
for tid in ids:
 x,y=map(int,tid.split('_'))
 west,south=x*TILE-180,y*TILE-90
 east,north=west+TILE,south+TILE
 probes=[(west+TILE/2,south+TILE/2),(west,south),(east,north),(west,north),(east,south)]
 toks={tok(la,lo) for lo,la in probes}
 land_hit=any(mandal(lo,la) for lo,la in probes)
 for t in toks:
  overlap[t]+=1
  if land_hit: land[t]+=1
print(json.dumps({'landTiles':land,'overlapTiles':overlap}))
`;
    const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    return JSON.parse(r.stdout);
  });

  const kept = ['3a3', '3a5', '3bb', '3bd'].filter(t => vertexTokens.has(t));
  const dropped = [...vertexTokens].filter(t => !kept.includes(t));
  const missingFromVerts = kept.filter(t => !vertexTokens.has(t));

  const droppedTokens = TOKENS.filter((t) => !kept.includes(t));
  const landOnUndownloaded = droppedTokens.reduce((n, t) => n + (pyTiles.landTiles[t] || 0), 0);
  const out = {
    coverageSource: 'mandals_ap_tg.geojson',
    marginKm: 2,
    requiredTiles: required.length,
    vertexTokensL4: [...vertexTokens].sort(),
    acceptedStreamTokens: kept,
    verticesOnlyOnDroppedTokens: dropped,
    landTilesOnUndownloadedL4Tokens: landOnUndownloaded,
    landTilesByL4Token: pyTiles.landTiles,
    overlapTilesByL4Token: pyTiles.overlapTiles,
    conclusion: vertexTokens.size <= 4 && [...vertexTokens].every(t => kept.includes(t))
      ? 'Mandal vertices fall only in 3a3,3a5,3bb,3bd'
      : `Vertex tokens: ${[...vertexTokens].sort().join(',')}; verify before dropping downloads`,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });