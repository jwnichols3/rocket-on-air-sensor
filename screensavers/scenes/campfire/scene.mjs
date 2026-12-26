// Lakeside campfire: night on the shore of a mountain lake. A fire burns inside a ring of
// stones, with a tent and pines on the right, and the Milky Way stands over the peaks and in
// the still water. The upper left sky is left calm for text.
//
// Everything on the shore is painted in its daylight colours and then lit by two lights: a dim
// blue sky, and the fire, which fades with distance. The panel adds the flames, sparks,
// breathing firelight and twinkling stars.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, ridged, pixels, pool, pine, finish } from '../../lib/paint.mjs';

const TAU = Math.PI * 2;
/** Where the far shore meets the water. */
const FAR = 254;
/** The middle of the fire's ember bed. */
const FIRE = { x: 516, y: 418 };
/** The near shoreline. Below it is ground. */
const shore = (x) => 366 - 30 * smooth(420, 800, x) + 8 * smooth(260, 0, x) + 3.5 * Math.sin(x * 0.021) + 1.6 * Math.sin(x * 0.067 + 1);

const SKYLIGHT = [0.09, 0.135, 0.25];
const FIRELIGHT = [1.62, 0.8, 0.3];

/** Firelight reaching a point: `z` is towards the viewer, `n` is the way the surface faces. */
function firelight(x, up, z, n) {
  const l = [FIRE.x - x, 40 - up, -z];
  const d = Math.hypot(...l);
  const facing = (n[0] * l[0] + n[1] * l[1] + n[2] * l[2]) / d;
  return clamp(facing * 0.86 + 0.14) / (1 + (d / 118) ** 2);
}
const lightUp = (albedo, fire, sky = 1) => albedo.map((v, k) => 255 * (1 - Math.exp(-(v / 255) * (SKYLIGHT[k] * sky + FIRELIGHT[k] * fire * 1.9))));

export default async function campfire({ canvas, masks, random }) {
  const noise = makeNoise(random(47));
  const ctx = canvas(W * SS, H * SS);

  paintSky(ctx, noise);
  const skyline = paintPeaks(ctx, noise, random(8));
  // The stars come after the lake: ripples would draw each reflected one out into a zigzag.
  paintLake(ctx, noise, random(15));
  paintStars(ctx, skyline, random(5));
  const paint = { canvas, ctx, noise };
  paintPines(paint, random(23));
  paintGround(ctx, noise);
  paintTent(paint);
  paintShoreThings(paint, random(61));
  paintFire(paint, random(17));
  paintGrass(paint, random(33));
  // The corners fall dark and hold the eye on the fire.
  ctx.save();
  ctx.scale(SS, SS);
  const edge = ctx.createRadialGradient(450, 260, 250, 450, 260, 560);
  edge.addColorStop(0, 'rgba(2,3,10,0)');
  edge.addColorStop(1, 'rgba(2,3,10,.46)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const image = finish(canvas, ctx, random(3), 1.3);

  const s = random(77);
  const stars = [];
  while (stars.length < 46) {
    const x = 10 + s() * 700;
    const y = 8 + s() * 170;
    // Few behind the text, most along the Milky Way.
    if (s() < (x < 470 ? 0.14 : 0.35) + 0.65 * Math.exp(-(((x - milkyX(y)) / 90) ** 2))) stars.push({ x, y, color: (s() * 3) | 0, phase: (s() * 256) | 0 });
  }
  const glints = Array.from({ length: 26 }, () => {
    const y = FAR + 12 + s() * 88;
    return { x: s() < 0.5 ? s() * 470 : milkyX(mirror(y)) + (s() - 0.5) * 110, y, color: (s() * 2) | 0, phase: (s() * 256) | 0 };
  });

  return {
    id: 'campfire',
    name: 'Lakeside campfire',
    theme: 'nature',
    description: 'A campfire and a glowing tent by a still mountain lake, under the Milky Way.',
    fps: 20,
    background: { image },
    text: { x: 242, y: 124, align: 'center', color: '#fbf0df', shadow: 165 },
    assets: {
      flames: { kind: 'mask', frames: flameFrames(random(90)) },
      spark: { kind: 'mask', frames: [masks.soft(1.6)] },
      sparkBig: { kind: 'mask', frames: [masks.soft(2.3)] },
      groundGlow: { kind: 'mask', frames: [oval(136, 26)] },
      airGlow: { kind: 'mask', frames: [oval(44, 40)] },
      firePoint: { kind: 'points', points: [{ x: FIRE.x, y: 440, phase: 0 }, { x: FIRE.x, y: 440, phase: 97 }] },
      warmPoints: { kind: 'points', points: [{ x: 640, y: 372, phase: 30 }, { x: 424, y: 424, phase: 150 }] },
      stars: { kind: 'points', points: stars },
      glints: { kind: 'points', points: glints },
      star: { kind: 'mask', frames: [masks.glow(2.6, 0.16)] },
      glint: { kind: 'mask', frames: [oval(6, 1.6)] },
    },
    layers: [
      { type: 'lights', points: 'stars', asset: 'star', blend: 'add', mode: 'twinkle', periodMs: 5200, alpha: [0, 220], colors: ['#ffffff', '#c6d8ff', '#ffe4c4'] },
      { type: 'lights', points: 'glints', asset: 'glint', blend: 'add', mode: 'twinkle', periodMs: 4600, alpha: [0, 105], colors: ['#bcd2f6', '#e6dfe6'] },
      { type: 'lights', points: 'firePoint', asset: 'groundGlow', blend: 'add', mode: 'twinkle', periodMs: 1500, alpha: [6, 46], colors: ['#ff8a35'] },
      { type: 'lights', points: 'warmPoints', asset: 'airGlow', blend: 'add', mode: 'twinkle', periodMs: 1900, alpha: [4, 34], colors: ['#ff8a3a'] },
      // The same heat picture four times. The first covers the blue night behind, which would
      // turn thin flame pink. In the rest red saturates first and then green, so thin flame
      // stays red, thick flame is gold and only the heart is nearly white.
      ...[['#c83204', 'normal'], ['#e84006', 'add'], ['#ff6e10', 'add'], ['#a86a28', 'add']].map(([color, blend]) => ({ type: 'sprite', asset: 'flames', blend, colors: [color], from: [FIRE.x - FLAME.w / 2, FIRE.y + 8 - FLAME.h], frameMs: 80 })),
      { type: 'particles', asset: 'spark', blend: 'add', count: 20, region: [FIRE.x - 26, 316, 52, 80], vx: [-9, 12], vy: [-58, -26], swayPx: 7, swayMs: 1700, lifeMs: 2600, alpha: [150, 255], colors: ['#ff9a3a', '#ffc46a', '#ff7420'] },
      { type: 'particles', asset: 'sparkBig', blend: 'add', count: 6, region: [FIRE.x - 20, 300, 40, 60], vx: [-6, 16], vy: [-46, -24], swayPx: 12, swayMs: 2600, lifeMs: 4200, alpha: [150, 230], colors: ['#ffa646', '#ff8226'] },
    ],
  };
}

// ---- far away ---------------------------------------------------------------------------

/** The middle of the Milky Way at each height. */
const milkyX = (y) => 676 - y * 0.8;
/** The height in the sky that a point on the water reflects. */
const mirror = (y) => FAR - (y - FAR) * 1.9;

function paintSky(ctx, noise) {
  const sky = [[0, hex('#040817')], [0.35, hex('#081330')], [0.7, hex('#10264c')], [0.92, hex('#1f4266')], [1, hex('#33597a')]];
  pixels(
    ctx,
    (x, y) => {
      let c = ramp(sky, y / FAR);
      const bend = (fbm(noise, x * 0.008 + 5, y * 0.008, 4) - 0.5) * 70;
      const off = (x - milkyX(y) + bend) * 0.78;
      const along = y * 1.2 + x * 0.3;
      const gas = fbm(noise, off * 0.02 + 30, along * 0.017 + 4, 8, 0.62);
      const near = smooth(-40, 210, y);
      const core = Math.exp(-((off / (40 + 16 * near)) ** 2));
      const wide = Math.exp(-((off / 118) ** 2));
      const dust = smooth(0.46, 0.68, fbm(noise, off * 0.03 + 80, along * 0.021 + 31, 8, 0.64)) * Math.exp(-(((off + 5) / 44) ** 2));
      const glow = wide * (0.12 + 0.5 * smooth(0.3, 0.75, gas)) + core * (0.2 + 0.66 * smooth(0.32, 0.72, gas));
      const tint = mix(hex('#4f70d0'), mix(hex('#cfa8d6'), hex('#ffcf9e'), near), core * 0.9);
      const through = Math.exp(-2.1 * dust);
      c = c.map((v, k) => 255 * (1 - (1 - v / 255) * Math.exp(-(tint[k] / 255) * glow * 0.86 * through ** [0.8, 1, 1.16][k])));
      return c;
    },
    0,
    FAR + 2,
  );
}

/** Stars above the `skyline`, crowded along the Milky Way, and faint smears of them in the water. */
function paintStars(ctx, skyline, rnd) {
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 6400; i++) {
    const x = rnd() * W;
    const y = rnd() * 240;
    const band = Math.exp(-(((x - milkyX(y)) / 88) ** 2));
    if (rnd() > 0.13 + 0.87 * band || y > skyline[Math.round(x * SS)] - 2) continue;
    const big = rnd() ** 11;
    const c = mix(hex('#b9ceff'), hex('#fff0d8'), rnd());
    const a = (0.14 + 0.62 * rnd() ** 1.6 + 0.4 * big) * smooth(250, 150, y);
    ctx.fillStyle = css(c, a);
    ctx.beginPath();
    ctx.arc(x, y, 0.3 + big * 0.9, 0, TAU);
    ctx.fill();
    if (big > 0.4) pool(ctx, x, y, 7, 7, hex('#a9c4ff'), 0.4 * a);
    if (rnd() < 0.1 + big) {
      const wy = FAR + (FAR - y) / 1.9;
      ctx.fillStyle = css(c, a * 0.42);
      ctx.beginPath();
      ctx.ellipse(x, wy, 0.9 + 1.6 * big, 0.45, 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function mist(ctx, y, h, color, alpha) {
  const g = ctx.createLinearGradient(0, y - h, 0, y + h * 0.4);
  g.addColorStop(0, css(color, 0));
  g.addColorStop(0.72, css(color, alpha));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, y - h, W, h * 1.4);
}

function paintPeaks(ctx, noise, rnd) {
  const range = (seed, base, tall, peaks) =>
    Float32Array.from({ length: W * SS + 1 }, (_, i) => {
      const x = i / SS;
      let h = 0;
      for (const [at, wide, high] of peaks) h = Math.max(h, high * Math.max(0, 1 - Math.abs(x - at) / wide) ** 1.15);
      return base - tall * h - 26 * (ridged(noise, x * 0.017 + seed, seed, 6) - 0.45) * (0.4 + h);
    });
  const layers = [
    { crest: range(3, 236, 92, [[130, 200, 0.6], [330, 150, 0.52], [640, 180, 1.02], [770, 130, 0.76], [20, 120, 0.42]]), dark: '#152a4a', light: '#7f9cc4', haze: '#2b4e74', fade: 74 },
    { crest: range(12, 246, 40, [[60, 210, 0.9], [410, 170, 0.6], [760, 220, 1.2]]), dark: '#0b1a33', light: '#38557e', haze: '#1b3857', fade: 40 },
  ];
  for (const { crest, dark, light, haze, fade } of layers) {
    const rock = (x, y) => {
      const bend = (fbm(noise, x * 0.012, y * 0.015, 3) - 0.5) * 30;
      return ridged(noise, (x + bend) * 0.02 + y * 0.006, (y + bend) * 0.021 + 7, 6);
    };
    pixels(
      ctx,
      (x, y, under) => {
        const depth = y - crest[Math.round(x * SS)];
        if (depth < -0.5) return null;
        const slope = (rock(x + 1.2, y) - rock(x - 1.2, y)) * 7 + (rock(x, y + 1.2) - rock(x, y - 1.2)) * 2.4;
        // Snow lies on the high slopes that face the bright side of the sky.
        const snow = smooth(0.1, 0.9, 0.34 + slope * 0.8) * smooth(fade, 4, depth + 16 * noise(x * 0.06, y * 0.06));
        let c = mix(hex(dark), hex(light), snow * 0.86);
        c = mix(c, hex(haze), 0.8 * smooth(fade * 0.3, fade * 1.15, depth));
        return [...mix(under, c, clamp(depth + 0.5)), 1];
      },
      110,
      FAR + 2,
    );
  }
  const skyline = layers[0].crest.map((v, i) => Math.min(v, layers[1].crest[i]));
  ctx.save();
  ctx.scale(SS, SS);
  mist(ctx, FAR - 4, 34, hex('#5f8db0'), 0.3);
  // The wooded far shore.
  const trees = Array.from({ length: 330 }, () => {
    const x = -6 + rnd() * (W + 12);
    const tall = 9 + 13 * noise(x * 0.018, 4) + 6 * rnd();
    return { x, h: tall * (1 + 0.5 * smooth(560, 780, x) + 0.35 * smooth(200, 20, x)), y: FAR - 1 + rnd() * 2 };
  }).sort((a, b) => b.h - a.h);
  for (const t of trees) pine(ctx, rnd, t.x, t.y, t.h, { needle: hex('#12263c'), deep: hex('#081524'), lit: hex('#2c4a68'), shade: hex('#10233a'), snow: 0.1, width: 0.4, light: 1 });
  mist(ctx, FAR, 20, hex('#6f9cbc'), 0.2);
  ctx.restore();
  return skyline;
}

/** Still water: the sky and the peaks upside down, a little darker, drawn out by faint ripples. */
function paintLake(ctx, noise, rnd) {
  const src = ctx.getImageData(0, 0, W * SS, FAR * SS).data;
  const sample = (x, y) => {
    const i = (clamp(Math.round(y * SS), 0, FAR * SS - 1) * W * SS + clamp(Math.round(x * SS), 0, W * SS - 1)) * 4;
    return [src[i], src[i + 1], src[i + 2]];
  };
  pixels(
    ctx,
    (x, y) => {
      const d = y - FAR;
      const wave = (fbm(noise, x * 0.012, y * 0.26 + 9, 4) - 0.5) * smooth(0, 60, d);
      const calm = smooth(0.4, 0.62, fbm(noise, x * 0.006 + 20, y * 0.05 + 3, 3));
      const c = [0, 0, 0];
      const n = 7;
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1) - 0.5;
        const p = sample(x + wave * 22 + u * (1 + d * 0.05), mirror(y) + wave * 34 * (1.4 - calm) + u * (2 + d * 0.22));
        for (let q = 0; q < 3; q++) c[q] += p[q] / n;
      }
      const dim = lerp(0.7, 1, smooth(0, 80, d));
      // A breath of wind roughens some patches, which then mirror a higher, darker sky.
      const rough = (1 - calm) * smooth(4, 40, d) * 0.2;
      return [c[0] * dim * 0.92, c[1] * dim, c[2] * dim * 1.06].map((v, k) => lerp(v, [12, 27, 52][k], rough) + 2);
    },
    FAR,
    400,
  );
  ctx.save();
  ctx.scale(SS, SS);
  // A pale line of mist where the far trees meet their reflection.
  const g = ctx.createLinearGradient(0, FAR - 3, 0, FAR + 6);
  g.addColorStop(0, 'rgba(150,190,214,0)');
  g.addColorStop(0.45, 'rgba(150,190,214,.16)');
  g.addColorStop(1, 'rgba(150,190,214,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, FAR - 3, W, 9);
  // Low spits of land break up the straight far shore.
  for (let i = 0; i < 34; i++) {
    ctx.fillStyle = css(mix(hex('#0a1828'), hex('#2f5068'), rnd()), 0.8);
    ctx.beginPath();
    ctx.ellipse(rnd() * W, FAR + rnd() * 1.6, 8 + rnd() * 44, 0.8 + rnd() * 1.5, 0, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < 46; i++) {
    const v = rnd();
    const y = FAR + 8 + v * 100;
    ctx.fillStyle = `rgba(170,196,232,${0.02 + 0.05 * rnd()})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * W, y, 14 + rnd() * 60 * v, 0.35 + 0.35 * v, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---- the near shore -----------------------------------------------------------------------

/**
 * Paints `draw` in daylight colours on its own layer, then lights it. `z` is how far it stands
 * in front of the fire, `gain` how strongly it catches the light and `sky` how much night
 * light it gets.
 */
function lit({ canvas, ctx }, draw, { z = 0, gain = 1, sky = 1 } = {}) {
  const layer = canvas(W * SS, H * SS);
  layer.scale(SS, SS);
  layer.lineCap = 'round';
  layer.lineJoin = 'round';
  draw(layer);
  const im = layer.getImageData(0, 0, W * SS, H * SS);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const p = i / 4;
    const x = (p % (W * SS)) / SS;
    const y = Math.floor(p / (W * SS)) / SS;
    const r = Math.hypot(x - FIRE.x, (y - FIRE.y + 40) * 0.9, z);
    const c = lightUp([d[i], d[i + 1], d[i + 2]], (0.72 * gain) / (1 + (r / 118) ** 2), sky);
    d.set(c, i);
  }
  layer.putImageData(im, 0, 0);
  ctx.drawImage(layer.canvas, 0, 0);
}

function paintPines(paint, rnd) {
  const wood = { needle: hex('#5c7a58'), deep: hex('#1e2c26'), shade: hex('#3c5840') };
  const stand = (trees, z, gain, sky) =>
    lit(
      paint,
      (c) => {
        for (const [x, y, h, width] of trees) pine(c, rnd, x, y, h, { ...wood, lit: hex('#8b9c68'), snow: 0.04, width, light: x > FIRE.x ? -1 : 1 });
      },
      { z, gain, sky },
    );
  stand([[668, 352, 150, 0.42], [610, 350, 92, 0.44], [742, 350, 214, 0.4], [790, 352, 270, 0.4]], 120, 0.9, 1);
  stand([[712, 366, 262, 0.4], [812, 380, 390, 0.42], [768, 372, 318, 0.38]], 70, 1.25, 0.9);
  stand([[62, 372, 96, 0.44], [-4, 378, 168, 0.44], [32, 382, 128, 0.42]], 60, 1.3, 1);
}

/**
 * A gravel beach that turns to soil further up. The pebbles sit on a real ground plane, so
 * they shrink towards the water, and each one catches the low firelight on its near side.
 */
function paintGround(ctx, noise) {
  const HORIZON = 228;
  const hash = (i, j, k) => noise(i * 7.31 + k * 40.7 + 0.5, j * 5.17 + k * 11.3 + 0.5);
  const pebble = (gx, gy) => {
    const ci = Math.floor(gx);
    const cj = Math.floor(gy);
    let best = null;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        if (hash(i, j, 5) < 0.4) continue;
        const size = 0.26 + 0.86 * hash(i, j, 1) ** 1.6;
        const u = (gx - i - hash(i, j, 2)) / size;
        const v = (gy - j - hash(i, j, 3)) / size;
        const top = 1 - u * u - v * v;
        if (top > 0 && (!best || top * size > best.high)) best = { u, v, high: top * size, tone: hash(i, j, 4) };
      }
    return best;
  };
  const bump = (x, y) => fbm(noise, x * 0.05 + 4, y * 0.16 + 8, 5, 0.6) * 12;
  pixels(
    ctx,
    (x, y, under) => {
      const depth = y - shore(x);
      if (depth < -1) return null;
      const z = (y - FIRE.y) * 3;
      const down = y - HORIZON;
      const near = smooth(110, 230, down);
      const grit = fbm(noise, x * 0.3, y * 0.6 + 50, 4, 0.7);
      const soil = smooth(0.44, 0.6, fbm(noise, x * 0.014 + 70, y * 0.045 + 14, 5, 0.6) + 0.16 * smooth(30, 90, depth));
      const slope = [bump(x - 0.8, y) - bump(x + 0.8, y), 2.4, (bump(x, y - 0.8) - bump(x, y + 0.8)) * 0.8];
      let c = mix(hex('#6f6154'), hex('#6b6246'), soil).map((v) => v * (0.5 + 0.8 * grit));
      const p = pebble(((x - 400) / down) * 34, 21000 / down);
      if (p) {
        const show = (1 - 0.82 * soil) * smooth(0.02, 0.2, p.high);
        slope[0] += p.u * 2.2 * show;
        slope[2] += p.v * 2.2 * show;
        c = mix(c, mix(hex('#74727c'), hex('#b09a84'), p.tone).map((v) => v * (0.7 + 0.5 * p.tone)), show);
      } else c = c.map((v) => v * lerp(0.42, 0.9, soil));
      const n = Math.hypot(...slope);
      const wet = smooth(8, 0, depth + 5 * (noise(x * 0.05, 3) - 0.5));
      c = c.map((v) => v * (1 - 0.5 * wet));
      let out = lightUp(c, 1.45 * firelight(x, 0, z, slope.map((v) => v / n)), 1.25 + 0.3 * near);
      // Wet stones mirror a little sky, and a broken bright line marks the water's edge.
      out = mix(out, under, wet * 0.36);
      const rim = Math.exp(-(((depth - 0.5) / 0.7) ** 2)) * smooth(0.42, 0.75, fbm(noise, x * 0.05, 9, 3));
      const warm = 1 / (1 + ((x - FIRE.x) / 110) ** 2);
      out = out.map((v, k) => v + rim * lerp([34, 50, 70][k], [170, 100, 48][k], warm));
      return [...out, clamp(depth + 0.5)];
    },
    325,
    H,
  );
}

/** Runs `shade(x, y)` for the pixels of one small box, in panel coordinates. */
function patch(ctx, x0, y0, x1, y1, shade) {
  const left = Math.max(0, Math.floor(x0 * SS));
  const top = Math.max(0, Math.floor(y0 * SS));
  const w = Math.min(W * SS, Math.ceil(x1 * SS)) - left;
  const h = Math.min(H * SS, Math.ceil(y1 * SS)) - top;
  if (w < 1 || h < 1) return;
  const im = ctx.getImageData(left, top, w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const c = shade((i + left + 0.5) / SS, (j + top + 0.5) / SS);
      if (!c) continue;
      const at = (j * w + i) * 4;
      for (let k = 0; k < 3; k++) im.data[at + k] = lerp(im.data[at + k], c[k], c[3]);
    }
  ctx.putImageData(im, left, top);
}

/** A rounded stone with its own dents, sitting on the ground at `y`. */
function stone({ ctx, noise }, x, y, rx, ry, seed, albedo, glow = 1) {
  const z = (y - FIRE.y) * 3;
  // Contact shadow, thrown away from the fire.
  const away = clamp((x - FIRE.x) / 90, -1, 1);
  ctx.save();
  ctx.scale(SS, SS);
  ctx.translate(x + away * rx * 0.55, y - ry * 0.12);
  ctx.scale(1, 0.34);
  const g = ctx.createRadialGradient(0, 0, rx * 0.4, 0, 0, rx * 1.5);
  g.addColorStop(0, 'rgba(6,5,10,.75)');
  g.addColorStop(1, 'rgba(6,5,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-rx * 2, -rx * 2, rx * 4, rx * 4);
  ctx.restore();
  patch(ctx, x - rx * 1.2, y - ry * 2.2, x + rx * 1.2, y + 2, (px, py) => {
    let u = (px - x) / rx;
    let v = (y - ry * 0.86 - py) / ry;
    const a = Math.atan2(v, u);
    const wobble = 0.86 + 0.28 * noise(Math.cos(a) * 1.6 + seed * 3.1 + 9, Math.sin(a) * 1.6 + seed + 5);
    const d = Math.hypot(u, v) / wobble;
    if (d > 1.05) return null;
    u /= wobble;
    v /= wobble;
    const e = 0.05;
    const dent = (p, q) => fbm(noise, p * 2.4 + seed * 7, q * 2.4 + seed, 4) * 0.55;
    const n = [u - (dent(u + e, v) - dent(u - e, v)) / (2 * e) * 0.5, v - (dent(u, v + e) - dent(u, v - e)) / (2 * e) * 0.5, Math.sqrt(Math.max(0.02, 1 - d * d))];
    const m = Math.hypot(...n);
    const nn = n.map((q) => q / m);
    const speck = 0.72 + 0.56 * fbm(noise, px * 0.5 + seed, py * 0.5, 3);
    const sky = 0.9 + 1.3 * clamp(nn[1]);
    // Stones nearer than the fire turn their dark side to the viewer; only the top edge glows.
    const crown = z > 10 ? 1.7 * glow * clamp(nn[1] * 1.35 - 0.35) ** 2 / (1 + (Math.hypot(px - FIRE.x, z) / 90) ** 2) : 0;
    const c = lightUp(albedo.map((q) => q * speck), 1.5 * glow * firelight(px, Math.max(0, (v + 1) * ry), z + nn[2] * rx * 0.6, nn) + crown, sky);
    return [...c, clamp((1.02 - d) * Math.min(rx, ry) * 1.6)];
  });
}

const STONE = ['#8c8a90', '#7d7f88', '#97897c', '#6f737e'].map(hex);

function paintShoreThings(paint, rnd) {
  // Loose stones, thickest along the water.
  const loose = Array.from({ length: 150 }, () => {
    const x = rnd() * W;
    const y = shore(x) + 2 + 104 * rnd() ** 2.1;
    const near = (y - 330) / 150;
    return { x, y, r: (1.6 + 5.5 * rnd() ** 4) * (0.6 + 1.1 * near), c: STONE[(rnd() * 4) | 0], seed: rnd() * 30 };
  })
    .filter((s) => Math.hypot(s.x - FIRE.x, (s.y - FIRE.y - 4) * 2.6) > 92 && !(s.x > 575 && s.y < 412))
    .sort((a, b) => a.y - b.y);
  for (const s of loose) stone(paint, s.x, s.y, s.r * 1.25, s.r * 0.8, s.seed, s.c);
  for (const [x, y, rx, ry, seed] of [[96, 388, 25, 14, 4], [128, 393, 15, 9, 8], [66, 396, 13, 8, 2], [262, 381, 14, 8, 11]]) stone(paint, x, y, rx, ry, seed, STONE[seed % 4]);

  // A log to sit on, with a mug on it.
  bench(paint, 338, 446, 420, 436, 12.5);
  lit(
    paint,
    (c) => {
      const g = c.createLinearGradient(366, 0, 380, 0);
      g.addColorStop(0, '#3a5668');
      g.addColorStop(0.6, '#8fb4c4');
      g.addColorStop(1, '#e8f4f6');
      c.strokeStyle = '#7fa3b4';
      c.lineWidth = 1.8;
      c.beginPath();
      c.ellipse(365.4, 419, 4, 4.4, 0, 0, TAU);
      c.stroke();
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(366, 412, 14, 14.6, 2.4);
      c.fill();
      c.fillStyle = '#20262c';
      c.beginPath();
      c.ellipse(373, 412.6, 6.4, 1.7, 0, 0, TAU);
      c.fill();
    },
    { z: 20, gain: 1.3 },
  );
}

/** One fallen trunk from (x0, y0) to its sawn end at (x1, y1), which faces the fire. */
function bench({ ctx, noise }, x0, y0, x1, y1, r) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const dir = [(x1 - x0) / len, (y1 - y0) / len];
  ctx.save();
  ctx.scale(SS, SS);
  ctx.fillStyle = 'rgba(4,4,9,.62)';
  ctx.filter = `blur(${5 * SS}px)`;
  ctx.beginPath();
  ctx.ellipse((x0 + x1) / 2 - 12, (y0 + y1) / 2 + r * 0.8, len * 0.6, r * 0.55, Math.atan2(dir[1], dir[0]), 0, TAU);
  ctx.fill();
  ctx.restore();
  patch(ctx, x0 - r * 2, Math.min(y0, y1) - r * 2, x1 + r * 2, Math.max(y0, y1) + r * 2, (px, py) => {
    const s = (px - x0) * dir[0] + (py - y0) * dir[1];
    const t = -((px - x0) * -dir[1] + (py - y0) * dir[0]) / r;
    const cap = Math.hypot((s - len) / (r * 0.46), t);
    if (cap <= 1) {
      const rings = 0.76 + 0.24 * Math.sin(cap * 17 + 2 * noise(px * 0.2, py * 0.2));
      const c = lightUp([196, 154, 104].map((v) => v * rings * (0.9 - 0.35 * smooth(0.82, 1, cap))), 0.95 / (1 + ((FIRE.x - px) / 118) ** 2) + 0.12, 1);
      return [...c, clamp((1 - cap) * r)];
    }
    const start = r * 0.5 * (Math.sqrt(Math.max(0, 1 - t * t)) + 0.5 * noise(t * 3, 4));
    if (Math.abs(t) > 1 || s < -start || s > len) return null;
    const bark = ridged(noise, s * 0.07 + 3, t * 2.3 + 20, 5);
    const n = [0.34 + 0.3 * (bark - 0.5), t, Math.sqrt(1 - t * t)];
    const m = Math.hypot(...n);
    const c = lightUp([112, 84, 62].map((v) => v * (0.4 + 1.1 * bark)), 1.5 * firelight(px, 12 + t * r, 34, n.map((v) => v / m)), 0.4 + 0.8 * clamp(t));
    return [...c, clamp((1 - Math.abs(t)) * r * 1.5) * clamp((s + start) * 1.5)];
  });
}

/** Canvas tent, lit from inside by a lantern and from the left by the fire. */
function paintTent({ canvas, ctx, noise }) {
  const top = [664, 296];
  const left = [612, 400];
  const right = [716, 408];
  const back = [756, 306];
  const far = [798, 392];
  const lamp = [694, 376];
  const line = (c, pts, sag = 0) => {
    c.beginPath();
    c.moveTo(...pts[0]);
    for (let i = 1; i <= pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i % pts.length]];
      c.quadraticCurveTo((a[0] + b[0]) / 2 + sag * Math.sign(700 - (a[0] + b[0]) / 2), (a[1] + b[1]) / 2 + sag, ...b);
    }
    c.closePath();
  };
  ctx.save();
  ctx.scale(SS, SS);
  // Lantern light spills out of the door and through the cloth onto the ground.
  pool(ctx, 700, 402, 130, 26, hex('#ffa648'), 0.34, 0.5);
  pool(ctx, 704, 352, 130, 100, hex('#ff9a3c'), 0.13, 0.6);
  ctx.fillStyle = 'rgba(4,4,8,.6)';
  ctx.filter = `blur(${3 * SS}px)`;
  line(ctx, [left, right, far, [760, 398]]);
  ctx.fill();
  ctx.restore();

  const cloth = canvas(W * SS, H * SS);
  cloth.scale(SS, SS);
  const side = cloth.createRadialGradient(lamp[0] + 34, lamp[1] - 10, 4, lamp[0] + 34, lamp[1] - 14, 92);
  for (const [t, c] of [[0, '#ffd98a'], [0.3, '#f8ad4e'], [0.62, '#cf7429'], [1, '#79391a']]) side.addColorStop(t, c);
  cloth.fillStyle = side;
  line(cloth, [top, back, far, right], 2);
  cloth.fill();
  const face = cloth.createRadialGradient(lamp[0] - 26, lamp[1] + 4, 4, lamp[0] - 26, lamp[1], 100);
  for (const [t, c] of [[0, '#ffc873'], [0.34, '#ea9440'], [0.7, '#b25f26'], [1, '#6e3519']]) face.addColorStop(t, c);
  cloth.fillStyle = face;
  line(cloth, [top, right, left], 1.5);
  cloth.fill();
  // Weave, folds hanging from the ridge, and shade where the cloth meets the ground.
  const im = cloth.getImageData(580 * SS, 280 * SS, 220 * SS, 140 * SS);
  for (let j = 0; j < im.height; j++)
    for (let i = 0; i < im.width; i++) {
      const at = (j * im.width + i) * 4;
      if (!im.data[at + 3]) continue;
      const x = 580 + i / SS;
      const y = 280 + j / SS;
      const lean = (x - 710) / (y - 200);
      const fold = fbm(noise, lean * 11 + 7, y * 0.006 + 3, 2);
      const k = (0.8 + 0.4 * fold) * (0.94 + 0.12 * noise(x * 1.6, y * 1.6)) * (1 - 0.34 * smooth(386, 408, y));
      // Green and blue fall faster than red, so shaded cloth turns amber and not olive.
      for (let q = 0; q < 3; q++) im.data[at + q] *= k ** [0.6, 1.25, 1.6][q];
    }
  cloth.putImageData(im, 580 * SS, 280 * SS);

  // The open door: a bright inside, with a bedroll and the lantern.
  const door = [[665, 318], [688, 405], [638, 402]];
  cloth.save();
  line(cloth, door, 0);
  cloth.clip();
  const inside = cloth.createRadialGradient(666, 379, 2, 666, 374, 62);
  for (const [t, c] of [[0, '#ffe2a0'], [0.22, '#fbb95c'], [0.6, '#d9813a'], [1, '#86421c']]) inside.addColorStop(t, c);
  cloth.fillStyle = inside;
  cloth.fillRect(630, 310, 64, 100);
  cloth.fillStyle = '#a2502c';
  cloth.beginPath();
  cloth.ellipse(652, 402, 20, 9, 0.05, 0, TAU);
  cloth.fill();
  cloth.fillStyle = '#d98046';
  cloth.beginPath();
  cloth.ellipse(652, 398.6, 17, 4.6, 0.05, 0, TAU);
  cloth.fill();
  cloth.restore();
  // The lantern: a bright glass between a cap and a base, with a wire handle.
  cloth.fillStyle = '#fffbe6';
  cloth.fillRect(663, 374, 7, 10);
  cloth.fillStyle = '#3c2214';
  cloth.beginPath();
  cloth.moveTo(661.6, 374.6);
  cloth.lineTo(664.4, 370.6);
  cloth.lineTo(668.6, 370.6);
  cloth.lineTo(671.4, 374.6);
  cloth.fill();
  cloth.fillRect(661.6, 383.4, 9.8, 3.6);
  cloth.fillRect(662.2, 374, 0.9, 10);
  cloth.fillRect(669.9, 374, 0.9, 10);
  cloth.strokeStyle = '#3c2214';
  cloth.lineWidth = 0.8;
  cloth.beginPath();
  cloth.arc(666.5, 370, 4, Math.PI, 0);
  cloth.stroke();
  // Door flaps tied back.
  for (const [pts, a, b] of [
    [[[665, 316], [650, 362], [636, 403], [628, 402]], '#c9762f', '#8a4a20'],
    [[[665, 316], [680, 362], [690, 406], [699, 406]], '#e09040', '#94501f'],
  ]) {
    const g = cloth.createLinearGradient(pts[1][0] - 8, 0, pts[1][0] + 8, 0);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    cloth.fillStyle = g;
    cloth.beginPath();
    cloth.moveTo(...pts[0]);
    cloth.quadraticCurveTo(pts[1][0], pts[1][1], ...pts[2]);
    cloth.lineTo(...pts[3]);
    cloth.closePath();
    cloth.fill();
  }
  // Seams, poles behind the cloth and the edges the fire catches.
  const stroke = (color, width, ...pts) => {
    cloth.strokeStyle = color;
    cloth.lineWidth = width;
    cloth.beginPath();
    cloth.moveTo(...pts[0]);
    for (const p of pts.slice(1)) cloth.lineTo(...p);
    cloth.stroke();
  };
  cloth.lineCap = 'round';
  stroke('rgba(92,42,16,.55)', 2.2, top, right);
  stroke('rgba(255,214,140,.5)', 0.8, [663, 297], [714, 407]);
  stroke('rgba(84,40,16,.4)', 1.4, [710, 302], [757, 400]);
  stroke('rgba(255,190,110,.75)', 1.3, top, left);
  stroke('rgba(120,96,96,.8)', 1.1, top, back);
  ctx.drawImage(cloth.canvas, 0, 0);

  ctx.save();
  ctx.scale(SS, SS);
  ctx.lineCap = 'round';
  for (const [a, b, c] of [[top, [588, 408], 'rgba(255,190,120,.42)'], [back, [806, 372], 'rgba(150,150,170,.3)']]) {
    ctx.strokeStyle = c;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  }
  pool(ctx, 666.5, 379, 26, 26, hex('#ffc060'), 0.4, 0.4);
  ctx.restore();
}

/** Ring of stones, ember bed and burning logs. The flames themselves are drawn by the panel. */
function paintFire(paint, rnd) {
  const { ctx, noise } = paint;
  const around = Array.from({ length: 13 }, (_, i) => {
    const a = (i / 13) * TAU + (rnd() - 0.5) * 0.14;
    return { x: FIRE.x + Math.cos(a) * 60, y: FIRE.y + 7 + Math.sin(a) * 18, r: 10.5 + 4.5 * rnd() + 1.5 * Math.sin(a), seed: 2 + i * 1.7, front: Math.sin(a) > -0.1 };
  }).sort((a, b) => a.y - b.y);
  ctx.save();
  ctx.scale(SS, SS);
  pool(ctx, FIRE.x, FIRE.y - 50, 190, 170, hex('#ff7a2c'), 0.2, 0.55);
  ctx.restore();
  for (const s of around.filter((q) => !q.front)) stone(paint, s.x, s.y, s.r * 1.12, s.r * 0.8, s.seed, STONE[(s.seed * 3) & 3], 1);

  // Embers: hot cracks between dark, ashy coals.
  patch(ctx, FIRE.x - 54, FIRE.y - 14, FIRE.x + 54, FIRE.y + 20, (x, y) => {
    const u = (x - FIRE.x) / 50;
    const v = (y - FIRE.y - 3) / 14;
    const d = Math.hypot(u, v);
    if (d > 1) return null;
    const cell = ridged(noise, x * 0.17 + 3, y * 0.36 + 9, 4);
    const heat = clamp((cell - 0.42) * 2.3) * (1 - d * 0.6) + 0.42 * (1 - d) ** 1.2;
    return [...ramp(COAL, heat), smooth(1, 0.8, d)];
  });
  const logs = [
    [-44, 5, 20, -46, 6.4], [46, 6, -15, -50, 6.8], [-20, -5, 10, -58, 5.6], [27, -5, -6, -55, 5.4],
    [-52, 12, 26, 1, 7.4], [50, 14, -20, 5, 7.6],
  ];
  logs.forEach(([ax, ay, bx, by, r], i) => burningLog(paint, FIRE.x + ax, FIRE.y + ay, FIRE.x + bx, FIRE.y + by, r, i * 9.3 + 2));
  for (const s of around.filter((q) => q.front)) stone(paint, s.x, s.y + 4, s.r * 1.16, s.r * 0.82, s.seed, STONE[(s.seed * 3) & 3], 1.15);
}

const COAL = [[0, [16, 9, 9]], [0.25, [64, 16, 8]], [0.5, [190, 52, 10]], [0.75, [255, 126, 30]], [1, [255, 214, 120]]];

/** A charred log. Its cracks glow, most of all where it lies in the heart of the fire. */
function burningLog({ ctx, noise }, x0, y0, x1, y1, r, seed) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const dir = [(x1 - x0) / len, (y1 - y0) / len];
  patch(ctx, Math.min(x0, x1) - r * 2, Math.min(y0, y1) - r * 2, Math.max(x0, x1) + r * 2, Math.max(y0, y1) + r * 2, (px, py) => {
    const s = (px - x0) * dir[0] + (py - y0) * dir[1];
    const t = ((px - x0) * -dir[1] + (py - y0) * dir[0]) / (r * (1 - 0.22 * (s / len)));
    const round = Math.sqrt(Math.max(0, 1 - t * t));
    const end = 2.5 * round + 2 * noise(t * 2 + seed, 3);
    if (Math.abs(t) > 1 || s < -end || s > len + end) return null;
    const middle = Math.exp(-((Math.hypot(px - FIRE.x, (py - FIRE.y + 14) * 0.9) / 36) ** 2));
    const crack = smooth(0.6, 0.86, ridged(noise, s * 0.13 + seed, t * 1.3 + seed * 2, 4));
    const block = fbm(noise, s * 0.35 + seed, t * 2 + seed, 3);
    const heat = clamp(crack * (0.25 + 0.6 * middle) + 0.3 * middle * (1 - round) + 0.1 * middle);
    // Unburnt bark still shows at the ends that stick out of the fire.
    const bark = mix([22, 15, 14], [112, 78, 52], (1 - middle) * smooth(0.2, 0.75, block));
    const c = bark.map((v, k) => v * (0.3 + 0.9 * round) * [1.25, 0.86, 0.6][k]);
    const g = ramp(COAL, heat);
    return [...mix(c, g, smooth(0.08, 0.4, heat)), clamp((1 - Math.abs(t)) * r * 1.6)];
  });
}

function paintGrass(paint, rnd) {
  const tuft = (c, x, y, n, tall, lean) => {
    for (let i = 0; i < n; i++) {
      const bx = x + (rnd() - 0.5) * n * 0.8;
      const h = tall * (0.45 + 0.6 * rnd());
      const tip = bx + (rnd() - 0.5 + lean) * h * 0.7;
      const w = 0.7 + rnd() * 0.7;
      c.fillStyle = css(mix(hex('#4a5a34'), hex('#a8a468'), rnd()));
      c.beginPath();
      c.moveTo(bx - w, y);
      c.quadraticCurveTo(bx - w * 0.6, y - h * 0.6, tip, y - h);
      c.quadraticCurveTo(bx + w, y - h * 0.5, bx + w, y);
      c.fill();
    }
  };
  lit(
    paint,
    (c) => {
      for (let i = 0; i < 26; i++) tuft(c, rnd() * 300, 392 + rnd() * 70, 7, 9, 0.1);
      for (let i = 0; i < 16; i++) tuft(c, 600 + rnd() * 200, 416 + rnd() * 50, 8, 9, -0.1);
      for (const [x, n, tall] of [[16, 40, 46], [62, 34, 34], [118, 26, 24], [764, 40, 44], [718, 30, 30], [668, 20, 20]]) tuft(c, x, 484, n, tall, x < 400 ? 0.12 : -0.12);
    },
    { z: 50, gain: 1.1, sky: 0.8 },
  );
}

// ---- moving parts ------------------------------------------------------------------------

/** A soft oval of light. */
function oval(rx, ry) {
  const w = Math.ceil(rx) * 2 + 1;
  const h = Math.ceil(ry) * 2 + 1;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data[y * w + x] = Math.round(255 * Math.max(0, 1 - Math.hypot((x - (w - 1) / 2) / rx, (y - (h - 1) / 2) / ry)) ** 1.6);
  return { width: w, height: h, data };
}

const FLAME = { w: 112, h: 140, frames: 28 };

/** Value noise that repeats every `px` by `py` cells. */
function tiled(rnd, px, py) {
  const grid = Float32Array.from({ length: px * py }, rnd);
  const at = (x, y) => grid[(((y % py) + py) % py) * px + (((x % px) + px) % px)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = smooth(0, 1, x - xi);
    const fy = smooth(0, 1, y - yi);
    return lerp(lerp(at(xi, yi), at(xi + 1, yi), fx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), fx), fy);
  };
}

/**
 * Heat of an open fire, one byte per pixel. Pointed tongues lean together over the logs, and
 * noise that streams upwards bends them and tears their tips into loose licks. The noise moves
 * by whole periods over the loop, so the last frame runs into the first.
 */
function flameFrames(rnd) {
  const { w, h, frames } = FLAME;
  const bend = tiled(rnd, 16, 6);
  const tear = tiled(rnd, 32, 10);
  const fine = tiled(rnd, 64, 20);
  // Where each tongue starts, where its tip leans to, how wide and how tall, and its rhythm.
  const tongues = [
    [0.02, 0.06, 0.36, 1.0, 1, 0],
    [-0.3, -0.1, 0.27, 0.74, 2, 0.3],
    [0.32, 0.18, 0.27, 0.8, 1, 0.55],
    [-0.54, -0.36, 0.2, 0.36, 3, 0.1],
    [0.55, 0.42, 0.2, 0.4, 2, 0.8],
  ];
  return Array.from({ length: frames }, (_, f) => {
    const T = f / frames;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.75]]) {
          const v = 1 - (y + oy) / h;
          const u0 = ((x + ox) / w) * 2 - 1;
          const sway = (bend(u0 * 1.3 + 4, v * 2 - T * 6) - 0.5) * 0.7 * v ** 0.8 + (tear(u0 * 2.6 + 9, v * 3.4 - T * 10) - 0.5) * 0.36 * (0.2 + v);
          const u = u0 + sway;
          let heat = 0;
          for (const [at, tip, wide, tall, beat, phase] of tongues) {
            const top = tall * (0.86 + 0.17 * Math.sin(TAU * (beat * T + phase)));
            const q = v / top;
            if (q > 1.1) continue;
            const half = wide * Math.max(0.05, 1 - q / 1.1) ** 0.62 * (0.7 + 0.44 * Math.sin(Math.PI * Math.min(1, q * 1.1 + 0.2)));
            heat = Math.max(heat, (1 - (Math.abs(u - lerp(at, tip, q)) / half) ** 1.5) * (1.1 - 0.5 * q) * smooth(1.1, 0.72, q));
          }
          const bite = tear(u * 5 + 3, v * 4 - T * 10) * 0.62 + fine(u * 11, v * 8 - T * 20) * 0.38;
          heat = heat * 1.16 - Math.max(0, bite - 0.26) * (0.35 + 1.35 * v);
          heat = clamp(heat) * smooth(0, 0.07, v) * smooth(1, 0.9, v) * smooth(1, 0.86, Math.abs(u0));
          // Thin at the foot, so the logs show through.
          sum += heat ** 1.25 * lerp(0.42, 1, smooth(0.04, 0.3, v)) * lerp(1, 0.72, v);
        }
        data[y * w + x] = Math.round(127.5 * sum);
      }
    return { width: w, height: h, data };
  });
}
