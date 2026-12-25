// Painting helpers for night landscapes: noise, colour maths, per-pixel shading and pines.
// Scenes paint at twice the panel's size and shrink the result, which smooths every edge.

export const W = 800;
export const H = 480;
export const SS = 2;

export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/** Colour along a list of [position, colour] stops. */
export function ramp(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++)
    if (t <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  return stops[stops.length - 1][1];
}

/** Smooth 2D value noise, 0 to 1. */
export function makeNoise(rnd) {
  const grid = Float32Array.from({ length: 65536 }, rnd);
  const at = (x, y) => grid[((y & 255) << 8) | (x & 255)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return lerp(lerp(at(xi, yi), at(xi + 1, yi), fx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), fx), fy);
  };
}

export function fbm(noise, x, y, octaves = 5, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x + i * 17.3, y + i * 9.1) * amp;
    total += amp;
    amp *= gain;
    x *= 2.03;
    y *= 2.03;
  }
  return sum / total;
}

/** fbm with sharp crests, for rock. */
export function ridged(noise, x, y, octaves = 5) {
  let sum = 0;
  let amp = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += (1 - Math.abs(noise(x + i * 31.7, y + i * 11.9) * 2 - 1)) * amp;
    total += amp;
    amp *= 0.5;
    x *= 2.07;
    y *= 2.07;
  }
  return sum / total;
}

/**
 * Runs `shade(x, y, under)` for every pixel from `top` down, in panel coordinates. It returns
 * [r, g, b, alpha 0-1] or null to leave the pixel alone.
 */
export function pixels(ctx, shade, top = 0, bottom = H) {
  const w = W * SS;
  const y0 = Math.max(0, Math.floor(top * SS));
  const h = Math.min(H * SS, Math.ceil(bottom * SS)) - y0;
  const img = ctx.getImageData(0, y0, w, h);
  const d = img.data;
  const under = [0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      under[0] = d[i];
      under[1] = d[i + 1];
      under[2] = d[i + 2];
      const c = shade(x / SS, (y + y0) / SS, under);
      if (!c) continue;
      const a = c[3] ?? 1;
      for (let k = 0; k < 3; k++) d[i + k] = under[k] + (c[k] - under[k]) * a;
      d[i + 3] = 255;
    }
  ctx.putImageData(img, 0, y0);
}

/**
 * A soft additive pool of light. `ry` flattens it for light lying on the ground. A larger
 * `falloff` spreads the brightness further from the centre.
 */
export function pool(ctx, x, y, rx, ry, color, alpha, falloff = 0.35) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, css(color, alpha));
  for (let i = 1; i < 10; i++) g.addColorStop(i / 10, css(color, alpha * (1 - i / 10) ** (1.4 / falloff)));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
}

/**
 * Lamp light lying on blue snow. Adding orange to blue gives grey, so this paints over it
 * instead, passing through rose on the way out as real snow does.
 */
export function lampOnSnow(ctx, x, y, rx, ry, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(255,208,128,${alpha})`);
  g.addColorStop(0.22, `rgba(255,170,88,${alpha * 0.86})`);
  g.addColorStop(0.45, `rgba(255,140,98,${alpha * 0.46})`);
  g.addColorStop(0.7, `rgba(196,110,140,${alpha * 0.18})`);
  g.addColorStop(1, 'rgba(110,84,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
}

/**
 * A snow-laden pine built from overlapping boughs, lowest first. Each bough is a dark needle
 * shape with clumps of snow along its top.
 *
 * o = { width, needle, deep, lit, shade, snow: 0-1, light: -1..1 (side the moon is on) }
 */
export function pine(ctx, rnd, x, y, h, o) {
  const half = (h * (o.width ?? 0.44)) / 2;
  const light = o.light ?? 1;
  const snow = o.snow ?? 1;
  const tiers = Math.round(clamp(h / 7, 7, 30));
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = css(mix(o.deep, [20, 12, 10], 0.4));
  ctx.fillRect(x - h * 0.017, y - h * 0.12, h * 0.034, h * 0.12);
  for (let i = tiers; i >= 0; i--) {
    const t = i / tiers;
    const ty = y - h * 0.09 - (1 - t) * h * 0.9;
    const reach = half * (0.05 + 0.95 * t ** 0.92) * (0.86 + rnd() * 0.24);
    const n = Math.max(3, Math.round(3 + t * 6));
    const order = [];
    for (let k = 0; k < n; k++) order.push(((k + 0.5) / n) * 2 - 1 + (rnd() - 0.5) * 0.22);
    // Outer boughs first, so the ones facing the viewer lie on top.
    order.sort((a, b) => Math.abs(b) - Math.abs(a));
    for (const u of order) {
      const len = reach * (0.84 + rnd() * 0.3);
      const ex = x + clamp(u, -1, 1) * len;
      const drop = h * (0.03 + 0.05 * t) * (0.8 + rnd() * 0.5) + (1 - Math.abs(u)) * h * 0.03 * (0.4 + t);
      const ey = ty + drop;
      const mx = lerp(x, ex, 0.55);
      const my = ty + drop * 0.25;
      const thick = (h * (0.17 + 0.2 * t)) / tiers ** 0.72;
      const side = clamp(0.5 + u * light * 0.62);
      // Needles: a tapering wedge with a ragged lower edge.
      ctx.fillStyle = css(mix(o.deep, o.needle, 0.25 + side * 0.6 + rnd() * 0.15));
      ctx.beginPath();
      ctx.moveTo(x, ty - thick * 0.6);
      ctx.quadraticCurveTo(mx, my - thick * 0.4, ex, ey);
      const teeth = Math.max(3, Math.round(len / (h * 0.022)));
      for (let k = teeth; k >= 0; k--) {
        const s = k / teeth;
        const bx = lerp(x, ex, s);
        const by = lerp(lerp(ty, my, s), lerp(my, ey, s), s);
        ctx.lineTo(bx + h * 0.004 * Math.sign(u), by + thick * (1.45 - s * 0.7) * (0.65 + rnd() * 0.75));
        ctx.lineTo(bx - h * 0.006, by + thick * 0.55);
      }
      ctx.closePath();
      ctx.fill();
      // Snow: clumps along the top, shaded copy first and the moonlit copy just above it.
      const clumps = Math.max(3, Math.round(len / (thick * 0.62)));
      const pts = [];
      for (let k = 0; k <= clumps; k++) {
        const s = lerp(0.16, 1.02, k / clumps);
        if (rnd() > 0.2 + snow * 0.62) continue;
        pts.push([
          lerp(lerp(x, mx, s), lerp(mx, ex, s), s) + (rnd() - 0.5) * h * 0.006,
          lerp(lerp(ty, my, s), lerp(my, ey, s), s) - thick * 0.1,
          thick * (0.2 + 0.36 * rnd()) * (1.05 - 0.45 * Math.abs(s - 0.55)) * (0.55 + snow * 0.5),
        ]);
      }
      const blobs = (color, dx, dy, grow) => {
        ctx.fillStyle = css(color);
        ctx.beginPath();
        for (const [px, py, r] of pts) {
          ctx.moveTo(px + dx + r * 1.5 * grow, py + dy);
          ctx.ellipse(px + dx, py + dy, r * 1.5 * grow, r * grow, 0, 0, 7);
        }
        ctx.fill();
      };
      const bright = side ** 1.5 * (1.1 - t * 0.25) * (0.7 + rnd() * 0.5);
      blobs(mix(o.shade, o.lit, bright * 0.3), 0, thick * 0.12, 1);
      blobs(mix(o.shade, o.lit, clamp(bright)), light * thick * 0.08, -thick * 0.14, 0.68);
    }
  }
  ctx.restore();
}

/** Shrinks the double-size painting to a panel frame, with a little grain against banding. */
export function finish(canvas, ctx, rnd, grain = 1.6) {
  const out = canvas(W, H);
  out.imageSmoothingQuality = 'high';
  out.drawImage(ctx.canvas, 0, 0, W, H);
  const img = out.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const g = (rnd() - 0.5) * 2 * grain;
    for (let k = 0; k < 3; k++) img.data[i + k] += g;
  }
  return img;
}
