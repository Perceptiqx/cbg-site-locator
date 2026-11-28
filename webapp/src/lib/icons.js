// Canvas-drawn markers registered as MapLibre images. Images are regenerated on demand
// (styleimagemissing) so they survive base-map switches.
const PR = 2; // draw at 2x for crisp retina rendering
const registry = new Map();

export const iconId = ({ shape, color, glyph = '', size = 1 }) => `ic:${shape}:${color}:${glyph}:${(+size).toFixed(2)}`;

function draw({ shape, color, glyph = '', size = 1 }) {
  const base = shape === 'pin' ? 30 : 22;
  const w = Math.round(base * size), h = Math.round((shape === 'pin' ? 40 : 22) * size);
  const c = document.createElement('canvas'); c.width = w * PR; c.height = h * PR;
  const x = c.getContext('2d'); x.scale(PR, PR);
  x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 3 * size; x.shadowOffsetY = 1;
  x.fillStyle = color; x.strokeStyle = '#fff'; x.lineWidth = 1.6 * size;
  const cx = w / 2, r = (base / 2 - 2) * size;
  x.beginPath();
  if (shape === 'pin') {
    const cy = r + 2;
    x.moveTo(cx, h - 1.5);
    x.bezierCurveTo(cx - r * 0.35, h - r * 0.9, cx - r, cy + r * 0.55, cx - r, cy);
    x.arc(cx, cy, r, Math.PI, 0);
    x.bezierCurveTo(cx + r, cy + r * 0.55, cx + r * 0.35, h - r * 0.9, cx, h - 1.5);
  } else if (shape === 'diamond') {
    x.moveTo(cx, 1.5); x.lineTo(w - 1.5, h / 2); x.lineTo(cx, h - 1.5); x.lineTo(1.5, h / 2); x.closePath();
  } else if (shape === 'square') {
    const p = 2.5 * size, rr = 4 * size;
    x.roundRect ? x.roundRect(p, p, w - 2 * p, h - 2 * p, rr) : x.rect(p, p, w - 2 * p, h - 2 * p);
  } else if (shape === 'hex') {
    for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; x.lineTo(cx + r * Math.cos(a), h / 2 + r * Math.sin(a)); }
    x.closePath();
  } else x.arc(cx, h / 2, r, 0, Math.PI * 2);
  x.fill(); x.shadowColor = 'transparent'; x.stroke();
  if (glyph) {
    x.fillStyle = '#fff';
    x.font = `700 ${Math.round((shape === 'pin' ? 14 : 11) * size)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(glyph, cx, shape === 'pin' ? r + 2.5 : h / 2 + 0.5);
  }
  return { width: c.width, height: c.height, data: new Uint8Array(x.getImageData(0, 0, c.width, c.height).data.buffer) };
}

// Register a spec without drawing; the map draws it when a layer first asks for it.
export function registerIcon(spec) { const id = iconId(spec); registry.set(id, spec); return id; }

export function ensureIcon(map, spec) {
  const id = iconId(spec);
  registry.set(id, spec);
  if (!map.hasImage(id)) map.addImage(id, draw(spec), { pixelRatio: PR });
  return id;
}

export function installIconHandler(map) {
  map.on('styleimagemissing', e => {
    const spec = registry.get(e.id);
    if (spec && !map.hasImage(e.id)) map.addImage(e.id, draw(spec), { pixelRatio: PR });
  });
}

// Small data-URL version for legends and cards.
export function iconURL(spec) {
  const { width, height, data } = draw(spec);
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer), width, height), 0, 0);
  return c.toDataURL();
}
