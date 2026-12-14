// ─────────────────────────────────────────────────────────────────────────────
// LAYER REGISTRY: the one place to plug in data.
//
// To add a layer: drop a GeoJSON file into public/data/ and add an entry here.
//   id        unique key
//   label     name in the Layers panel
//   group     heading in the Layers panel
//   file      file under public/data/
//   geom      'point' | 'line' | 'fill'
//   render    'icon' (canvas-drawn marker), 'circle', 'line' or 'fill'
//   icon      for render:'icon': { shape, color, glyph } or a function (props) => same
//   color     swatch colour (also the line/circle colour)
//   cluster   true to cluster points at low zoom
//   facets    fields that get checkbox filters in the Layers panel
//   range     numeric field that gets a "minimum" slider, e.g. { field:'tpd', label:'Min TPD' }
//   fields    [label, property, formatter?] rows shown on the detail card
//   labelField  property drawn as a text label; labelMinzoom sets when it appears
//   search    properties indexed by the search box
//   role      used by site analysis: 'tapoff' | 'cng' | 'cgs' | 'mother' | 'plant' | 'site'
// ─────────────────────────────────────────────────────────────────────────────

import { industryIcon, industryLegend } from '../industry-layer.js';
import { gobardhanLayerConfigs } from '../../shared/gobardhan-features.js';

export const OPERATOR_COLORS = {
  'Megha City Gas': '#1a73e8',
  'Bhagyanagar Gas': '#d93025',
  'Torrent Gas': '#9334e6',
  MNGL: '#e37400',
  'AGP City Gas': '#188038',
};
export const OTHER_COLOR = '#5f6368';
export const opColor = o => OPERATOR_COLORS[o] || OTHER_COLOR;

export const PLANT_STATUS_COLORS = { operational: '#188038', 'under construction': '#f29900', planned: '#1a73e8' };

const km = v => (v == null ? '' : `${(+v).toFixed(1)} km`);
const tpd = v => (v == null ? '' : `${v} TPD`);
const yes = v => (v ? 'Yes' : 'No');

export const LAYERS = [
  {
    id: 'sites', label: 'Saved sites', group: 'My sites', file: 'sites.geojson',
    geom: 'point', render: 'icon', color: '#d93025', visible: true,
    icon: p => ({ shape: 'pin', color: p.user ? '#e8710a' : '#d93025', glyph: p.short || '+', size: 1.25 }),
    labelField: 'label', labelMinzoom: 7, role: 'site', kind: 'Candidate site',
    fields: [['Status', 'status'], ['Location source', 'precision'], ['GA (assumed)', 'ga_code'], ['Notes', 'notes']],
    search: ['name', 'label'],
  },
  {
    id: 'ipsv', label: 'GAIL injection points (IP/SV)', group: 'Gas grid', file: 'ipsv.geojson',
    geom: 'point', render: 'icon', color: '#0b8043', visible: true,
    legend: [['Tap-off listed (acceptance unconfirmed)', '#0b8043'], ['No tap-off', '#9aa0a6']],
    icon: p => ({ shape: 'diamond', color: p.tapoff ? '#0b8043' : '#9aa0a6', glyph: p.tapoff ? 'T' : '×' }),
    labelField: 'name', labelMinzoom: 10, role: 'tapoff', kind: 'GAIL cluster IP/SV',
    facets: [{ field: 'tapoff_label', label: 'Tap-off' }, { field: 'network', label: 'Pipeline network' }, { field: 'state', label: 'State' }],
    fields: [['Code', 'code'], ['Tap-off', 'tapoff', yes], ['Status', 'status'], ['Network', 'network'], ['Pipeline', 'pipeline'],
      ['Grid operator', 'operator'], ['Plants within 75 km', 'plants_75km'], ['TPD within 75 km', 'tpd_75km', tpd],
      ['Operational plants within 75 km', 'operational_75km'], ['Nearest plant', 'nearest_plant'], ['Nearest plant distance', 'nearest_plant_km', km]],
    search: ['name', 'code', 'pipeline', 'network'],
  },
  {
    id: 'pipelines', label: 'Trunk pipelines (schematic)', group: 'Gas grid', file: 'pipelines.geojson',
    geom: 'line', render: 'line', color: '#f9ab00', visible: true, kind: 'Trunk pipeline',
    fields: [['Operator', 'operator'], ['Geometry', 'precision']], search: ['name'],
  },
  {
    id: 'cgs', label: 'City gate stations (CGS)', group: 'City gas (CGD)', file: 'cgs.geojson',
    geom: 'point', render: 'icon', color: '#7627bb', visible: true,
    icon: () => ({ shape: 'square', color: '#7627bb', glyph: 'G' }), labelField: 'name', labelMinzoom: 9, role: 'cgs', kind: 'City gate station',
    fields: [['Operator', 'operator'], ['GA', 'ga'], ['Status', 'status'], ['Location source', 'precision'], ['Notes', 'notes']],
    search: ['name', 'operator', 'ga'],
  },
  {
    id: 'mother', label: 'CNG mother stations', group: 'City gas (CGD)', file: 'mother.geojson',
    geom: 'point', render: 'icon', color: '#174ea6', visible: true,
    icon: p => ({ shape: 'square', color: p.status === 'Operational' ? '#174ea6' : '#8ab4f8', glyph: 'M' }),
    labelField: 'name', labelMinzoom: 10, role: 'mother', kind: 'CNG mother station',
    facets: [{ field: 'operator', label: 'Operator' }, { field: 'status', label: 'Status' }],
    fields: [['Operator', 'operator'], ['GA', 'ga'], ['Status', 'status'], ['Location source', 'precision'], ['Notes', 'notes']],
    search: ['name', 'operator', 'ga'],
  },
  {
    id: 'cng', label: 'CNG stations', group: 'City gas (CGD)', file: 'cng.geojson',
    // UI 9.2: no cluster count bubbles on the quiet map (layer still toggles point markers).
    geom: 'point', render: 'circle', color: '#1a73e8', visible: true, cluster: false,
    // circle colour by operator; stations not yet operational are drawn hollow
    circle: {
      color: ['match', ['get', 'operator'], ...Object.entries(OPERATOR_COLORS).flat(), OTHER_COLOR],
      hollow: ['!=', ['get', 'stage'], 'Operational'],
    },
    legend: Object.entries(OPERATOR_COLORS).map(([k, v]) => [k, v]).concat([['Hollow = under construction', '#ffffff']]),
    labelField: 'name', labelMinzoom: 13, role: 'cng', kind: 'CNG station',
    facets: [{ field: 'stage', label: 'Stage' }, { field: 'operator', label: 'Operator' }, { field: 'ga', label: 'Geographical area' }],
    fields: [['Operator', 'operator'], ['Stage', 'stage'], ['Status', 'status'], ['GA', 'ga'], ['Location source', 'precision'], ['Notes', 'notes']],
    search: ['name', 'operator', 'ga'],
  },
  {
    id: 'infra', label: 'Other gas infrastructure', group: 'City gas (CGD)', file: 'infra.geojson',
    geom: 'point', render: 'icon', color: '#795548', visible: false,
    icon: () => ({ shape: 'square', color: '#795548', glyph: 'i' }), labelField: 'name', labelMinzoom: 9, kind: 'Gas infrastructure',
    fields: [['Operator', 'operator'], ['Status', 'status'], ['Location source', 'precision']], search: ['name', 'operator'],
  },
  {
    id: 'substations', label: 'Substations (≥33 kV)', group: 'Power', file: 'substations_ap_tg.geojson',
    geom: 'point', render: 'circle', color: '#f9ab00', visible: true, cluster: false,
    circle: { color: '#f9ab00' },
    labelField: 'name', labelMinzoom: 11, kind: 'Substation',
    facets: [{ field: 'voltage_label', label: 'Voltage' }, { field: 'operator', label: 'Operator' }, { field: 'state', label: 'State' }],
    fields: [['Voltage', 'voltage_label'], ['Operator', 'operator'], ['State', 'state'], ['Mandal', 'mandal'], ['Source', 'source']],
    search: ['name', 'operator', 'mandal', 'state'],
    // Catalog is filtered to eligible ≥33 kV at load so the quiet map stays usable.
    filterProps: { eligible_33kv: true },
  },
  {
    id: 'plants', label: 'Registered CBG plants (GOBARdhan)', group: 'CBG plants', file: 'plants.geojson',
    // UI 9.4 Explore: cluster counts; Site mode hides cluster layers.
    geom: 'point', render: 'icon', color: '#188038', visible: true, cluster: true,
    legend: Object.entries(PLANT_STATUS_COLORS).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v]),
    icon: p => ({ shape: 'hex', color: PLANT_STATUS_COLORS[p.status] || '#5f6368', glyph: 'B', size: Math.min(1.25, 0.75 + (p.tpd || 5) / 50) }),
    labelField: 'name', labelMinzoom: 11, role: 'plant', kind: 'Registered CBG plant',
    facets: [{ field: 'status', label: 'Status' }, { field: 'state', label: 'State' }, { field: 'feedstock', label: 'Feedstock' }],
    range: { field: 'tpd', label: 'Minimum capacity, TPD', max: 50, step: 1 },
    fields: [['Plant ID', 'code'], ['Capacity', 'tpd', tpd], ['Status', 'status'], ['Feedstock', 'feedstock'], ['District', 'district'],
      ['Tehsil / village', p => [p.tehsil, p.village].filter(Boolean).join(' / ')], ['Address', 'address'], ['GA', p => p.ga_code ? `${p.ga_code} ${p.ga || ''}` : ''],
      ['Nearest tap-off IP/SV', 'nearest_tapoff'], ['Distance to it', 'nearest_tapoff_km', km], ['Cluster status', 'cluster_status']],
    search: ['name', 'code', 'district', 'tehsil', 'village'],
  },
  // Portal feature types beyond plants/IP-SV (KVK today). Registry lives in shared/gobardhan-features.js.
  ...gobardhanLayerConfigs(),
  {
    id: 'observed_floods', label: 'Observed floods (NRSC/APSAC)', group: 'Feasibility reference', file: 'observed_floods.json',
    geom: 'fill', render: 'fill', color: '#1565c0', visible: false, kind: 'Observed flood extent',
    fields: [['Event', 'event'], ['Date', 'date'], ['Agency', 'agency'], ['Status', 'status'], ['Precision', 'precision'], ['Source', 'source'], ['Source link', 'sourceUrl']],
    search: ['event', 'id', 'agency'],
    facets: [{ field: 'agency', label: 'Agency' }, { field: 'status', label: 'Status' }],
  },
  {
    id: 'sources', label: 'Industries, mills and utility references', group: 'Feasibility reference', file: 'local_sources.geojson',
    geom: 'point', render: 'icon', color: '#8d6e63', visible: true, cluster: false,
    // Built at load time from researched references plus the public industry snapshot; records fetched
    // for analysed pins are merged in. Legend and filters reflect the categories actually present.
    icon: industryIcon, legend: industryLegend,
    labelField: 'name', labelMinzoom: 11, kind: 'Industry / reference lead',
    facets: [{ field: 'category', label: 'Category' }, { field: 'role', label: 'Decision role' }, { field: 'status', label: 'Status' }, { field: 'sourceName', label: 'Source' }, { field: 'state', label: 'State' }],
    fields: [['Category', 'category'], ['Decision role', 'role'], ['Activity', 'activity'], ['Possible residues', 'residues'], ['Operator', 'operator'], ['Capacity', 'capacity'], ['Status', 'status'], ['District', 'district'], ['Location precision', 'precision'], ['Source', 'sourceName'], ['Source link', 'source'], ['Source date', 'sourceDate'], ['Notes', 'notes']],
    search: ['name', 'operator', 'district', 'category', 'activity'],
  },

];

// Context layers (not toggled from the registry list)
export const STATES_FILE = 'states.geojson';
export const LINKS_FILE = 'links.geojson';
export const GA_FILE = 'ga.json';

// Initial view: Andhra Pradesh + Telangana. The app is not centred on any one site.
export const HOME_BOUNDS = [[76.7, 12.6], [84.8, 19.95]];
export const CLUSTER_RADIUS_KM = 75;
