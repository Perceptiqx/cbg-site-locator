// Base maps. All are key-free. Swap in MapTiler / Mapbox / Google tiles here if you get an API key.
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const FONT = ['Noto Sans Regular'];
export const FONT_BOLD = ['Noto Sans Bold'];

const raster = (id, tiles, attribution, extra = [], maxzoom = 19) => ({
  version: 8,
  glyphs: GLYPHS,
  sources: {
    [id]: { type: 'raster', tiles, tileSize: 256, attribution, maxzoom },
    ...Object.fromEntries(extra.map(e => [e.id, { type: 'raster', tiles: e.tiles, tileSize: 256, maxzoom: e.maxzoom || 19 }])),
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#dfe3e8' } },
    { id, type: 'raster', source: id },
    ...extra.map(e => ({ id: e.id, type: 'raster', source: e.id, paint: e.paint || {} })),
  ],
});

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const esri = s => [`${ESRI}/${s}/MapServer/tile/{z}/{y}/{x}`];

/**
 * OpenFreeMap liberty default; Light uses CARTO Positron (independent of OpenFreeMap).
 * light-raster (Esri) stays a manual picker option — never auto-rescued.
 * OpenTopoMap / blank offline are never in the light rescue chain.
 */
export const BASEMAPS = [
  { id: 'streets', label: 'Map', thumb: '#e8eaed', style: 'https://tiles.openfreemap.org/styles/liberty' },
  // Durable vector light — not OpenFreeMap, so a liberty outage does not cascade to Esri raster.
  { id: 'light', label: 'Light', thumb: '#f1f3f4', style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json' },
  {
    id: 'light-raster', label: 'Light (raster)', thumb: '#eceae4',
    style: raster(
      'esri-light',
      esri('Canvas/World_Light_Gray_Base'),
      'Tiles © Esri — Light Gray Canvas',
      [{ id: 'esri-light-ref', tiles: esri('Canvas/World_Light_Gray_Reference'), paint: { 'raster-opacity': 0.85 } }],
      16,
    ),
  },
  { id: 'dark', label: 'Dark', thumb: '#3c4043', style: 'https://tiles.openfreemap.org/styles/dark' },
  {
    id: 'satellite', label: 'Satellite', thumb: '#4b5d3a',
    style: raster('esri-imagery', esri('World_Imagery'), 'Imagery © Esri, Maxar, Earthstar Geographics'),
  },
  {
    id: 'hybrid', label: 'Hybrid', thumb: '#55663f',
    style: raster('esri-imagery', esri('World_Imagery'), 'Imagery and labels © Esri, Maxar, Earthstar Geographics', [
      { id: 'esri-roads', tiles: esri('Reference/World_Transportation') },
      { id: 'esri-places', tiles: esri('Reference/World_Boundaries_and_Places') },
    ]),
  },
  {
    id: 'terrain', label: 'Terrain', thumb: '#cfd8b8',
    style: raster('otm', ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png'],
      'Map © OpenStreetMap contributors, SRTM · Style © OpenTopoMap (CC-BY-SA)', [], 17),
  },
  {
    id: 'blank', label: 'Offline', thumb: '#ffffff',
    style: { version: 8, glyphs: GLYPHS, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f6f8fa' } }] },
  },
];

/**
 * Auto-rescue chain when a basemap *style document* fails.
 * Never includes light-raster / terrain / blank — smoke and product keep streets|light.
 */
export const LIGHT_BASEMAP_FALLBACKS = Object.freeze(['streets', 'light']);

/** Default OpenFreeMap style (matches working `dev` / 20d6382 liberty). */
export const DEFAULT_BASEMAP_ID = 'streets';

// Elevation tiles for 3D terrain and hillshade (AWS open data, Terrarium encoding).
export const DEM = {
  type: 'raster-dem',
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium', tileSize: 256, maxzoom: 14,
  attribution: 'Elevation: Mapzen Terrain Tiles (AWS Open Data)',
};
