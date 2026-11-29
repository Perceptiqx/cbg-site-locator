// data.gov.in dataset registry. Resource IDs and column names change; keep them here, not in adapters.
// `verified` means the field list was read from an authenticated live response. Entries discovered only
// through the public catalogue (title, dates, API flag) stay unverified until the integration check passes.
// None of these are parcel-level: district or state statistics must never be presented as a site value.
export const DATAGOV_API = 'https://api.data.gov.in/resource/';
export const DATAGOV_CATALOGUE = 'https://www.data.gov.in/backend/dmspublic/v1/resources';
export const DATAGOV_REGISTRY = [
  {
    id: 'udyam-units', resource: '8b68ae56-84cf-4728-a0a6-1be11028dea7', theme: 'industry', resolution: 'enterprise (address only)',
    title: 'List of MSME Registered Units under UDYAM', publisher: 'Ministry of MSME', page: 'https://www.data.gov.in/resource/list-msme-registered-units-under-udyam',
    filters: ['State', 'District'], expectedFields: ['State', 'District', 'EnterpriseName', 'CommunicationAddress', 'Activities', 'RegistrationDate'], dedupeKey: ['EnterpriseName', 'CommunicationAddress'],
    units: {}, maxAgeDays: 14, verified: false, used: 'Industry leads (address-only, not mapped points)',
  },
  {
    id: 'udyam-district-totals', resource: 'f8cd85a1-f9b8-4ff1-b195-9f75c10eb338', theme: 'industry', resolution: 'district',
    title: 'District Wise Total MSME Registered Enterprises under UDYAM Registration', publisher: 'Ministry of MSME', page: 'https://www.data.gov.in/resource/district-wise-total-msme-registered-enterprises-under-udyam-registration-till-last-date',
    filters: ['State', 'District'], expectedFields: ['State', 'District', 'Micro', 'Small', 'Medium', 'Total'], dedupeKey: ['State', 'District'],
    units: { Micro: 'enterprises', Small: 'enterprises', Medium: 'enterprises', Total: 'enterprises' }, maxAgeDays: 14, verified: false, used: 'District industry context only; counts are never converted to residue tonnes',
  },
  {
    id: 'crop-production', resource: '35be999b-0208-4354-b557-f6ca9a5355de', theme: 'crops', resolution: 'district × season × crop',
    title: 'District-wise, season-wise crop production statistics from 1997', publisher: 'DES, Ministry of Agriculture and Farmers Welfare', page: 'https://www.data.gov.in/resource/district-wise-season-wise-crop-production-statistics-1997',
    filters: ['State_Name', 'District_Name', 'Crop_Year'], expectedFields: ['State_Name', 'District_Name', 'Crop_Year', 'Season', 'Crop', 'Area', 'Production'], dedupeKey: ['State_Name', 'District_Name', 'Crop_Year', 'Season', 'Crop'],
    units: { Area: 'ha', Production: 't (bales for cotton, nuts for coconut)' }, maxAgeDays: 800, verified: false, used: 'Competing crops and residue context at district level',
  },
  {
    id: 'irrigated-area-source', resource: '512a034f-6924-42d8-9a76-d40bfb56424a', theme: 'irrigation', resolution: 'unverified (state or district)',
    title: 'Source Wise Irrigated Area Under Land Use Statistics (LUS)', publisher: 'DES, Ministry of Agriculture and Farmers Welfare', page: 'https://www.data.gov.in/resource/source-wise-irrigated-area-under-land-use-statistics-lus',
    filters: [], expectedFields: [], dedupeKey: [], units: {}, maxAgeDays: 800, verified: false, used: 'Irrigation source mix context; not an entitlement for any farm',
  },
  {
    id: 'land-use-classified', resource: '8a3761be-1b0b-423d-a907-1f99870b365a', theme: 'land', resolution: 'unverified (state or district)',
    title: 'Classified Area Under Land Use Statistics (LUS)', publisher: 'DES, Ministry of Agriculture and Farmers Welfare', page: 'https://www.data.gov.in/resource/classified-area-under-land-use-statistics-lus',
    filters: [], expectedFields: [], dedupeKey: [], units: {}, maxAgeDays: 800, verified: false, used: 'Net sown and fallow area context',
  },
  {
    id: 'rainfall-district-daily', resource: '6c05cd1b-ed59-40c2-bc31-e314f39c6971', theme: 'rainfall', resolution: 'district × day',
    title: 'Daily District-wise Rainfall Data', publisher: 'NWIC, Ministry of Jal Shakti', page: 'https://www.data.gov.in/resource/daily-district-wise-rainfall-data',
    filters: ['State', 'District', 'Agency_name'], expectedFields: ['State', 'District'], dedupeKey: [], units: { rainfall: 'mm' }, maxAgeDays: 30, verified: false, used: 'Cross-check for gridded rainfall; app uses Open-Meteo ERA5 today',
  },
  {
    id: 'groundwater-resources-2025', resource: '3fd235ae-6c15-4b1e-aa16-b6d3771072dd', theme: 'groundwater', resolution: 'state',
    title: 'State/UT-wise Details of Ground Water Resources of India during 2025', publisher: 'Rajya Sabha answers (CGWB data)', page: 'https://www.data.gov.in/resource/stateut-wise-details-ground-water-resources-india-during-2025',
    filters: [], expectedFields: [], dedupeKey: [], units: {}, maxAgeDays: 800, verified: false, used: 'State context only; mandal category and wells come from NWDP / India-WRIS',
  },
];
export const registryEntry = id => DATAGOV_REGISTRY.find(d => d.id === id) || null;
