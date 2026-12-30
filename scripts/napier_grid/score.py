"""Apply napier-suitability.json exclude rules and factor product."""

from __future__ import annotations

from typing import Any


def _norm_cat(c: str | None) -> str:
    return " ".join(str(c or "").replace("_", "-").replace("-", " ").split()).title()


def is_loam_or_clay_loam(clay: float | None, sand: float | None) -> bool:
    """USDA-ish: loam / clay loam band used for Napier texture factor 1.0."""
    if clay is None or sand is None:
        return True  # unknown texture → treat as default loam path (factor default)
    silt = max(0.0, 100.0 - clay - sand)
    # Clay loam: clay 27–40, sand 20–45; Loam: clay 7–27, sand 23–52, silt 28–50
    if 27 <= clay <= 40 and 20 <= sand <= 45:
        return True
    if 7 <= clay < 27 and 23 <= sand <= 52 and silt >= 28:
        return True
    return False


def score_cell(cell: dict[str, Any], cfg: dict[str, Any]) -> dict[str, Any]:
    """Mutate/return cell with exclude_reason, factors, suitability, class, yields."""
    ex = cfg["exclude"]
    fac = cfg["factors"]
    base = cfg["base_yield_t_per_acre_yr"]["default"]
    alts = cfg["base_yield_t_per_acre_yr"]["alternatives"]

    cropland = cell.get("cropland_acres") or 0
    slope = cell.get("slope_pct")
    # Standing-water share: fraction of cell with GSW occurrence ≥ 50%.
    standing = cell.get("standing_water_share")
    if standing is None and cell.get("water_occurrence_pct") is not None:
        # Legacy tiles used max occurrence %; treat >20 as full standing for back-compat tests only
        # when standing_water_share is absent.
        standing = None
    ph = cell.get("soil_ph")
    ec = cell.get("ec_dsm")
    sgs = cell.get("summer_green_share")
    canal = cell.get("canal_km")
    gw = _norm_cat(cell.get("gw_category"))
    clay = cell.get("clay_pct")
    sand = cell.get("sand_pct")
    gw_saline = bool(cell.get("saline")) or gw == "Saline"
    aqua = bool(cell.get("aquaculture_or_saltpan"))

    notes: list[str] = []
    drainage_f = 1.0
    class_cap = None  # e.g. "amber"

    wcfg_ex = ex.get("waterlogging") or {}
    stand_excl = float(wcfg_ex.get("standing_share_gt", 0.30))
    stand_drain_lo = float(wcfg_ex.get("seasonal_share_min", 0.10))
    stand_drain_hi = float(wcfg_ex.get("seasonal_share_max", 0.30))
    drain_factor = float(wcfg_ex.get("drainage_factor", 0.85))

    reason = None
    if cropland <= 0:
        reason = ex["cropland_acres_eq_0"]["reason"]
    elif slope is not None and slope > ex["slope_pct_gt"]["value"]:
        reason = ex["slope_pct_gt"]["reason"]
    elif standing is not None and standing > stand_excl:
        reason = (wcfg_ex.get("reason") or ex.get("water_occurrence_pct_gt", {}).get("reason") or "waterlogging")
    elif (ec is not None and ec > ex["ec_dsm_gt"]["value"]) or aqua:
        reason = ex.get("salinity_measured", ex.get("saline", {})).get("reason") or "saline"
    elif ph is not None and ph < ex["ph_lt"]["value"]:
        reason = ex["ph_lt"]["reason"]
    elif ph is not None and ph > ex["ph_gt"]["value"]:
        reason = ex["ph_gt"]["reason"]
    else:
        naw = ex["no_assured_water"]
        gw_bad = gw in {_norm_cat(x) for x in naw["gw_category_in"]}
        if (
            sgs is not None
            and sgs < naw["summer_green_share_lt"]
            and canal is not None
            and canal > naw["canal_km_gt"]
            and gw_bad
        ):
            reason = naw["reason"]

    # Seasonal wetness: not excluded, but drainage discount + class cap
    if reason is None and standing is not None and stand_drain_lo <= standing <= stand_drain_hi:
        drainage_f = drain_factor
        class_cap = "amber"
        notes.append("seasonal wetness 10–30% — drainage factor 0.85, class at most amber")

    # CGWB Saline mandal: no longer an exclusion; EC factor + note
    if reason is None and gw_saline:
        notes.append("groundwater saline in this mandal - check soil EC")

    cell["notes"] = notes or None
    cell["drainage_factor"] = drainage_f if drainage_f != 1.0 else None
    cell["exclude_reason"] = reason
    if reason:
        cell["factors"] = None
        cell["suitability"] = None
        cell["class"] = "grey"
        cell["expected_t_per_acre"] = None
        return cell

    # water factor
    wcfg = fac["water"]
    if (sgs is not None and sgs >= wcfg["high"]["summer_green_share_gte"]) or (
        canal is not None and canal <= wcfg["high"]["or_canal_km_lte"]
    ):
        water_f = wcfg["high"]["value"]
    elif (
        sgs is not None
        and wcfg["mid"]["summer_green_share_min"] <= sgs <= wcfg["mid"]["summer_green_share_max"]
        and gw in {_norm_cat(x) for x in wcfg["mid"]["gw_category_in"]}
    ):
        water_f = wcfg["mid"]["value"]
    else:
        water_f = wcfg["low"]["value"]

    # pH factor
    pcfg = fac["ph"]
    if ph is None:
        ph_f = pcfg["marginal"]  # unknown → mild discount
    elif pcfg["optimal_min"] <= ph <= pcfg["optimal_max"]:
        ph_f = pcfg["optimal"]
    elif (pcfg["marginal_low_min"] <= ph < pcfg["marginal_low_max"]) or (
        pcfg["marginal_high_min"] < ph <= pcfg["marginal_high_max"]
    ):
        ph_f = pcfg["marginal"]
    else:
        ph_f = pcfg["marginal"]

    # EC factor
    ecfg = fac["ec"]
    if gw_saline and ec is None:
        ec_f = float(ecfg.get("gw_saline", 0.7))
    elif ec is None:
        ec_f = ecfg["unknown"]
    elif ec < 2:
        ec_f = ecfg["lt_2"]
    elif ec <= 4:
        ec_f = ecfg["from_2_to_4"]
    else:
        ec_f = ecfg["from_2_to_4"]

    # texture factor
    tcfg = fac["texture"]
    if sand is not None and sand > tcfg["sandy_sand_pct_gt"]:
        tex_f = tcfg["sandy"]
    elif clay is not None and clay > tcfg["heavy_clay_pct_gt"]:
        tex_f = tcfg["heavy_clay"]
    elif clay is None or sand is None:
        tex_f = tcfg["default"]
    elif is_loam_or_clay_loam(clay, sand):
        tex_f = tcfg["loam_or_clay_loam"]
    else:
        tex_f = tcfg["default"]

    suitability = round(water_f * ph_f * ec_f * tex_f * drainage_f, 4)
    cell["factors"] = {
        "water": water_f,
        "ph": ph_f,
        "ec": ec_f,
        "texture": tex_f,
        "drainage": drainage_f,
    }
    cell["suitability"] = suitability
    if suitability >= 0.8:
        cell["class"] = "green"
    elif suitability >= 0.5:
        cell["class"] = "amber"
    else:
        cell["class"] = "red"

    if class_cap == "amber" and cell["class"] == "green":
        cell["class"] = "amber"

    yields = {str(base): round(base * suitability, 2)}
    for a in alts:
        yields[str(a)] = round(a * suitability, 2)
    cell["expected_t_per_acre"] = yields
    return cell
