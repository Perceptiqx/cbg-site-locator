"""Rebuild map/cbg_siting_map.html from scripts/template.html and data/data.json.

Run from the CBG-Gas-Research folder:
    python3 scripts/make_data.py && mv data.json data/
    python3 scripts/build_page.py   # writes map/cbg_siting_map.html
"""
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = os.path.join(ROOT, "scripts"); D = os.path.join(ROOT, "data")
t = open(os.path.join(S, "template.html"), encoding="utf-8").read()
t = t.replace("/*__LEAFLET_CSS__*/", open(os.path.join(S, "leaflet.css"), encoding="utf-8").read())
t = t.replace("/*__LEAFLET_JS__*/", open(os.path.join(S, "leaflet.js"), encoding="utf-8").read().replace("</script", "<\\/script"))
t = t.replace("/*__STATES__*/", open(os.path.join(D, "states.json"), encoding="utf-8").read())
t = t.replace("/*__DATA__*/", open(os.path.join(D, "data.json"), encoding="utf-8").read())
t = t.replace('const online=all.find(x=>/Online/.test(x.f.t||""));', 'const online=all.find(x=>/online/i.test(x.f.t||""));')
out = os.path.join(ROOT, "map", "cbg_siting_map.html")
open(out, "w", encoding="utf-8").write(t)
print("wrote", out, len(t), "bytes")
