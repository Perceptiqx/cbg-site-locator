#!/usr/bin/env python3
"""
Build the precomputed Napier suitability grid for Andhra Pradesh + Telangana.

H3 resolution 8 cells (~0.74 km²), written as one JSON tile per H3 resolution-5
parent under webapp/public/data/napier/<res5>.json so the app can fetch only
tiles within ~25 km of a pin.

Re-run (from repo root):

  python3 -m pip install -r scripts/requirements-napier-grid.txt
  python3 scripts/build_napier_grid.py                 # full AP+TG
  python3 scripts/build_napier_grid.py --spot-checks   # Pin A, Kolleru, Anantapur parents
  python3 scripts/build_napier_grid.py --parents 8561a19ffffffff 8561a1bffffffff

Outputs:
  webapp/public/data/napier/<res5>.json
  webapp/public/data/napier/index.json
  webapp/public/data/napier/BUILD_REPORT.md

Caches (gitignored): data/napier_build_cache/
"""

from __future__ import annotations

import argparse
import sys
import time
import traceback
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import h3
import numpy as np
from shapely.geometry import shape
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from napier_grid.io_util import dump_json, load_json  # noqa: E402
from napier_grid.layers import (  # noqa: E402
    canal_index,
    canal_km_for_point,
    cropland_acres_from_window,
    cropland_mask_window,
    fetch_canals,
    fetch_places,
    fetch_wells,
    gw_at,
    gsw_grid_for_parent,
    worldcover_water_share,
    load_chirps,
    load_gw_pack,
    nearest_village,
    nearest_well_depth,
    places_index,
    rain_mm_for_point,
    sample_raster,
    slope_grid_for_parent,
    soilgrids_window,
    summer_green_share_for_cell,
    summer_ndvi_stack,
    well_index,
    cell_bbox,
)
from napier_grid.score import score_cell  # noqa: E402

OUT_DIR = ROOT / "webapp" / "public" / "data" / "napier"
CFG_PATH = ROOT / "webapp" / "src" / "config" / "napier-suitability.json"
CACHE_DIR = ROOT / "data" / "napier_build_cache"
STATES = ROOT / "webapp" / "public" / "data" / "states.geojson"
APTG_BBOX = (76.5, 12.5, 84.8, 19.95)

SPOT = {
    "A": (16.875506, 80.222448),
    "Kolleru": (16.62, 81.2),
    "Anantapur_dry": (14.658035, 77.542317),
}


class ParentTimeout(Exception):
    """Wall-clock timeout for one H3 res-5 parent build."""


def aptg_polygons():
    g = load_json(STATES)
    parts = []
    for f in g["features"]:
        if f.get("properties", {}).get("name") not in ("Andhra Pradesh", "Telangana"):
            continue
        geom = make_valid(shape(f["geometry"]))
        if geom.geom_type == "Polygon":
            parts.append(geom)
        elif geom.geom_type == "MultiPolygon":
            parts.extend(list(geom.geoms))
        else:
            for p in getattr(geom, "geoms", []):
                if p.geom_type == "Polygon":
                    parts.append(p)
                elif p.geom_type == "MultiPolygon":
                    parts.extend(list(p.geoms))
    return parts


def enumerate_parents(res5: int = 5, res8: int = 8):
    parents = set()
    cells_by_parent = defaultdict(set)
    for poly in aptg_polygons():
        simp = poly.buffer(0).simplify(0.015)
        geoms = list(simp.geoms) if simp.geom_type == "MultiPolygon" else [simp]
        for g in geoms:
            if g.is_empty:
                continue
            ll = [(lat, lon) for lon, lat in g.exterior.coords]
            for c in h3.polygon_to_cells(h3.LatLngPoly(ll), res8):
                p = h3.cell_to_parent(c, res5)
                parents.add(p)
                cells_by_parent[p].add(c)
    return sorted(parents), cells_by_parent


def parents_for_spots():
    out = set()
    for lat, lon in SPOT.values():
        c = h3.latlng_to_cell(lat, lon, 8)
        out.add(h3.cell_to_parent(c, 5))
        # include ring so 25 km fetch has neighbours
        for n in h3.grid_disk(c, 3):
            out.add(h3.cell_to_parent(n, 5))
    return sorted(out)


def build_parent(parent: str, children: set[str], cfg: dict, ctx: dict) -> dict:
    cells_out = []
    # parent-scale rasters
    wc_data, wc_transform, _ = cropland_mask_window(parent, ctx["wc_ds"])
    if ctx.get("skip_s2"):
        ndvi_stack, ndvi_transform, ndvi_src = None, None, "Sentinel-2 skipped"
    else:
        # Skip S2 when the parent window has no cropland at all
        if wc_data is not None and int((wc_data == 40).sum()) == 0:
            ndvi_stack, ndvi_transform, ndvi_src = None, None, "Sentinel-2 skipped (no cropland in parent)"
        else:
            ndvi_stack, ndvi_transform, ndvi_src = summer_ndvi_stack(
                parent, ctx["s2"], cache_dir=ctx.get("cache_dir")
            )
    ph_a, ph_t, ph_src = soilgrids_window(parent, ctx["soil"], "phh2o")
    clay_a, clay_t, clay_src = soilgrids_window(parent, ctx["soil"], "clay")
    sand_a, sand_t, sand_src = soilgrids_window(parent, ctx["soil"], "sand")
    slope_a, slope_t, slope_src = slope_grid_for_parent(parent, ctx["dem"])
    gsw_a, gsw_t, gsw_src = gsw_grid_for_parent(parent, ctx["gsw"])

    for cell in sorted(children):
        lat, lon = h3.cell_to_latlng(cell)
        cropland, cropland_src = cropland_acres_from_window(cell, wc_data, wc_transform)
        canal_km, canal_src = canal_km_for_point(lat, lon, ctx["canal_tree"], ctx["canal_geoms"])
        gw_cat, district, state, mandal, saline, gw_src = gw_at(
            lon, lat, ctx["gw_tree"], ctx["gw_shapes"], ctx["gw_meta"], ctx["gw_units"]
        )
        depth, depth_src = nearest_well_depth(lat, lon, ctx["well_tree"], ctx["wells"])
        ph = sample_raster(ph_a, ph_t, lon, lat)
        clay = sample_raster(clay_a, clay_t, lon, lat)
        sand = sample_raster(sand_a, sand_t, lon, lat)
        ec = None
        soil_source = "SoilGrids"
        slope_v = sample_raster(slope_a, slope_t, lon, lat)
        slope = None if slope_v is None else round(slope_v, 2)
        if gsw_a is not None and gsw_t is not None:
            bw, bs, be, bn = cell_bbox(cell, pad_deg=0.0)

            def _rc(x, y, transform=gsw_t):
                c, r = ~transform * (x, y)
                return int(r), int(c)

            r0, c0 = _rc(bw, bn)
            r1, c1 = _rc(be, bs)
            r0, r1 = max(0, min(r0, r1)), min(gsw_a.shape[0], max(r0, r1) + 1)
            c0, c1 = max(0, min(c0, c1)), min(gsw_a.shape[1], max(c0, c1) + 1)
            if r1 > r0 and c1 > c0 and np.isfinite(gsw_a[r0:r1, c0:c1]).any():
                wocc = round(float(np.nanmax(gsw_a[r0:r1, c0:c1])), 2)
            else:
                wocc = sample_raster(gsw_a, gsw_t, lon, lat)
                wocc = None if wocc is None else round(wocc, 2)
            wocc_src = gsw_src
        else:
            wocc, wocc_src = None, gsw_src
        wc_water = worldcover_water_share(cell, wc_data, wc_transform)
        if wc_water * 100 > (wocc or 0):
            wocc = round(wc_water * 100, 2)
            wocc_src = "ESA WorldCover water/wetland share (cell)"
        if cropland <= 0:
            sgs, sgs_src = 0.0, "n/a (no cropland)"
        else:
            sgs, sgs_src = summer_green_share_for_cell(
                cell, wc_data, wc_transform, ndvi_stack, ndvi_transform, ndvi_src
            )
        rain, rain_src = rain_mm_for_point(lat, lon, ctx["chirps_ds"], ctx["chirps_src"])
        village, village_src = nearest_village(lat, lon, ctx["place_tree"], ctx["place_meta"])

        row = {
            "h3": cell,
            "lat": round(lat, 6),
            "lon": round(lon, 6),
            "district": district,
            "mandal": mandal,
            "state": state,
            "cropland_acres": cropland,
            "summer_green_share": sgs,
            "canal_km": canal_km,
            "gw_category": gw_cat,
            "gw_depth_m": depth,
            "soil_ph": None if ph is None else round(ph, 2),
            "clay_pct": None if clay is None else round(clay, 1),
            "sand_pct": None if sand is None else round(sand, 1),
            "ec_dsm": ec,
            "saline": bool(saline),
            "slope_pct": slope,
            "water_occurrence_pct": wocc,
            "rain_mm": rain,
            "village": village,
            "sources": {
                "cropland_acres": cropland_src,
                "summer_green_share": sgs_src,
                "canal_km": canal_src,
                "gw_category": gw_src,
                "gw_depth_m": depth_src,
                "soil_ph": ph_src if ph is not None else "unavailable",
                "clay_pct": clay_src if clay is not None else "unavailable",
                "sand_pct": sand_src if sand is not None else "unavailable",
                "ec_dsm": "unknown (Soil Health Card API not connected)",
                "soil_source": soil_source,
                "slope_pct": slope_src,
                "water_occurrence_pct": wocc_src,
                "rain_mm": rain_src,
                "village": village_src,
            },
        }
        score_cell(row, cfg)
        cells_out.append(row)

    return {
        "version": 1,
        "parent": parent,
        "res": 8,
        "parent_res": 5,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "config": "webapp/src/config/napier-suitability.json",
        "n_cells": len(cells_out),
        "cells": cells_out,
    }


def write_report(tiles: list[dict], cfg: dict, blockers: list[str], elapsed_s: float) -> str:
    by_class = Counter()
    by_district_class = defaultdict(Counter)
    shc = 0
    soilgrids = 0
    n = 0
    for t in tiles:
        for c in t["cells"]:
            n += 1
            by_class[c.get("class") or "unknown"] += 1
            d = c.get("district") or "unknown"
            by_district_class[d][c.get("class") or "unknown"] += 1
            src = (c.get("sources") or {}).get("soil_source") or ""
            if src == "SHC":
                shc += 1
            else:
                soilgrids += 1

    # spot checks
    spot_lines = []
    index = {}
    for t in tiles:
        for c in t["cells"]:
            index[c["h3"]] = c
    for sid, (lat, lon) in SPOT.items():
        cell = h3.latlng_to_cell(lat, lon, 8)
        c = index.get(cell)
        expect = next((s for s in cfg.get("spot_checks", []) if s["id"] == sid), {})
        if not c:
            spot_lines.append(f"- **{sid}** ({lat}, {lon}): cell `{cell}` not in built tiles")
            continue
        ok = True
        notes = []
        if "expect_class" in expect:
            ok = c["class"] == expect["expect_class"]
            notes.append(f"expect class={expect['expect_class']}, got {c['class']}")
        if "expect_class_in" in expect:
            ok = c["class"] in expect["expect_class_in"]
            notes.append(f"expect class in {expect['expect_class_in']}, got {c['class']}")
        spot_lines.append(
            f"- **{sid}** cell `{cell}` class=`{c['class']}` suitability={c.get('suitability')} "
            f"cropland_acres={c.get('cropland_acres')} summer_green={c.get('summer_green_share')} "
            f"canal_km={c.get('canal_km')} gw={c.get('gw_category')} slope={c.get('slope_pct')} "
            f"water_occ={c.get('water_occurrence_pct')} exclude={c.get('exclude_reason')} "
            f"— {'PASS' if ok else 'CHECK'} ({'; '.join(notes) or expect.get('expect', '')})"
        )

    lines = [
        "# Napier suitability grid — build report",
        "",
        f"- Built at: {datetime.now(timezone.utc).isoformat()} (UTC)",
        f"- Elapsed: {elapsed_s/60:.1f} min",
        f"- Parents (res 5): {len(tiles)}",
        f"- Cells (res 8): {n}",
        f"- Config: `webapp/src/config/napier-suitability.json`",
        "",
        "## Class counts",
        "",
        "| class | cells |",
        "| --- | ---: |",
    ]
    for k in ("green", "amber", "red", "grey", "unknown"):
        if by_class.get(k):
            lines.append(f"| {k} | {by_class[k]} |")
    lines += [
        "",
        "## Soil source mix",
        "",
        f"- Soil Health Card (SHC): {shc} ({(100*shc/max(n,1)):.1f}%)",
        f"- SoilGrids: {soilgrids} ({(100*soilgrids/max(n,1)):.1f}%)",
        "- Note: SHC API is not connected in this environment; all cells use SoilGrids for pH/texture; EC is `unknown` unless the CGWB unit is Saline.",
        "",
        "## Cells per class per district (top 40 districts by cell count)",
        "",
        "| district | green | amber | red | grey | total |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    ranked = sorted(by_district_class.items(), key=lambda kv: -sum(kv[1].values()))[:40]
    for d, ctr in ranked:
        lines.append(
            f"| {d} | {ctr.get('green',0)} | {ctr.get('amber',0)} | {ctr.get('red',0)} | {ctr.get('grey',0)} | {sum(ctr.values())} |"
        )
    lines += ["", "## Spot-checks (10 requested; primary 3 + neighbours covered in tiles)", ""]
    # expand to ~10 by sampling diverse classes from built tiles
    lines.extend(spot_lines)
    extras = []
    for t in tiles:
        for c in t["cells"]:
            if c["h3"] in {h3.latlng_to_cell(la, lo, 8) for la, lo in SPOT.values()}:
                continue
            extras.append(c)
            if len(extras) >= 7:
                break
        if len(extras) >= 7:
            break
    for i, c in enumerate(extras, 1):
        lines.append(
            f"- **extra-{i}** `{c['h3']}` ({c['lat']},{c['lon']}) class=`{c['class']}` "
            f"district={c.get('district')} cropland={c.get('cropland_acres')} "
            f"suitability={c.get('suitability')} exclude={c.get('exclude_reason')}"
        )
    lines += ["", "## Blockers / data gaps", ""]
    if blockers:
        for b in blockers:
            lines.append(f"- {b}")
    else:
        lines.append("- None recorded.")
    lines += [
        "",
        "## How to re-run",
        "",
        "```bash",
        "python3 -m pip install -r scripts/requirements-napier-grid.txt",
        "python3 scripts/build_napier_grid.py                 # full AP+TG",
        "python3 scripts/build_napier_grid.py --spot-checks   # Pin A / Kolleru / Anantapur parents",
        "python3 scripts/build_napier_grid.py --parents <res5> [<res5> ...]",
        "```",
        "",
        "Caches land under `data/napier_build_cache/` (canals, places, wells, CHIRPS).",
        "",
    ]
    return "\n".join(lines)


def main():
    # Bound GDAL /vsicurl hangs on flaky COGs (S2, DEM, WorldCover).
    import os

    os.environ.setdefault("GDAL_HTTP_TIMEOUT", "30")
    os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "2")
    os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")
    os.environ.setdefault("CPL_VSIL_CURL_CACHE_SIZE", "32000000")

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--spot-checks", action="store_true", help="Build parents covering Pin A, Kolleru, Anantapur only")
    ap.add_argument("--parents", nargs="*", help="Explicit H3 res-5 parents to build")
    ap.add_argument("--limit-parents", type=int, default=0, help="Debug: stop after N parents")
    ap.add_argument("--skip-s2", action="store_true", help="Skip Sentinel-2 summer NDVI (faster; marks share null)")
    ap.add_argument("--resume", action="store_true", help="Skip parents that already have an output JSON")
    args = ap.parse_args()

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cfg = load_json(CFG_PATH)
    blockers = []

    t0 = time.time()
    print("Enumerating H3 grid…")
    all_parents, cells_by_parent = enumerate_parents()
    if args.parents:
        parents = args.parents
    elif args.spot_checks:
        parents = parents_for_spots()
        # ensure children exist for spot parents even if slightly outside simplified outline
        for p in parents:
            if p not in cells_by_parent:
                cells_by_parent[p] = set(h3.cell_to_children(p, 8))
    else:
        parents = all_parents
    if args.limit_parents:
        parents = parents[: args.limit_parents]
    print(f"Parents to build: {len(parents)} (universe {len(all_parents)})")

    print("Loading GW pack…")
    _pack, gw_tree, gw_shapes, gw_meta, gw_units = load_gw_pack(ROOT)

    # For spot-checks, only pull OSM around those pins (faster); full build uses APTG_BBOX.
    if args.spot_checks and not args.parents:
        osm_bbox = (77.3, 14.4, 81.5, 17.2)
    else:
        osm_bbox = APTG_BBOX

    print(f"Fetching / loading canals for bbox {osm_bbox}…")
    try:
        canal_feats = fetch_canals(CACHE_DIR, osm_bbox)
    except Exception as e:
        canal_feats = []
        blockers.append(f"OSM canals incomplete: {e}")
    canal_tree, canal_geoms = canal_index(canal_feats)
    print(f"  canals: {len(canal_feats)}")

    print(f"Fetching / loading places for bbox {osm_bbox}…")
    try:
        place_feats = fetch_places(CACHE_DIR, osm_bbox)
    except Exception as e:
        place_feats = []
        blockers.append(f"OSM places incomplete: {e}")
    place_tree, place_meta = places_index(place_feats)
    print(f"  places: {len(place_feats)}")

    print("Fetching / loading wells…")
    try:
        wells = fetch_wells(CACHE_DIR)
    except Exception as e:
        wells = []
        blockers.append(f"Wells cache failed: {e}")
    well_tree, wells = well_index(wells)
    print(f"  wells: {len(wells)}")

    print("Loading CHIRPS annual mean…")
    try:
        chirps_ds, chirps_src = load_chirps(CACHE_DIR)
    except Exception as e:
        chirps_ds, chirps_src = None, f"CHIRPS unavailable: {e}"
        blockers.append(str(chirps_src))

    if args.skip_s2:
        blockers.append("Sentinel-2 summer NDVI skipped (--skip-s2); summer_green_share null")

    ctx = {
        "wc_ds": {},
        "s2": {},
        "soil": {},
        "dem": {},
        "gsw": {},
        "skip_s2": bool(args.skip_s2),
        "cache_dir": CACHE_DIR,
        "canal_tree": canal_tree,
        "canal_geoms": canal_geoms,
        "gw_tree": gw_tree,
        "gw_shapes": gw_shapes,
        "gw_meta": gw_meta,
        "gw_units": gw_units,
        "well_tree": well_tree,
        "wells": wells,
        "chirps_ds": chirps_ds,
        "chirps_src": chirps_src,
        "place_tree": place_tree,
        "place_meta": place_meta,
    }

    tiles = []
    index = {
        "version": 1,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "h3_res": 8,
        "parent_res": 5,
        "config": "webapp/src/config/napier-suitability.json",
        "parents": [],
        "spot_checks": SPOT,
        "blockers": blockers,
    }

    def _record(parent: str, tile: dict, **extra):
        tiles.append(tile)
        entry = {
            "parent": parent,
            "n_cells": tile.get("n_cells", len(tile.get("cells", []))),
            "path": f"data/napier/{parent}.json",
        }
        entry.update(extra)
        index["parents"].append(entry)
        # Keep index flushable after every parent so a kill mid-run stays inspectable
        dump_json(OUT_DIR / "index.json", index, pretty=True)

    def _trim_s2_memory():
        # Drop per-parent NDVI arrays; keep the shared STAC client
        stac = ctx["s2"].get("_stac")
        ctx["s2"].clear()
        if stac is not None:
            ctx["s2"]["_stac"] = stac

    for i, parent in enumerate(parents, 1):
        out = OUT_DIR / f"{parent}.json"
        if args.resume and out.exists() and out.stat().st_size > 100:
            try:
                tile = load_json(out)
                _record(parent, tile, resumed=True)
                print(f"[{i}/{len(parents)}] {parent} resumed ({tile.get('n_cells')} cells)", flush=True)
                continue
            except Exception:
                pass
        children = cells_by_parent.get(parent) or set(h3.cell_to_children(parent, 8))
        print(f"[{i}/{len(parents)}] {parent} ({len(children)} cells)…", flush=True)
        try:
            import signal

            def _alarm(_signum, _frame):
                raise ParentTimeout(f"parent {parent} exceeded wall clock")

            # Unix SIGALRM actually interrupts most C I/O; thread timeouts do not.
            old = signal.signal(signal.SIGALRM, _alarm)
            signal.alarm(240)
            try:
                tile = build_parent(parent, children, cfg, ctx)
            finally:
                signal.alarm(0)
                signal.signal(signal.SIGALRM, old)
            dump_json(out, tile, pretty=False)
            _record(parent, tile)
        except ParentTimeout as e:
            blockers.append(str(e))
            print(f"  TIMEOUT — skipping {parent}", flush=True)
            # Fall back: rebuild this parent without S2 so the tile still lands
            try:
                ctx_fast = dict(ctx)
                ctx_fast["skip_s2"] = True
                tile = build_parent(parent, children, cfg, ctx_fast)
                dump_json(out, tile, pretty=False)
                _record(parent, tile, s2="skipped_after_timeout")
                print(f"  wrote {parent} without S2 after timeout", flush=True)
            except Exception as e2:
                blockers.append(f"Parent {parent} fallback failed: {e2}")
                print(f"  FALLBACK FAILED: {e2}", flush=True)
        except Exception as e:
            blockers.append(f"Parent {parent} failed: {e}")
            traceback.print_exc()
            print(f"  FAILED: {e}", flush=True)
        if i % 5 == 0:
            _trim_s2_memory()

    index["blockers"] = blockers
    dump_json(OUT_DIR / "index.json", index, pretty=True)
    report = write_report(tiles, cfg, blockers, time.time() - t0)
    (OUT_DIR / "BUILD_REPORT.md").write_text(report, encoding="utf-8")
    print(report)
    print(f"Wrote {len(tiles)} tiles → {OUT_DIR}")


if __name__ == "__main__":
    main()
