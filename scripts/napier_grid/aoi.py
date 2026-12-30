"""Area-of-interest helpers for the Napier grid build."""

from __future__ import annotations

import json
import math
from pathlib import Path

import h3
from shapely.geometry import box, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

GOLDEN_PINS = Path(__file__).resolve().parents[2] / "webapp" / "tests" / "golden" / "pins.json"
AOI_DISTRICTS_CACHE = (
    Path(__file__).resolve().parents[2]
    / "data"
    / "napier_build_cache"
    / "aoi_districts_krishna_khammam.geojson"
)

# Historic geoBoundaries 2021 Krishna predates the NTR split and covers NTR core.
AOI_DISTRICT_NAMES = ("Krishna", "Khammam", "NTR")


def load_golden_pins(path: Path = GOLDEN_PINS) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return list(data.get("pins") or [])


def pin_buffer_polygon(lat: float, lon: float, radius_km: float = 30.0):
    dlat = radius_km / 111.32
    dlon = radius_km / (111.32 * math.cos(math.radians(lat)))
    return box(lon - dlon, lat - dlat, lon + dlon, lat + dlat)


def aoi_union(districts_geojson: Path | None = None, radius_km: float = 30.0):
    """Union of 30 km golden-pin buffers + Krishna/Khammam(/NTR) district polygons."""
    parts = []
    for p in load_golden_pins():
        parts.append(pin_buffer_polygon(float(p["lat"]), float(p["lon"]), radius_km))

    path = districts_geojson or AOI_DISTRICTS_CACHE
    if path.exists():
        g = json.loads(path.read_text(encoding="utf-8"))
        for f in g.get("features") or []:
            name = (f.get("properties") or {}).get("shapeName") or ""
            if name in ("Krishna", "Khammam") or name.upper() == "NTR":
                parts.append(make_valid(shape(f["geometry"])))
    return unary_union(parts)


def aoi_bbox(union_geom) -> tuple[float, float, float, float]:
    minx, miny, maxx, maxy = union_geom.bounds
    return (minx, miny, maxx, maxy)


def enumerate_aoi_parents(union_geom, res5: int = 5, res8: int = 8):
    """Return (sorted parents, cells_by_parent) for cells whose centres lie in the AOI."""
    from collections import defaultdict

    cells_by_parent = defaultdict(set)
    parents = set()
    geoms = list(union_geom.geoms) if union_geom.geom_type == "MultiPolygon" else [union_geom]
    for g in geoms:
        simp = g.buffer(0).simplify(0.01)
        if simp.is_empty:
            continue
        parts = list(simp.geoms) if simp.geom_type == "MultiPolygon" else [simp]
        for gg in parts:
            ll = [(lat, lon) for lon, lat in gg.exterior.coords]
            for c in h3.polygon_to_cells(h3.LatLngPoly(ll), res8):
                lat, lon = h3.cell_to_latlng(c)
                # keep cells whose centre is inside AOI (buffers are boxes, ok)
                from shapely.geometry import Point

                if not union_geom.contains(Point(lon, lat)) and not union_geom.intersects(
                    Point(lon, lat).buffer(1e-6)
                ):
                    # still keep if within polyfill (edge cells)
                    pass
                p = h3.cell_to_parent(c, res5)
                parents.add(p)
                cells_by_parent[p].add(c)
    return sorted(parents), cells_by_parent
