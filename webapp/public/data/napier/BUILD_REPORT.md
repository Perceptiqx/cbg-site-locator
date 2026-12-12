# Napier suitability grid — build report

- Built at: 2026-12-12T09:39:49.526594+00:00 (UTC)
- Elapsed: 0.0 min
- Parents (res 5): 151
- Cells (res 8): 43359
- Config: `webapp/src/config/napier-suitability.json`

## Class counts

| class | cells |
| --- | ---: |
| green | 9050 |
| amber | 1849 |
| red | 11825 |
| grey | 20635 |

## Soil source mix

- Soil Health Card (SHC): 0 (0.0%)
- SoilGrids: 43359 (100.0%)
- Note: SHC API is not connected in this environment; all cells use SoilGrids for pH/texture; EC is `unknown` unless the CGWB unit is Saline.

## Cells per class per district (top 40 districts by cell count)

| district | green | amber | red | grey | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Koyyuru | 8 | 62 | 246 | 1166 | 1482 |
| unknown | 65 | 9 | 298 | 1008 | 1380 |
| Maredumilli | 0 | 3 | 60 | 1296 | 1359 |
| Y. Ramavaram | 5 | 29 | 237 | 992 | 1263 |
| Gudem Kotha Veedhi | 17 | 48 | 169 | 846 | 1080 |
| Chintur | 0 | 5 | 483 | 529 | 1017 |
| Ananthagiri | 37 | 58 | 84 | 797 | 976 |
| G.Madugula | 20 | 48 | 111 | 694 | 873 |
| East Godavari | 353 | 27 | 200 | 246 | 826 |
| Chintapalle | 34 | 63 | 122 | 472 | 691 |
| Rajavommangi | 55 | 19 | 204 | 360 | 638 |
| Munchingi Puttu | 2 | 20 | 149 | 464 | 635 |
| Addateegala | 48 | 23 | 131 | 431 | 633 |
| Peda Bayalu | 2 | 21 | 117 | 491 | 631 |
| Vararamachandrapuram | 0 | 0 | 246 | 351 | 597 |
| Salur | 104 | 43 | 100 | 306 | 553 |
| Seethampeta | 32 | 26 | 67 | 420 | 545 |
| Hukumpeta | 4 | 24 | 84 | 396 | 508 |
| Rampachodavaram | 124 | 7 | 66 | 284 | 481 |
| Devipatnam | 120 | 5 | 35 | 316 | 476 |
| Dummugudem | 142 | 7 | 232 | 95 | 476 |
| Polavaram | 63 | 4 | 45 | 352 | 464 |
| Nellipaka | 69 | 4 | 306 | 74 | 453 |
| Rowthulapudi | 92 | 24 | 64 | 259 | 439 |
| Kurupam | 60 | 59 | 62 | 225 | 406 |
| Pachipenta | 106 | 10 | 50 | 237 | 403 |
| Seethanagaram | 192 | 18 | 87 | 103 | 400 |
| Araku Valley | 11 | 70 | 114 | 204 | 399 |
| Kukunoor | 22 | 0 | 171 | 204 | 397 |
| Nathavaram | 171 | 9 | 16 | 176 | 372 |
| Srikakulam | 169 | 4 | 104 | 85 | 362 |
| Paderu | 5 | 21 | 35 | 289 | 350 |
| Gangavaram | 142 | 3 | 80 | 122 | 347 |
| Cherla | 112 | 6 | 102 | 120 | 340 |
| Gummalakshmipuram | 54 | 65 | 59 | 159 | 337 |
| Tuni | 126 | 14 | 47 | 129 | 316 |
| Prathipadu | 106 | 17 | 80 | 108 | 311 |
| Eluru | 0 | 2 | 4 | 303 | 309 |
| Komarada | 95 | 19 | 62 | 118 | 294 |
| Dumbriguda | 1 | 16 | 82 | 186 | 285 |

## Spot-checks (10 requested; primary 3 + neighbours covered in tiles)

- **A** cell `88619b5091fffff` class=`green` suitability=0.9 cropland_acres=101.782 summer_green=0.0 canal_km=0.823 gw=Safe slope=2.57 water_occ=0.0 exclude=None — PASS (scored cell on cropland near PIL MLV-7)
- **Kolleru** cell `88619a808dfffff` class=`grey` suitability=None cropland_acres=46.334 summer_green=0.0 canal_km=4.022 gw=Safe slope=0.22 water_occ=83.24 exclude=waterlogging — PASS (expect class=grey, got grey)
- **Anantapur_dry** cell `8860a5158bfffff` class=`red` suitability=0.27 cropland_acres=230.774 summer_green=0.0 canal_km=7.232 gw=Safe slope=1.52 water_occ=0.0 exclude=None — PASS (expect class in ['red', 'grey'], got red)
- **extra-1** `883c900033fffff` (18.452363,82.431831) class=`grey` district=Munchingi Puttu cropland=0.0 suitability=None exclude=no cropland
- **extra-2** `883c900037fffff` (18.444837,82.427082) class=`grey` district=Munchingi Puttu cropland=0.0 suitability=None exclude=no cropland
- **extra-3** `883c900081fffff` (18.467437,82.468291) class=`grey` district=Munchingi Puttu cropland=0.892 suitability=None exclude=slope too steep
- **extra-4** `883c900083fffff` (18.467444,82.47728) class=`grey` district=Munchingi Puttu cropland=0.892 suitability=None exclude=slope too steep
- **extra-5** `883c900085fffff` (18.459912,82.46354) class=`grey` district=Munchingi Puttu cropland=0.0 suitability=None exclude=no cropland
- **extra-6** `883c900087fffff` (18.459919,82.472528) class=`grey` district=Munchingi Puttu cropland=13.385 suitability=None exclude=slope too steep
- **extra-7** `883c900089fffff` (18.474954,82.464055) class=`grey` district=Munchingi Puttu cropland=1.784 suitability=None exclude=slope too steep

## Blockers / data gaps

- Soil Health Card API not connected — SoilGrids only; EC unknown unless saline.
- Full AP+TG build in progress (~151 / 1164 parents).

## How to re-run

```bash
python3 -m pip install -r scripts/requirements-napier-grid.txt
python3 scripts/build_napier_grid.py                 # full AP+TG
python3 scripts/build_napier_grid.py --spot-checks   # Pin A / Kolleru / Anantapur parents
python3 scripts/build_napier_grid.py --parents <res5> [<res5> ...]
```

Caches land under `data/napier_build_cache/` (canals, places, wells, CHIRPS).
