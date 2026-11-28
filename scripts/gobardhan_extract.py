"""Turn the GOBARdhan public locator JSON into CSVs.

Get the JSON: open https://gobardhan.gov.in in a browser, open
https://gobardhan.gov.in/api/v1/public/locator and save it as
data/gobardhan/gobardhan_locator_raw.json, then run:
    python3 scripts/gobardhan_extract.py
"""
import csv, json, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "data", "gobardhan")
j = json.load(open(os.path.join(D, "gobardhan_locator_raw.json"), encoding="utf-8"))
R = float(j.get("clusterRadiusKm") or 75)
AP_TG = ("andhra pradesh", "telangana")
inst = lambda s: any(k in (s or "").lower() for k in AP_TG)

def hav(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))

def f(v):
    try: return float(v)
    except (TypeError, ValueError): return None

def write(name, rows, cols):
    p = os.path.join(D, f"gobardhan_{name}.csv")
    with open(p, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in cols})
    print(f"{name}: {len(rows)} rows")

plants = [p for p in j["plants"] if f(p.get("lat")) is not None and f(p.get("lng")) is not None]
clusters = j["clusters"]
tapoffs = [c for c in clusters if str(c.get("tapOffAvailable")).lower() == "true"]

near = {}
for c in clusters:
    cl, cg = f(c["lat"]), f(c["lng"])
    lst = sorted(((hav(cl, cg, f(p["lat"]), f(p["lng"])), p) for p in plants), key=lambda x: x[0])
    near[c["clusterId"]] = [(d, p) for d, p in lst if d <= R]

def cl_row(c):
    n = near[c["clusterId"]]
    return {**c, "plants_within_75km": len(n),
            "tpd_within_75km": round(sum(f(p.get("capacityTpd")) or 0 for _, p in n), 1),
            "operational_within_75km": sum(1 for _, p in n if p.get("status") == "operational"),
            "aptg_plants_within_75km": sum(1 for _, p in n if inst(p.get("state"))),
            "nearest_plant": n[0][1]["name"] if n else "", "nearest_plant_km": round(n[0][0], 2) if n else ""}

CL_COLS = ["code", "name", "state", "district", "lat", "lng", "tapOffAvailable", "status", "pipelineNetwork",
           "pipelineName", "gridPipelineOperator", "capacityTpd", "memberPlantCount", "plants_within_75km",
           "tpd_within_75km", "operational_within_75km", "aptg_plants_within_75km", "nearest_plant", "nearest_plant_km", "clusterId"]
aptg_cl = [c for c in clusters if inst(c.get("state")) or any(inst(p.get("state")) for _, p in near[c["clusterId"]])]
write("clusters_aptg", [cl_row(c) for c in aptg_cl], CL_COLS)
write("clusters_india", [cl_row(c) for c in clusters], CL_COLS)

links = []
for c in aptg_cl:
    for d, p in near[c["clusterId"]]:
        links.append({"cluster_code": c["code"], "cluster_name": c["name"], "cluster_state": c["state"],
                      "tapOffAvailable": c["tapOffAvailable"], "pipelineNetwork": c["pipelineNetwork"],
                      "cluster_lat": c["lat"], "cluster_lng": c["lng"], "plantId": p["plantId"], "plant_name": p["name"],
                      "plant_state": p["state"], "plant_district": p["district"], "plant_status": p["status"],
                      "capacityTpd": p["capacityTpd"], "feedstock": p["feedstockCategory"], "plant_lat": p["lat"],
                      "plant_lng": p["lng"], "distance_km": round(d, 2)})
write("cluster_plant_links_aptg", links, list(links[0].keys()) if links else ["cluster_code"])

def plant_row(p):
    best = min(((hav(f(p["lat"]), f(p["lng"]), f(c["lat"]), f(c["lng"])), c) for c in tapoffs), key=lambda x: x[0])
    return {**p, "nearest_tapoff_ipsv": best[1]["name"], "nearest_tapoff_code": best[1]["code"],
            "nearest_tapoff_pipeline": best[1]["pipelineNetwork"], "nearest_tapoff_km": round(best[0], 2)}

P_COLS = ["plantId", "name", "state", "district", "tehsil", "village", "pincode", "address", "lat", "lng", "status",
          "capacityTpd", "feedstockCategory", "gaId", "gaName", "clusterId", "clusterStatus", "legacyGobardhanId",
          "nearest_tapoff_ipsv", "nearest_tapoff_code", "nearest_tapoff_pipeline", "nearest_tapoff_km"]
write("plants_aptg", [plant_row(p) for p in plants if inst(p.get("state"))], P_COLS)
write("plants_india", [plant_row(p) for p in plants], P_COLS)

GA_COLS = ["gaId", "gaName", "stateName", "cgdEntityName", "cgdCode", "gaCapacityTpd", "intakeCapacityTpd",
           "committedOfftakeTpd", "residualCapacityTpd", "contributionPercent", "category"]
ga = j.get("gaResidualCapacities", [])
write("ga_capacity_aptg", [g for g in ga if inst(g.get("stateName"))], GA_COLS)
write("ga_capacity_india", ga, GA_COLS)
print("locator generatedAt:", j.get("generatedAt"))
