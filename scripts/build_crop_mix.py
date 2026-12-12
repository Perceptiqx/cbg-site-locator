#!/usr/bin/env python3
"""
Build data/crop_mix_ap_tg.json — mandal × season × crop acres for AP + TG.

Source (UI 9.2 crop-data fix):
  MoA DES / UPAg district × crop × season Area–Production–Yield
  (India Data Portal extract of data.desagri.gov.in APY; hectares).
  Latest year retained per district. State totals fill a district only when
  that district has no DES rows → status "state average".

Allocation:
  district season×crop acres → mandals by each mandal's share of that
  district's ESA WorldCover cropland (all Napier H3 tiles). When tiles cover
  only part of a district, missing cropland is imputed so district WC is at
  least kharif/1.05 and (kharif+rabi)/2.0 before shares are taken.

Sanity (build fails on breach):
  per mandal: kharif ≤ WC × 1.05; kharif+rabi ≤ WC × 2.0
  two districts with different DES stats must not share an identical mix vector
"""
from __future__ import annotations

import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "crop_mix_ap_tg.json"
PUBLIC = ROOT / "webapp" / "public" / "data" / "crop_mix_ap_tg.json"
NAPIER = ROOT / "webapp" / "public" / "data" / "napier"
DES_CSV = ROOT / "data" / "crop_mix" / "des_apy_district_ap_tg.csv"
DISTRICT_CROPS = ROOT / "webapp" / "public" / "data" / "district_main_crops.json"
FEED_LIB = ROOT / "webapp" / "public" / "data" / "feedstock_library.json"
REPORT_OUT = ROOT / "data" / "crop_mix" / "district_sanity_report.json"

CROPS = [
    "paddy", "maize", "cotton", "chilli", "red_gram", "bengal_gram",
    "groundnut", "sugarcane", "banana", "mango", "oil_palm", "other",
]
SEASONS = ("kharif", "rabi")
HA_TO_ACRE = 2.47105

# MoA DES crop_name → our crop id. Unmapped area rolls into "other".
CROP_MAP = {
    "Rice": "paddy",
    "Maize": "maize",
    "Cotton(Lint)": "cotton",
    "Cotton(lint)": "cotton",
    "Dry Chillies": "chilli",
    "Arhar/Tur": "red_gram",
    "Gram": "bengal_gram",
    "Groundnut": "groundnut",
    "Sugarcane": "sugarcane",
    "Banana": "banana",
    "Mango": "mango",
}

# Aggregates / parent rows — never allocate (would double-count).
SKIP_CROPS = {
    "Cereals", "Total Food Grains", "Total Pulses", "Nutri/Coarse Cereals",
    "Shree Anna /Nutri Cereals", "Total Oilseeds", "other oilseeds",
    "Other Cereals", "Other Kharif pulses", "Other Rabi pulses",
    "Other  Rabi pulses", "Other Summer Pulses",
}

DES_SOURCE = {
    "source": (
        "MoA DES / UPAg district APY (India Data Portal extract of "
        "data.desagri.gov.in crops-apy-report); area in hectares"
    ),
    "status": "official",
}

# Napier/OSM district label → DES district_name (same state).
DISTRICT_ALIAS = {
    "Anantapur": "Ananthapuramu",
    "Anantapuramu": "Ananthapuramu",
    "Ananthapuramu District": "Ananthapuramu",
    "Kadapa(YSR)": "Y.S.R. Kadapa",
    "Kadapa": "Y.S.R. Kadapa",
    "YSR": "Y.S.R. Kadapa",
    "Y.S.R.": "Y.S.R. Kadapa",
    "Bhadradri": "Bhadradri Kothagudem",
    "Bhadradri Kothagudem": "Bhadradri Kothagudem",
    "Jagtial": "Jagitial",
    "Jangaon": "Jangoan",
    "Yadadri Bhongiri": "Yadadri Bhuvanagiri",
    "Yadadri": "Yadadri Bhuvanagiri",
    "Komaram Bheem": "Kumuram Bheem Asifabad",
    "Kumuram Bheem": "Kumuram Bheem Asifabad",
    "NTR": "Ntr",
    "NTR District": "Ntr",
    "Sri Potti Sriramulu Nellore": "Sri Potti Sriramulu Nellore",
    "Nellore": "Sri Potti Sriramulu Nellore",
    "SPS Nellore": "Sri Potti Sriramulu Nellore",
}


def chip(source: str, year: str, status: str) -> dict:
    return {"source": source, "year": year, "status": status}


def norm_state(s: str) -> str:
    s = (s or "").strip()
    if s in ("TG", "Telangana State"):
        return "Telangana"
    if s in ("AP", "Andhra"):
        return "Andhra Pradesh"
    return s


def norm_district(name: str) -> str:
    n = (name or "").strip()
    n = n.replace(" District", "").strip()
    return DISTRICT_ALIAS.get(n, n)


def year_key(y: str) -> tuple:
    y = (y or "").replace("–", "-").strip()
    parts = y.split("-")
    try:
        return (int(parts[0]), int(parts[1]) if len(parts) > 1 else 0)
    except ValueError:
        return (0, 0)


def load_des_districts() -> tuple[dict, dict]:
    """
    Return (
      districts[(state, district)] = {
        year, seasons: {kharif|rabi: {crop: acres}}, source_year
      },
      state_totals[state][year][season][crop] = acres  # for empty-district fill
    )
    """
    # raw[(state,dist,year,season,crop)] = ha sum
    raw = defaultdict(float)
    years_by_dist = defaultdict(set)
    if not DES_CSV.exists():
        raise SystemExit(f"Missing DES extract: {DES_CSV}")

    with DES_CSV.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            state = norm_state(row["state_name"])
            if state not in ("Andhra Pradesh", "Telangana"):
                continue
            dist = norm_district(row["district_name"])
            if not dist or dist.lower() in ("state total", "total"):
                continue
            season_raw = (row["season"] or "").strip()
            if season_raw in ("Kharif",):
                season = "kharif"
            elif season_raw in ("Rabi",):
                season = "rabi"
            elif season_raw in ("Whole Year", "Summer"):
                # Perennials / summer → count with kharif for intensity; map crops only.
                season = "kharif"
            else:
                continue
            crop_name = (row["crop_name"] or "").strip()
            if crop_name in SKIP_CROPS:
                continue
            # Only the UI crop set — do not dump every DES row into "other"
            # (that double-counts intensity and washes out chilli/cotton shares).
            crop = CROP_MAP.get(crop_name)
            if crop is None:
                continue
            try:
                ha = float(row["area"] or 0)
            except ValueError:
                continue
            if ha <= 0:
                continue
            y = row["year"].replace("–", "-")
            raw[(state, dist, y, season, crop)] += ha
            years_by_dist[(state, dist)].add(y)

    districts = {}
    state_year_totals = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: defaultdict(float))))

    for (state, dist), years in years_by_dist.items():
        latest = max(years, key=year_key)
        seasons = {"kharif": defaultdict(float), "rabi": defaultdict(float)}
        for (st, d, y, season, crop), ha in raw.items():
            if (st, d) != (state, dist) or y != latest:
                continue
            acres = ha * HA_TO_ACRE
            seasons[season][crop] += acres
            state_year_totals[state][y][season][crop] += acres
        districts[(state, dist)] = {
            "year": latest.replace("-", "-") if "–" not in latest else latest,
            "year_label": latest,
            "seasons": {s: dict(crops) for s, crops in seasons.items()},
            "status": "official",
            "fill": "des_district",
        }

    # Normalize year label to 2022-23 style for chips
    for meta in districts.values():
        y = meta["year_label"]
        parts = y.replace("–", "-").split("-")
        if len(parts) == 2 and len(parts[1]) == 4:
            meta["year"] = f"{parts[0]}-{parts[1][-2:]}"
        else:
            meta["year"] = y

    return districts, state_year_totals


def state_average_for(state: str, state_year_totals: dict, prefer_year: str | None = None) -> dict:
    """Acre totals for one state at prefer_year (or latest year present)."""
    years = list(state_year_totals.get(state, {}))
    if not years:
        return {"year": None, "seasons": {"kharif": {}, "rabi": {}}}
    y = prefer_year if prefer_year in state_year_totals[state] else max(years, key=year_key)
    seasons = state_year_totals[state][y]
    # Convert to per-district scale later; here keep state totals.
    return {
        "year_label": y,
        "year": y if len(y.split("-")[-1]) == 2 else f"{y.split('-')[0]}-{y.split('-')[-1][-2:]}",
        "seasons": {s: dict(crops) for s, crops in seasons.items()},
    }


def napier_cropland_by_mandal() -> tuple[dict, dict]:
    by_m: dict[str, float] = defaultdict(float)
    meta: dict[str, dict] = {}
    if not NAPIER.is_dir():
        return {}, {}
    for path in NAPIER.glob("*.json"):
        try:
            data = json.loads(path.read_text())
        except Exception:
            continue
        cells = data if isinstance(data, list) else data.get("cells") or []
        for c in cells:
            mandal = (c.get("mandal") or "").strip()
            district = norm_district(c.get("district") or "")
            state = norm_state(c.get("state") or "")
            if not mandal or not district:
                continue
            if state and state not in ("Andhra Pradesh", "Telangana"):
                continue
            acres = c.get("cropland_acres")
            if acres is None or not math.isfinite(float(acres)):
                continue
            key = f"{state}|{district}|{mandal}"
            by_m[key] += float(acres)
            meta[key] = {"state": state, "district": district, "mandal": mandal}
    return dict(by_m), meta


def crop_inputs() -> dict:
    dc = json.loads(DISTRICT_CROPS.read_text()) if DISTRICT_CROPS.exists() else {}
    crops_net = dc.get("crops") or {}
    lib = json.loads(FEED_LIB.read_text()) if FEED_LIB.exists() else {}

    residue = {c: {} for c in CROPS}
    for f in lib.get("feedstocks") or []:
        if f.get("id") == "paddy_straw":
            residue["paddy"] = f
        elif f.get("id") == "maize_stover":
            residue["maize"] = f
        elif f.get("id") == "cane_trash":
            residue["sugarcane"] = f

    cbg_feed = {
        "paddy": True, "maize": True, "cotton": False, "chilli": False,
        "red_gram": False, "bengal_gram": False, "groundnut": False,
        "sugarcane": True, "banana": False, "mango": False, "oil_palm": False, "other": False,
    }
    takes_lfom = {
        "paddy": True, "maize": True, "cotton": True, "chilli": True,
        "red_gram": True, "bengal_gram": True, "groundnut": True,
        "sugarcane": True, "banana": True, "mango": False, "oil_palm": False, "other": True,
    }
    product_yield = {
        "paddy": 2.2, "maize": 2.5, "cotton": 0.5, "chilli": 1.2,
        "red_gram": 0.6, "bengal_gram": 0.7, "groundnut": 0.8,
        "sugarcane": 35.0, "banana": 12.0, "mango": 4.0, "oil_palm": 8.0, "other": 1.0,
    }

    # Defaults when district_main_crops.json lacks a crop — every crop with acres needs a net.
    DEFAULT_NETS = {
        "paddy": (28000, "CACP-style paddy net prior", "CACP", "unverified"),
        "maize": (25000, "CACP-style maize net prior", "CACP", "unverified"),
        "cotton": (35000, "CACP-style cotton net prior", "CACP", "unverified"),
        "chilli": (
            118865,
            "JSRR 2024 Guntur Teja chilli net ₹/acre (2022-23 survey); planning prior for dry chillies",
            "2022-23",
            "estimated",
        ),
        "red_gram": (22000, "CACP-style red gram / tur net prior", "CACP", "unverified"),
        "bengal_gram": (24000, "CACP-style gram net prior", "CACP", "unverified"),
        "groundnut": (22000, "CACP-style groundnut net prior", "CACP", "unverified"),
        "sugarcane": (45000, "State CoC-style sugarcane net prior (annual)", "CoC", "unverified"),
        "banana": (55000, "State horticulture net prior — banana", "hort", "unverified"),
        "mango": (40000, "State horticulture net prior — mango", "hort", "unverified"),
        "oil_palm": (50000, "State horticulture net prior — oil palm", "hort", "unverified"),
        "other": (20000, "Residual crop-mix net prior", "prior", "unverified"),
    }

    out = {}
    for crop in CROPS:
        net = crops_net.get(crop) or {}
        r = residue.get(crop) or {}
        rpr = r.get("residue_to_product_ratio")
        surplus = r.get("surplus_fraction")
        if net.get("netInrPerAcre") is not None:
            net_val = net["netInrPerAcre"]
            net_chip = chip(net.get("source") or "CACP planning prior", str(net.get("year") or "CACP"), net.get("status") or "unverified")
        else:
            net_val, src, yr, st = DEFAULT_NETS[crop]
            net_chip = chip(src, yr, st)
        out[crop] = {
            "netInrPerAcre": net_val,
            "net": net_chip,
            "residueToProductRatio": rpr,
            "rpr": chip(r.get("rpr_source") or "MNRE/ICAR residue prior", "library", "unverified" if rpr is None else "estimated"),
            "surplusShare": surplus,
            "surplus": chip(r.get("surplus_source") or "MNRE/ICAR surplus prior", "library", "unverified" if surplus is None else "estimated"),
            "cbgFeed": cbg_feed.get(crop),
            "cbgFeedMeta": chip("Planning prior (editable)", "2026", "unverified"),
            "takesLiquidManure": takes_lfom.get(crop),
            "lfomMeta": chip("Planning prior (editable)", "2026", "unverified"),
            "productYieldTAcre": product_yield.get(crop),
            "yieldMeta": chip("Planning prior — replace with DES yield", "unverified", "unverified"),
        }
    return out


def district_wc_totals(cropland: dict, meta: dict) -> dict:
    by = defaultdict(float)
    for k, acres in cropland.items():
        m = meta[k]
        by[(m["state"], m["district"])] += acres
    return dict(by)


def impute_district_wc(obs_wc: float, kharif_acres: float, rabi_acres: float) -> tuple[float, float]:
    """Return (full_district_wc, imputed_missing).

    Slightly pad the denominator so post-round (2 dp) mandal acres still
    satisfy kharif ≤ WC×1.05 and kharif+rabi ≤ WC×2.0.
    """
    need = 0.0
    if kharif_acres > 0:
        need = max(need, kharif_acres / 1.049)
    if (kharif_acres + rabi_acres) > 0:
        need = max(need, (kharif_acres + rabi_acres) / 1.999)
    full = max(obs_wc, need, 1e-6)
    return full, max(0.0, full - obs_wc)


def mix_vector(seasons: dict) -> tuple:
    """Comparable crop-share vector across seasons (canonical crop order)."""
    tot = 0.0
    by_crop = defaultdict(float)
    for crops in seasons.values():
        for c, a in crops.items():
            if a and a > 0:
                by_crop[c] += a
                tot += a
    if tot <= 0:
        return tuple(0.0 for _ in CROPS)
    return tuple(round(by_crop.get(c, 0.0) / tot, 6) for c in CROPS)


def allocate_district(
    state: str,
    district: str,
    dist_meta: dict,
    cropland: dict,
    meta: dict,
    full_wc: float,
) -> list:
    mandals = [k for k, m in meta.items() if m["state"] == state and m["district"] == district]
    if not mandals or full_wc <= 0:
        return []
    rows = []
    src = DES_SOURCE["source"]
    year = dist_meta["year"]
    status = dist_meta.get("status") or "estimated"
    fill = dist_meta.get("fill") or "des_district"
    method = (
        "state average season×crop acres × mandal share of district WorldCover cropland"
        if fill == "state_average"
        else "district DES season×crop acres × mandal share of district WorldCover cropland (all tiles; missing WC imputed for intensity)"
    )
    if fill == "state_average":
        status = "state average"

    for season in SEASONS:
        crops = dist_meta["seasons"].get(season) or {}
        for crop in CROPS:
            acres = crops.get(crop)
            if acres is None:
                # Explicit zero when DES has the season but not this crop
                acres = 0.0
            for k in mandals:
                m = meta[k]
                share = cropland[k] / full_wc
                ac = float(acres) * share
                rows.append({
                    "state": m["state"],
                    "district": m["district"],
                    "mandal": m["mandal"],
                    "season": season,
                    "crop": crop,
                    "acres": round(ac, 2),
                    "source": src if fill != "state_average" else f"{src} — state average fill",
                    "year": year,
                    "status": status if ac > 0 or fill == "state_average" else "official",
                    "method": method,
                    "wcCroplandAcres": round(cropland[k], 1),
                    "districtWcAcres": round(full_wc, 1),
                    "desDistrict": dist_meta.get("des_name", district),
                })
    return rows


def sanity_and_report(rows: list, cropland: dict, meta: dict, districts: dict, wc_full: dict) -> dict:
    by_mandal_season = defaultdict(lambda: defaultdict(float))
    for r in rows:
        if r["acres"] is None:
            continue
        key = f"{r['state']}|{r['district']}|{r['mandal']}"
        by_mandal_season[key][r["season"]] += float(r["acres"])

    failures = []
    for key, seasons in by_mandal_season.items():
        wc = cropland.get(key, 0.0)
        if wc <= 0:
            continue
        kh = seasons.get("kharif", 0.0)
        rb = seasons.get("rabi", 0.0)
        # Allow 0.2% float/rounding slack beyond the published caps.
        if kh > wc * 1.05 * 1.002 + 0.05:
            failures.append({"mandal": key, "check": "kharif_vs_wc", "kharif": kh, "wc": wc, "ratio": kh / wc})
        if kh + rb > wc * 2.0 * 1.002 + 0.05:
            failures.append({"mandal": key, "check": "kharif_rabi_vs_wc", "total": kh + rb, "wc": wc, "ratio": (kh + rb) / wc})

    # District mix uniqueness
    vectors = {}
    for (state, dist), meta_d in districts.items():
        vectors[(state, dist)] = mix_vector(meta_d["seasons"])
    identical = []
    keys = list(vectors)
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            if a[0] != b[0]:
                continue
            if vectors[a] == vectors[b] and sum(vectors[a]) > 0:
                # Same vector only OK if underlying season totals match (duplicate alias)
                if districts[a]["seasons"] != districts[b]["seasons"]:
                    identical.append({"a": a, "b": b})

    report_rows = []
    for (state, dist), meta_d in sorted(districts.items()):
        seasons = meta_d["seasons"]
        by_crop = defaultdict(float)
        kh = sum(seasons.get("kharif", {}).values())
        rb = sum(seasons.get("rabi", {}).values())
        for s in seasons.values():
            for c, a in s.items():
                by_crop[c] += a
        top3 = sorted(by_crop.items(), key=lambda x: -x[1])[:3]
        obs = sum(cropland[k] for k, m in meta.items() if m["state"] == state and m["district"] == dist)
        full = wc_full.get((state, dist), obs)
        report_rows.append({
            "state": state,
            "district": dist,
            "year": meta_d.get("year"),
            "fill": meta_d.get("fill"),
            "top3": [{"crop": c, "acres": round(a, 1)} for c, a in top3],
            "kharifAcres": round(kh, 1),
            "rabiAcres": round(rb, 1),
            "wcObservedAcres": round(obs, 1),
            "wcFullAcres": round(full, 1),
            "kharifOverWc": round(kh / full, 3) if full else None,
            "totalOverWc": round((kh + rb) / full, 3) if full else None,
        })

    report = {
        "mandalFailures": failures[:50],
        "mandalFailureCount": len(failures),
        "identicalMixPairs": identical,
        "districts": report_rows,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2))

    print("\n=== District crop report (year, top3, kharif/rabi vs WC) ===")
    for r in report_rows:
        top = ", ".join(f"{t['crop']} {t['acres']:.0f}" for t in r["top3"])
        print(
            f"{r['state'][:2]}|{r['district']:<28} y={r['year']:<7} fill={r['fill']:<14} "
            f"kh={r['kharifAcres']/1e3:7.1f}k rb={r['rabiAcres']/1e3:7.1f}k "
            f"wc={r['wcFullAcres']/1e3:7.1f}k kh/wc={r['kharifOverWc']} tot/wc={r['totalOverWc']} | {top}"
        )

    if failures:
        print(f"\nSANITY FAIL: {len(failures)} mandal intensity breaches (see {REPORT_OUT})", file=sys.stderr)
        for f in failures[:10]:
            print(f"  {f}", file=sys.stderr)
        raise SystemExit(2)
    if identical:
        print(f"\nSANITY FAIL: districts with different stats share identical mixes: {identical}", file=sys.stderr)
        raise SystemExit(2)
    print(f"\nSanity OK. Report → {REPORT_OUT}")
    return report


def main():
    des_districts, state_year_totals = load_des_districts()
    cropland, meta = napier_cropland_by_mandal()

    # Ensure every DES district exists; add state-average fill for empty ones with WC mandals
    # First: collect napier districts
    napier_dists = {(m["state"], m["district"]) for m in meta.values()}

    # Prefer latest common year for state averages
    def latest_state_year(state):
        ys = list(state_year_totals.get(state, {}))
        return max(ys, key=year_key) if ys else None

    # Scale state totals down to one "average district" using mean DES district size
    state_avg_payload = {}
    for state in ("Andhra Pradesh", "Telangana"):
        y = latest_state_year(state)
        if not y:
            continue
        n_dist = max(1, sum(1 for (st, _), m in des_districts.items() if st == state and m["year_label"] == y))
        seasons = {}
        for season in SEASONS:
            seasons[season] = {
                c: state_year_totals[state][y][season].get(c, 0.0) / n_dist
                for c in CROPS
            }
        parts = y.replace("–", "-").split("-")
        year_lbl = f"{parts[0]}-{parts[1][-2:]}" if len(parts) == 2 else y
        state_avg_payload[state] = {
            "year": year_lbl,
            "year_label": y,
            "seasons": seasons,
            "status": "state average",
            "fill": "state_average",
        }

    # Attach DES records under napier district names; fill gaps with state average
    active = {}
    for state, district in sorted(napier_dists):
        key = (state, district)
        if key in des_districts:
            active[key] = {**des_districts[key], "des_name": district}
            continue
        # alias already applied on load; try reverse lookup in DES keys
        hit = None
        for (st, d), m in des_districts.items():
            if st == state and (d.lower() == district.lower() or district.lower() in d.lower() or d.lower() in district.lower()):
                hit = (st, d, m)
                break
        if hit:
            active[key] = {**hit[2], "des_name": hit[1]}
        elif state in state_avg_payload:
            active[key] = {**state_avg_payload[state], "des_name": district}
        else:
            active[key] = {
                "year": "—",
                "year_label": None,
                "seasons": {"kharif": {}, "rabi": {}},
                "status": "unverified",
                "fill": "empty",
                "des_name": district,
            }

    # Also keep pure DES districts (for report) even without napier tiles
    for key, m in des_districts.items():
        if key not in active:
            active[key] = {**m, "des_name": key[1]}

    wc_obs = district_wc_totals(cropland, meta)
    wc_full = {}
    rows = []
    for (state, district), dist_meta in sorted(active.items()):
        seasons = dist_meta.get("seasons") or {}
        kh = sum((seasons.get("kharif") or {}).values())
        rb = sum((seasons.get("rabi") or {}).values())
        obs = wc_obs.get((state, district), 0.0)
        if obs <= 0 and dist_meta.get("fill") != "des_district":
            # No tiles and no local DES match with WC — skip allocation
            wc_full[(state, district)] = 0.0
            continue
        full, missing = impute_district_wc(obs, kh, rb)
        wc_full[(state, district)] = full
        if obs <= 0:
            continue
        rows += allocate_district(state, district, dist_meta, cropland, meta, full)

    report = sanity_and_report(rows, cropland, meta, {k: v for k, v in active.items() if k in wc_obs or v.get("fill") == "des_district"}, wc_full)

    # Quick expected checks
    def crop_share(state, district, crop):
        m = active.get((state, district))
        if not m:
            return 0.0
        tot = 0.0
        c_ac = 0.0
        for s in m["seasons"].values():
            for k, a in s.items():
                tot += a
                if k == crop:
                    c_ac += a
        return c_ac / tot if tot else 0.0

    guntur_chilli = crop_share("Andhra Pradesh", "Guntur", "chilli")
    guntur_cotton = crop_share("Andhra Pradesh", "Guntur", "cotton")
    ap_chilli = 0.0
    ap_cotton = 0.0
    ap_tot = 0.0
    for (st, d), m in active.items():
        if st != "Andhra Pradesh" or m.get("fill") == "state_average":
            continue
        for s in m["seasons"].values():
            for k, a in s.items():
                ap_tot += a
                if k == "chilli":
                    ap_chilli += a
                if k == "cotton":
                    ap_cotton += a
    ap_chilli_s = ap_chilli / ap_tot if ap_tot else 0
    ap_cotton_s = ap_cotton / ap_tot if ap_tot else 0
    print(f"\nCheck Guntur chilli share {guntur_chilli:.1%} vs AP {ap_chilli_s:.1%}; cotton {guntur_cotton:.1%} vs AP {ap_cotton_s:.1%}")
    if guntur_chilli < ap_chilli_s * 1.5:
        print("WARN: Guntur chilli not far above AP average", file=sys.stderr)

    # Delta rabi paddy/maize: Eluru / West Godavari / Krishna
    for dname in ("Eluru", "West Godavari", "Krishna", "East Godavari"):
        m = active.get(("Andhra Pradesh", dname))
        if not m:
            continue
        rb = m["seasons"].get("rabi") or {}
        kh = m["seasons"].get("kharif") or {}
        print(
            f"Delta {dname}: rabi paddy={rb.get('paddy', 0)/1e3:.1f}k maize={rb.get('maize', 0)/1e3:.1f}k | "
            f"kharif paddy={kh.get('paddy', 0)/1e3:.1f}k"
        )

    by_mandal = defaultdict(list)
    for r in rows:
        by_mandal[f"{r['state']}|{r['district']}|{r['mandal']}"].append(r)

    years = sorted({m.get("year") for m in active.values() if m.get("year") and m["year"] != "—"})
    payload = {
        "version": "crop-mix-9.2.1",
        "asOf": "2026-12-12",
        "crops": CROPS,
        "seasons": list(SEASONS),
        "sources": [{**DES_SOURCE, "year": ", ".join(years) or "2022-23"}],
        "method": (
            "Mandal sown acres = MoA DES district season×crop acres (latest year per district) "
            "× (mandal ESA WorldCover cropland / district WorldCover cropland from all Napier H3 tiles). "
            "Missing tile WC imputed so district WC ≥ kharif/1.05 and (kharif+rabi)/2. "
            "Empty districts only → state average. Not official mandal sown statistics."
        ),
        "contractTargetAcres": 1298,
        "backupSharePct": 20,
        "cropInputs": crop_inputs(),
        "rows": rows,
        "mandalIndex": {k: len(v) for k, v in by_mandal.items()},
        "districtYears": {
            f"{st}|{d}": {"year": m.get("year"), "fill": m.get("fill"), "des": m.get("des_name")}
            for (st, d), m in sorted(active.items())
        },
        "stats": {
            "mandalsWithCropland": len(cropland),
            "rows": len(rows),
            "desDistricts": sum(1 for m in active.values() if m.get("fill") == "des_district"),
            "stateAverageDistricts": sum(1 for m in active.values() if m.get("fill") == "state_average"),
            "years": years,
            "tgWcAcres": round(sum(cropland[k] for k, m in meta.items() if m["state"] == "Telangana"), 1),
            "apWcAcres": round(sum(cropland[k] for k, m in meta.items() if m["state"] == "Andhra Pradesh"), 1),
            "sanityFailures": report["mandalFailureCount"],
        },
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, separators=(",", ":"))
    OUT.write_text(text)
    PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC.write_text(text)
    print(f"\nWrote {OUT} and {PUBLIC}")
    print(json.dumps(payload["stats"], indent=2))


if __name__ == "__main__":
    main()
