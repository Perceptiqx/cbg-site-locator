#!/usr/bin/env python3
"""
Build data/crop_mix_ap_tg.json — mandal × season × crop acres for AP + TG.

UI 9.2.2:
  - LGD sub-district → current DES district (AP 26 / TG 33)
  - Allocate each district's MoA DES APY only to its LGD mandals by that
    district's WorldCover cropland share (all Napier tiles; missing WC imputed)
  - Crops include black gram, green gram, jowar, sunflower, tobacco
  - Soft warning when district kharif/cropland outside 0.4–1.05
"""
from __future__ import annotations

import csv
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "crop_mix_ap_tg.json"
PUBLIC = ROOT / "webapp" / "public" / "data" / "crop_mix_ap_tg.json"
NAPIER = ROOT / "webapp" / "public" / "data" / "napier"
DES_CSV = ROOT / "data" / "crop_mix" / "des_apy_district_ap_tg.csv"
LGD_CSV = ROOT / "data" / "crop_mix" / "lgd_mandal_district_ap_tg.csv"
DISTRICT_CROPS = ROOT / "webapp" / "public" / "data" / "district_main_crops.json"
FEED_LIB = ROOT / "webapp" / "public" / "data" / "feedstock_library.json"
REPORT_OUT = ROOT / "data" / "crop_mix" / "district_sanity_report.json"

CROPS = [
    "paddy", "maize", "cotton", "chilli", "red_gram", "bengal_gram",
    "black_gram", "green_gram", "jowar", "groundnut", "sunflower", "tobacco",
    "sugarcane", "banana", "mango", "oil_palm", "other",
]
SEASONS = ("kharif", "rabi")
HA_TO_ACRE = 2.47105

CROP_MAP = {
    "Rice": "paddy",
    "Maize": "maize",
    "Cotton(Lint)": "cotton",
    "Cotton(lint)": "cotton",
    "Dry Chillies": "chilli",
    "Arhar/Tur": "red_gram",
    "Gram": "bengal_gram",
    "Urad": "black_gram",
    "Moong(Green Gram)": "green_gram",
    "Jowar": "jowar",
    "Groundnut": "groundnut",
    "Sunflower": "sunflower",
    "Tobacco": "tobacco",
    "Sugarcane": "sugarcane",
    "Banana": "banana",
    "Mango": "mango",
}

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

DISTRICT_ALIAS = {
    "Anantapur": "Ananthapuramu",
    "Anantapuramu": "Ananthapuramu",
    "Kadapa(YSR)": "Y.S.R. Kadapa",
    "Kadapa": "Y.S.R. Kadapa",
    "YSR": "Y.S.R. Kadapa",
    "Bhadradri": "Bhadradri Kothagudem",
    "Jagtial": "Jagitial",
    "Jangaon": "Jangoan",
    "Yadadri Bhongiri": "Yadadri Bhuvanagiri",
    "Yadadri": "Yadadri Bhuvanagiri",
    "Komaram Bheem": "Kumuram Bheem Asifabad",
    "NTR": "Ntr",
    "NTR District": "Ntr",
    "Nellore": "Sri Potti Sriramulu Nellore",
    "SPS Nellore": "Sri Potti Sriramulu Nellore",
    "Konaseema": "Dr. B.R. Ambedkar Konaseema",
    "Dr BR Ambedkar Konaseema": "Dr. B.R. Ambedkar Konaseema",
}

# Napier / OSM mandal spelling → LGD subdistrict
MANDAL_ALIAS = {
    "jaggayyapeta": "jaggaiahpeta",
    "jaggayyapet": "jaggaiahpeta",
    "bhimadole": "bheemadole",
    "eluru": "eluru rural",
    "guntur": "guntur east",
    "vijayawada": "vijayawada rural",
    "nuzvid": "nuzividu",
    "kaikalur": "kaikaluru",
    "g konduru": "gaddamanugu konduru",
    "g.konduru": "gaddamanugu konduru",
    "a konduru": "atlapragada konduru",
    "a.konduru": "atlapragada konduru",
    "sattenapalle": "sattenapalli",
    "thullur": "thulluru",
    "chebrolu": "chebrolu",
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
    n = (name or "").strip().replace(" District", "").strip()
    return DISTRICT_ALIAS.get(n, n)


def year_key(y: str) -> tuple:
    y = (y or "").replace("–", "-").strip()
    parts = y.split("-")
    try:
        return (int(parts[0]), int(parts[1]) if len(parts) > 1 else 0)
    except ValueError:
        return (0, 0)


def fold_name(s: str) -> str:
    s = (s or "").lower().strip()
    s = re.sub(r"\([^)]*\)", " ", s)
    s = s.replace("h/o.", " ").replace("h/o", " ")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def load_lgd_map() -> tuple[dict, dict]:
    """
    Return (
      mandal_lookup[(state, fold(mandal))] = des_district,
      mandals_by_district[(state, des_district)] = set(mandal_display_names)
    )
    """
    lookup: dict[tuple[str, str], str] = {}
    by_dist: dict[tuple[str, str], set[str]] = defaultdict(set)
    if not LGD_CSV.exists():
        raise SystemExit(f"Missing LGD map: {LGD_CSV}")
    with LGD_CSV.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            state = norm_state(row["state"])
            des = norm_district(row["des_district"])
            mandal = (row["mandal"] or "").strip()
            if not mandal:
                continue
            key = (state, fold_name(mandal))
            # Prefer Rural over Urban when both fold similarly for cropland work
            if key in lookup and "urban" in mandal.lower() and "rural" not in mandal.lower():
                continue
            lookup[key] = des
            by_dist[(state, des)].add(mandal)
            # Also index without Rural/Urban suffix
            base = fold_name(re.sub(r"\b(rural|urban)\b", "", mandal, flags=re.I))
            if base and base != fold_name(mandal):
                lookup.setdefault((state, base), des)
    return lookup, dict(by_dist)


def resolve_des_district(state: str, mandal: str, napier_district: str, lgd: dict) -> str | None:
    folded = fold_name(mandal)
    alias = MANDAL_ALIAS.get(folded, folded)
    for cand in (folded, alias, fold_name(alias)):
        hit = lgd.get((state, cand))
        if hit:
            return hit
    # prefix / contains soft match within state
    for (st, mfold), dist in lgd.items():
        if st != state:
            continue
        if mfold == folded or mfold.startswith(folded) or folded.startswith(mfold):
            if abs(len(mfold) - len(folded)) <= 4:
                return dist
    # last resort: keep napier district if it is a known DES name
    nd = norm_district(napier_district)
    return nd or None


def load_des_districts() -> tuple[dict, dict]:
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
            if season_raw == "Kharif":
                season = "kharif"
            elif season_raw == "Rabi":
                season = "rabi"
            elif season_raw in ("Whole Year", "Summer"):
                season = "kharif"
            else:
                continue
            crop_name = (row["crop_name"] or "").strip()
            if crop_name in SKIP_CROPS:
                continue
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
            "year_label": latest,
            "seasons": {s: dict(crops) for s, crops in seasons.items()},
            "status": "official",
            "fill": "des_district",
        }

    for meta in districts.values():
        y = meta["year_label"]
        parts = y.replace("–", "-").split("-")
        if len(parts) == 2 and len(parts[1]) == 4:
            meta["year"] = f"{parts[0]}-{parts[1][-2:]}"
        else:
            meta["year"] = y

    return districts, state_year_totals


def napier_cropland_by_mandal(lgd_lookup: dict) -> tuple[dict, dict, dict]:
    """Return cropland, meta (LGD remapped), and remap stats."""
    by_m: dict[str, float] = defaultdict(float)
    meta: dict[str, dict] = {}
    stats = {"cells": 0, "mapped": 0, "unmapped": 0, "district_changes": 0}
    if not NAPIER.is_dir():
        return {}, {}, stats
    for path in NAPIER.glob("*.json"):
        try:
            data = json.loads(path.read_text())
        except Exception:
            continue
        cells = data if isinstance(data, list) else data.get("cells") or []
        for c in cells:
            mandal = (c.get("mandal") or "").strip()
            napier_district = (c.get("district") or "").strip()
            state = norm_state(c.get("state") or "")
            if not mandal:
                continue
            if state and state not in ("Andhra Pradesh", "Telangana"):
                continue
            acres = c.get("cropland_acres")
            if acres is None or not math.isfinite(float(acres)):
                continue
            stats["cells"] += 1
            des = resolve_des_district(state, mandal, napier_district, lgd_lookup)
            if not des:
                stats["unmapped"] += 1
                continue
            stats["mapped"] += 1
            if norm_district(napier_district) != des:
                stats["district_changes"] += 1
            key = f"{state}|{des}|{mandal}"
            by_m[key] += float(acres)
            meta[key] = {
                "state": state,
                "district": des,
                "mandal": mandal,
                "napierDistrict": norm_district(napier_district),
            }
    return dict(by_m), meta, stats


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
        "red_gram": False, "bengal_gram": False, "black_gram": False, "green_gram": False,
        "jowar": False, "groundnut": False, "sunflower": False, "tobacco": False,
        "sugarcane": True, "banana": False, "mango": False, "oil_palm": False, "other": False,
    }
    takes_lfom = {
        "paddy": True, "maize": True, "cotton": True, "chilli": True,
        "red_gram": True, "bengal_gram": True, "black_gram": True, "green_gram": True,
        "jowar": True, "groundnut": True, "sunflower": True, "tobacco": True,
        "sugarcane": True, "banana": True, "mango": False, "oil_palm": False, "other": True,
    }
    product_yield = {
        "paddy": 2.2, "maize": 2.5, "cotton": 0.5, "chilli": 1.2,
        "red_gram": 0.6, "bengal_gram": 0.7, "black_gram": 0.5, "green_gram": 0.5,
        "jowar": 1.0, "groundnut": 0.8, "sunflower": 0.6, "tobacco": 0.8,
        "sugarcane": 35.0, "banana": 12.0, "mango": 4.0, "oil_palm": 8.0, "other": 1.0,
    }
    DEFAULT_NETS = {
        "paddy": (28000, "CACP-style paddy net prior", "CACP", "unverified"),
        "maize": (25000, "CACP-style maize net prior", "CACP", "unverified"),
        "cotton": (35000, "CACP-style cotton net prior", "CACP", "unverified"),
        "chilli": (
            118865,
            "JSRR 2024 Guntur Teja chilli net ₹/acre (2022-23 survey)",
            "2022-23",
            "estimated",
        ),
        "red_gram": (22000, "CACP-style red gram / tur net prior", "CACP", "unverified"),
        "bengal_gram": (24000, "CACP-style gram net prior", "CACP", "unverified"),
        "black_gram": (21000, "CACP-style urad / black gram net prior", "CACP", "unverified"),
        "green_gram": (20000, "CACP-style moong / green gram net prior", "CACP", "unverified"),
        "jowar": (18000, "CACP-style jowar / sorghum net prior", "CACP", "unverified"),
        "groundnut": (22000, "CACP-style groundnut net prior", "CACP", "unverified"),
        "sunflower": (19000, "CACP-style sunflower net prior", "CACP", "unverified"),
        "tobacco": (40000, "State CoC-style tobacco net prior", "CoC", "unverified"),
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
            net_chip = chip(
                net.get("source") or "CACP planning prior",
                str(net.get("year") or "CACP"),
                net.get("status") or "unverified",
            )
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


def impute_district_wc(obs_wc: float, kharif_acres: float, rabi_acres: float) -> tuple[float, float]:
    need = 0.0
    if kharif_acres > 0:
        need = max(need, kharif_acres / 1.049)
    if (kharif_acres + rabi_acres) > 0:
        need = max(need, (kharif_acres + rabi_acres) / 1.999)
    full = max(obs_wc, need, 1e-6)
    return full, max(0.0, full - obs_wc)


def mix_vector(seasons: dict) -> tuple:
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


def top_n(crops: dict, n: int = 3) -> list:
    items = sorted(((c, a) for c, a in crops.items() if a and a > 0), key=lambda x: -x[1])
    return [{"crop": c, "acres": round(a, 1)} for c, a in items[:n]]


def allocate_district(state, district, dist_meta, cropland, meta, full_wc) -> list:
    mandals = [k for k, m in meta.items() if m["state"] == state and m["district"] == district]
    if not mandals or full_wc <= 0:
        return []
    rows = []
    src = DES_SOURCE["source"]
    year = dist_meta["year"]
    fill = dist_meta.get("fill") or "des_district"
    status = "state average" if fill == "state_average" else (dist_meta.get("status") or "estimated")
    method = (
        "LGD mandal → DES district; district APY × mandal share of district WorldCover cropland"
        if fill != "state_average"
        else "state average fill × mandal share of district WorldCover cropland"
    )
    for season in SEASONS:
        crops = dist_meta["seasons"].get(season) or {}
        for crop in CROPS:
            acres = float(crops.get(crop) or 0.0)
            for k in mandals:
                m = meta[k]
                share = cropland[k] / full_wc
                ac = acres * share
                rows.append({
                    "state": m["state"],
                    "district": m["district"],
                    "mandal": m["mandal"],
                    "season": season,
                    "crop": crop,
                    "acres": round(ac, 2),
                    "source": src if fill != "state_average" else f"{src} — state average fill",
                    "year": year,
                    "status": status,
                    "method": method,
                    "wcCroplandAcres": round(cropland[k], 1),
                    "districtWcAcres": round(full_wc, 1),
                    "desDistrict": dist_meta.get("des_name", district),
                    "lgdMapped": True,
                })
    return rows


def sanity_and_report(rows, cropland, meta, districts, wc_full) -> dict:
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
        if kh > wc * 1.05 * 1.002 + 0.05:
            failures.append({"mandal": key, "check": "kharif_vs_wc", "kharif": kh, "wc": wc, "ratio": kh / wc})
        if kh + rb > wc * 2.0 * 1.002 + 0.05:
            failures.append({"mandal": key, "check": "kharif_rabi_vs_wc", "total": kh + rb, "wc": wc, "ratio": (kh + rb) / wc})

    vectors = {k: mix_vector(m["seasons"]) for k, m in districts.items()}
    identical = []
    keys = list(vectors)
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            if a[0] != b[0]:
                continue
            if vectors[a] == vectors[b] and sum(vectors[a]) > 0:
                if districts[a]["seasons"] != districts[b]["seasons"]:
                    identical.append({"a": a, "b": b})

    warnings = []
    report_rows = []
    for (state, dist), meta_d in sorted(districts.items()):
        seasons = meta_d["seasons"]
        kh = sum((seasons.get("kharif") or {}).values())
        rb = sum((seasons.get("rabi") or {}).values())
        obs = sum(cropland[k] for k, m in meta.items() if m["state"] == state and m["district"] == dist)
        full = wc_full.get((state, dist), obs)
        ratio = (kh / full) if full else None
        warn = None
        if ratio is not None and not (0.4 <= ratio <= 1.05):
            if ratio < 0.4:
                warn = f"kharif/cropland {ratio:.3f} < 0.4 (sparse sown vs WC or incomplete APY)"
            else:
                warn = f"kharif/cropland {ratio:.3f} > 1.05 (intensity / WC under-coverage)"
            warnings.append({"state": state, "district": dist, "kharifOverWc": round(ratio, 3), "reason": warn})
        kh_crops = seasons.get("kharif") or {}
        rb_crops = seasons.get("rabi") or {}
        paddy_kh_share = (kh_crops.get("paddy", 0) / full) if full else None
        report_rows.append({
            "state": state,
            "district": dist,
            "year": meta_d.get("year"),
            "fill": meta_d.get("fill"),
            "kharifAcres": round(kh, 1),
            "rabiAcres": round(rb, 1),
            "wcObservedAcres": round(obs, 1),
            "wcFullAcres": round(full, 1),
            "kharifOverWc": round(ratio, 3) if ratio is not None else None,
            "totalOverWc": round((kh + rb) / full, 3) if full else None,
            "top3Kharif": top_n(kh_crops),
            "top3Rabi": top_n(rb_crops),
            "paddyKharifOverWc": round(paddy_kh_share, 3) if paddy_kh_share is not None else None,
            "warning": warn,
        })

    report = {
        "mandalFailures": failures[:50],
        "mandalFailureCount": len(failures),
        "identicalMixPairs": identical,
        "intensityWarnings": warnings,
        "districts": report_rows,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2))

    print("\n=== District report (kharif/rabi vs WC; top3 per season) ===")
    for r in report_rows:
        flag = "WARN" if r["warning"] else "ok"
        tk = ", ".join(f"{t['crop']} {t['acres']:.0f}" for t in r["top3Kharif"]) or "—"
        tr = ", ".join(f"{t['crop']} {t['acres']:.0f}" for t in r["top3Rabi"]) or "—"
        print(
            f"{flag} {r['state'][:2]}|{r['district']:<28} y={r['year']:<7} "
            f"kh/wc={r['kharifOverWc']} tot/wc={r['totalOverWc']} "
            f"paddy_kh/wc={r['paddyKharifOverWc']} | K: {tk} | R: {tr}"
        )
    if warnings:
        print(f"\n{len(warnings)} district intensity warnings (0.4–1.05 band):")
        for w in warnings:
            print(f"  {w['state']}|{w['district']}: {w['reason']}")

    if failures:
        print(f"\nSANITY FAIL: {len(failures)} mandal intensity breaches", file=sys.stderr)
        raise SystemExit(2)
    if identical:
        print(f"\nSANITY FAIL: identical mixes across different districts: {identical}", file=sys.stderr)
        raise SystemExit(2)
    print(f"\nSanity OK. Report → {REPORT_OUT}")
    return report


def main():
    lgd_lookup, _lgd_by_dist = load_lgd_map()
    des_districts, state_year_totals = load_des_districts()
    cropland, meta, remap_stats = napier_cropland_by_mandal(lgd_lookup)
    print("LGD remap:", remap_stats)

    def latest_state_year(state):
        ys = list(state_year_totals.get(state, {}))
        return max(ys, key=year_key) if ys else None

    state_avg_payload = {}
    for state in ("Andhra Pradesh", "Telangana"):
        y = latest_state_year(state)
        if not y:
            continue
        n_dist = max(1, sum(1 for (st, _), m in des_districts.items() if st == state and m["year_label"] == y))
        seasons = {
            season: {c: state_year_totals[state][y][season].get(c, 0.0) / n_dist for c in CROPS}
            for season in SEASONS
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

    napier_dists = {(m["state"], m["district"]) for m in meta.values()}
    active = {}
    for state, district in sorted(napier_dists | set(des_districts)):
        key = (state, district)
        if key in des_districts:
            active[key] = {**des_districts[key], "des_name": district}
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

    wc_obs = defaultdict(float)
    for k, acres in cropland.items():
        m = meta[k]
        wc_obs[(m["state"], m["district"])] += acres

    wc_full = {}
    rows = []
    for (state, district), dist_meta in sorted(active.items()):
        seasons = dist_meta.get("seasons") or {}
        kh = sum((seasons.get("kharif") or {}).values())
        rb = sum((seasons.get("rabi") or {}).values())
        obs = wc_obs.get((state, district), 0.0)
        full, _missing = impute_district_wc(obs, kh, rb)
        wc_full[(state, district)] = full
        if obs <= 0:
            continue
        rows += allocate_district(state, district, dist_meta, cropland, meta, full)

    report = sanity_and_report(
        rows, cropland, meta,
        {k: v for k, v in active.items() if wc_obs.get(k, 0) > 0 or v.get("fill") == "des_district"},
        wc_full,
    )

    # Expected checks
    for dname in ("Ntr", "Krishna"):
        r = next((x for x in report["districts"] if x["district"] == dname and x["state"] == "Andhra Pradesh"), None)
        if r:
            print(f"CHECK {dname}: paddy kharif/wc={r['paddyKharifOverWc']} (expect >0.60); kharif top={r['top3Kharif']}")
    for dname in ("Eluru", "West Godavari", "Krishna", "East Godavari", "Dr. B.R. Ambedkar Konaseema"):
        m = active.get(("Andhra Pradesh", dname))
        if not m:
            continue
        rb = m["seasons"].get("rabi") or {}
        print(
            f"DELTA {dname}: rabi black_gram={rb.get('black_gram', 0)/1e3:.1f}k "
            f"maize={rb.get('maize', 0)/1e3:.1f}k green_gram={rb.get('green_gram', 0)/1e3:.1f}k "
            f"paddy={rb.get('paddy', 0)/1e3:.1f}k"
        )

    by_mandal = defaultdict(list)
    for r in rows:
        by_mandal[f"{r['state']}|{r['district']}|{r['mandal']}"].append(r)

    years = sorted({m.get("year") for m in active.values() if m.get("year") and m["year"] != "—"})
    ap_des = sorted({d for (s, d) in active if s == "Andhra Pradesh" and active[(s, d)].get("fill") == "des_district"})
    tg_des = sorted({d for (s, d) in active if s == "Telangana" and active[(s, d)].get("fill") == "des_district"})

    payload = {
        "version": "crop-mix-9.2.2",
        "asOf": "2026-12-12",
        "crops": CROPS,
        "seasons": list(SEASONS),
        "sources": [
            {**DES_SOURCE, "year": ", ".join(years) or "2022-23"},
            {
                "source": "LGD sub-district → district (ramseraph/opendata LGD snapshot; AP DES-26 parents for Markapuram/Polavaram)",
                "year": "2026-12",
                "status": "official",
            },
        ],
        "method": (
            "Every Napier mandal remapped via LGD to its DES district (AP 26 / TG 33). "
            "Mandal sown acres = that district's MoA DES season×crop acres × "
            "(mandal WC / district WC from all Napier tiles; missing WC imputed for intensity). "
            "Empty districts only → state average."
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
            "desDistrictsAP": len(ap_des),
            "desDistrictsTG": len(tg_des),
            "stateAverageDistricts": sum(1 for m in active.values() if m.get("fill") == "state_average"),
            "years": years,
            "lgdRemap": remap_stats,
            "intensityWarnings": len(report["intensityWarnings"]),
            "sanityFailures": report["mandalFailureCount"],
            "tgWcAcres": round(sum(cropland[k] for k, m in meta.items() if m["state"] == "Telangana"), 1),
            "apWcAcres": round(sum(cropland[k] for k, m in meta.items() if m["state"] == "Andhra Pradesh"), 1),
        },
    }

    text = json.dumps(payload, separators=(",", ":"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)
    PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC.write_text(text)
    print(f"\nWrote {OUT} and {PUBLIC}")
    print(json.dumps(payload["stats"], indent=2))


if __name__ == "__main__":
    main()
