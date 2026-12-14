# Napier suitability grid — build report

- Built at: 2026-12-12T12:15:48.034954+00:00 (UTC)
- Elapsed: 0.0 min
- Parents (res 5): 271
- Cells (res 8): 61622
- Unknown district: 0 (0.00%)
- Slope mean-vs-max exclusion flips: 4584
- Tile payload on disk: 34.7 MB
- Config: `webapp/src/config/napier-suitability.json`

## Class counts (after)

| class | cells |
| --- | ---: |
| green | 30247 |
| amber | 7584 |
| red | 14650 |
| grey | 9141 |

## Before vs after (exclusion reasons)

| reason | before | after | Δ |
| --- | ---: | ---: | ---: |
| (scored) | 45497 | 52481 | +6984 |
| no assured water | 398 | 405 | +7 |
| no cropland | 3741 | 3742 | +1 |
| pH too low | 642 | 0 | -642 |
| saline | 1608 | 128 | -1480 |
| slope too steep | 2209 | 1970 | -239 |
| waterlogging | 7184 | 2896 | -4288 |

| class | before | after | Δ |
| --- | ---: | ---: | ---: |
| green | 28944 | 30247 | +1303 |
| amber | 3509 | 7584 | +4075 |
| red | 13044 | 14650 | +1606 |
| grey | 15782 | 9141 | -6641 |

## Exclusion reasons per district (top 30 by excluded cells)

| district | waterlogging | saline | slope | no cropland | no assured water | other | scored | total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Krishna | 1379 | 113 | 222 | 867 | 0 | 0 | 8460 | 11041 |
| Anantapur | 109 | 0 | 906 | 521 | 303 | 0 | 7011 | 8850 |
| Sri Potti Sriramulu Nellore | 218 | 3 | 0 | 1331 | 0 | 0 | 2998 | 4550 |
| West Godavari | 632 | 11 | 0 | 116 | 0 | 0 | 1804 | 2563 |
| Khammam | 61 | 0 | 107 | 306 | 8 | 0 | 5505 | 5987 |
| Guntur | 214 | 1 | 82 | 146 | 0 | 0 | 4718 | 5161 |
| Adilabad | 18 | 0 | 311 | 26 | 9 | 0 | 3050 | 3414 |
| Jagtial | 27 | 0 | 71 | 98 | 0 | 0 | 2277 | 2473 |
| Nirmal | 63 | 0 | 14 | 46 | 0 | 0 | 804 | 927 |
| Suryapet | 89 | 0 | 22 | 11 | 0 | 0 | 3416 | 3538 |
| Nizamabad | 10 | 0 | 21 | 85 | 0 | 0 | 1052 | 1168 |
| Nalgonda | 37 | 0 | 3 | 5 | 34 | 0 | 2126 | 2205 |
| Yavatmal | 0 | 0 | 23 | 48 | 0 | 0 | 1112 | 1183 |
| Nanded | 0 | 0 | 52 | 10 | 0 | 0 | 167 | 229 |
| Gulbarga | 0 | 0 | 15 | 43 | 0 | 0 | 1245 | 1303 |
| Yadadri Bhongiri | 1 | 0 | 0 | 0 | 47 | 0 | 908 | 956 |
| Kadapa(YSR) | 0 | 0 | 37 | 7 | 0 | 0 | 227 | 271 |
| Chikkaballapura | 0 | 0 | 27 | 15 | 0 | 0 | 144 | 186 |
| Rajanna Sircilla | 0 | 0 | 12 | 29 | 0 | 0 | 143 | 184 |
| Bhadradri | 0 | 0 | 17 | 20 | 0 | 0 | 274 | 311 |
| Vikarabad | 18 | 0 | 2 | 12 | 0 | 0 | 3314 | 3346 |
| Chittoor | 1 | 0 | 24 | 0 | 4 | 0 | 142 | 171 |
| Jangaon | 6 | 0 | 1 | 0 | 0 | 0 | 308 | 315 |
| Mancherial | 4 | 0 | 1 | 0 | 0 | 0 | 27 | 32 |
| Mahabubabad | 5 | 0 | 0 | 0 | 0 | 0 | 989 | 994 |
| Narayanpet | 2 | 0 | 0 | 0 | 0 | 0 | 119 | 121 |
| East Godavari | 2 | 0 | 0 | 0 | 0 | 0 | 65 | 67 |
| Chandrapur | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 4 |
| Mahabubnagar | 0 | 0 | 0 | 0 | 0 | 0 | 47 | 47 |
| Karimnagar | 0 | 0 | 0 | 0 | 0 | 0 | 5 | 5 |

## Cells per class per district (top 40)

| district | green | amber | red | grey | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Krishna | 6083 | 1941 | 436 | 2581 | 11041 |
| Anantapur | 2391 | 508 | 4112 | 1839 | 8850 |
| Khammam | 5036 | 381 | 88 | 482 | 5987 |
| Guntur | 3347 | 713 | 658 | 443 | 5161 |
| Sri Potti Sriramulu Nellore | 2014 | 655 | 329 | 1552 | 4550 |
| Suryapet | 2685 | 405 | 326 | 122 | 3538 |
| Adilabad | 439 | 364 | 2247 | 364 | 3414 |
| Vikarabad | 804 | 600 | 1910 | 32 | 3346 |
| West Godavari | 1232 | 422 | 150 | 759 | 2563 |
| Jagtial | 1863 | 229 | 185 | 196 | 2473 |
| Nalgonda | 1109 | 422 | 595 | 79 | 2205 |
| Gulbarga | 137 | 4 | 1104 | 58 | 1303 |
| Yavatmal | 15 | 2 | 1095 | 71 | 1183 |
| Nizamabad | 471 | 189 | 392 | 116 | 1168 |
| Mahabubabad | 917 | 69 | 3 | 5 | 994 |
| Yadadri Bhongiri | 332 | 273 | 303 | 48 | 956 |
| Nirmal | 587 | 134 | 83 | 123 | 927 |
| Jangaon | 160 | 112 | 36 | 7 | 315 |
| Bhadradri | 253 | 21 | 0 | 37 | 311 |
| Kadapa(YSR) | 86 | 38 | 103 | 44 | 271 |
| Nanded | 17 | 0 | 150 | 62 | 229 |
| Chikkaballapura | 2 | 0 | 142 | 42 | 186 |
| Rajanna Sircilla | 94 | 12 | 37 | 41 | 184 |
| Chittoor | 6 | 16 | 120 | 29 | 171 |
| Narayanpet | 56 | 45 | 18 | 2 | 121 |
| East Godavari | 54 | 11 | 0 | 2 | 67 |
| Mahabubnagar | 25 | 15 | 7 | 0 | 47 |
| Mancherial | 27 | 0 | 0 | 5 | 32 |
| Prakasam | 0 | 3 | 14 | 0 | 17 |
| Karimnagar | 5 | 0 | 0 | 0 | 5 |
| Chandrapur | 0 | 0 | 4 | 0 | 4 |
| Komaram Bheem | 0 | 0 | 3 | 0 | 3 |

## Spot-checks

- **A** cell `88619b5091fffff` class=`green` suitability=0.9 district=Krishna mandal=Penuganchiprolu cropland=101.78 standing=0.0 slope=0.8 gw=Safe exclude=None — PASS (expect class in ['green'], got green)
- **Kolleru** cell `88619a808dfffff` class=`grey` suitability=None district=Krishna mandal=Eluru cropland=46.33 standing=0.83 slope=0.06 gw=Safe exclude=waterlogging — PASS (expect class=grey, got grey)
- **Anantapur_dry** cell `8860a5158bfffff` class=`red` suitability=0.27 district=Anantapur mandal=Anantapur cropland=230.77 standing=0.0 slope=1.19 gw=Safe exclude=None — PASS (expect class in ['red', 'grey'], got red)
- **Gudivada** cell `88619ab24bfffff` class=`green` suitability=0.9 district=Krishna mandal=Gudivada cropland=170.61 standing=0.0 slope=0.34 gw=Safe exclude=None — PASS (snapped from pin to cropland neighbour `88619ab24bfffff`; expect class in ['green', 'amber'], got green)
- **Tanuku** cell `88619e68c9fffff` class=`amber` suitability=0.77 district=West Godavari mandal=Tanuku cropland=11.61 standing=0.0 slope=0.37 gw=Safe exclude=None — PASS (expect class in ['green', 'amber'], got amber)
- **Hindupur_tank** cell `886016c909fffff` class=`red` suitability=0.27 district=Chikkaballapura mandal=Chilamathur cropland=153.25 standing=0.0 slope=2.93 gw=None exclude=None — PASS (must not exclude for waterlogging, got exclude=None)
- **extra-1** `886016c901fffff` (13.88,77.86) class=`red` district=Chikkaballapura cropland=220.07 suitability=0.27 exclude=None
- **extra-2** `886016c905fffff` (13.89,77.86) class=`red` district=Chikkaballapura cropland=216.5 suitability=0.2 exclude=None
- **extra-3** `886016c90dfffff` (13.88,77.86) class=`red` district=Chikkaballapura cropland=241.45 suitability=0.27 exclude=None
- **extra-4** `886016c921fffff` (13.91,77.86) class=`red` district=Chikkaballapura cropland=187.08 suitability=0.27 exclude=None
- **extra-5** `886016c925fffff` (13.91,77.86) class=`red` district=Chikkaballapura cropland=188.86 suitability=0.27 exclude=None
- **extra-6** `886016c927fffff` (13.91,77.86) class=`red` district=Chikkaballapura cropland=177.28 suitability=0.27 exclude=None
- **extra-7** `886016c929fffff` (13.9,77.86) class=`red` district=Chikkaballapura cropland=228.96 suitability=0.27 exclude=None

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
