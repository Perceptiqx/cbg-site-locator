#!/usr/bin/env python3
"""Filter Geofabrik southern-zone PBF into osm_infra_{ap,tg}.geojson (Model 8.5.2)."""
from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import osmium

STATE_BBOX = {
    "AP": (76.55, 12.55, 84.85, 19.25),
    "TG": (77.15, 15.75, 81.85, 19.95),
}
GEOFABRIK = "https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf"


def in_box(lon: float, lat: float, box) -> bool:
    w, s, e, n = box
    return w <= lon <= e and s <= lat <= n


def states_for(lon: float, lat: float) -> list[str]:
    out = []
    for st, box in STATE_BBOX.items():
        if in_box(lon, lat, box):
            out.append(st)
    return out or ["AP"]


def kv_list(raw: str) -> list[float]:
    vals = []
    for part in (raw or "").replace(",", ";").split(";"):
        part = part.strip()
        if not part:
            continue
        try:
            v = float(part)
        except ValueError:
            continue
        if v >= 1000:
            v /= 1000.0
        if 0 < v <= 765:
            vals.append(v)
    return vals


class Handler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.features = {"AP": [], "TG": []}
        self.seen = set()

    def _add(self, osm_id: str, lon: float, lat: float, geometry: dict, props: dict):
        if osm_id in self.seen:
            return
        self.seen.add(osm_id)
        feat = {"type": "Feature", "geometry": geometry, "properties": props}
        for st in states_for(lon, lat):
            self.features[st].append(feat)

    def node(self, n):
        tags = n.tags
        if "power" in tags and tags["power"] == "substation":
            if not n.location.valid():
                return
            lon, lat = n.location.lon, n.location.lat
            volts = kv_list(tags.get("voltage", ""))
            self._add(
                f"node/{n.id}",
                lon,
                lat,
                {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                {
                    "layer": "power",
                    "kind": "substation",
                    "power": "substation",
                    "name": tags.get("name") or tags.get("operator") or "",
                    "voltage": tags.get("voltage", ""),
                    "voltage_kv": max(volts) if volts else None,
                    "voltages_kv": volts,
                    "operator": tags.get("operator", ""),
                    "osm_id": f"node/{n.id}",
                },
            )

    def way(self, w):
        tags = w.tags
        coords = []
        try:
            for node in w.nodes:
                if node.location.valid():
                    coords.append([round(node.location.lon, 6), round(node.location.lat, 6)])
        except osmium.InvalidLocationError:
            return
        if len(coords) < 1:
            return
        lon, lat = coords[len(coords) // 2]

        if tags.get("power") in ("line", "minor_line", "cable"):
            if not tags.get("voltage"):
                return
            volts = kv_list(tags.get("voltage", ""))
            geom = {"type": "LineString", "coordinates": coords} if len(coords) > 1 else {"type": "Point", "coordinates": coords[0]}
            self._add(
                f"way/{w.id}",
                lon,
                lat,
                geom,
                {
                    "layer": "power",
                    "kind": tags["power"],
                    "power": tags["power"],
                    "name": tags.get("name") or tags.get("ref") or "",
                    "voltage": tags.get("voltage", ""),
                    "voltage_kv": max(volts) if volts else None,
                    "voltages_kv": volts,
                    "operator": tags.get("operator", ""),
                    "osm_id": f"way/{w.id}",
                },
            )
            return

        if tags.get("power") == "substation":
            volts = kv_list(tags.get("voltage", ""))
            self._add(
                f"way/{w.id}",
                lon,
                lat,
                {"type": "Point", "coordinates": [lon, lat]},
                {
                    "layer": "power",
                    "kind": "substation",
                    "power": "substation",
                    "name": tags.get("name") or tags.get("operator") or "",
                    "voltage": tags.get("voltage", ""),
                    "voltage_kv": max(volts) if volts else None,
                    "voltages_kv": volts,
                    "operator": tags.get("operator", ""),
                    "osm_id": f"way/{w.id}",
                },
            )
            return

        if tags.get("highway") in ("motorway", "trunk", "primary", "secondary", "tertiary") and len(coords) > 1:
            self._add(
                f"way/{w.id}",
                lon,
                lat,
                {"type": "LineString", "coordinates": coords},
                {
                    "layer": "roads",
                    "kind": tags["highway"],
                    "highway": tags["highway"],
                    "class": tags["highway"],
                    "name": tags.get("name", ""),
                    "ref": tags.get("ref", ""),
                    "osm_id": f"way/{w.id}",
                },
            )
            return

        waterway = tags.get("waterway")
        water = tags.get("water")
        natural = tags.get("natural")
        if waterway in ("river", "canal", "stream") or natural == "water" or water in (
            "reservoir",
            "basin",
            "pond",
            "lake",
            "tank",
        ):
            closed = len(coords) > 3 and coords[0] == coords[-1]
            impounded = water in ("reservoir", "basin", "pond", "tank") or waterway in ("reservoir", "basin")
            if closed and (natural == "water" or water or impounded):
                geom = {"type": "Polygon", "coordinates": [coords]}
            elif len(coords) > 1:
                geom = {"type": "LineString", "coordinates": coords}
            else:
                geom = {"type": "Point", "coordinates": coords[0]}
            kind = waterway or water or ("water" if natural == "water" else "water")
            self._add(
                f"way/{w.id}",
                lon,
                lat,
                geom,
                {
                    "layer": "water",
                    "kind": kind,
                    "waterway": waterway,
                    "water": water,
                    "natural": natural,
                    "impounded": bool(impounded),
                    "name": tags.get("name", ""),
                    "osm_id": f"way/{w.id}",
                },
            )


def write_fc(state: str, features: list, out_dir: Path):
    import gzip

    fc = {
        "type": "FeatureCollection",
        "asOf": datetime.now(timezone.utc).isoformat(),
        "snapshotDate": datetime.now(timezone.utc).date().isoformat(),
        "source": "Geofabrik southern-zone OSM extract (filtered)",
        "sourceUrl": GEOFABRIK,
        "state": state,
        "filter": [
            "power=substation",
            "power=line|minor_line|cable (voltage tagged)",
            "waterway river/canal",
            "water reservoir/basin/tank",
            "highway motorway–secondary",
        ],
        "notes": ["power=plant excluded", "Model 8.5.2 weekly snapshot", "Ships as .geojson.gz"],
        "features": features,
    }
    raw = json.dumps(fc, separators=(",", ":")) + "\n"
    gz_path = out_dir / f"osm_infra_{state.lower()}.geojson.gz"
    with gzip.open(gz_path, "wt", compresslevel=9) as fh:
        fh.write(raw)
    meta = {
        "asOf": fc["asOf"],
        "snapshotDate": fc["snapshotDate"],
        "source": fc["source"],
        "sourceUrl": fc["sourceUrl"],
        "state": state,
        "count": len(features),
        "file": gz_path.name,
        "notes": fc["notes"],
    }
    (out_dir / f"osm_infra_{state.lower()}.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(f"Wrote {gz_path} ({len(features)} features, {gz_path.stat().st_size / 1e6:.1f} MB)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pbf", required=True)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    h = Handler()
    # locations=True needed for way node coords
    h.apply_file(args.pbf, locations=True)
    for st in ("AP", "TG"):
        write_fc(st, h.features[st], out_dir)


if __name__ == "__main__":
    main()
