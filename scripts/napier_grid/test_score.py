"""Quick scoring checks (run: python3 -m napier_grid.test_score)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from napier_grid.score import score_cell  # noqa: E402


def main():
    cfg = json.loads((ROOT / "webapp/src/config/napier-suitability.json").read_text())
    grey = score_cell({"cropland_acres": 0, "slope_pct": 1, "standing_water_share": 0}, cfg)
    assert grey["class"] == "grey" and grey["exclude_reason"] == "no cropland"

    # Standing water >30% → waterlogging
    wet = score_cell(
        {
            "cropland_acres": 10,
            "slope_pct": 1,
            "standing_water_share": 0.35,
            "soil_ph": 7,
            "summer_green_share": 0.6,
            "canal_km": 5,
            "gw_category": "Safe",
            "clay_pct": 30,
            "sand_pct": 35,
        },
        cfg,
    )
    assert wet["class"] == "grey" and wet["exclude_reason"] == "waterlogging", wet

    # 10–30% standing → scored, drainage 0.85, class ≤ amber
    seasonal = score_cell(
        {
            "cropland_acres": 40,
            "slope_pct": 2,
            "standing_water_share": 0.2,
            "soil_ph": 6.8,
            "summer_green_share": 0.7,
            "canal_km": 1.0,
            "gw_category": "Safe",
            "clay_pct": 28,
            "sand_pct": 40,
            "ec_dsm": 1.0,
        },
        cfg,
    )
    assert seasonal["class"] == "amber", seasonal
    assert seasonal["factors"]["drainage"] == 0.85, seasonal

    # CGWB Saline mandal is NOT an exclusion
    saline_gw = score_cell(
        {
            "cropland_acres": 40,
            "slope_pct": 2,
            "standing_water_share": 0.0,
            "soil_ph": 6.8,
            "summer_green_share": 0.7,
            "canal_km": 1.0,
            "gw_category": "Saline",
            "saline": True,
            "clay_pct": 28,
            "sand_pct": 40,
        },
        cfg,
    )
    assert saline_gw["class"] != "grey", saline_gw
    assert saline_gw["factors"]["ec"] == 0.7, saline_gw
    assert any("groundwater saline" in n for n in (saline_gw.get("notes") or [])), saline_gw

    good = score_cell(
        {
            "cropland_acres": 40,
            "slope_pct": 2,
            "standing_water_share": 0.0,
            "soil_ph": 6.8,
            "summer_green_share": 0.7,
            "canal_km": 1.0,
            "gw_category": "Safe",
            "clay_pct": 28,
            "sand_pct": 40,
            "ec_dsm": 1.0,
        },
        cfg,
    )
    assert good["class"] == "green", good
    assert good["suitability"] == 1.0, good
    print("score tests ok")


if __name__ == "__main__":
    main()
