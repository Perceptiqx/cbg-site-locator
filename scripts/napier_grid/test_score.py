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
    grey = score_cell({"cropland_acres": 0, "slope_pct": 1, "water_occurrence_pct": 0}, cfg)
    assert grey["class"] == "grey" and grey["exclude_reason"] == "no cropland"
    wet = score_cell(
        {
            "cropland_acres": 10,
            "slope_pct": 1,
            "water_occurrence_pct": 25,
            "soil_ph": 7,
            "summer_green_share": 0.6,
            "canal_km": 5,
            "gw_category": "Safe",
            "clay_pct": 30,
            "sand_pct": 35,
        },
        cfg,
    )
    assert wet["class"] == "grey" and wet["exclude_reason"] == "waterlogging"
    good = score_cell(
        {
            "cropland_acres": 40,
            "slope_pct": 2,
            "water_occurrence_pct": 1,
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
