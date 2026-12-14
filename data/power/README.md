# Substation name lists (TRANSCO / DISCOM)

Used by `scripts/build_substations.js` after APIIC and before OSM fill.

- AP TRANSCO + DISCOM points come from APIIC GIS (live WFS) — no CSV required.
- TG TRANSCO / TGSPDCL / TGNPDCL: add CSV rows here (`name,village,mandal,state,voltage,operator`).
  Geocode drops matches more than 3 km from the named village.
