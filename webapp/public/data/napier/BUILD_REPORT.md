# Napier suitability grid — build report

- Built at: 2026-12-12T11:07:12.376884+00:00 (UTC)
- Elapsed: 18.2 min
- Parents (res 5): 270
- Cells (res 8): 61279
- Config: `webapp/src/config/napier-suitability.json`

## Class counts

| class | cells |
| --- | ---: |
| green | 28944 |
| amber | 3509 |
| red | 13044 |
| grey | 15782 |

## Soil source mix

- Soil Health Card (SHC): 0 (0.0%)
- SoilGrids: 61279 (100.0%)
- Note: SHC API is not connected in this environment; all cells use SoilGrids for pH/texture; EC is `unknown` unless the CGWB unit is Saline.

## Cells per class per district (top 40 districts by cell count)

| district | green | amber | red | grey | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| unknown | 206 | 0 | 2821 | 1803 | 4830 |
| Krishna | 0 | 0 | 0 | 2307 | 2307 |
| Sri Sathya Sai | 264 | 47 | 512 | 634 | 1457 |
| Eluru | 55 | 8 | 10 | 1336 | 1409 |
| Khammam | 1057 | 25 | 28 | 100 | 1210 |
| Yadadri Bhuvanagiri | 212 | 182 | 231 | 76 | 701 |
| Talupula | 109 | 7 | 238 | 214 | 568 |
| West Godavari | 0 | 0 | 0 | 536 | 536 |
| Nalgonda | 210 | 47 | 162 | 115 | 534 |
| Kanaganapalle | 164 | 4 | 299 | 38 | 505 |
| Kudair | 235 | 21 | 165 | 81 | 502 |
| Mudigubba | 110 | 4 | 243 | 116 | 473 |
| Guntur | 89 | 5 | 17 | 340 | 451 |
| Atmakur | 225 | 13 | 168 | 43 | 449 |
| Raptadu | 159 | 19 | 228 | 22 | 428 |
| Unguturu | 332 | 15 | 33 | 47 | 427 |
| Suryapet | 324 | 8 | 1 | 90 | 423 |
| Anantapur | 73 | 18 | 256 | 73 | 420 |
| Jaggayyapeta | 298 | 17 | 37 | 61 | 413 |
| Venkatachalam | 248 | 29 | 18 | 116 | 411 |
| Aidilabad Rural | 82 | 66 | 174 | 87 | 409 |
| Singanamala | 53 | 50 | 174 | 124 | 401 |
| Garladinne | 205 | 43 | 119 | 34 | 401 |
| Nizamabad | 134 | 51 | 146 | 65 | 396 |
| Nellore | 246 | 13 | 18 | 118 | 395 |
| Bukkaraya Samudram | 207 | 21 | 103 | 57 | 388 |
| Peddemul | 73 | 61 | 244 | 7 | 385 |
| Sathupalli | 270 | 19 | 13 | 74 | 376 |
| Talamadugu | 86 | 37 | 103 | 138 | 364 |
| Bukkapatnam | 78 | 11 | 79 | 190 | 358 |
| Bela | 13 | 31 | 247 | 66 | 357 |
| Dharmavaram | 51 | 42 | 204 | 57 | 354 |
| Bomaraspeta | 104 | 93 | 122 | 34 | 353 |
| Chandarlapadu | 276 | 24 | 5 | 45 | 350 |
| Penuballi | 276 | 12 | 1 | 58 | 347 |
| Nuzvid | 328 | 0 | 0 | 19 | 347 |
| Tandur | 25 | 35 | 247 | 39 | 346 |
| Gampalagudem | 293 | 6 | 0 | 38 | 337 |
| Yerrupalem | 248 | 2 | 0 | 85 | 335 |
| Obuladevaracheruvu | 7 | 28 | 143 | 155 | 333 |

## Spot-checks (10 requested; primary 3 + neighbours covered in tiles)

- **A** cell `88619b5091fffff` class=`green` suitability=0.9 cropland_acres=101.782 summer_green=1.0 canal_km=0.823 gw=Safe slope=0.36 water_occ=0.0 exclude=None — PASS (expect class in ['green', 'amber'], got green)
- **Kolleru** cell `88619a808dfffff` class=`grey` suitability=None cropland_acres=46.334 summer_green=1.0 canal_km=4.022 gw=Safe slope=0.11 water_occ=83.24 exclude=waterlogging — PASS (expect class=grey, got grey)
- **Anantapur_dry** cell `8860a5158bfffff` class=`red` suitability=0.27 cropland_acres=230.774 summer_green=0.0 canal_km=7.232 gw=Safe slope=1.16 water_occ=0.0 exclude=None — PASS (expect class in ['red', 'grey'], got red)
- **extra-1** `886016c901fffff` (13.883419,77.855307) class=`grey` district=None cropland=220.067 suitability=None exclude=waterlogging
- **extra-2** `886016c905fffff` (13.890902,77.859678) class=`grey` district=None cropland=216.496 suitability=None exclude=waterlogging
- **extra-3** `886016c909fffff` (13.875941,77.859412) class=`red` district=None cropland=153.25 suitability=0.27 exclude=None
- **extra-4** `886016c90dfffff` (13.883424,77.863782) class=`red` district=None cropland=241.45 suitability=0.27 exclude=None
- **extra-5** `886016c921fffff` (13.905863,77.859944) class=`red` district=None cropland=187.084 suitability=0.27 exclude=None
- **extra-6** `886016c925fffff` (13.913347,77.864315) class=`red` district=None cropland=188.859 suitability=0.27 exclude=None
- **extra-7** `886016c927fffff` (13.913341,77.855839) class=`red` district=None cropland=177.278 suitability=0.27 exclude=None

## Blockers / data gaps

- None recorded.

## How to re-run

```bash
python3 -m pip install -r scripts/requirements-napier-grid.txt
python3 scripts/build_napier_grid.py --aoi           # AOI first (pins 30 km + Krishna/NTR/Khammam)
python3 scripts/build_napier_grid.py                 # full AP+TG (later batch)
python3 scripts/build_napier_grid.py --spot-checks
python3 scripts/build_napier_grid.py --ndvi-source s2
python3 scripts/build_napier_grid.py --parents <res5> [<res5> ...]
```

Default irrigation proxy: MODIS MOD13Q1. Caches under `data/napier_build_cache/`.
