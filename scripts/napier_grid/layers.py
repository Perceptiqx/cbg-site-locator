"""Layer samplers for Napier H3 cells (value + source)."""

from __future__ import annotations

import math
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import h3
import numpy as np
import planetary_computer as pc
import rasterio
from pystac_client import Client
from rasterio.enums import Resampling
from rasterio.io import MemoryFile
from rasterio.transform import from_bounds
from rasterio.warp import transform_bounds
from shapely.geometry import Point, shape
from shapely.ops import nearest_points
from shapely.strtree import STRtree

from .io_util import dump_json, haversine_km, load_json, retry_get

ACRES_PER_M2 = 1 / 4046.8564224
WC_CROPLAND = 40
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
OVERPASS = "https://ovp.dresel.systems/api-as/interpreter"
ISRIC = "https://maps.isric.org/mapserv"
CHIRPS_ERDDAP = (
    "https://coastwatch.pfeg.noaa.gov/erddap/griddap/chirps20GlobalAnnualP05.nc"
    "?precip[(2010-01-01T00:00:00Z):1:(2024-01-01T00:00:00Z)]"
    "[(19.975):1:(12.525)][(76.525):1:(84.775)]"
)
WORLDCOVER_S3 = (
    "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
    "ESA_WorldCover_10m_2021_v200_{tile}_Map.tif"
)


def worldcover_tile_id(lon: float, lat: float) -> str:
    y = int(math.floor(lat / 3) * 3)
    x = int(math.floor(lon / 3) * 3)
    return f"{'N' if y >= 0 else 'S'}{abs(y):02d}{'E' if x >= 0 else 'W'}{abs(x):03d}"


def cell_bbox(cell: str, pad_deg: float = 0.002) -> tuple[float, float, float, float]:
    b = h3.cell_to_boundary(cell)  # list of (lat, lon)
    lats = [p[0] for p in b]
    lons = [p[1] for p in b]
    return (min(lons) - pad_deg, min(lats) - pad_deg, max(lons) + pad_deg, max(lats) + pad_deg)


def parent_bbox(parent: str, pad_deg: float = 0.02) -> tuple[float, float, float, float]:
    return cell_bbox(parent, pad_deg=pad_deg)


# ---- WorldCover cropland acres -------------------------------------------------

def cropland_acres_from_window(cell: str, wc_data, wc_transform) -> tuple[float, str]:
    """Pixel count of class 40 inside the cell bbox × pixel area → acres."""
    if wc_data is None or wc_transform is None:
        return 0.0, "ESA WorldCover 10 m 2021 class 40"
    w, s, e, n = cell_bbox(cell, pad_deg=0.0)
    lat = (s + n) / 2

    def rowcol(x, y):
        c, r = ~wc_transform * (x, y)
        return int(r), int(c)

    r0, c0 = rowcol(w, n)
    r1, c1 = rowcol(e, s)
    r0, r1 = max(0, min(r0, r1)), min(wc_data.shape[0], max(r0, r1) + 1)
    c0, c1 = max(0, min(c0, c1)), min(wc_data.shape[1], max(c0, c1) + 1)
    if r1 <= r0 or c1 <= c0:
        return 0.0, "ESA WorldCover 10 m 2021 class 40"
    crop = int(np.count_nonzero(wc_data[r0:r1, c0:c1] == WC_CROPLAND))
    res_x = wc_transform.a
    res_y = -wc_transform.e
    m_per_deg_lat = 110570.0
    m_per_deg_lon = 111320.0 * math.cos(math.radians(lat))
    px_m2 = abs(res_x * m_per_deg_lon * res_y * m_per_deg_lat)
    acres = crop * px_m2 * ACRES_PER_M2
    return round(acres, 3), "ESA WorldCover 10 m 2021 class 40"


def cropland_acres_for_cell(cell: str, cache: dict) -> tuple[float, str]:
    """Fallback single-cell WorldCover read (prefer cropland_acres_from_window)."""
    w, s, e, n = cell_bbox(cell)
    lat, lon = h3.cell_to_latlng(cell)
    tile = worldcover_tile_id(lon, lat)
    url = f"/vsicurl/{WORLDCOVER_S3.format(tile=tile)}"
    if tile not in cache:
        cache[tile] = rasterio.open(url)
    ds = cache[tile]
    try:
        out_h = max(8, int((n - s) / (ds.res[1] * 3)))
        out_w = max(8, int((e - w) / (ds.res[0] * 3)))
        data = ds.read(
            1,
            window=rasterio.windows.from_bounds(w, s, e, n, ds.transform),
            out_shape=(out_h, out_w),
            resampling=Resampling.nearest,
            boundless=True,
            fill_value=0,
        )
        res_x = (e - w) / data.shape[1]
        res_y = (n - s) / data.shape[0]
    except Exception:
        window = rasterio.windows.from_bounds(w, s, e, n, ds.transform)
        data = ds.read(1, window=window, boundless=True, fill_value=0)
        res_x, res_y = ds.res
    crop = int(np.count_nonzero(data == WC_CROPLAND))
    m_per_deg_lat = 110570.0
    m_per_deg_lon = 111320.0 * math.cos(math.radians(lat))
    px_m2 = abs(res_x * m_per_deg_lon * res_y * m_per_deg_lat)
    acres = crop * px_m2 * ACRES_PER_M2
    return round(acres, 3), "ESA WorldCover 10 m 2021 class 40"


def cropland_mask_window(parent: str, cache: dict, target_m: float = 60.0):
    """Return (data, transform, crs, source) WorldCover window for a parent tile."""
    w, s, e, n = parent_bbox(parent)
    lat = (s + n) / 2
    lon = (w + e) / 2
    tile = worldcover_tile_id(lon, lat)
    url = f"/vsicurl/{WORLDCOVER_S3.format(tile=tile)}"
    if tile not in cache:
        cache[tile] = rasterio.open(url)
    ds = cache[tile]
    m_per_deg_lat = 110570.0
    m_per_deg_lon = 111320.0 * math.cos(math.radians(lat))
    out_h = max(16, int((n - s) * m_per_deg_lat / target_m))
    out_w = max(16, int((e - w) * m_per_deg_lon / target_m))
    data = ds.read(
        1,
        window=rasterio.windows.from_bounds(w, s, e, n, ds.transform),
        out_shape=(out_h, out_w),
        resampling=Resampling.nearest,
        boundless=True,
        fill_value=0,
    )
    transform = from_bounds(w, s, e, n, out_w, out_h)
    return data, transform, "ESA WorldCover 10 m 2021"


# ---- Summer green share (MODIS default; S2 optional) -------------------------

MODIS_SCALE = 0.0001
PC_MODIS_SAS = "https://planetarycomputer.microsoft.com/api/sas/v1/token/modis-13Q1-061"


def _summer_years(n: int = 3) -> list[int]:
    y = datetime.now(timezone.utc).year
    # last completed summer window ends mid-May; if before mid-May use previous
    if datetime.now(timezone.utc).month < 5 or (
        datetime.now(timezone.utc).month == 5 and datetime.now(timezone.utc).day < 16
    ):
        y -= 1
    return list(range(y - n + 1, y + 1))


def _read_with_retry(fn, *, retries: int = 2, timeout_s: float = 120.0, label: str = "raster"):
    """Run fn() with wall-clock timeout via SIGALRM and retries."""
    import signal

    last = None
    for attempt in range(retries + 1):
        class _T(Exception):
            pass

        def _alarm(_s, _f):
            raise _T(f"{label} timed out after {timeout_s}s")

        old = signal.signal(signal.SIGALRM, _alarm)
        signal.alarm(int(timeout_s))
        try:
            return fn()
        except Exception as e:
            last = e
            time.sleep(1 + attempt)
        finally:
            signal.alarm(0)
            signal.signal(signal.SIGALRM, old)
    raise RuntimeError(f"{label} failed after {retries + 1} attempts: {last}")


def summer_ndvi_stack_modis(
    parent: str, cache: dict, cache_dir: Path | None = None
) -> tuple[np.ndarray | None, Any, str]:
    """MODIS MOD13Q1 250 m NDVI — median Mar1–May15 for each of last 3 years."""
    key = f"modis:{parent}"
    if key in cache:
        return cache[key]
    w, s, e, n = parent_bbox(parent)
    if cache_dir is not None:
        npz = cache_dir / "modis" / f"{parent}.npz"
        if npz.exists():
            z = np.load(npz, allow_pickle=True)
            arr = z["ndvi"]
            transform = from_bounds(*z["bbox"], arr.shape[2], arr.shape[1])
            src = str(z["src"])
            cache[key] = (None if arr.shape[0] == 0 or not np.isfinite(arr).any() else arr, transform, src)
            return cache[key]

    catalog = cache.setdefault("_stac", Client.open(STAC, modifier=pc.sign_inplace))
    years = _summer_years(3)
    # ~250 m grid over parent (~16 km across) → ~64 px
    out_shape = (64, 64)
    transform = from_bounds(w, s, e, n, out_shape[1], out_shape[0])
    stacks = []
    used = 0

    def _one_year(year: int):
        nonlocal used
        dt = f"{year}-03-01T00:00:00Z/{year}-05-15T23:59:59Z"
        items = list(
            catalog.search(
                collections=["modis-13Q1-061"],
                bbox=[w, s, e, n],
                datetime=dt,
                max_items=20,
            ).items()
        )
        # Prefer mid-season composites; MODIS has no eo:cloud_cover consistently
        items = sorted(items, key=lambda it: it.properties.get("datetime") or "")
        ndvis = []
        for it in items:
            try:
                signed = pc.sign(it)
                href = signed.assets.get("250m_16_days_NDVI", signed.assets.get("ndvi"))
                if href is None:
                    continue
                href = href.href
                with rasterio.open(href) as ds:
                    rw, rs, re, rn = transform_bounds("EPSG:4326", ds.crs, w, s, e, n, densify_pts=21)
                    raw = ds.read(
                        1,
                        window=rasterio.windows.from_bounds(rw, rs, re, rn, ds.transform),
                        out_shape=out_shape,
                        resampling=Resampling.bilinear,
                        boundless=True,
                        fill_value=-3000,
                    ).astype("float32")
                nd = raw * MODIS_SCALE
                nd[(raw < -2000) | (raw > 10000)] = np.nan
                if np.isfinite(nd).any():
                    ndvis.append(nd)
                    used += 1
            except Exception:
                continue
        if ndvis:
            with np.errstate(all="ignore"):
                return np.nanmedian(np.stack(ndvis, axis=0), axis=0)
        return np.full(out_shape, np.nan, dtype="float32")

    for year in years:
        # Year loops use soft retries only — parent-level SIGALRM wraps the whole stack.
        last = None
        band = None
        for attempt in range(3):
            try:
                band = _one_year(year)
                break
            except Exception as e:
                last = e
                time.sleep(1 + attempt)
        if band is None:
            raise RuntimeError(f"modis-{year} failed: {last}")
        stacks.append(band)

    arr = np.stack(stacks, axis=0)
    src = f"MODIS MOD13Q1 250 m PC median NDVI Mar–May {years[0]}–{years[-1]}"
    if not used or not np.isfinite(arr).any():
        cache[key] = (None, transform, src + " (no scenes)")
    else:
        cache[key] = (arr, transform, src)
    if cache_dir is not None:
        npz = cache_dir / "modis" / f"{parent}.npz"
        npz.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(npz, ndvi=arr, bbox=np.array([w, s, e, n], dtype="float64"), src=np.array(src))
    return cache[key]


def summer_ndvi_stack_s2(
    parent: str, cache: dict, cache_dir: Path | None = None
) -> tuple[np.ndarray | None, Any, str]:
    """Sentinel-2 L2A optional path — 80 m preview, up to 4 clearest dates/season."""
    key = f"s2:{parent}"
    if key in cache:
        return cache[key]
    w, s, e, n = parent_bbox(parent)
    if cache_dir is not None:
        npz = cache_dir / "s2" / f"{parent}.npz"
        if npz.exists():
            z = np.load(npz, allow_pickle=True)
            arr = z["ndvi"]
            transform = from_bounds(*z["bbox"], arr.shape[2], arr.shape[1])
            src = str(z["src"])
            cache[key] = (None if arr.shape[0] == 0 or not np.isfinite(arr).any() else arr, transform, src)
            return cache[key]

    catalog = cache.setdefault("_stac", Client.open(STAC, modifier=pc.sign_inplace))
    years = _summer_years(3)
    # ~80 m over ~16 km parent → ~200 px; keep 96 for speed
    out_shape = (96, 96)
    transform = from_bounds(w, s, e, n, out_shape[1], out_shape[0])
    stacks = []
    used = 0

    def _one_year(year: int):
        nonlocal used
        dt = f"{year}-03-01T00:00:00Z/{year}-05-15T23:59:59Z"
        items = list(
            catalog.search(
                collections=["sentinel-2-l2a"],
                bbox=[w, s, e, n],
                datetime=dt,
                query={"eo:cloud_cover": {"lt": 40}},
                max_items=12,
            ).items()
        )
        items = sorted(items, key=lambda it: it.properties.get("eo:cloud_cover", 99))[:4]
        ndvis = []
        for it in items:
            try:
                signed = pc.sign(it)
                b04 = signed.assets["B04"].href
                b08 = signed.assets["B08"].href
                with rasterio.open(b04) as r, rasterio.open(b08) as nir:
                    rw, rs, re, rn = transform_bounds("EPSG:4326", r.crs, w, s, e, n, densify_pts=21)
                    red = r.read(
                        1,
                        window=rasterio.windows.from_bounds(rw, rs, re, rn, r.transform),
                        out_shape=out_shape,
                        resampling=Resampling.bilinear,
                        boundless=True,
                        fill_value=0,
                    ).astype("float32")
                    nw, ns, ne, nn = transform_bounds("EPSG:4326", nir.crs, w, s, e, n, densify_pts=21)
                    nir_a = nir.read(
                        1,
                        window=rasterio.windows.from_bounds(nw, ns, ne, nn, nir.transform),
                        out_shape=out_shape,
                        resampling=Resampling.bilinear,
                        boundless=True,
                        fill_value=0,
                    ).astype("float32")
                if np.nanmax(red) > 1.5:
                    red /= 10000.0
                    nir_a /= 10000.0
                nd = (nir_a - red) / np.maximum(nir_a + red, 1e-6)
                nd[(red <= 0) & (nir_a <= 0)] = np.nan
                if np.isfinite(nd).any():
                    ndvis.append(nd)
                    used += 1
            except Exception:
                continue
        if ndvis:
            with np.errstate(all="ignore"):
                return np.nanmedian(np.stack(ndvis, axis=0), axis=0)
        return np.full(out_shape, np.nan, dtype="float32")

    for year in years:
        last = None
        band = None
        for attempt in range(3):
            try:
                band = _one_year(year)
                break
            except Exception as e:
                last = e
                time.sleep(1 + attempt)
        if band is None:
            raise RuntimeError(f"s2-{year} failed: {last}")
        stacks.append(band)

    arr = np.stack(stacks, axis=0)
    src = f"Sentinel-2 L2A PC 80 m preview median NDVI Mar–May {years[0]}–{years[-1]}"
    if not used or not np.isfinite(arr).any():
        cache[key] = (None, transform, src + " (no scenes)")
    else:
        cache[key] = (arr, transform, src)
    if cache_dir is not None:
        npz = cache_dir / "s2" / f"{parent}.npz"
        npz.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(npz, ndvi=arr, bbox=np.array([w, s, e, n], dtype="float64"), src=np.array(src))
    return cache[key]


def summer_ndvi_stack(
    parent: str,
    cache: dict,
    cache_dir: Path | None = None,
    *,
    source: str = "modis",
) -> tuple[np.ndarray | None, Any, str]:
    """Default irrigation proxy: MODIS MOD13Q1; pass source='s2' for Sentinel-2 option."""
    if source == "s2":
        return summer_ndvi_stack_s2(parent, cache, cache_dir)
    return summer_ndvi_stack_modis(parent, cache, cache_dir)


def summer_green_share_for_cell(
    cell: str, wc_data, wc_transform, ndvi_stack, ndvi_transform, ndvi_src: str
) -> tuple[float | None, str]:
    if ndvi_stack is None:
        return None, ndvi_src
    w, s, e, n = cell_bbox(cell, pad_deg=0.0)

    def rowcol(transform, x, y):
        c, r = ~transform * (x, y)
        return int(r), int(c)

    r0, c0 = rowcol(wc_transform, w, n)
    r1, c1 = rowcol(wc_transform, e, s)
    r0, r1 = max(0, min(r0, r1)), min(wc_data.shape[0], max(r0, r1) + 1)
    c0, c1 = max(0, min(c0, c1)), min(wc_data.shape[1], max(c0, c1) + 1)
    if r1 <= r0 or c1 <= c0:
        return 0.0, ndvi_src

    green_years = []
    crop_n = 0
    for rr in range(r0, r1):
        for cc in range(c0, c1):
            if wc_data[rr, cc] != WC_CROPLAND:
                continue
            crop_n += 1
            x, y = wc_transform * (cc + 0.5, rr + 0.5)
            cN, rN = ~ndvi_transform * (x, y)
            rN, cN = int(rN), int(cN)
            ok = 0
            for yi in range(ndvi_stack.shape[0]):
                band = ndvi_stack[yi]
                if 0 <= rN < band.shape[0] and 0 <= cN < band.shape[1]:
                    v = band[rN, cN]
                    if np.isfinite(v) and v >= 0.40:
                        ok += 1
            green_years.append(ok)
    if crop_n == 0:
        return 0.0, ndvi_src
    share = float(sum(1 for g in green_years if g >= 2) / crop_n)
    return round(share, 4), ndvi_src


# ---- Canals (OSM) -------------------------------------------------------------

def fetch_canals(cache_dir: Path, bbox: tuple[float, float, float, float]) -> list:
    tag = "_".join(f"{x:.2f}" for x in bbox)
    path = cache_dir / f"canals_{tag}.geojson"
    # Prefer full AP+TG cache when present and bbox is the full box
    full = cache_dir / "canals_76.50_12.50_84.80_19.95.geojson"
    if path.exists() and path.stat().st_size > 100:
        return load_json(path)["features"]
    if full.exists() and path != full:
        return load_json(full)["features"]
    min_lon, min_lat, max_lon, max_lat = bbox
    features = []
    step = 1.5
    lat = min_lat
    while lat < max_lat - 1e-9:
        lon = min_lon
        nlat = min(max_lat, lat + step)
        while lon < max_lon - 1e-9:
            nlon = min(max_lon, lon + step)
            q = f'[out:json][timeout:60];way["waterway"="canal"]({lat},{lon},{nlat},{nlon});out geom;'
            from .io_util import SESSION

            for attempt in range(3):
                try:
                    resp = SESSION.post(OVERPASS, data=q, timeout=90)
                    if resp.status_code == 200:
                        for el in resp.json().get("elements", []):
                            geom = el.get("geometry") or []
                            if len(geom) < 2:
                                continue
                            coords = [[g["lon"], g["lat"]] for g in geom]
                            features.append(
                                {
                                    "type": "Feature",
                                    "properties": {
                                        "id": f"osm:way/{el['id']}",
                                        "name": (el.get("tags") or {}).get("name"),
                                    },
                                    "geometry": {"type": "LineString", "coordinates": coords},
                                }
                            )
                        break
                    time.sleep(2 ** attempt)
                except Exception:
                    time.sleep(2 ** attempt)
            lon = nlon
            time.sleep(0.3)
        lat = nlat
    dump_json(path, {"type": "FeatureCollection", "features": features}, pretty=False)
    return features


def canal_index(features: list):
    geoms = []
    for f in features:
        try:
            g = shape(f["geometry"])
            if not g.is_empty:
                geoms.append(g)
        except Exception:
            continue
    if not geoms:
        return None, []
    return STRtree(geoms), geoms


def canal_km_for_point(lat: float, lon: float, tree, geoms) -> tuple[float | None, str]:
    if tree is None:
        return None, "OSM waterway=canal (none fetched)"
    p = Point(lon, lat)
    # query nearest among candidates in a generous envelope
    idxs = tree.query(p.buffer(0.2))  # ~20 km
    if len(idxs) == 0:
        idxs = range(min(len(geoms), 50))
    best = None
    for i in idxs:
        g = geoms[int(i)]
        np1, np2 = nearest_points(p, g)
        d = haversine_km(lat, lon, np2.y, np2.x)
        if best is None or d < best:
            best = d
    return (round(best, 3) if best is not None else None), "OSM waterway=canal"


# ---- Groundwater --------------------------------------------------------------

def load_gw_pack(repo: Path):
    from shapely.validation import make_valid

    pack = load_json(repo / "data" / "gw_category_ap_tg.json")
    mandals = load_json(repo / "data" / "mandals_ap_tg.geojson")
    units = {}
    for u in pack.get("units", []):
        units[(u.get("mandal"), u.get("state"))] = u
        units.setdefault(u.get("mandal"), u)
    shapes = []
    meta = []
    for f in mandals.get("features", []):
        try:
            g = make_valid(shape(f["geometry"]))
            if g.is_empty:
                continue
            shapes.append(g)
            meta.append(f["properties"])
        except Exception:
            continue
    return pack, STRtree(shapes), shapes, meta, units


def gw_at(lon: float, lat: float, tree, shapes, meta, units) -> tuple[str | None, str | None, str | None, str | None, bool, str]:
    """Return (category, district, state, mandal, saline, source).

    District/mandal from this helper are legacy; prefer admin_at() for place names.
    """
    p = Point(lon, lat)
    hits = tree.query(p)
    props = None
    for i in hits:
        if shapes[int(i)].contains(p):
            props = meta[int(i)]
            break
    if not props:
        return None, None, None, None, False, "data/gw_category_ap_tg.json"
    mandal = props.get("name")
    state = props.get("state")
    key = (mandal, state)
    row = units.get(key) or units.get(mandal)
    if not row:
        return None, props.get("district"), state, mandal, False, "data/gw_category_ap_tg.json"
    district = row.get("district") or props.get("district")
    return (
        row.get("category"),
        district,
        row.get("state") or state,
        mandal,
        (row.get("category") or "").lower() == "saline",
        "data/gw_category_ap_tg.json (CGWB GWRA-2025)",
    )


def load_admin_indexes(repo: Path):
    """Point-in-polygon indexes for mandals (ADM3) and districts (ADM2)."""
    from shapely.validation import make_valid

    mandals = load_json(repo / "data" / "mandals_ap_tg.geojson")
    districts_path = repo / "data" / "districts_ap_tg.geojson"
    if not districts_path.exists():
        raise FileNotFoundError(f"Missing {districts_path} — filter geoBoundaries ADM2 to AP+TG first")
    districts = load_json(districts_path)

    m_shapes, m_meta = [], []
    for f in mandals.get("features", []):
        try:
            g = make_valid(shape(f["geometry"]))
            if g.is_empty:
                continue
            m_shapes.append(g)
            m_meta.append(f["properties"])
        except Exception:
            continue

    d_shapes, d_meta = [], []
    for f in districts.get("features", []):
        try:
            g = make_valid(shape(f["geometry"]))
            if g.is_empty:
                continue
            d_shapes.append(g)
            d_meta.append(f["properties"])
        except Exception:
            continue

    return {
        "mandal_tree": STRtree(m_shapes) if m_shapes else None,
        "mandal_shapes": m_shapes,
        "mandal_meta": m_meta,
        "district_tree": STRtree(d_shapes) if d_shapes else None,
        "district_shapes": d_shapes,
        "district_meta": d_meta,
    }


def _pip_props(lon: float, lat: float, tree, shapes, meta, *, pad_deg: float = 0.08) -> dict | None:
    """Point-in-polygon with a nearest fallback for simplified ADM edges / AOI spill."""
    if tree is None:
        return None
    p = Point(lon, lat)
    for i in tree.query(p):
        if shapes[int(i)].contains(p) or shapes[int(i)].intersects(p):
            return meta[int(i)]
    best_i, best_d = None, None
    for i in tree.query(p.buffer(pad_deg)):
        d = shapes[int(i)].distance(p)
        if best_d is None or d < best_d:
            best_d, best_i = d, int(i)
    if best_i is not None and best_d is not None and best_d <= pad_deg:
        return meta[best_i]
    return None


def admin_at(lon: float, lat: float, admin: dict) -> tuple[str | None, str | None, str | None, str]:
    """Return (district, mandal, state, source) from district + mandal polygons."""
    m = _pip_props(lon, lat, admin.get("mandal_tree"), admin.get("mandal_shapes"), admin.get("mandal_meta"))
    d = _pip_props(lon, lat, admin.get("district_tree"), admin.get("district_shapes"), admin.get("district_meta"))
    # Absolute nearest district within ~55 km for offshore / border AOI cells
    if d is None and admin.get("district_shapes"):
        p = Point(lon, lat)
        best_i, best_d = None, None
        tree = admin.get("district_tree")
        shapes = admin["district_shapes"]
        meta = admin["district_meta"]
        cand = tree.query(p.buffer(0.5)) if tree is not None else range(len(shapes))
        for i in cand:
            dist = shapes[int(i)].distance(p)
            if best_d is None or dist < best_d:
                best_d, best_i = dist, int(i)
        if best_i is not None and best_d is not None and best_d <= 0.5:
            d = meta[best_i]
    mandal = (m or {}).get("name")
    state = (m or {}).get("state")
    district = (d or {}).get("shapeName")
    if district and mandal and district == mandal:
        district = (d or {}).get("shapeName")
    return (
        district,
        mandal,
        state,
        "data/districts_ap_tg.geojson + data/mandals_ap_tg.geojson",
    )


def fetch_aquaculture(cache_dir: Path, bbox: tuple[float, float, float, float]) -> list:
    """OSM aquaculture / salt-pan polygons for salinity exclusion."""
    tag = "_".join(f"{x:.2f}" for x in bbox)
    path = cache_dir / f"aquaculture_{tag}.geojson"
    full = cache_dir / "aquaculture_76.50_12.50_84.80_19.95.geojson"
    if path.exists() and path.stat().st_size > 50:
        return load_json(path)["features"]
    if full.exists() and path != full:
        return load_json(full)["features"]
    min_lon, min_lat, max_lon, max_lat = bbox
    features = []
    step = 2.0
    lat = min_lat
    while lat < max_lat - 1e-9:
        lon = min_lon
        nlat = min(max_lat, lat + step)
        while lon < max_lon - 1e-9:
            nlon = min(max_lon, lon + step)
            q = (
                f'[out:json][timeout:60];('
                f'way["landuse"="aquaculture"]({lat},{lon},{nlat},{nlon});'
                f'way["landuse"="salt_pond"]({lat},{lon},{nlat},{nlon});'
                f'way["natural"="salt_pond"]({lat},{lon},{nlat},{nlon});'
                f'relation["landuse"="aquaculture"]({lat},{lon},{nlat},{nlon});'
                f');out geom;'
            )
            from .io_util import SESSION

            for attempt in range(3):
                try:
                    resp = SESSION.post(OVERPASS, data=q, timeout=90)
                    if resp.ok:
                        for el in resp.json().get("elements") or []:
                            coords = el.get("geometry") or []
                            if len(coords) < 3:
                                continue
                            ring = [(c["lon"], c["lat"]) for c in coords]
                            if ring[0] != ring[-1]:
                                ring.append(ring[0])
                            features.append(
                                {
                                    "type": "Feature",
                                    "properties": {
                                        "osm_id": el.get("id"),
                                        "tags": el.get("tags") or {},
                                    },
                                    "geometry": {"type": "Polygon", "coordinates": [ring]},
                                }
                            )
                        break
                except Exception:
                    time.sleep(1 + attempt)
            lon = nlon
        lat = nlat
    dump_json(path, {"type": "FeatureCollection", "features": features})
    return features


def aquaculture_index(features: list):
    geoms = []
    for f in features:
        try:
            g = shape(f["geometry"])
            if not g.is_empty:
                geoms.append(g)
        except Exception:
            continue
    if not geoms:
        return None, []
    return STRtree(geoms), geoms


def aquaculture_or_saltpan_at(lat: float, lon: float, tree, geoms, cell: str | None = None) -> bool:
    """True if cell centre (or cell bbox) intersects OSM aquaculture / salt pan."""
    if tree is None:
        return False
    if cell:
        w, s, e, n = cell_bbox(cell, pad_deg=0.0)
        from shapely.geometry import box

        probe = box(w, s, e, n)
    else:
        probe = Point(lon, lat).buffer(0.002)
    for i in tree.query(probe):
        if geoms[int(i)].intersects(probe):
            return True
    return False


def worldcover_aquaculture_hint(cell: str, wc_data, wc_transform) -> bool:
    """WorldCover has no aquaculture class; treat dense permanent water + bare as salt-pan hint only when cropland=0 elsewhere."""
    # Kept for API completeness — primary signal is OSM. Return False here.
    return False


def fetch_wells(cache_dir: Path) -> list[dict]:
    path = cache_dir / "wells_aptg.json"
    if path.exists():
        return load_json(path)
    wells = []
    # APWRIMS
    try:
        body = {
            "pEUUID": "6f86292b-dd9a-4987-bb8f-c3940263b349",
            "pUUID": "6f86292b-dd9a-4987-bb8f-c3940263b349",
            "pType": "STATE",
            "cType": "GROUNDWATER",
            "src": "MERGED_DWLR",
            "format": "HOURLY",
            "sDate": str(int(time.time() * 1000) - 30 * 86400000),
            "eDate": str(int(time.time() * 1000)),
            "aggr": "LATEST",
            "includeAllLoc": True,
        }
        from .io_util import SESSION

        r = SESSION.post(
            "https://apwrims2.0.vassarlabs.com/iot/api/groundwater/lastknown/aggregated",
            json=body,
            timeout=60,
        )
        if r.ok:
            for x in r.json():
                if x.get("lat") and x.get("lng") and isinstance(x.get("cl"), (int, float)):
                    if -1 <= x["cl"] <= 150:
                        wells.append(
                            {
                                "lat": x["lat"],
                                "lon": x["lng"],
                                "depth_m": float(x["cl"]),
                                "source": "APWRIMS",
                                "name": x.get("name"),
                            }
                        )
    except Exception:
        pass
    dump_json(path, wells)
    return wells


def well_index(wells: list[dict]):
    if not wells:
        return None, []
    pts = [Point(w["lon"], w["lat"]) for w in wells]
    return STRtree(pts), wells


def nearest_well_depth(lat: float, lon: float, tree, wells) -> tuple[float | None, str]:
    if tree is None:
        return None, "No monitoring wells cached"
    p = Point(lon, lat)
    idxs = tree.query(p.buffer(0.25))
    best = None
    best_d = None
    for i in idxs:
        w = wells[int(i)]
        d = haversine_km(lat, lon, w["lat"], w["lon"])
        if best_d is None or d < best_d:
            best_d = d
            best = w
    if best is None:
        # brute limited
        for w in wells[:5000]:
            d = haversine_km(lat, lon, w["lat"], w["lon"])
            if best_d is None or d < best_d:
                best_d = d
                best = w
    if best is None or best_d is None or best_d > 40:
        return None, "Nearest CGWB/APWRIMS well (>40 km or none)"
    return round(best["depth_m"], 2), f"{best.get('source', 'well')} ({best_d:.1f} km)"


# ---- SoilGrids via ISRIC WCS --------------------------------------------------

def soilgrids_window(parent: str, cache: dict, layer: str) -> tuple[np.ndarray | None, Any, str]:
    """layer in phh2o|clay|sand; returns values already in physical units (pH, %)."""
    key = f"soil:{layer}:{parent}"
    if key in cache:
        return cache[key]
    w, s, e, n = parent_bbox(parent)
    # 0–5 + 5–15 + 15–30 mean approximated by 0–5 and 5–15 and 15–30 fetches → use 0-5 + note 0–30
    # Spec asks 0–30 cm: average three depths when available.
    depths = ["0-5cm", "5-15cm", "15-30cm"]
    arrays = []
    transform = None
    for depth in depths:
        cov = f"{layer}_{depth}_mean"
        map_name = {"phh2o": "phh2o", "clay": "clay", "sand": "sand"}[layer]
        q = (
            f"{ISRIC}?map=/map/{map_name}.map&SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage"
            f"&COVERAGEID={cov}&FORMAT=GEOTIFF_INT16"
            f"&SUBSETTINGCRS=http://www.opengis.net/def/crs/EPSG/0/4326"
            f"&OUTPUTCRS=http://www.opengis.net/def/crs/EPSG/0/4326"
            f"&SUBSET=X({w},{e})&SUBSET=Y({s},{n})"
        )
        try:
            r = retry_get(q, timeout=90)
            if not r.ok or b"TIFF" not in r.content[:64] and r.content[:2] != b"II" and r.content[:2] != b"MM":
                # some servers return tiff without text magic early; try open anyway
                pass
            with MemoryFile(r.content) as mem, mem.open() as ds:
                data = ds.read(1).astype("float32")
                nodata = ds.nodata if ds.nodata is not None else -32768
                data[data == nodata] = np.nan
                data[data <= -9999] = np.nan
                if layer == "phh2o":
                    data = data / 10.0
                else:
                    # clay/sand stored as g/kg → %
                    data = data / 10.0
                arrays.append(data)
                transform = ds.transform
        except Exception:
            continue
    if not arrays:
        cache[key] = (None, None, f"SoilGrids 250 m {layer} (unavailable)")
        return cache[key]
    # resample to common shape
    h = min(a.shape[0] for a in arrays)
    w_ = min(a.shape[1] for a in arrays)
    stacked = np.stack([a[:h, :w_] for a in arrays], axis=0)
    mean = np.nanmean(stacked, axis=0)
    src = f"SoilGrids 250 m {layer} 0–30 cm mean"
    cache[key] = (mean, transform, src)
    return cache[key]


def sample_raster(data, transform, lon: float, lat: float) -> float | None:
    if data is None or transform is None:
        return None
    c, r = ~transform * (lon, lat)
    r, c = int(r), int(c)
    if 0 <= r < data.shape[0] and 0 <= c < data.shape[1]:
        v = data[r, c]
        return None if not np.isfinite(v) else float(v)
    return None


# ---- Slope from Copernicus DEM -----------------------------------------------

def dem_url(lon: float, lat: float) -> str:
    la, lo = math.floor(lat), math.floor(lon)
    ns = "N" if la >= 0 else "S"
    ew = "E" if lo >= 0 else "W"
    tid = f"Copernicus_DSM_COG_10_{ns}{abs(la):02d}_00_{ew}{abs(lo):03d}_00_DEM"
    return f"https://copernicus-dem-30m.s3.amazonaws.com/{tid}/{tid}.tif"


def slope_grid_for_parent(parent: str, cache: dict) -> tuple[np.ndarray | None, Any, str]:
    """DEM elevation → slope % grid for a parent tile (one read)."""
    key = f"slope:{parent}"
    if key in cache:
        return cache[key]
    w, s, e, n = parent_bbox(parent)
    lat, lon = (s + n) / 2, (w + e) / 2
    url = f"/vsicurl/{dem_url(lon, lat)}"
    if url not in cache:
        try:
            cache[url] = rasterio.open(url)
        except Exception:
            cache[key] = (None, None, "Copernicus DEM 30 m (tile missing)")
            return cache[key]
    ds = cache[url]
    try:
        # Parent may straddle DEM tiles; read what we can from the centre tile
        data = ds.read(
            1,
            window=rasterio.windows.from_bounds(w, s, e, n, ds.transform),
            out_shape=(64, 64),
            resampling=Resampling.bilinear,
            boundless=True,
            fill_value=ds.nodata or -32767,
        ).astype("float32")
        nodata = ds.nodata if ds.nodata is not None else -32767
        data[data == nodata] = np.nan
        m_per_deg_lat = 110570.0
        m_per_deg_lon = 111320.0 * math.cos(math.radians(lat))
        dy = (n - s) / data.shape[0] * m_per_deg_lat
        dx = (e - w) / data.shape[1] * m_per_deg_lon
        gy, gx = np.gradient(data, dy, dx)
        slope = np.sqrt(gx**2 + gy**2) * 100.0
        transform = from_bounds(w, s, e, n, slope.shape[1], slope.shape[0])
        cache[key] = (slope, transform, "Copernicus DEM 30 m")
        return cache[key]
    except Exception:
        cache[key] = (None, None, "Copernicus DEM 30 m (read failed)")
        return cache[key]


def slope_pct_for_cell(cell: str, cache: dict) -> tuple[float | None, str]:
    """Cell-mean slope % from the parent DEM grid."""
    parent = h3.cell_to_parent(cell, 5)
    grid, transform, src = slope_grid_for_parent(parent, cache)
    v = mean_raster_in_cell(grid, transform, cell)
    if v is None:
        lat, lon = h3.cell_to_latlng(cell)
        v = sample_raster(grid, transform, lon, lat)
    return (None if v is None else round(v, 2)), src + " cell mean"


# ---- JRC GSW occurrence -------------------------------------------------------

def gsw_grid_for_parent(parent: str, cache: dict) -> tuple[np.ndarray | None, Any, str]:
    """JRC occurrence window for a parent (one STAC + read)."""
    key = f"gswgrid:{parent}"
    if key in cache:
        return cache[key]
    w, s, e, n = parent_bbox(parent)
    lat, lon = (s + n) / 2, (w + e) / 2
    catalog = cache.setdefault("_stac", Client.open(STAC, modifier=pc.sign_inplace))
    ds_key = f"gsw:{worldcover_tile_id(lon, lat)}"
    if ds_key not in cache:
        try:
            items = list(
                catalog.search(
                    collections=["jrc-gsw"],
                    bbox=[lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05],
                    max_items=1,
                ).items()
            )
            if not items:
                cache[ds_key] = None
            else:
                signed = pc.sign(items[0])
                cache[ds_key] = rasterio.open(signed.assets["occurrence"].href)
        except Exception:
            cache[ds_key] = None
    ds = cache[ds_key]
    if ds is None:
        cache[key] = (None, None, "JRC Global Surface Water occurrence")
        return cache[key]
    try:
        # ~60 m over a ~16 km parent — keep high-occurrence lake/pond pixels
        data = ds.read(
            1,
            window=rasterio.windows.from_bounds(w, s, e, n, ds.transform),
            out_shape=(256, 256),
            resampling=Resampling.nearest,
            boundless=True,
            fill_value=0,
        ).astype("float32")
        data[(data < 0) | (data > 100)] = np.nan
        transform = from_bounds(w, s, e, n, data.shape[1], data.shape[0])
        cache[key] = (data, transform, "JRC Global Surface Water occurrence")
        return cache[key]
    except Exception:
        cache[key] = (None, None, "JRC Global Surface Water occurrence")
        return cache[key]


def _cell_window(grid, transform, cell: str):
    """Return (window ndarray, ok) for the cell bbox inside a parent grid."""
    if grid is None or transform is None:
        return None, False
    w, s, e, n = cell_bbox(cell, pad_deg=0.0)

    def rowcol(x, y):
        c, r = ~transform * (x, y)
        return int(r), int(c)

    r0, c0 = rowcol(w, n)
    r1, c1 = rowcol(e, s)
    r0, r1 = max(0, min(r0, r1)), min(grid.shape[0], max(r0, r1) + 1)
    c0, c1 = max(0, min(c0, c1)), min(grid.shape[1], max(c0, c1) + 1)
    if r1 <= r0 or c1 <= c0:
        return None, False
    return grid[r0:r1, c0:c1], True


def mean_raster_in_cell(grid, transform, cell: str) -> float | None:
    win, ok = _cell_window(grid, transform, cell)
    if not ok or win is None or not np.isfinite(win).any():
        return None
    return float(np.nanmean(win))


def max_raster_in_cell(grid, transform, cell: str) -> float | None:
    win, ok = _cell_window(grid, transform, cell)
    if not ok or win is None or not np.isfinite(win).any():
        return None
    return float(np.nanmax(win))


def standing_water_share_for_cell(
    cell: str,
    gsw_a,
    gsw_t,
    *,
    occurrence_gte: float = 50.0,
    wc_data=None,
    wc_transform=None,
) -> tuple[float | None, float | None, str]:
    """Share of cell that is standing water: GSW≥threshold and/or WorldCover water/wetland."""
    src = "JRC GSW ≥50% share + ESA WorldCover water/wetland"
    gsw_share = 0.0
    mean_occ = None
    win, ok = _cell_window(gsw_a, gsw_t, cell)
    if ok and win is not None:
        finite = win[np.isfinite(win)]
        if finite.size:
            gsw_share = float(np.count_nonzero(finite >= occurrence_gte) / finite.size)
            mean_occ = float(np.mean(finite))
    wc_share = worldcover_water_share(cell, wc_data, wc_transform) if wc_data is not None else 0.0
    share = max(gsw_share, wc_share)
    return round(share, 4), (None if mean_occ is None else round(mean_occ, 2)), src


def gsw_occurrence_for_cell(cell: str, cache: dict) -> tuple[float | None, str]:
    """Mean JRC occurrence inside the cell (legacy helper)."""
    lat, lon = h3.cell_to_latlng(cell)
    parent = h3.cell_to_parent(cell, 5)
    grid, transform, src = gsw_grid_for_parent(parent, cache)
    v = mean_raster_in_cell(grid, transform, cell)
    if v is None:
        v = sample_raster(grid, transform, lon, lat)
    return (None if v is None else round(v, 2)), src


def worldcover_water_share(cell: str, wc_data, wc_transform) -> float:
    """Share of WorldCover water (80) + wetland (90) pixels in the cell."""
    if wc_data is None or wc_transform is None:
        return 0.0
    w, s, e, n = cell_bbox(cell, pad_deg=0.0)

    def rowcol(x, y):
        c, r = ~wc_transform * (x, y)
        return int(r), int(c)

    r0, c0 = rowcol(w, n)
    r1, c1 = rowcol(e, s)
    r0, r1 = max(0, min(r0, r1)), min(wc_data.shape[0], max(r0, r1) + 1)
    c0, c1 = max(0, min(c0, c1)), min(wc_data.shape[1], max(c0, c1) + 1)
    if r1 <= r0 or c1 <= c0:
        return 0.0
    win = wc_data[r0:r1, c0:c1]
    if win.size == 0:
        return 0.0
    wet = np.count_nonzero((win == 80) | (win == 90))
    return float(wet / win.size)


# ---- CHIRPS rain --------------------------------------------------------------

def load_chirps(cache_dir: Path):
    path = cache_dir / "chirps_annual_mean_aptg.tif"
    if not path.exists():
        r = retry_get(CHIRPS_ERDDAP.replace(".nc?", ".nc?"), timeout=180)
        # download nc then write mean geotiff
        nc_path = cache_dir / "chirps_subset.nc"
        nc_path.write_bytes(r.content)
        import netCDF4

        ds = netCDF4.Dataset(nc_path)
        precip = np.ma.filled(np.ma.mean(ds["precip"][:], axis=0), np.nan).astype("float32")
        lats = ds["latitude"][:]
        lons = ds["longitude"][:]
        # lats are descending in ERDDAP subset
        transform = from_bounds(
            float(lons.min()) - 0.025,
            float(lats.min()) - 0.025,
            float(lons.max()) + 0.025,
            float(lats.max()) + 0.025,
            precip.shape[1],
            precip.shape[0],
        )
        with rasterio.open(
            path,
            "w",
            driver="GTiff",
            height=precip.shape[0],
            width=precip.shape[1],
            count=1,
            dtype="float32",
            crs="EPSG:4326",
            transform=transform,
            compress="lzw",
        ) as out:
            out.write(precip, 1)
    ds = rasterio.open(path)
    return ds, "CHIRPS v2.0 long-term annual mean (NOAA ERDDAP 2010–2024)"


def rain_mm_for_point(lat: float, lon: float, ds, src: str) -> tuple[float | None, str]:
    try:
        v = list(ds.sample([(lon, lat)]))[0][0]
        if not np.isfinite(v) or v < 0 or v > 6000:
            return None, src
        return round(float(v), 1), src
    except Exception:
        return None, src


# ---- Villages (OSM places) ----------------------------------------------------

def fetch_places(cache_dir: Path, bbox: tuple[float, float, float, float]) -> list:
    tag = "_".join(f"{x:.2f}" for x in bbox)
    path = cache_dir / f"places_{tag}.geojson"
    full = cache_dir / "places_76.50_12.50_84.80_19.95.geojson"
    if path.exists() and path.stat().st_size > 100:
        return load_json(path)["features"]
    if full.exists() and path != full:
        return load_json(full)["features"]
    min_lon, min_lat, max_lon, max_lat = bbox
    features = []
    step = 1.5
    from .io_util import SESSION

    lat = min_lat
    while lat < max_lat - 1e-9:
        lon = min_lon
        nlat = min(max_lat, lat + step)
        while lon < max_lon - 1e-9:
            nlon = min(max_lon, lon + step)
            q = (
                f'[out:json][timeout:60];node({lat},{lon},{nlat},{nlon})'
                f'[place~"^(city|town|village|hamlet)$"];out body;'
            )
            for attempt in range(3):
                try:
                    resp = SESSION.post(OVERPASS, data=q, timeout=90)
                    if resp.status_code == 200:
                        for el in resp.json().get("elements", []):
                            tags = el.get("tags") or {}
                            features.append(
                                {
                                    "type": "Feature",
                                    "properties": {
                                        "id": f"osm:node/{el['id']}",
                                        "name": tags.get("name") or tags.get("name:en"),
                                        "place": tags.get("place"),
                                        "population": tags.get("population"),
                                        "census": tags.get("population:date") or tags.get("source"),
                                    },
                                    "geometry": {
                                        "type": "Point",
                                        "coordinates": [el["lon"], el["lat"]],
                                    },
                                }
                            )
                        break
                    time.sleep(2 ** attempt)
                except Exception:
                    time.sleep(2 ** attempt)
            lon = nlon
            time.sleep(0.25)
        lat = nlat
    dump_json(path, {"type": "FeatureCollection", "features": features})
    return features


def places_index(features: list):
    pts, meta = [], []
    for f in features:
        try:
            lon, lat = f["geometry"]["coordinates"]
            pts.append(Point(lon, lat))
            props = dict(f["properties"] or {})
            props["_coords"] = [lon, lat]
            meta.append(props)
        except Exception:
            continue
    if not pts:
        return None, []
    return STRtree(pts), meta


def nearest_village(lat: float, lon: float, tree, meta) -> tuple[dict | None, str]:
    if tree is None:
        return None, "OSM place"
    p = Point(lon, lat)
    idxs = tree.query(p.buffer(0.15))
    best = None
    best_d = None
    for i in idxs:
        m = meta[int(i)]
        # recover coords from buffer query — store in meta
        # We need coords: re-query via properties only; attach during index build
        coords = m.get("_coords")
        if not coords:
            continue
        d = haversine_km(lat, lon, coords[1], coords[0])
        if best_d is None or d < best_d:
            best_d = d
            best = m
    if not best:
        return None, "OSM place"
    return {
        "name": best.get("name"),
        "id": best.get("id"),
        "place": best.get("place"),
        "population": best.get("population"),
        "km": round(best_d, 3) if best_d is not None else None,
    }, "OSM place (Census 2011 population tag when present)"
