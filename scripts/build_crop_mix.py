#!/usr/bin/env python3
"""
Build data/crop_mix_ap_tg.json — mandal × season × crop acres for AP + TG.

Sources (no invented sown acres):
  - Telangana DES At a Glance 2024, Provisional Estimates 2023-24 (state season×crop, '000 acres)
  - AP Revenue (DM) Kharif-2024 Drought Memorandum (state Kharif 2023-24, lakh ha)
  - data/feasibility/district_context.csv district crop ha where present (Khammam)

Method when only state (or district) totals exist:
  allocate crop acres to mandals by each mandal's share of ESA WorldCover cropland
  (from webapp/public/data/napier/*.json cell cropland_acres). Status = estimated.

Unknown crops / seasons → status unverified with source/year chips; acres may be null.
"""
from __future__ import annotations

import json
import math
import os
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "crop_mix_ap_tg.json"
PUBLIC = ROOT / "webapp" / "public" / "data" / "crop_mix_ap_tg.json"
NAPIER = ROOT / "webapp" / "public" / "data" / "napier"
MANDALS = ROOT / "data" / "mandals_ap_tg.geojson"
DISTRICT_CROPS = ROOT / "webapp" / "public" / "data" / "district_main_crops.json"
FEED_LIB = ROOT / "webapp" / "public" / "data" / "feedstock_library.json"
DISTRICT_CTX = ROOT / "data" / "feasibility" / "district_context.csv"

CROPS = [
    "paddy", "maize", "cotton", "chilli", "red_gram", "bengal_gram",
    "groundnut", "sugarcane", "banana", "mango", "oil_palm", "other",
]
SEASONS = ("kharif", "rabi")  # vanakalam→kharif, yasangi→rabi

HA_TO_ACRE = 2.47105


def chip(source: str, year: str, status: str) -> dict:
    return {"source": source, "year": year, "status": status}


# --- Published state totals (authentic). Units: acres. ---
# TG DES At a Glance 2024 tables f/h — area in '000 acres → ×1000.
TG_STATE_2023_24 = {
    "kharif": {  # Vanakalam
        "paddy": 14_485_000,
        "maize": 937_000,
        "cotton": 4_493_000,
        "red_gram": 143_000,
        "bengal_gram": 0,
        "groundnut": 24_000,
        "sugarcane": 67_000,
        "chilli": None,  # not in that cereal/oil table
        "banana": None,
        "mango": None,
        "oil_palm": None,
        "other": None,
    },
    "rabi": {  # Yasangi
        "paddy": 11_182_000,
        "maize": 1_731_000,
        "cotton": 0,
        "red_gram": 2_000,
        "bengal_gram": 150_000,
        "groundnut": 210_000,
        "sugarcane": 0,
        "chilli": None,
        "banana": None,
        "mango": None,
        "oil_palm": None,
        "other": None,
    },
}
TG_SRC = chip(
    "Telangana DES At a Glance 2024 — Provisional Estimates 2023-24 (area '000 acres)",
    "2023-24",
    "official",
)

# AP Kharif 2023-24 from Drought Memorandum (lakh ha → acres). Rabi not in that extract.
def _lakh_ha_to_acres(lakh_ha: float) -> float:
    return lakh_ha * 100_000 * HA_TO_ACRE


AP_STATE_KHARIF_2023_24 = {
    "paddy": _lakh_ha_to_acres(13.47),
    "maize": _lakh_ha_to_acres(1.39),
    "cotton": None,  # fibre rows not fully extracted as cotton lint area
    "chilli": _lakh_ha_to_acres(2.41),
    "red_gram": _lakh_ha_to_acres(2.22),
    "bengal_gram": 0.0,
    "groundnut": None,
    "sugarcane": _lakh_ha_to_acres(0.27),
    "banana": None,
    "mango": _lakh_ha_to_acres(2.58),
    "oil_palm": None,
    "other": None,
}
AP_SRC = chip(
    "AP Revenue (DM) Kharif-2024 Drought Memorandum — Agriculture Census Kharif 2023-24 (lakh ha)",
    "2023-24",
    "official",
)


def load_district_overrides() -> dict:
    """Khammam etc. from district_context.csv (ha → acres). Season unknown → annual."""
    out = {}
    if not DISTRICT_CTX.exists():
        return out
    rows = DISTRICT_CTX.read_text().splitlines()
    head = rows[0].split(",")
    for line in rows[1:]:
        parts = line.split(",", 6)
        if len(parts) < 6:
            continue
        key, value, unit, scope = parts[0], parts[1], parts[2], parts[3]
        if "Khammam" not in scope:
            continue
        crop = {
            "chillies_area": "chilli",
            "sugarcane_area": "sugarcane",
            "cotton_area": "cotton",
        }.get(key)
        if not crop:
            continue
        try:
            ha = float(value)
        except ValueError:
            continue
        acres = ha * HA_TO_ACRE if unit.strip().lower() in ("ha", "hectare", "hectares") else ha
        out.setdefault("Khammam", {}).setdefault("annual", {})[crop] = {
            "acres": round(acres, 1),
            **chip(
                "Khammam district profile (MCRHRDI / district_context.csv)",
                "pre-2025",
                "official",
            ),
        }
    return out


def napier_cropland_by_mandal() -> tuple[dict, dict]:
    """Return (mandal_key → cropland_acres, mandal_key → meta)."""
    by_m = defaultdict(float)
    meta = {}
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
            district = (c.get("district") or "").strip()
            state = (c.get("state") or "").strip()
            if not mandal or not district:
                continue
            if state and state not in ("Andhra Pradesh", "Telangana", "AP", "TG"):
                # Keep border spill only when state blank; skip clear out-of-AOI.
                if state:
                    continue
            acres = c.get("cropland_acres")
            if acres is None or not math.isfinite(float(acres)):
                continue
            key = f"{state}|{district}|{mandal}"
            by_m[key] += float(acres)
            meta[key] = {"state": state, "district": district, "mandal": mandal}
    return dict(by_m), meta


def crop_inputs() -> dict:
    """Editable per-crop priors with source + status chips."""
    dc = json.loads(DISTRICT_CROPS.read_text()) if DISTRICT_CROPS.exists() else {}
    crops_net = dc.get("crops") or {}
    lib = json.loads(FEED_LIB.read_text()) if FEED_LIB.exists() else {}
    feed = {f.get("crop") or f.get("id"): f for f in (lib.get("feedstocks") or [])}

    # Residue priors from feedstock_library crop_residue entries.
    residue = {
        "paddy": feed.get("paddy") or feed.get("paddy_straw") or {},
        "maize": feed.get("maize") or feed.get("maize_stover") or {},
        "sugarcane": feed.get("sugarcane") or feed.get("cane_trash") or {},
        "cotton": {},
        "chilli": {},
        "red_gram": {},
        "bengal_gram": {},
        "groundnut": {},
        "banana": {},
        "mango": {},
        "oil_palm": {},
        "other": {},
    }
    # Map library ids
    for f in lib.get("feedstocks") or []:
        if f.get("id") == "paddy_straw":
            residue["paddy"] = f
        elif f.get("id") == "maize_stover":
            residue["maize"] = f
        elif f.get("id") == "cane_trash":
            residue["sugarcane"] = f

    # CBG feed / liquid manure uptake — planning priors (editable).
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
    # Product yield t/acre priors (for residue mass) — unverified until DES yield tables wired.
    product_yield = {
        "paddy": 2.2, "maize": 2.5, "cotton": 0.5, "chilli": 1.2,
        "red_gram": 0.6, "bengal_gram": 0.7, "groundnut": 0.8,
        "sugarcane": 35.0, "banana": 12.0, "mango": 4.0, "oil_palm": 8.0, "other": 1.0,
    }

    out = {}
    for crop in CROPS:
        net = crops_net.get(crop) or {}
        r = residue.get(crop) or {}
        rpr = r.get("residue_to_product_ratio")
        surplus = r.get("surplus_fraction")
        out[crop] = {
            "netInrPerAcre": net.get("netInrPerAcre"),
            "net": chip(net.get("source") or "CACP planning prior", "CACP", net.get("status") or "unverified"),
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


def allocate_state_to_mandals(
    state_name: str,
    season_crop: dict,
    state_src: dict,
    cropland: dict,
    meta: dict,
    overrides: dict,
) -> list:
    """Allocate state season×crop acres to mandals by WC cropland share."""
    mandals = [k for k, m in meta.items() if m["state"] == state_name or (
        not m["state"] and any(m["district"] for _ in [0])
    )]
    # Prefer explicit state match; also accept blank state with TG/AP district names later.
    mandals = [k for k, m in meta.items() if m.get("state") == state_name]
    total_wc = sum(cropland[k] for k in mandals) or 0.0
    rows = []
    if total_wc <= 0:
        return rows

    for season, crops in season_crop.items():
        for crop, acres in crops.items():
            if crop not in CROPS:
                continue
            if acres is None:
                for k in mandals:
                    m = meta[k]
                    rows.append({
                        "state": m["state"],
                        "district": m["district"],
                        "mandal": m["mandal"],
                        "season": season,
                        "crop": crop,
                        "acres": None,
                        **chip(state_src["source"], state_src["year"], "unverified"),
                        "method": "missing in published season table",
                        "wcCroplandAcres": round(cropland[k], 1),
                    })
                continue
            for k in mandals:
                m = meta[k]
                share = cropland[k] / total_wc
                # District override (annual) preferred when present for this district+crop.
                ov = overrides.get(m["district"], {}).get("annual", {}).get(crop)
                if ov and season == "kharif":
                    # Split district override across mandals in that district by WC.
                    dist_keys = [x for x in mandals if meta[x]["district"] == m["district"]]
                    dist_wc = sum(cropland[x] for x in dist_keys) or 1.0
                    ac = ov["acres"] * (cropland[k] / dist_wc)
                    rows.append({
                        "state": m["state"],
                        "district": m["district"],
                        "mandal": m["mandal"],
                        "season": season,
                        "crop": crop,
                        "acres": round(ac, 2),
                        "source": ov["source"],
                        "year": ov["year"],
                        "status": "estimated",
                        "method": "district official acres × mandal WorldCover cropland share",
                        "wcCroplandAcres": round(cropland[k], 1),
                    })
                else:
                    rows.append({
                        "state": m["state"],
                        "district": m["district"],
                        "mandal": m["mandal"],
                        "season": season,
                        "crop": crop,
                        "acres": round(float(acres) * share, 2),
                        "source": state_src["source"],
                        "year": state_src["year"],
                        "status": "estimated",
                        "method": "state DES season×crop acres × mandal WorldCover cropland share",
                        "wcCroplandAcres": round(cropland[k], 1),
                    })
    return rows


def main():
    cropland, meta = napier_cropland_by_mandal()
    overrides = load_district_overrides()

    # Normalize state labels on napier meta
    for k, m in list(meta.items()):
        st = m.get("state") or ""
        if st in ("TG", "Telangana State"):
            m["state"] = "Telangana"
        elif st in ("AP", "Andhra"):
            m["state"] = "Andhra Pradesh"

    rows = []
    rows += allocate_state_to_mandals(
        "Telangana", TG_STATE_2023_24, TG_SRC, cropland, meta, overrides,
    )
    # AP: only kharif published in our extract
    ap_season = {"kharif": AP_STATE_KHARIF_2023_24, "rabi": {c: None for c in CROPS}}
    rows += allocate_state_to_mandals(
        "Andhra Pradesh", ap_season, AP_SRC, cropland, meta, overrides,
    )

    # Index for fast lookup
    by_mandal = defaultdict(list)
    for r in rows:
        by_mandal[f"{r['state']}|{r['district']}|{r['mandal']}"].append(r)

    payload = {
        "version": "crop-mix-9.2.0",
        "asOf": "2026-12-12",
        "crops": CROPS,
        "seasons": list(SEASONS),
        "sources": [TG_SRC, AP_SRC],
        "method": (
            "Mandal sown acres = published state (or district override) season×crop acres "
            "× (mandal ESA WorldCover cropland / state WorldCover cropland from Napier H3 tiles). "
            "Not official mandal sown statistics. Missing cells → unverified."
        ),
        "contractTargetAcres": 1298,
        "backupSharePct": 20,
        "cropInputs": crop_inputs(),
        "rows": rows,
        "mandalIndex": {k: len(v) for k, v in by_mandal.items()},
        "stats": {
            "mandalsWithCropland": len(cropland),
            "rows": len(rows),
            "tgWcAcres": round(sum(cropland[k] for k, m in meta.items() if m["state"] == "Telangana"), 1),
            "apWcAcres": round(sum(cropland[k] for k, m in meta.items() if m["state"] == "Andhra Pradesh"), 1),
        },
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")))
    PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC.write_text(json.dumps(payload, separators=(",", ":")))
    print(f"Wrote {OUT} and {PUBLIC}")
    print(json.dumps(payload["stats"], indent=2))
    print("sources:", payload["sources"])


if __name__ == "__main__":
    main()
