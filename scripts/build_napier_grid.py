#!/usr/bin/env python3
"""
Build the precomputed Napier suitability grid for Andhra Pradesh + Telangana.

H3 resolution 8 cells (~0.74 km²), written as one JSON tile per H3 resolution-5
parent under webapp/public/data/napier/<res5>.json so the app can fetch only
tiles within ~25 km of a pin.

Re-run (from repo root):

  python3 -m pip install -r scripts/requirements-napier-grid.txt
  python3 scripts/build_napier_grid.py --aoi           # AOI first (golden pins 30 km + Krishna/NTR/Khammam)
  python3 scripts/build_napier_grid.py                 # full AP+TG (later batch job)
  python3 scripts/build_napier_grid.py --spot-checks
  python3 scripts/build_napier_grid.py --ndvi-source s2   # optional Sentinel-2 instead of MODIS

Default irrigation proxy: MODIS MOD13Q1 250 m. Sentinel-2 is optional (--ndvi-source s2).

Outputs:
  webapp/public/data/napier/<res5>.json
  webapp/public/data/napier/index.json
  webapp/public/data/napier/BUILD_REPORT.md

Caches (gitignored): data/napier_build_cache/
"""

from __future__ import annotations

import argparse
import json
import math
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
from napier_grid.aoi import aoi_bbox, aoi_union, enumerate_aoi_parents  # noqa: E402
from napier_grid.layers import (  # noqa: E402
    _read_with_retry,
    admin_at,
    aquaculture_index,
    aquaculture_or_saltpan_at,
    canal_index,
    canal_km_for_point,
    cropland_acres_from_window,
    cropland_mask_window,
    fetch_aquaculture,
    fetch_canals,
    fetch_places,
    fetch_wells,
    gw_at,
    gsw_grid_for_parent,
    load_admin_indexes,
    load_chirps,
    load_gw_pack,
    max_raster_in_cell,
    mean_raster_in_cell,
    nearest_village,
    nearest_well_depth,
    places_index,
    rain_mm_for_point,
    sample_raster,
    slope_grid_for_parent,
    soilgrids_window,
    standing_water_share_for_cell,
    summer_green_share_for_cell,
    summer_ndvi_stack,
    well_index,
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
    "Gudivada": (16.435, 80.993),
    "Tanuku": (16.755, 81.680),
    "Hindupur_tank": (13.88, 77.86),
}

# Compact cell fields written to tiles (sources stripped; numbers rounded).
CELL_KEEP = (
    "h3",
    "lat",
    "lon",
    "district",
    "mandal",
    "state",
    "cropland_acres",
    "summer_green_share",
    "canal_km",
    "gw_category",
    "gw_depth_m",
    "soil_ph",
    "clay_pct",
    "sand_pct",
    "ec_dsm",
    "saline",
    "slope_pct",
    "standing_water_share",
    "water_occurrence_pct",
    "aquaculture_or_saltpan",
    "rain_mm",
    "village",
    "class",
    "suitability",
    "exclude_reason",
    "factors",
    "drainage_factor",
    "notes",
    "expected_t_per_acre",
)


def _round2(v):
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, float):
        return round(v, 2)
    if isinstance(v, dict):
        return {k: _round2(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_round2(x) for x in v]
    return v


def compact_cell(row: dict) -> dict:
    out = {}
    for k in CELL_KEEP:
        if k not in row:
            continue
        v = row[k]
        if k == "village" and isinstance(v, dict):
            v = v.get("name")
        if v is None:
            continue
        out[k] = _round2(v)
    return out


def dump_tile(path: Path, tile: dict) -> None:
    cells = [compact_cell(c) for c in tile.get("cells") or []]
    slim = {
        "v": 1,
        "parent": tile.get("parent"),
        "n": len(cells),
        "ndvi": tile.get("ndvi_source"),
        "cells": cells,
    }
    path.write_text(json.dumps(slim, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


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


def _raster_once(label: str, fn):
    """One parent-block raster read: 120 s timeout, 2 retries, then raise."""
    return _read_with_retry(fn, retries=2, timeout_s=120, label=label)


def build_parent(parent: str, children: set[str], cfg: dict, ctx: dict) -> dict:
    """Load every raster once for this res-5 parent, then sample cells."""
    cells_out = []
    ndvi_source = ctx.get("ndvi_source") or "modis"
    # Per-parent caches — never share open GDAL handles across parallel workers
    local = {"wc_ds": {}, "ndvi": {}, "soil": {}, "dem": {}, "gsw": {}}

    wc_data, wc_transform, _ = _raster_once(
        f"worldcover:{parent}", lambda: cropland_mask_window(parent, local["wc_ds"])
    )
    if ctx.get("skip_ndvi"):
        ndvi_stack, ndvi_transform, ndvi_src = None, None, f"{ndvi_source} skipped"
    elif wc_data is not None and int((wc_data == 40).sum()) == 0:
        ndvi_stack, ndvi_transform, ndvi_src = (
            None,
            None,
            f"{ndvi_source} skipped (no cropland in parent)",
        )
    else:
        ndvi_stack, ndvi_transform, ndvi_src = _raster_once(
            f"ndvi-{ndvi_source}:{parent}",
            lambda: summer_ndvi_stack(
                parent,
                local["ndvi"],
                cache_dir=ctx.get("cache_dir"),
                source=ndvi_source,
            ),
        )
    ph_a, ph_t, ph_src = _raster_once(
        f"soil-ph:{parent}", lambda: soilgrids_window(parent, local["soil"], "phh2o")
    )
    clay_a, clay_t, clay_src = _raster_once(
        f"soil-clay:{parent}", lambda: soilgrids_window(parent, local["soil"], "clay")
    )
    sand_a, sand_t, sand_src = _raster_once(
        f"soil-sand:{parent}", lambda: soilgrids_window(parent, local["soil"], "sand")
    )
    slope_a, slope_t, slope_src = _raster_once(
        f"dem-slope:{parent}", lambda: slope_grid_for_parent(parent, local["dem"])
    )
    gsw_a, gsw_t, gsw_src = _raster_once(
        f"gsw:{parent}", lambda: gsw_grid_for_parent(parent, local["gsw"])
    )

    slope_mean_vs_max_changed = 0
    for cell in sorted(children):
        lat, lon = h3.cell_to_latlng(cell)
        cropland, cropland_src = cropland_acres_from_window(cell, wc_data, wc_transform)
        canal_km, canal_src = canal_km_for_point(lat, lon, ctx["canal_tree"], ctx["canal_geoms"])
        gw_cat, _d_legacy, _s_legacy, _m_legacy, saline, gw_src = gw_at(
            lon, lat, ctx["gw_tree"], ctx["gw_shapes"], ctx["gw_meta"], ctx["gw_units"]
        )
        district, mandal, state, _admin_src = admin_at(lon, lat, ctx["admin"])
        depth, depth_src = nearest_well_depth(lat, lon, ctx["well_tree"], ctx["wells"])
        ph = sample_raster(ph_a, ph_t, lon, lat)
        if ph is not None and (ph <= 0.0 or ph > 14.0):
            ph = None  # SoilGrids nodata / fill sometimes lands as 0
        clay = sample_raster(clay_a, clay_t, lon, lat)
        if clay is not None and clay < 0:
            clay = None
        sand = sample_raster(sand_a, sand_t, lon, lat)
        if sand is not None and sand < 0:
            sand = None
        ec = None
        slope_mean = mean_raster_in_cell(slope_a, slope_t, cell)
        slope_max = max_raster_in_cell(slope_a, slope_t, cell)
        if slope_mean is None:
            slope_mean = sample_raster(slope_a, slope_t, lon, lat)
        slope = None if slope_mean is None else round(slope_mean, 2)
        if (
            slope_mean is not None
            and slope_max is not None
            and (slope_mean <= 8) != (slope_max <= 8)
        ):
            slope_mean_vs_max_changed += 1
        standing, wocc, wocc_src = standing_water_share_for_cell(
            cell, gsw_a, gsw_t, wc_data=wc_data, wc_transform=wc_transform
        )
        aqua = aquaculture_or_saltpan_at(
            lat, lon, ctx.get("aqua_tree"), ctx.get("aqua_geoms") or [], cell=cell
        )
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
            "standing_water_share": standing,
            "water_occurrence_pct": wocc,
            "aquaculture_or_saltpan": bool(aqua),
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
                "slope_pct": (slope_src or "") + " cell mean",
                "standing_water_share": wocc_src,
                "rain_mm": rain_src,
                "village": village_src,
                "ndvi_source": ndvi_source,
            },
        }
        score_cell(row, cfg)
        cells_out.append(row)

    return {
        "version": 1,
        "parent": parent,
        "res": 8,
        "parent_res": 5,
        "ndvi_source": ndvi_source,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "config": "webapp/src/config/napier-suitability.json",
        "n_cells": len(cells_out),
        "slope_mean_vs_max_changed": slope_mean_vs_max_changed,
        "cells": cells_out,
    }


def write_report(
    tiles: list[dict],
    cfg: dict,
    blockers: list[str],
    elapsed_s: float,
    *,
    before: dict | None = None,
    slope_changed: int = 0,
    tile_bytes: int = 0,
) -> str:
    by_class = Counter()
    by_district_class = defaultdict(Counter)
    by_exclude = Counter()
    by_district_exclude = defaultdict(Counter)
    n = 0
    unknown_district = 0
    for t in tiles:
        for c in t.get("cells") or []:
            n += 1
            by_class[c.get("class") or "unknown"] += 1
            d = c.get("district") or "unknown"
            if not c.get("district"):
                unknown_district += 1
            by_district_class[d][c.get("class") or "unknown"] += 1
            r = c.get("exclude_reason") or "(scored)"
            by_exclude[r] += 1
            by_district_exclude[d][r] += 1

    spot_lines = []
    index = {}
    for t in tiles:
        for c in t.get("cells") or []:
            index[c["h3"]] = c
    for sid, (lat, lon) in SPOT.items():
        cell = h3.latlng_to_cell(lat, lon, 8)
        c = index.get(cell)
        expect = next((s for s in cfg.get("spot_checks", []) if s["id"] == sid), {})
        snap_note = ""
        # Farmland / delta pins: if the exact cell has no cropland, snap to nearest cropland neighbour
        want_farm = "expect_class_in" in expect and set(expect["expect_class_in"]) <= {"green", "amber", "red", "grey"}
        if want_farm and (not c or (c.get("cropland_acres") or 0) <= 0):
            best = None
            for nbr in h3.grid_disk(cell, 3):
                cc = index.get(nbr)
                if not cc or (cc.get("cropland_acres") or 0) <= 0:
                    continue
                dist = h3.grid_distance(cell, nbr)
                score = (dist, -(cc.get("cropland_acres") or 0))
                if best is None or score < best[0]:
                    best = (score, nbr, cc)
            if best:
                cell, c = best[1], best[2]
                snap_note = f" snapped from pin to cropland neighbour `{cell}`"
        if not c:
            spot_lines.append(f"- **{sid}** ({lat}, {lon}): cell `{cell}` not in built tiles — FAIL")
            continue
        ok = True
        notes = []
        if snap_note:
            notes.append(snap_note.strip())
        if "expect_class" in expect:
            ok = ok and c.get("class") == expect["expect_class"]
            notes.append(f"expect class={expect['expect_class']}, got {c.get('class')}")
        if "expect_class_in" in expect:
            ok = ok and c.get("class") in expect["expect_class_in"]
            notes.append(f"expect class in {expect['expect_class_in']}, got {c.get('class')}")
        if "expect_not_exclude" in expect:
            bad = c.get("exclude_reason") == expect["expect_not_exclude"]
            ok = ok and not bad
            notes.append(
                f"must not exclude for {expect['expect_not_exclude']}, got exclude={c.get('exclude_reason')}"
            )
        spot_lines.append(
            f"- **{sid}** cell `{cell}` class=`{c.get('class')}` suitability={c.get('suitability')} "
            f"district={c.get('district')} mandal={c.get('mandal')} "
            f"cropland={c.get('cropland_acres')} standing={c.get('standing_water_share')} "
            f"slope={c.get('slope_pct')} gw={c.get('gw_category')} exclude={c.get('exclude_reason')} "
            f"— {'PASS' if ok else 'FAIL'} ({'; '.join(notes) or expect.get('expect', '')})"
        )

    lines = [
        "# Napier suitability grid — build report",
        "",
        f"- Built at: {datetime.now(timezone.utc).isoformat()} (UTC)",
        f"- Elapsed: {elapsed_s/60:.1f} min",
        f"- Parents (res 5): {len(tiles)}",
        f"- Cells (res 8): {n}",
        f"- Unknown district: {unknown_district} ({100 * unknown_district / max(int(n), 1):.2f}%)",
        f"- Slope mean-vs-max exclusion flips: {slope_changed}",
        f"- Tile payload on disk: {tile_bytes / 1e6:.1f} MB",
        f"- Config: `webapp/src/config/napier-suitability.json`",
        "",
        "## Class counts (after)",
        "",
        "| class | cells |",
        "| --- | ---: |",
    ]
    for k in ("green", "amber", "red", "grey", "unknown"):
        if by_class.get(k):
            lines.append(f"| {k} | {by_class[k]} |")

    if before:
        lines += [
            "",
            "## Before vs after (exclusion reasons)",
            "",
            "| reason | before | after | Δ |",
            "| --- | ---: | ---: | ---: |",
        ]
        keys = sorted(set(before.get("by_exclude", {})) | set(by_exclude))
        for k in keys:
            b = before.get("by_exclude", {}).get(k, 0)
            a = by_exclude.get(k, 0)
            lines.append(f"| {k} | {b} | {a} | {a-b:+d} |")
        lines += [
            "",
            "| class | before | after | Δ |",
            "| --- | ---: | ---: | ---: |",
        ]
        for k in ("green", "amber", "red", "grey"):
            b = before.get("by_class", {}).get(k, 0)
            a = by_class.get(k, 0)
            lines.append(f"| {k} | {b} | {a} | {a-b:+d} |")

    lines += [
        "",
        "## Exclusion reasons per district (top 30 by excluded cells)",
        "",
        "| district | waterlogging | saline | slope | no cropland | no assured water | other | scored | total |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    ranked_ex = sorted(
        by_district_exclude.items(),
        key=lambda kv: -(sum(v for r, v in kv[1].items() if r != "(scored)")),
    )[:30]
    for d, ctr in ranked_ex:
        other = sum(
            v
            for r, v in ctr.items()
            if r
            not in (
                "waterlogging",
                "saline",
                "slope too steep",
                "no cropland",
                "no assured water",
                "(scored)",
            )
        )
        lines.append(
            f"| {d} | {ctr.get('waterlogging',0)} | {ctr.get('saline',0)} | {ctr.get('slope too steep',0)} | "
            f"{ctr.get('no cropland',0)} | {ctr.get('no assured water',0)} | {other} | {ctr.get('(scored)',0)} | {sum(ctr.values())} |"
        )

    lines += [
        "",
        "## Cells per class per district (top 40)",
        "",
        "| district | green | amber | red | grey | total |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    ranked = sorted(by_district_class.items(), key=lambda kv: -sum(kv[1].values()))[:40]
    for d, ctr in ranked:
        lines.append(
            f"| {d} | {ctr.get('green',0)} | {ctr.get('amber',0)} | {ctr.get('red',0)} | {ctr.get('grey',0)} | {sum(ctr.values())} |"
        )
    lines += ["", "## Spot-checks", ""]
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
        "python3 scripts/build_napier_grid.py --aoi           # AOI first (pins 30 km + Krishna/NTR/Khammam)",
        "python3 scripts/build_napier_grid.py                 # full AP+TG (later batch)",
        "python3 scripts/build_napier_grid.py --spot-checks",
        "python3 scripts/build_napier_grid.py --ndvi-source s2",
        "python3 scripts/build_napier_grid.py --parents <res5> [<res5> ...]",
        "```",
        "",
        "Default irrigation proxy: MODIS MOD13Q1. Caches under `data/napier_build_cache/`.",
        "",
    ]
    return "\n".join(lines)


def _fmt_eta(seconds: float) -> str:
    if seconds < 0 or not math.isfinite(seconds):
        return "?"
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    if h:
        return f"{h}h{m:02d}m"
    return f"{m}m{s:02d}s"


# Shared vector context for ProcessPool workers (set by initializer).
_WORKER_CTX: dict | None = None
_WORKER_CFG: dict | None = None


def _init_worker(cache_dir: str, osm_bbox: tuple, ndvi_source: str, skip_ndvi: bool, cfg: dict):
    """Load vector indexes once per process (SIGALRM-safe parallelism)."""
    import os

    global _WORKER_CTX, _WORKER_CFG
    os.environ.setdefault("GDAL_HTTP_TIMEOUT", "30")
    os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "2")
    os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")
    os.environ.setdefault("CPL_VSIL_CURL_CACHE_SIZE", "32000000")

    cache = Path(cache_dir)
    _pack, gw_tree, gw_shapes, gw_meta, gw_units = load_gw_pack(ROOT)
    admin = load_admin_indexes(ROOT)
    canal_feats = fetch_canals(cache, osm_bbox)
    place_feats = fetch_places(cache, osm_bbox)
    wells = fetch_wells(cache)
    aqua_feats = fetch_aquaculture(cache, osm_bbox)
    canal_tree, canal_geoms = canal_index(canal_feats)
    place_tree, place_meta = places_index(place_feats)
    well_tree, wells = well_index(wells)
    aqua_tree, aqua_geoms = aquaculture_index(aqua_feats)
    try:
        chirps_ds, chirps_src = load_chirps(cache)
    except Exception as e:
        chirps_ds, chirps_src = None, f"CHIRPS unavailable: {e}"
    _WORKER_CFG = cfg
    _WORKER_CTX = {
        "cache_dir": cache,
        "ndvi_source": ndvi_source,
        "skip_ndvi": skip_ndvi,
        "admin": admin,
        "canal_tree": canal_tree,
        "canal_geoms": canal_geoms,
        "gw_tree": gw_tree,
        "gw_shapes": gw_shapes,
        "gw_meta": gw_meta,
        "gw_units": gw_units,
        "well_tree": well_tree,
        "wells": wells,
        "aqua_tree": aqua_tree,
        "aqua_geoms": aqua_geoms,
        "chirps_ds": chirps_ds,
        "chirps_src": chirps_src,
        "place_tree": place_tree,
        "place_meta": place_meta,
    }


def _worker_build_parent(job: tuple) -> dict:
    """Build one parent in a worker process. Returns status dict."""
    parent, children = job
    assert _WORKER_CTX is not None and _WORKER_CFG is not None
    t0 = time.time()
    try:
        tile = build_parent(parent, set(children), _WORKER_CFG, _WORKER_CTX)
        out = OUT_DIR / f"{parent}.json"
        dump_tile(out, tile)
        # Return compacted cells to keep parent-process memory down
        tile["cells"] = [compact_cell(c) for c in tile.get("cells") or []]
        return {
            "parent": parent,
            "ok": True,
            "n_cells": tile.get("n_cells", 0),
            "slope_changed": tile.get("slope_mean_vs_max_changed", 0),
            "elapsed_s": time.time() - t0,
            "tile": tile,
        }
    except Exception as e:
        return {
            "parent": parent,
            "ok": False,
            "error": f"{type(e).__name__}: {e}",
            "elapsed_s": time.time() - t0,
            "traceback": traceback.format_exc(),
        }


def main():
    import os
    from concurrent.futures import ProcessPoolExecutor, as_completed
    from multiprocessing import get_context

    # Bound GDAL /vsicurl hangs on flaky COGs.
    os.environ.setdefault("GDAL_HTTP_TIMEOUT", "30")
    os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "2")
    os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")
    os.environ.setdefault("CPL_VSIL_CURL_CACHE_SIZE", "32000000")

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        "--aoi",
        action="store_true",
        help="Build AOI only: 30 km around golden pins + Krishna/NTR/Khammam (plus spot-check parents)",
    )
    ap.add_argument("--spot-checks", action="store_true", help="Build parents covering Pin A, Kolleru, Anantapur only")
    ap.add_argument("--parents", nargs="*", help="Explicit H3 res-5 parents to build")
    ap.add_argument("--limit-parents", type=int, default=0, help="Debug: stop after N parents")
    ap.add_argument(
        "--ndvi-source",
        choices=("modis", "s2"),
        default="modis",
        help="Irrigation proxy: MODIS MOD13Q1 (default) or Sentinel-2 80 m preview",
    )
    ap.add_argument("--skip-ndvi", action="store_true", help="Skip summer NDVI (marks share null)")
    ap.add_argument("--skip-s2", action="store_true", help=argparse.SUPPRESS)  # legacy alias
    ap.add_argument("--resume", action="store_true", help="Skip parents that already have an output JSON")
    ap.add_argument("--workers", type=int, default=2, help="Parallel parent blocks (default 2)")
    args = ap.parse_args()
    if args.skip_s2:
        args.skip_ndvi = True

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cfg = load_json(CFG_PATH)
    blockers = []
    failed_blocks: list[str] = []

    t0 = time.time()
    print("Enumerating H3 grid…", flush=True)
    mode = "full"
    if args.parents:
        parents = list(args.parents)
        cells_by_parent: dict = defaultdict(set)
        for p in parents:
            cells_by_parent[p] = set(h3.cell_to_children(p, 8))
        mode = "parents"
        osm_bbox = APTG_BBOX
    elif args.spot_checks:
        parents = parents_for_spots()
        cells_by_parent = defaultdict(set)
        for p in parents:
            cells_by_parent[p] = set(h3.cell_to_children(p, 8))
        mode = "spot-checks"
        osm_bbox = (77.3, 14.4, 81.5, 17.2)
    elif args.aoi:
        print("Building AOI union (golden pins 30 km + Krishna/NTR/Khammam)…", flush=True)
        union = aoi_union()
        parents, cells_by_parent = enumerate_aoi_parents(union)
        # Always include spot-check parents so Kolleru / Pin A / Anantapur verify in the same run
        for p in parents_for_spots():
            if p not in cells_by_parent:
                cells_by_parent[p] = set(h3.cell_to_children(p, 8))
            if p not in parents:
                parents.append(p)
        parents = sorted(set(parents))
        mode = "aoi"
        osm_bbox = aoi_bbox(union)
        # Pad for Anantapur spot
        osm_bbox = (
            min(osm_bbox[0], 77.3),
            min(osm_bbox[1], 14.4),
            max(osm_bbox[2], 81.5),
            max(osm_bbox[3], 17.2),
        )
        print(f"  AOI bbox={tuple(round(x, 3) for x in osm_bbox)}", flush=True)
    else:
        all_parents, cells_by_parent = enumerate_parents()
        parents = all_parents
        mode = "full"
        osm_bbox = APTG_BBOX

    if args.limit_parents:
        parents = parents[: args.limit_parents]
    total_cells_planned = sum(len(cells_by_parent.get(p) or h3.cell_to_children(p, 8)) for p in parents)
    print(
        f"Mode={mode}  parents={len(parents)}  cells≈{total_cells_planned}  "
        f"ndvi={args.ndvi_source}  workers={args.workers}",
        flush=True,
    )

    if args.skip_ndvi:
        blockers.append(f"Summer NDVI skipped (--skip-ndvi); summer_green_share null")

    # Prefetch shared caches in the parent process so workers hit disk.
    print(f"Warming vector caches for bbox {tuple(round(x, 2) for x in osm_bbox)}…", flush=True)
    try:
        canal_feats = fetch_canals(CACHE_DIR, osm_bbox)
        print(f"  canals: {len(canal_feats)}", flush=True)
    except Exception as e:
        blockers.append(f"OSM canals incomplete: {e}")
    try:
        place_feats = fetch_places(CACHE_DIR, osm_bbox)
        print(f"  places: {len(place_feats)}", flush=True)
    except Exception as e:
        blockers.append(f"OSM places incomplete: {e}")
    try:
        wells = fetch_wells(CACHE_DIR)
        print(f"  wells: {len(wells)}", flush=True)
    except Exception as e:
        blockers.append(f"Wells cache failed: {e}")
    try:
        load_chirps(CACHE_DIR)
        print("  chirps: ok", flush=True)
    except Exception as e:
        blockers.append(f"CHIRPS unavailable: {e}")
    load_gw_pack(ROOT)
    print("  gw pack: ok", flush=True)
    load_admin_indexes(ROOT)
    print("  admin (districts+mandals): ok", flush=True)
    try:
        aqua_feats = fetch_aquaculture(CACHE_DIR, osm_bbox)
        print(f"  aquaculture/salt pans: {len(aqua_feats)}", flush=True)
    except Exception as e:
        aqua_feats = []
        blockers.append(f"OSM aquaculture incomplete: {e}")

    before_path = Path("/tmp/napier_before_stats.json")
    before = load_json(before_path) if before_path.exists() else None

    tiles = []
    index = {
        "version": 2,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "mode": mode,
        "ndvi_source": args.ndvi_source,
        "h3_res": 8,
        "parent_res": 5,
        "config": "webapp/src/config/napier-suitability.json",
        "parents": [],
        "failed_blocks": [],
        "spot_checks": SPOT,
        "blockers": blockers,
    }

    # Resume / queue — only resume compact v2 tiles that already have standing_water_share
    jobs = []
    cells_done = 0
    blocks_done = 0
    slope_changed_total = 0
    for parent in parents:
        out = OUT_DIR / f"{parent}.json"
        children = sorted(cells_by_parent.get(parent) or set(h3.cell_to_children(parent, 8)))
        if args.resume and out.exists() and out.stat().st_size > 100:
            try:
                tile = load_json(out)
                cells = tile.get("cells") or []
                cell0 = cells[0] if cells else {}
                is_v2 = "standing_water_share" in cell0 or tile.get("v") == 1
                tile_ndvi = (tile.get("ndvi") or tile.get("ndvi_source") or "").lower()
                matches = is_v2 and (
                    args.skip_ndvi
                    or (args.ndvi_source == "modis" and (not tile_ndvi or "modis" in tile_ndvi))
                    or (args.ndvi_source == "s2" and "s2" in tile_ndvi)
                )
                if matches and len(cells) > 0:
                    # normalize for report
                    if "n_cells" not in tile:
                        tile["n_cells"] = tile.get("n") or len(cells)
                    if "ndvi_source" not in tile:
                        tile["ndvi_source"] = tile.get("ndvi") or args.ndvi_source
                    tiles.append(tile)
                    index["parents"].append(
                        {
                            "parent": parent,
                            "n_cells": tile.get("n_cells", len(cells)),
                            "path": f"data/napier/{parent}.json",
                            "resumed": True,
                        }
                    )
                    cells_done += tile.get("n_cells", len(cells))
                    blocks_done += 1
                    continue
            except Exception:
                pass
        jobs.append((parent, children))

    dump_json(OUT_DIR / "index.json", index, pretty=True)
    total_blocks = len(parents)
    print(
        f"Queued {len(jobs)} parents ({blocks_done} already on disk). Starting {args.workers}-wide pool…",
        flush=True,
    )

    ctx_mp = get_context("spawn")
    with ProcessPoolExecutor(
        max_workers=max(1, args.workers),
        mp_context=ctx_mp,
        initializer=_init_worker,
        initargs=(str(CACHE_DIR), osm_bbox, args.ndvi_source, bool(args.skip_ndvi), cfg),
    ) as pool:
        futures = {pool.submit(_worker_build_parent, job): job[0] for job in jobs}
        for fut in as_completed(futures):
            parent = futures[fut]
            try:
                result = fut.result()
            except Exception as e:
                result = {"parent": parent, "ok": False, "error": str(e), "n_cells": 0}
            blocks_done += 1
            if result.get("ok"):
                tile = result["tile"]
                tiles.append(tile)
                n = result.get("n_cells", 0)
                cells_done += n
                slope_changed_total += int(result.get("slope_changed") or 0)
                index["parents"].append(
                    {
                        "parent": parent,
                        "n_cells": n,
                        "path": f"data/napier/{parent}.json",
                        "elapsed_s": round(result.get("elapsed_s", 0), 1),
                    }
                )
            else:
                failed_blocks.append(parent)
                index["failed_blocks"].append({"parent": parent, "error": result.get("error")})
                blockers.append(f"Parent {parent} failed: {result.get('error')}")
                if result.get("traceback"):
                    print(result["traceback"], flush=True)
                print(f"  FAILED {parent}: {result.get('error')}", flush=True)

            elapsed = time.time() - t0
            rate = blocks_done / elapsed if elapsed > 0 else 0
            remaining = total_blocks - blocks_done
            eta = remaining / rate if rate > 0 else float("nan")
            print(
                f"[{blocks_done}/{total_blocks}] blocks  cells={cells_done}  "
                f"elapsed={_fmt_eta(elapsed)}  eta={_fmt_eta(eta)}  last={parent}"
                + (" OK" if result.get("ok") else " FAILED"),
                flush=True,
            )
            dump_json(OUT_DIR / "index.json", index, pretty=True)

    # Delete tiles outside this build's parent set (keep index/report)
    keep = {p for p in parents}
    deleted = 0
    for fp in OUT_DIR.glob("*.json"):
        if fp.name in ("index.json",):
            continue
        if fp.stem not in keep:
            fp.unlink(missing_ok=True)
            deleted += 1
    if deleted:
        print(f"Deleted {deleted} tiles outside AOI/build set", flush=True)

    tile_bytes = sum(
        (OUT_DIR / f"{p}.json").stat().st_size
        for p in parents
        if (OUT_DIR / f"{p}.json").exists()
    )
    index["blockers"] = blockers
    index["failed_blocks"] = [{"parent": p} for p in failed_blocks]
    index["slope_mean_vs_max_changed"] = slope_changed_total
    index["tile_bytes"] = tile_bytes
    dump_json(OUT_DIR / "index.json", index, pretty=True)
    report = write_report(
        tiles,
        cfg,
        blockers,
        time.time() - t0,
        before=before,
        slope_changed=slope_changed_total,
        tile_bytes=tile_bytes,
    )
    (OUT_DIR / "BUILD_REPORT.md").write_text(report, encoding="utf-8")
    print(report)
    print(f"Wrote {len(tiles)} tiles → {OUT_DIR} ({tile_bytes/1e6:.1f} MB)", flush=True)
    print(f"Slope mean-vs-max exclusion flips: {slope_changed_total}", flush=True)
    if failed_blocks:
        print("\n=== FAILED BLOCKS ===", flush=True)
        for p in failed_blocks:
            print(f"  {p}", flush=True)
        print(f"Total failed: {len(failed_blocks)} / {total_blocks}", flush=True)
    else:
        print("No failed blocks.", flush=True)


if __name__ == "__main__":
    main()
