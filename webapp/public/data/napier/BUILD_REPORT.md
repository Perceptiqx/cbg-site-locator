# Napier suitability grid — build report

- Built at: 2026-12-12T08:35:03.756358+00:00 (UTC)
- Elapsed: 0.0 min
- Parents (res 5): 79
- Cells (res 8): 21889
- Config: `webapp/src/config/napier-suitability.json`

## Class counts

| class | cells |
| --- | ---: |
| green | 5515 |
| amber | 986 |
| red | 5794 |
| grey | 9594 |

## Soil source mix

- Soil Health Card (SHC): 0 (0.0%)
- SoilGrids: 21889 (100.0%)
- Note: SHC API is not connected in this environment; all cells use SoilGrids for pH/texture; EC is `unknown` unless the CGWB unit is Saline.

## Cells per class per district (top 40 districts by cell count)

| district | green | amber | red | grey | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| unknown | 49 | 9 | 245 | 784 | 1087 |
| G.Madugula | 13 | 47 | 104 | 621 | 785 |
| Gudem Kotha Veedhi | 9 | 14 | 67 | 575 | 665 |
| Munchingi Puttu | 2 | 20 | 149 | 464 | 635 |
| Peda Bayalu | 2 | 21 | 117 | 491 | 631 |
| East Godavari | 219 | 11 | 193 | 133 | 556 |
| Salur | 104 | 43 | 100 | 306 | 553 |
| Seethampeta | 32 | 26 | 67 | 420 | 545 |
| Rajavommangi | 51 | 12 | 165 | 253 | 481 |
| Addateegala | 44 | 13 | 97 | 303 | 457 |
| Rowthulapudi | 92 | 24 | 62 | 247 | 425 |
| Kurupam | 60 | 59 | 62 | 225 | 406 |
| Pachipenta | 106 | 10 | 49 | 236 | 401 |
| Hukumpeta | 0 | 20 | 78 | 292 | 390 |
| Gummalakshmipuram | 54 | 65 | 59 | 159 | 337 |
| Paderu | 5 | 21 | 35 | 262 | 323 |
| Tuni | 126 | 14 | 47 | 129 | 316 |
| Eluru | 0 | 2 | 4 | 303 | 309 |
| Prathipadu | 106 | 17 | 70 | 108 | 301 |
| Komarada | 95 | 19 | 62 | 118 | 294 |
| Araku Valley | 10 | 59 | 91 | 120 | 280 |
| Dumbriguda | 1 | 16 | 78 | 169 | 264 |
| Parvathipuram | 132 | 32 | 42 | 55 | 261 |
| Seethanagaram | 115 | 18 | 70 | 54 | 257 |
| Bobbili | 62 | 5 | 122 | 68 | 257 |
| Chintapalle | 7 | 5 | 33 | 209 | 254 |
| Nakkapalle | 58 | 1 | 91 | 102 | 252 |
| Kothuru | 47 | 7 | 90 | 96 | 240 |
| Jaggampeta | 69 | 4 | 131 | 31 | 235 |
| Rajam | 145 | 4 | 66 | 4 | 219 |
| Veeraghattam | 119 | 10 | 33 | 55 | 217 |
| Bhamini | 73 | 10 | 12 | 115 | 210 |
| Dattirajeru | 33 | 12 | 149 | 16 | 210 |
| Mentada | 43 | 4 | 99 | 61 | 207 |
| Jiyyammavalasa | 151 | 2 | 2 | 50 | 205 |
| Kotauratla | 79 | 6 | 31 | 88 | 204 |
| Gangavaram | 54 | 1 | 71 | 75 | 201 |
| Therlam | 84 | 25 | 79 | 8 | 196 |
| Regidi Amadalavalasa | 165 | 0 | 13 | 17 | 195 |
| Ganguvarisigadam | 112 | 2 | 70 | 6 | 190 |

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

- Soil Health Card API not connected — all cells use SoilGrids for pH/texture; EC marked unknown unless CGWB unit is Saline.
- Full AP+TG build still running offline; tiles continue to land under webapp/public/data/napier/.

## How to re-run

```bash
python3 -m pip install -r scripts/requirements-napier-grid.txt
python3 scripts/build_napier_grid.py                 # full AP+TG
python3 scripts/build_napier_grid.py --spot-checks   # Pin A / Kolleru / Anantapur parents
python3 scripts/build_napier_grid.py --parents <res5> [<res5> ...]
```

Caches land under `data/napier_build_cache/` (canals, places, wells, CHIRPS).
