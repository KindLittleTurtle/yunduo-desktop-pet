// Shared SVG helpers for the two pets.
// The character SVG uses a 192x208 viewBox: feet baseline at y=196, body centered on x=96.

export const CELL_W = 192;
export const CELL_H = 208;

export const n = (v) => Math.round(v * 1000) / 1000;

export function star(cx, cy, r, fill, rot = 0, opacity = 1) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rad = (i % 2 === 0 ? r : r * 0.45);
    const a = (-Math.PI / 2) + (i * Math.PI) / 5 + (rot * Math.PI) / 180;
    pts.push(`${n(cx + Math.cos(a) * rad)},${n(cy + Math.sin(a) * rad)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" opacity="${opacity}"/>`;
}

export function flower(cx, cy, r, petal, center, rot = 0) {
  let out = `<g transform="translate(${cx},${cy}) rotate(${rot})">`;
  for (let i = 0; i < 5; i++) {
    const a = (i * 72) * Math.PI / 180;
    out += `<ellipse cx="${n(Math.cos(a) * r * 0.9)}" cy="${n(Math.sin(a) * r * 0.9)}" rx="${n(r * 0.72)}" ry="${n(r * 0.5)}" fill="${petal}" transform="rotate(${i * 72})"/>`;
  }
  out += `<circle r="${n(r * 0.45)}" fill="${center}"/></g>`;
  return out;
}

// Soft top-light shading blob used on several parts.
export function gloss(cx, cy, rx, ry, opacity = 0.55) {
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#ffffff" opacity="${opacity}"/>`;
}

export function shadow(pose) {
  const k = pose.air || 0;
  const rx = 46 - k * 14;
  const op = 0.16 - k * 0.08;
  return `<ellipse cx="96" cy="198" rx="${n(rx)}" ry="${n(7 - k * 2)}" fill="#000000" opacity="${n(op)}"/>`;
}

// Eyelid: a pink disc that slides down over the eye to blink or squint.
export function lid(cx, cy, r, color, open) {
  if (open >= 0.999) return '';
  const h = n(r * 2 * (1 - open));
  return `<g clip-path="url(#eyeClip${cx}${cy})">
    <rect x="${n(cx - r - 2)}" y="${n(cy - r - 2)}" width="${n(r * 2 + 4)}" height="${n(h + 2)}" fill="${color}"/>
  </g>`;
}

export function clipCircle(id, cx, cy, r) {
  return `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function wobble(t, cycles = 1, phase = 0) {
  return Math.sin((t * cycles + phase) * Math.PI * 2);
}