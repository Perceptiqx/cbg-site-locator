# CBG Gas Research (Harivi Agro CBG plant, Madhira belt)

Working folder for gas-network and CBG siting research in Andhra Pradesh and Telangana. Data pulled 28 Nov 2026.

## Web app

`webapp/` is the interactive, Google-Maps-style version. See `webapp/README.md`.

| Branch | Host |
| --- | --- |
| `dev` | https://dev-atlas.perceptiqx.com (auto on push to `dev`) |
| `main` | https://atlas.perceptiqx.com (production, auto on merge to `main`) |

```bash
cd webapp
npm install && npm run dev      # local
```

## Folders
- `map/cbg_siting_map.html` — interactive siting map. Open in any browser (works offline). Centred on Madhira, with 15/30/40 km rings, a comparison of the three candidate lands, an opportunity layer and a click-to-test site check.
- `data/stations_ap_tg.csv` — every mapped point (456 rows): type, name, operator, GA, status, lat/long, location precision, notes. Opens in Excel.
- `data/data.json`, `data/states.json` — the map's data and AP/TG boundaries (OpenStreetMap via Highcharts map collection).
- `scripts/make_data.py` — the station lists and how they are assembled. Edit lists here, then rebuild.
- `scripts/template.html`, `scripts/build_page.py`, `scripts/leaflet.*` — the map page and its builder.
- `data/gobardhan/` — GOBARdhan portal (MoPNG) public map data pulled 28 Nov 2026:
  - `gobardhan_plants_aptg.csv` — 114 registered CBG plants in AP + TG with coordinates, TPD, status, GA, feedstock and nearest GAIL tap-off.
  - `gobardhan_clusters_aptg.csv` — 123 GAIL-listed injection/sectionalising points (IP/SV) in or serving AP + TG: tap-off yes/no, pipeline, plants and TPD within 75 km.
  - `gobardhan_cluster_plant_links_aptg.csv` — 960 IP/SV-to-plant pairs within the portal's 75 km cluster radius, with distances.
  - `gobardhan_ga_capacity_aptg.csv` — CBG intake, committed and residual capacity (TPD) per CGD GA.
  - `*_india.csv` — the same for all of India (1,388 IP/SVs, 1,168 plants, 312 GAs).
  - `gobardhan_locator_raw.json` — the untouched portal response.
- `scripts/gobardhan_extract.py` — rebuilds all GOBARdhan CSVs from the raw JSON.
- `reports/` — empty, for future write-ups.

## Rebuild after editing
```
cd ~/Desktop/CBG-Gas-Research
cd scripts && python3 make_data.py && mv data.json ../data/ && cd ..   # reads data/gobardhan/*.csv
python3 scripts/build_page.py
```

## Napier suitability grid (offline)

Precomputed H3 res-8 cells (~0.74 km²) for AP + TG, tiled by H3 res-5 parent under `webapp/public/data/napier/<res5>.json`. Rules live in `webapp/src/config/napier-suitability.json` (planning thresholds — confirm with ANGRAU/PJTSAU).

```bash
python3 -m pip install -r scripts/requirements-napier-grid.txt
python3 scripts/build_napier_grid.py --aoi           # AOI first: golden pins 30 km + Krishna/NTR/Khammam
python3 scripts/build_napier_grid.py                 # full AP+TG (later batch; use --resume)
python3 scripts/build_napier_grid.py --spot-checks   # Pin A / Kolleru / Anantapur parents
python3 scripts/build_napier_grid.py --ndvi-source s2  # optional Sentinel-2 instead of default MODIS
```

Caches: `data/napier_build_cache/` (gitignored). Build report: `webapp/public/data/napier/BUILD_REPORT.md`.

## Sources and precision
| Operator | Source | Precision |
| --- | --- | --- |
| Megha City Gas | Public GIS service mcgdplgis.com (MeghaGas_Stations_for_Public_View) | Operator coordinates |
| Bhagyanagar Gas | engage.bglgas.com station locators | Map pins (Hyderabad, Kakinada); locality (Vijayawada) |
| Torrent Gas | torrentgas.com station locator (addresses) | Village centroid |
| MNGL | mngl.in filling-station list | Map pins |
| AGP City Gas | Press releases naming station towns | Town only |
| PIL / GAIL / GITL nodes | PNGRB, PIL disclosures, MoRTH permissions | Approximate (±2–5 km) |
| Candidate lands | OpenStreetMap Nominatim village centroids | Village centroid |

Not mapped: IndianOil CGD stations (locator does not separate CGD CNG) and Godavari Gas (website offline).

## Offtake score (map)
45% nearness to a PIL valve or tap-off (0 at 25 km), 35% operational CNG outlets within 25 km (full at 6), 20% nearness to a city gate station (0 at 50 km). It ignores feedstock, land, village distance and approvals.
