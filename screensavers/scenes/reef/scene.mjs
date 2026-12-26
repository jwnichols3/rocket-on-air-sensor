// A coral reef under a bright surface. The sun stands above the upper right, so the reef on
// that side is lit and tall, and the open water in the upper left stays deep blue for text.
//
// The corals are small 3D shapes drawn into a depth buffer (`reefBuffer`) and lit together at
// the end, so shadows, haze and the net of light on the floor agree across the whole picture.
import { W, H, SS, clamp, lerp, smooth, hex, mix, ramp, makeNoise, fbm, ridged, pixels, pool, finish } from '../../lib/paint.mjs';

const SUN = { x: 628, y: -150 };
const LIGHT = unit3([0.34, -0.8, 0.5]);
const TAU = Math.PI * 2;
/** Things nearer than this hide the shoal that swims behind the reef. */
const NEAR_Z = -70;

export default async function reef({ canvas, masks, random }) {
  const noise = makeNoise(random(71));
  const ctx = canvas(W * SS, H * SS);
  paintWater(ctx, noise);
  const open = finish(canvas, ctx, random(4), 0);
  const g = reefBuffer();
  buildReef(g, noise, random);
  shadeReef(ctx, g, noise);
  paintAir(ctx, noise);
  const image = finish(canvas, ctx, random(3), 1.2);
  const screen = (x, y, w, h) => ({ kind: 'sprite', frames: [nearCrop(image, g, x, y, w, h)] });

  const s = random(90);
  const glints = Array.from({ length: 26 }, () => {
    const x = 400 + (s() + s()) * 200;
    return { x, y: 3 + s() * 20, color: 0, phase: (s() * 256) | 0 };
  });
  const net = Array.from({ length: 22 }, () => ({ x: 250 + s() * 300, y: 418 + s() * 50, color: 0, phase: (s() * 256) | 0 }));
  const shafts = [
    { from: 582, seed: 1, w: 24 },
    { from: 662, seed: 2, w: 26 },
  ].map((o) => shaftMask(o));

  const fish = {
    chromis: shoalFrames(canvas, CHROMIS, random(8), -1),
    anthias: fishFrames(canvas, ANTHIAS, 1),
    anthiasPale: fishFrames(canvas, ANTHIAS_PALE, 1),
    butterfly: fishFrames(canvas, BUTTERFLY, -1),
    tang: fishFrames(canvas, TANG, -1),
    angel: fishFrames(canvas, ANGEL, 1),
  };
  /** One fish on a straight crossing. `x`, `y` is its middle at the start. */
  const swim = (asset, x, y, toX, toY, speed, gapMs, extra = {}) => {
    const { width, height } = fish[asset][0];
    const travelMs = Math.round((Math.abs(toX - x) / speed) * 1000);
    return {
      type: 'sprite',
      asset,
      from: [Math.round(x - width / 2), Math.round(y - height / 2)],
      to: [Math.round(toX - width / 2), Math.round(toY - height / 2)],
      travelMs,
      pauseMs: gapMs - travelMs,
      ...extra,
    };
  };
  const school = random(17);
  const anthias = Array.from({ length: 9 }, (_, i) => {
    const back = [0, 41, 17, 58, 84, 47, 109, 121, 88][i];
    const down = [0, -17, 23, 9, -29, 41, -3, 27, 46][i];
    return swim(i % 3 === 1 ? 'anthiasPale' : 'anthias', -26 - back, 292 + down, 1000 - 26 - back, 276 + down * 0.8 + school() * 16, 47, 38000, {
      bobPx: 2 + (i % 3),
      bobMs: 3100 + i * 370,
      frameMs: 74 + ((i * 7) % 5) * 9,
    });
  });

  return {
    id: 'reef',
    name: 'Coral reef',
    theme: 'nature',
    description: 'Sunlight falls on a coral reef while small schools of fish drift past.',
    fps: 20,
    background: { image },
    text: { x: 246, y: 128, align: 'center', color: '#f2fbff', shadow: 150 },
    assets: {
      glints: { kind: 'points', points: glints },
      net: { kind: 'points', points: net },
      shafts: { kind: 'points', points: shafts.map((m, i) => ({ x: m.x, y: m.y, color: 0, phase: i * 90 })) },
      glint: { kind: 'mask', frames: [streak(13, 2)] },
      fleck: { kind: 'mask', frames: [streak(11, 3)] },
      shaft0: { kind: 'mask', frames: [shafts[0].frame] },
      shaft1: { kind: 'mask', frames: [shafts[1].frame] },
      chromis: { kind: 'sprite', frames: fish.chromis },
      anthias: { kind: 'sprite', frames: fish.anthias },
      anthiasPale: { kind: 'sprite', frames: fish.anthiasPale },
      butterfly: { kind: 'sprite', frames: fish.butterfly },
      tang: { kind: 'sprite', frames: fish.tang },
      angel: { kind: 'sprite', frames: fish.angel },
      rightReef: screen(560, 236, 240, 90),
      leftReef: screen(0, 236, 150, 90),
      distantA: { kind: 'mask', frames: [distantFish(11)] },
      distantB: { kind: 'mask', frames: [distantFish(8)] },
      bubbleBig: { kind: 'mask', frames: [bubble(4.6)] },
      bubbleMid: { kind: 'mask', frames: [bubble(3.2)] },
      bubbleSmall: { kind: 'mask', frames: [bubble(2)] },
      speck: { kind: 'mask', frames: [masks.dot(0.7)] },
      mote: { kind: 'mask', frames: [masks.soft(2.4)] },
    },
    layers: [
      { type: 'lights', points: 'shafts', asset: ['shaft0', 'shaft1'], blend: 'add', mode: 'twinkle', periodMs: 11000, alpha: [0, 64], colors: ['#9fe6ee'] },
      { type: 'lights', points: 'glints', asset: 'glint', blend: 'add', mode: 'twinkle', periodMs: 3600, alpha: [0, 170], colors: ['#d8fff6'] },
      { type: 'lights', points: 'net', asset: 'fleck', blend: 'add', mode: 'twinkle', periodMs: 4200, alpha: [0, 80], colors: ['#c8f4e0'] },
      // Fish so far off that they fade in and out of the blue.
      { type: 'particles', asset: ['distantA', 'distantB'], count: 13, region: [540, 92, 230, 76], vx: [-9, -6], vy: [-0.8, 0.8], lifeMs: 17000, alpha: [70, 125], colors: ['#0d4b78', '#11587f'] },
      // The shoal starts out of sight behind the right-hand reef.
      swim('chromis', 790, 276, -110, 272, 31, 47000, { bobPx: 3, bobMs: 5200, frameMs: 90 }),
      swim('chromis', 842, 296, -58, 298, 31, 47000, { bobPx: 2, bobMs: 6100, frameMs: 80 }),
      swim('chromis', 906, 272, -54, 278, 31, 47000, { bobPx: 3, bobMs: 4700, frameMs: 100 }),
      { type: 'sprite', asset: 'rightReef', from: [560, 236] },
      { type: 'sprite', asset: 'leftReef', from: [0, 236] },
      { type: 'particles', asset: ['bubbleBig', 'bubbleMid', 'bubbleSmall'], count: 6, region: [508, 0, 26, 408], vx: [-1, 1], vy: [-44, -30], swayPx: 5, swayMs: 2600, alpha: [150, 220], colors: ['#dcf8ff'] },
      { type: 'particles', asset: ['bubbleMid', 'bubbleSmall'], count: 5, region: [762, 0, 26, 300], vx: [-1, 1], vy: [-38, -26], swayPx: 4, swayMs: 2300, alpha: [130, 200], colors: ['#dcf8ff'] },
      ...anthias,
      swim('butterfly', 830, 352, -60, 322, 38, 52000, { bobPx: 3, bobMs: 4300, frameMs: 105 }),
      swim('butterfly', 878, 372, -12 - 40, 352, 38, 52000, { bobPx: 3, bobMs: 5100, frameMs: 95 }),
      swim('tang', 830, 282, -60, 296, 42, 61000, { delayMs: 21000, bobPx: 3, bobMs: 4600, frameMs: 90 }),
      swim('tang', 882, 312, -8 - 40, 322, 42, 61000, { delayMs: 21000, bobPx: 2, bobMs: 5300, frameMs: 100 }),
      swim('tang', 900, 268, 10 - 60, 280, 42, 61000, { delayMs: 21000, bobPx: 3, bobMs: 3900, frameMs: 82 }),
      swim('angel', -60, 372, 860, 350, 31, 67000, { delayMs: 27000, bobPx: 4, bobMs: 6900, frameMs: 130 }),
      { type: 'particles', asset: ['speck', 'mote'], count: 44, vx: [-3, 2], vy: [2, 6], swayPx: 6, swayMs: 9000, alpha: [40, 110], colors: ['#bfeaf2'] },
    ],
  };
}

// ---- small maths -----------------------------------------------------------------------

function unit3(v) {
  const n = Math.hypot(...v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}
const scale3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ---- water -----------------------------------------------------------------------------

/** The colour of open water at a point. Distant things fade to this. */
function water(x, y) {
  const deep = ramp(
    [[0, hex('#1273a6')], [0.16, hex('#0d5c92')], [0.45, hex('#0a4479')], [0.78, hex('#0a3563')], [1, hex('#0a2a50')]],
    y / H,
  );
  const lit = ramp([[0, hex('#8fe9e4')], [0.2, hex('#3fb9cf')], [0.55, hex('#1a7fae')], [1, hex('#10578a')]], y / H);
  const d = Math.hypot((x - SUN.x) / 330, (y + 40) / 430);
  return mix(deep, lit, Math.exp(-d * d * 1.25));
}

/** How bright the sunbeams are at a point, 0 to 1. They fan out from the sun. */
function beams(noise, x, y) {
  const angle = Math.atan2(x - SUN.x, y - SUN.y);
  const n = fbm(noise, angle * 15 + 40, 3.1, 4, 0.62);
  const fine = noise(angle * 90 + 9, 7.7);
  const ray = smooth(0.44, 0.78, n) * (0.72 + 0.4 * fine);
  return ray * smooth(500, 60, y) * smooth(0, 26, y + 8) * Math.exp(-(((x - SUN.x) / 310) ** 2));
}

function paintWater(ctx, noise) {
  pixels(ctx, (x, y) => {
    let c = water(x, y);
    const cloud = fbm(noise, x * 0.006 + 5, y * 0.009, 4) - 0.5;
    c = scale3(c, 1 + cloud * 0.22);
    // The surface from below: bright bands that crowd together towards the top edge.
    const near = 60 / (y + 14);
    const wob = fbm(noise, x * 0.011, near * 1.3, 3) * 5;
    const net = ridged(noise, x * 0.016 + wob * 0.3, near * 2.2 + wob * 0.4, 3);
    const lit = Math.exp(-(((x - SUN.x) / 250) ** 2));
    const top = smooth(58, 0, y + wob * 3 - 6);
    const band = smooth(0.62, 0.9, net) * top * (0.18 + 0.82 * lit);
    c = mix(c, hex('#e6fff4'), band * 0.8);
    c = mix(c, hex('#07406f'), smooth(0.5, 0.3, net) * top * 0.35);
    const b = beams(noise, x, y);
    return [c[0] + b * 74, c[1] + b * 104, c[2] + b * 92];
  });
  pool(ctx, SUN.x * SS, 0, 300 * SS, 120 * SS, [190, 255, 236], 0.5, 0.5);
}

/** Light in the water between the viewer and the reef, and a darker rim. */
function paintAir(ctx, noise) {
  pixels(ctx, (x, y, under) => {
    const b = beams(noise, x, y) * 0.2 * smooth(150, 300, y);
    const edge = smooth(0.62, 1.12, Math.hypot((x - 440) / 560, (y - 210) / 330));
    const k = 1 - edge * 0.34;
    return [(under[0] + b * 84) * k, (under[1] + b * 110) * k, (under[2] + b * 92) * k];
  });
}

// ---- the depth buffer ------------------------------------------------------------------

/**
 * Shapes are given in panel coordinates, with z in panel pixels towards the viewer. Each
 * pixel keeps the nearest surface: its height, normal, colour, and a fine relief height that
 * `shadeReef` turns into bumps.
 */
function reefBuffer() {
  const w = W * SS;
  const h = H * SS;
  const n = w * h;
  const g = {
    w,
    h,
    z: new Float32Array(n).fill(-1e6),
    normal: new Float32Array(n * 3),
    color: new Float32Array(n * 3),
    relief: new Float32Array(n),
    // 1 for bare rock, where small corals may grow, and 2 for sand.
    ground: new Uint8Array(n),
  };
  g.set = (i, z, nx, ny, nz, c, relief, ground = 0) => {
    g.z[i] = z;
    g.normal[i * 3] = nx;
    g.normal[i * 3 + 1] = ny;
    g.normal[i * 3 + 2] = nz;
    g.color[i * 3] = c[0];
    g.color[i * 3 + 1] = c[1];
    g.color[i * 3 + 2] = c[2];
    g.relief[i] = relief;
    g.ground[i] = ground;
  };
  return g;
}

/**
 * A tapering round rod from a to b, each [x, y, z, radius]. `skin(t, side)` returns the colour
 * and optionally the relief; t runs along the rod and side is -1 to 1 across it.
 */
function rod(g, a, b, skin, flatEnd = false) {
  const [ax, ay, az, ar] = a;
  const [bx, by, bz, br] = b;
  const r = Math.max(ar, br);
  const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - r) * SS));
  const x1 = Math.min(g.w - 1, Math.ceil((Math.max(ax, bx) + r) * SS));
  const y0 = Math.max(0, Math.floor((Math.min(ay, by) - r) * SS));
  const y1 = Math.min(g.h - 1, Math.ceil((Math.max(ay, by) + r) * SS));
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1e-6;
  const len = Math.sqrt(len2);
  for (let py = y0; py <= y1; py++)
    for (let px = x0; px <= x1; px++) {
      const x = px / SS - ax;
      const y = py / SS - ay;
      const raw = (x * dx + y * dy) / len2;
      if (flatEnd && raw > 1) continue;
      const t = clamp(raw);
      const rr = lerp(ar, br, t);
      const ox = x - dx * t;
      const oy = y - dy * t;
      const d2 = ox * ox + oy * oy;
      if (d2 >= rr * rr) continue;
      const up = Math.sqrt(rr * rr - d2);
      const z = lerp(az, bz, t) + up;
      const i = py * g.w + px;
      if (z <= g.z[i]) continue;
      const side = (ox * -dy + oy * dx) / len / rr;
      const s = skin(t, side);
      g.set(i, z, ox / rr, oy / rr, up / rr, s, s[3] ?? 0);
    }
}

/** An ellipsoid. `skin(nx, ny, nz, x, y)` colours it; `rough(x, y)` pushes its outline. */
function ball(g, x, y, z, rx, ry, rz, skin, o = {}) {
  const grow = o.rough ? 1.35 : 1;
  const x0 = Math.max(0, Math.floor((x - rx * grow) * SS));
  const x1 = Math.min(g.w - 1, Math.ceil((x + rx * grow) * SS));
  const y0 = Math.max(0, Math.floor((y - ry * grow) * SS));
  const y1 = Math.min(g.h - 1, Math.ceil((y + ry * grow) * SS));
  for (let py = y0; py <= y1; py++)
    for (let px = x0; px <= x1; px++) {
      const wx = px / SS;
      const wy = py / SS;
      const k = o.rough ? o.rough(wx, wy) : 1;
      const u = (wx - x) / (rx * k);
      const v = (wy - y) / (ry * k);
      const d2 = u * u + v * v;
      if (d2 >= 1) continue;
      const up = Math.sqrt(1 - d2);
      const i = py * g.w + px;
      if (z + up * rz <= g.z[i]) continue;
      const nx = u / rx;
      const ny = v / ry;
      const nz = up / rz;
      const m = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const s = skin(u, v, up, wx, wy);
      g.set(i, z + up * rz + (s[3] ?? 0) * 0.5, nx * m, ny * m, nz * m, s, s[3] ?? 0, o.rock ? 1 : 0);
    }
}

// ---- lighting --------------------------------------------------------------------------

/** The moving net of light that waves throw on whatever lies below, frozen. */
function lightNet(noise, x, y) {
  const wx = x + (noise(x * 0.03, y * 0.03) - 0.5) * 34;
  const wy = y + (noise(x * 0.03 + 9, y * 0.03 + 4) - 0.5) * 34;
  const a = 1 - Math.abs(noise(wx * 0.052, wy * 0.052) * 2 - 1);
  const b = 1 - Math.abs(noise(wx * 0.071 + 31, wy * 0.071 + 17) * 2 - 1);
  return Math.max(a, b * 0.96) ** 7;
}

function shadeReef(ctx, g, noise) {
  const { w, h, z, normal, color, relief, ground } = g;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  // Occlusion samples on a spiral, so near and wide creases both darken.
  const ring = Array.from({ length: 18 }, (_, i) => {
    const r = (1.5 + 26 * ((i + 0.5) / 18) ** 1.6) * SS;
    return [Math.round(Math.cos(i * 2.4) * r), Math.round(Math.sin(i * 2.4) * r), r / SS];
  });
  const at = (x, y) => clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1);
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const pz = z[i];
      if (pz < -1e5) continue;
      const x = px / SS;
      const y = py / SS;
      let nx = normal[i * 3];
      let ny = normal[i * 3 + 1];
      let nz = normal[i * 3 + 2];
      const right = at(px + 1, py);
      const below = at(px, py + 1);
      if (Math.abs(z[right] - pz) < 5) nx -= (relief[right] - relief[i]) * SS * 0.8;
      if (Math.abs(z[below] - pz) < 5) ny -= (relief[below] - relief[i]) * SS * 0.8;
      const m = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= m;
      ny *= m;
      nz *= m;

      let hidden = 0;
      for (const [ox, oy, r] of ring) {
        const rise = z[at(px + ox, py + oy)] - pz;
        if (rise > 0.6) hidden += clamp(rise / (r * 0.9)) * smooth(110, 30, rise);
      }
      const open = clamp(1 - (hidden / ring.length) * 1.5) ** 1.35;

      let shadow = 1;
      for (let k = 1; k <= 13; k++) {
        const far = (k * (k + 5)) / 3.2;
        const over = z[at(Math.round(px + LIGHT[0] * far * SS), Math.round(py + LIGHT[1] * far * SS))] - (pz + LIGHT[2] * far);
        if (over > 0.8 && over < 70) shadow = Math.min(shadow, 1 - smooth(0.8, 5, over) * lerp(0.9, 0.35, k / 13));
      }

      const facing = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const wrap = clamp((facing + 0.22) / 1.22);
      // On the floor the net is drawn in perspective: smaller and flatter with distance.
      const away = ground[i] === 2 ? 1 / (0.42 + (y - 360) / 130) : 1;
      const net = (ground[i] === 2 ? lightNet(noise, (x - 400) * away + 400, away * 330) : lightNet(noise, x, y + pz * 0.4)) * clamp(-ny + 0.45);
      const reach = 0.52 + 0.6 * Math.exp(-(((x - SUN.x - 20) / 300) ** 2));
      const sun = wrap * shadow * reach * (0.95 + net * 1.15);
      const sky = (0.5 - 0.5 * ny) * open;
      const back = Math.max(0, -nx * 0.8 - ny * 0.2) * (1 - nz) * open;
      const half = unit3([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);
      const shine = Math.max(0, nx * half[0] + ny * half[1] + nz * half[2]) ** 34 * shadow * 26 * reach;
      const lightOn = [
        sun * 1.32 + sky * 0.24 + 0.05 * open + back * 0.06,
        sun * 1.3 + sky * 0.4 + 0.09 * open + back * 0.28,
        sun * 1.12 + sky * 0.56 + 0.16 * open + back * 0.46,
      ];
      const haze = 1 - Math.exp(-Math.max(0, 40 - pz) / 260);
      const blue = water(x, y);
      for (let k = 0; k < 3; k++) {
        const lit = color[i * 3 + k] * lightOn[k] + shine;
        // A soft shoulder keeps the brightest coral from clipping to flat colour.
        const v = lit > 190 ? 190 + (1 - Math.exp(-(lit - 190) / 65)) * 65 : lit;
        d[i * 4 + k] = lerp(v, blue[k], haze);
      }
    }
  ctx.putImageData(img, 0, 0);
}

/** A piece of the finished picture that keeps only the near reef, to lay over far fish. */
function nearCrop(image, g, x0, y0, w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const s = ((y + y0) * W + x + x0) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = image.data[s + k];
      let near = 0;
      for (let v = 0; v < SS; v++) for (let u = 0; u < SS; u++) if (g.z[((y + y0) * SS + v) * g.w + (x + x0) * SS + u] > NEAR_Z) near++;
      data[o + 3] = (near * 255) / (SS * SS);
    }
  return { width: w, height: h, data };
}

// ---- corals ----------------------------------------------------------------------------

/** Tapering branches with small cups along them and pale growing tips. */
function staghorn(g, rnd, x, y, z, size, body, tip, o = {}) {
  const base = o.radius ?? size * 0.06;
  const grow = (px, py, pz, angle, lean, len, r, level) => {
    const steps = 3;
    let [cx, cy, cz, a] = [px, py, pz, angle];
    for (let k = 0; k < steps; k++) {
      const l = len / steps;
      const nx = cx + Math.sin(a) * l;
      const ny = cy - Math.cos(a) * l;
      const nz = cz + lean * l;
      const r0 = r * (1 - 0.16 * k);
      const r1 = r * (1 - 0.16 * (k + 1));
      const age = (k0) => clamp(1 - (level - 1 + (1 - k0)) * 0.55);
      const last = level === 0 && k === steps - 1;
      const c0 = mix(body, tip, level === 0 ? k / steps * 0.7 : age(0) * 0.2);
      const c1 = last ? tip : mix(body, tip, level === 0 ? ((k + 1) / steps) * 0.7 : age(0) * 0.2);
      rod(g, [cx, cy, cz, r0], [nx, ny, nz, r1], (t) => mix(c0, c1, t));
      const cups = Math.round(l / 1.7);
      for (let q = 0; q < cups; q++) {
        const t = rnd();
        const side = rnd() * 2 - 1;
        const rr = lerp(r0, r1, t);
        const bx = lerp(cx, nx, t) + Math.cos(a) * side * rr * 0.8;
        const by = lerp(cy, ny, t) + Math.sin(a) * side * rr * 0.8;
        const bz = lerp(cz, nz, t) + Math.sqrt(1 - side * side) * rr * 0.8;
        const out = a + side * 1.1;
        const cup = mix(mix(c0, c1, t), tip, 0.35);
        rod(g, [bx, by, bz, rr * 0.34], [bx + Math.sin(out) * rr * 0.75, by - Math.cos(out) * rr * 0.75, bz + 0.6, rr * 0.24], () => cup);
      }
      [cx, cy, cz] = [nx, ny, nz];
      a += (rnd() - 0.5) * 0.3 - a * 0.1;
      if (level > 0 && k < steps - 1 && rnd() < 0.75) grow(cx, cy, cz, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), lean + (rnd() - 0.5) * 0.7, len * 0.66, r * 0.72, level - 1);
    }
    if (level > 0) for (const turn of [-0.42, 0.36]) grow(cx, cy, cz, a + turn * (0.8 + rnd() * 0.7), lean + (rnd() - 0.5) * 0.6, len * 0.72, r * 0.74, level - 1);
  };
  const stems = o.stems ?? 6;
  for (let i = 0; i < stems; i++) {
    const u = stems > 1 ? (i / (stems - 1)) * 2 - 1 : 0;
    grow(x + u * size * 0.16, y, z - Math.abs(u) * 4, u * (o.spread ?? 0.95) + (rnd() - 0.5) * 0.3, 0.15 + (rnd() - 0.5) * 0.5, size * 0.42, base, o.levels ?? 2);
  }
}

/**
 * A repeating pattern of winding ridges, about 8 units apart. Every cell is pushed up by its
 * close neighbours and down by those further off, which is also how brain coral gets its folds.
 */
function makeMaze(rnd) {
  const n = 144;
  let a = Float32Array.from({ length: n * n }, () => rnd() * 2 - 1);
  const ring = [];
  for (let y = -7; y <= 7; y++)
    for (let x = -7; x <= 7; x++) {
      const d2 = x * x + y * y;
      ring.push([x, y, Math.exp(-d2 / 7) / 7 - Math.exp(-d2 / 19) / 19]);
    }
  for (let round = 0; round < 14; round++) {
    const b = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let sum = 0;
        for (const [ox, oy, k] of ring) sum += a[((y + oy + n) % n) * n + ((x + ox + n) % n)] * k;
        b[y * n + x] = Math.tanh(sum * 6);
      }
    a = b;
  }
  const at = (x, y) => a[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const [fx, fy] = [x - xi, y - yi];
    return 0.5 + 0.5 * lerp(lerp(at(xi, yi), at(xi + 1, yi), fx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), fx), fy);
  };
}

/** A dome with winding grooves. */
function brain(g, maze, x, y, z, r, ridge, groove, o = {}) {
  const seed = x * 3.7 + y * 11;
  ball(g, x, y, z, r, r * (o.flat ?? 0.82), r * 0.9, (u, v, up) => {
    const bend = Math.acos(up) / (Math.hypot(u, v) || 1e-4);
    const k = r * (o.scale ?? 1.75);
    const wave = maze(u * bend * k + seed, v * bend * k + seed * 0.3);
    const c = mix(groove, ridge, smooth(0.2, 0.75, wave));
    return [...c, wave * 1.5];
  });
}

/** A cluster of upright tubes, open at the top. */
function tubes(g, rnd, noise, x, y, z, tall, wide, color, inside, count) {
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => Math.abs(b - count / 2) - Math.abs(a - count / 2));
  for (const i of order) {
    const u = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
    const h = tall * (1 - 0.38 * Math.abs(u)) * (0.7 + rnd() * 0.4);
    const r = wide * (0.8 + rnd() * 0.35);
    const bx = x + u * wide * count * 0.36;
    const tx = bx + u * tall * 0.26 + (rnd() - 0.5) * tall * 0.1;
    const ty = y - h;
    const tz = z + (rnd() - 0.4) * 16;
    const seed = rnd() * 50;
    const mx = (bx + tx) / 2 + (rnd() - 0.5) * tall * 0.08;
    const my = y - h * 0.5;
    const skin = (from) => (t, side) => {
      const along = from + t * 0.5;
      const lump = fbm(noise, side * 2.4 + seed, along * h * 0.16, 3);
      const c = mix(scale3(color, 0.72), color, smooth(0.25, 0.65, lump));
      return [...mix(scale3(c, 0.72), c, smooth(0, 0.6, along)), lump * 2.6];
    };
    rod(g, [bx, y, z, r * 0.66], [mx, my, (z + tz) / 2, r * 0.86], skin(0));
    rod(g, [mx, my, (z + tz) / 2, r * 0.86], [tx, ty, tz, r], skin(0.5), true);
    mouth(g, tx, ty, tz + r * 0.6, r * 1.06, color, inside);
  }
}

/** The open end of a tube seen from a little above. */
function mouth(g, x, y, z, r, color, inside) {
  const ry = r * 0.46;
  for (let py = Math.floor((y - ry) * SS); py <= (y + ry) * SS; py++)
    for (let px = Math.floor((x - r) * SS); px <= (x + r) * SS; px++) {
      if (px < 0 || py < 0 || px >= g.w || py >= g.h) continue;
      const u = (px / SS - x) / r;
      const v = (py / SS - y) / ry;
      const d = Math.hypot(u, v);
      if (d >= 1) continue;
      const i = py * g.w + px;
      if (z + v * ry <= g.z[i] - r * 1.5) continue;
      if (d > 0.7) {
        const lip = (d - 0.85) / 0.15;
        const n = unit3([u * lip * 0.7, -0.75 + v * lip * 0.4, 0.55]);
        g.set(i, z + v * ry * 0.5, ...n, mix(color, [255, 255, 235], 0.28), 0);
      } else {
        // The far wall catches light below the near lip; the rest falls into the dark.
        const wall = smooth(-0.1, -0.68, v);
        g.set(i, z + v * ry * 0.5, 0, -0.3, 0.95, mix(scale3(inside, 0.16), inside, wall * 0.75), 0);
      }
    }
}

/**
 * A sea fan. Twigs grow towards scattered points inside the fan until they have reached them
 * all, which gives the even, never-crossing veins of the real animal.
 */
function seaFan(g, rnd, x, y, z, tall, wide, color, edge, lean = 0, density = 1) {
  const goals = [];
  const want = Math.round(tall * wide * 0.2 * density);
  while (goals.length < want) {
    const a = (rnd() - 0.5) * 2.5;
    const r = Math.sqrt(rnd()) * (0.9 + 0.1 * Math.sin(a * 7 + x));
    const px = Math.sin(a) * r * wide * 0.62;
    const py = 0.1 * tall + Math.cos(a * 0.8) * r * tall * 0.9;
    goals.push([px + py * lean, py]);
  }
  const step = 1.7;
  const nodes = [{ x: 0, y: 0, up: -1, n: 0 }];
  for (let k = 1; k * step < tall * 0.12; k++) nodes.push({ x: k * step * lean, y: k * step, up: k - 1, n: 0 });
  let left = goals.map((p) => ({ p, best: 0, d: Infinity }));
  let fresh = 0;
  for (let round = 0; round < 220 && left.length; round++) {
    const pull = new Map();
    for (const goal of left) {
      for (let i = fresh; i < nodes.length; i++) {
        const d = Math.hypot(nodes[i].x - goal.p[0], nodes[i].y - goal.p[1]);
        if (d < goal.d) [goal.d, goal.best] = [d, i];
      }
      const n = nodes[goal.best];
      const v = pull.get(goal.best) ?? [0, 0];
      v[0] += (goal.p[0] - n.x) / goal.d;
      v[1] += (goal.p[1] - n.y) / goal.d;
      pull.set(goal.best, v);
    }
    fresh = nodes.length;
    for (const [i, v] of pull) {
      const m = Math.hypot(v[0], v[1]) || 1;
      nodes.push({ x: nodes[i].x + (v[0] / m) * step + (rnd() - 0.5) * 0.5, y: nodes[i].y + (v[1] / m) * step, up: i, n: 0 });
    }
    left = left.filter((goal) => goal.d > step * 1.3);
  }
  for (let i = nodes.length - 1; i > 0; i--) nodes[nodes[i].up].n += nodes[i].n + 1;
  const width = (n) => 0.36 + 0.13 * (n + 1) ** 0.37;
  const cup = (px, py) => z + 9 * Math.cos((px / wide) * 3) + py * 0.05;
  for (const n of nodes) {
    if (n.up < 0) continue;
    const u = nodes[n.up];
    const c = mix(edge, color, clamp(n.n / 60 + 0.1));
    rod(g, [x + u.x, y - u.y, cup(u.x, u.y), width(u.n)], [x + n.x, y - n.y, cup(n.x, n.y), width(n.n)], () => c);
  }
}

/** A flat-topped coral: a stalk under a plate that carries hundreds of short upright twigs. */
function table(g, rnd, x, y, z, wide, body, tip) {
  const deep = wide * 0.2;
  rod(g, [x, y + wide * 0.42, z - 6, wide * 0.1], [x, y + 5, z - 16, wide * 0.13], () => scale3(body, 0.6));
  ball(g, x, y + 2, z - deep, wide, deep * 0.62, deep * 1.6, () => scale3(body, 0.62));
  const count = Math.round(wide * wide * 0.2);
  const twigs = Array.from({ length: count }, () => {
    const a = rnd() * TAU;
    const r = Math.sqrt(rnd());
    return [Math.cos(a) * r, Math.sin(a) * r, r];
  }).sort((p, q) => p[1] - q[1]);
  for (const [u, v, r] of twigs) {
    const bx = x + u * wide * (0.96 + 0.08 * Math.sin(u * 9 + v * 5));
    const by = y + v * deep * 0.72;
    const bz = z + v * deep * 1.4;
    const h = (2.4 + rnd() * 2.8) * (1.1 - r * 0.35) * (wide / 60) ** 0.4;
    const c = mix(body, tip, 0.2 + rnd() * 0.3);
    const end = mix(c, tip, 0.75);
    rod(g, [bx, by, bz, 1.35], [bx + u * 2.4, by - h, bz + 0.6, 0.85], (t) => mix(c, end, t));
  }
}

/** Thin overlapping plates seen from a little above, with growth rings and a pale rim. */
function shelves(g, rnd, noise, x, y, z, size, color, rim, count = 5) {
  for (let i = 0; i < count; i++) {
    const r = size * (0.6 + rnd() * 0.5);
    const cx = x + (((i * 0.62) % 1) - 0.5) * size * 1.3;
    const cy = y - size * 0.62 + (i / count) * size * 1.25;
    const cz = z + i * 3.4;
    const ry = r * 0.4;
    const seed = rnd() * 90;
    for (let py = Math.max(0, Math.floor((cy - ry * 1.3) * SS)); py <= Math.min(g.h - 1, (cy + ry * 1.3 + 2) * SS); py++)
      for (let px = Math.max(0, Math.floor((cx - r * 1.3) * SS)); px <= Math.min(g.w - 1, (cx + r * 1.3) * SS); px++) {
        const u = (px / SS - cx) / r;
        const v = (py / SS - cy) / ry;
        const a = Math.atan2(v, u);
        const reach = 0.86 + 0.24 * noise(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + seed) + 0.035 * Math.sin(a * 17 + seed);
        const d = Math.hypot(u, v) / reach;
        const i2 = py * g.w + px;
        const depth = cz + v * ry * 0.9 - (1 - d) * r * 0.12;
        if (d < 1) {
          if (depth <= g.z[i2]) continue;
          const ring = 0.5 + 0.5 * Math.sin(d * 24 + noise(u * 3 + seed, v * 3) * 5);
          const c = mix(scale3(color, 0.62 + 0.3 * d), color, ring);
          g.set(i2, depth, ...unit3([-u * 0.25, -0.82, 0.5]), mix(c, rim, smooth(0.86, 0.97, d)), ring * 0.45);
        } else if (v > 0 && Math.hypot(u, v - 1.5 / ry) / reach < 1 && depth > g.z[i2]) {
          // The cut edge under the front rim.
          g.set(i2, depth - 1, ...unit3([u * 0.3, 0.35, 0.9]), scale3(rim, 0.66), 0);
        }
      }
  }
}

/** Curling tentacles with bright tips. */
function anemone(g, rnd, x, y, z, r, color, tip) {
  ball(g, x, y + r * 0.1, z - 8, r * 0.62, r * 0.34, r * 0.4, () => scale3(color, 0.7));
  const arms = Array.from({ length: 120 }, () => ({ a: (rnd() - 0.5) * 3.9, d: rnd() })).sort((p, q) => q.d - p.d);
  for (const { a, d } of arms) {
    let px = x + Math.sin(a) * r * 0.5 * (0.4 + rnd() * 0.6);
    let py = y + (0.5 - d) * r * 0.42;
    let pz = z + (1 - d) * r * 0.6;
    let turn = a * 0.8;
    const curl = (rnd() - 0.5) * 0.5 + a * 0.12;
    const l = (r * (0.62 + rnd() * 0.34)) / 5;
    const c = scale3(color, 0.8 + rnd() * 0.35);
    for (let k = 0; k < 5; k++) {
      const nx = px + Math.sin(turn) * l;
      const ny = py - Math.cos(turn) * l;
      const c0 = mix(scale3(c, 0.6), c, k / 4);
      rod(g, [px, py, pz, 1.7 - k * 0.12], [nx, ny, pz + 0.8, 1.58 - k * 0.12], () => c0);
      [px, py, pz] = [nx, ny, pz + 0.8];
      turn += curl;
    }
    ball(g, px, py, pz, 1.75, 1.75, 1.75, () => tip);
  }
}

/** A mat of small round polyps with dark centres. */
function polyps(g, rnd, x, y, z, r, color, eye) {
  for (let i = 0; i < r * 1.9; i++) {
    const a = rnd() * TAU;
    const d = Math.sqrt(rnd()) * r;
    const q = 1.7 + rnd() * 1.5;
    const c = scale3(color, 0.8 + rnd() * 0.35);
    ball(g, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.6, z + (1 - d / r) * 4, q, q * 0.86, q, (u, v, up) => (up > 0.86 ? eye : c));
  }
}

function rock(g, noise, x, y, z, rx, ry, rz) {
  const seed = x * 0.11 + z;
  ball(
    g, x, y, z, rx, ry, rz,
    (u, v, up, wx, wy) => {
      const lump = fbm(noise, wx * 0.045 + seed, wy * 0.055, 5, 0.58);
      const patch = fbm(noise, wx * 0.024 + 40 + seed, wy * 0.03 + 9, 4);
      const grit = noise(wx * 0.9, wy * 0.9);
      // Coralline crusts: rose, ochre and olive over grey-brown stone.
      let c = mix(hex('#4c4238'), hex('#8c7a64'), smooth(0.3, 0.7, lump));
      c = mix(c, hex('#a2587c'), smooth(0.53, 0.6, patch) * 0.85);
      c = mix(c, hex('#6d7a3c'), smooth(0.46, 0.38, patch) * 0.75);
      c = mix(c, hex('#c08a48'), smooth(0.6, 0.68, fbm(noise, wx * 0.05 + 7, wy * 0.05 + 70, 3)) * 0.7);
      return [...scale3(c, 0.72 + grit * 0.5), lump * 9 + grit * 0.6];
    },
    { rough: (wx, wy) => 0.78 + 0.5 * fbm(noise, wx * 0.03 + seed, wy * 0.03, 4), rock: true },
  );
}

const PALETTE = [
  ['#c96a3a', '#ffd9a0'],
  ['#b04a78', '#ffc4d8'],
  ['#7a5ab8', '#d9c8ff'],
  ['#c9a040', '#fff0a8'],
  ['#5f9a62', '#d4f5b0'],
  ['#3f8fa8', '#b8f4f0'],
  ['#c25a50', '#ffc8b0'],
].map((p) => p.map(hex));

/** Covers bare rock with small growth of many kinds. */
function scatter(g, rnd, noise, maze, count, box, sizes) {
  for (let i = 0, tries = 0; i < count && tries < count * 60; tries++) {
    const x = box[0] + rnd() * (box[2] - box[0]);
    const y = box[1] + rnd() * (box[3] - box[1]);
    const at = Math.round(y * SS) * g.w + Math.round(x * SS);
    if (g.ground[at] !== 1 || g.normal[at * 3 + 1] > 0.35) continue;
    const z = g.z[at] - 2;
    const size = lerp(sizes[0], sizes[1], rnd() ** 1.6);
    const [body, tip] = PALETTE[(rnd() * PALETTE.length) | 0];
    const kind = rnd();
    if (kind < 0.36) staghorn(g, rnd, x, y + 2, z, size * 1.5, body, tip, { stems: 4, levels: 1, radius: 1.1 + size * 0.05, spread: 1.1 });
    else if (kind < 0.56) brain(g, maze, x, y, z - size * 0.3, size * 0.75, mix(body, tip, 0.35), scale3(body, 0.5), { scale: 2.4 });
    else if (kind < 0.74) polyps(g, rnd, x, y, z, size * 0.8, mix(body, tip, 0.3), scale3(body, 0.35));
    else if (kind < 0.86) tubes(g, rnd, noise, x, y + 2, z, size * 1.3, size * 0.2, mix(body, tip, 0.25), scale3(body, 0.7), 3);
    else shelves(g, rnd, noise, x, y, z + 3, size, body, tip, 3);
    i++;
  }
}

/** Rippled sand that rises to a hazy horizon. */
function sand(g, noise) {
  const top = 356;
  for (let py = top * SS; py < g.h; py++)
    for (let px = 0; px < g.w; px++) {
      const x = px / SS;
      const y = py / SS;
      const rim = top + 16 * fbm(noise, x * 0.012, 2, 3);
      if (y < rim) continue;
      const t = (y - rim) / (H - rim);
      const depth = 1 / (0.16 + t);
      const swell = fbm(noise, x * 0.008 * depth + 3, depth * 2.4, 3);
      const ripple = Math.sin((depth * 17 + swell * 13 + x * 0.012 * depth) * 2);
      const grit = noise(x * 1.6, y * 1.6);
      const c = scale3(mix(hex('#a89a78'), hex('#d8caa0'), 0.5 + ripple * 0.26 + (swell - 0.5)), 0.8 + grit * 0.2);
      g.set(py * g.w + px, lerp(-470, 70, t ** 0.62), 0, -0.86, 0.5, c, ripple * 0.5 * t + grit * 0.25, 2);
    }
}

function buildReef(g, noise, random) {
  const r = random(1204);
  const maze = makeMaze(random(52));
  sand(g, noise);

  // Far reef: mounds that are little more than shapes in the haze.
  for (const [x, y, z, rx, ry] of [
    [300, 392, -480, 110, 56], [420, 398, -500, 90, 40], [190, 384, -430, 100, 78], [520, 384, -440, 96, 84], [610, 380, -420, 90, 110],
    [250, 392, -360, 56, 40], [470, 396, -340, 52, 38],
  ]) rock(g, noise, x, y, z, rx, ry, 40);
  scatter(g, r, noise, maze, 60, [120, 280, 660, 392], [7, 15]);
  seaFan(g, r, 512, 330, -400, 48, 50, hex('#8a4a86'), hex('#b070a8'), 0.1);
  table(g, r, 236, 344, -340, 32, hex('#8a7a50'), hex('#d8d0a0'));

  // Right reef: a tall sunlit head.
  for (const [x, y, z, rx, ry, rz] of [
    [712, 372, -40, 104, 116, 60], [782, 318, -46, 74, 124, 50], [640, 418, -20, 84, 74, 50], [742, 452, 20, 110, 70, 50], [590, 462, 14, 66, 40, 34],
  ]) rock(g, noise, x, y, z, rx, ry, rz);
  // Left reef: lower and darker.
  for (const [x, y, z, rx, ry, rz] of [
    [44, 404, -36, 92, 92, 56], [6, 356, -40, 58, 100, 50], [128, 440, -10, 82, 54, 46], [40, 470, 20, 110, 56, 44], [206, 470, 8, 58, 28, 28],
  ]) rock(g, noise, x, y, z, rx, ry, rz);
  // Low heads on the sand.
  for (const [x, y, z, rx, ry, rz] of [[330, 462, 0, 48, 22, 26], [462, 458, -20, 42, 20, 24]]) rock(g, noise, x, y, z, rx, ry, rz);

  seaFan(g, r, 742, 264, -30, 158, 176, hex('#8e2f86'), hex('#d868c0'), -0.12);
  seaFan(g, r, 40, 318, -24, 96, 120, hex('#a83a34'), hex('#f08a5c'), 0.16);
  scatter(g, r, noise, maze, 150, [548, 220, 798, 474], [9, 22]);
  scatter(g, r, noise, maze, 120, [2, 270, 262, 476], [9, 21]);
  scatter(g, r, noise, maze, 22, [280, 440, 510, 478], [6, 12]);

  table(g, r, 634, 322, 12, 60, hex('#a87c4e'), hex('#ffe9b8'));
  tubes(g, r, noise, 700, 352, 34, 84, 9.5, hex('#e8b83c'), hex('#a86a1c'), 6);
  tubes(g, r, noise, 112, 398, 26, 78, 8.5, hex('#9a6ac8'), hex('#5a3488'), 5);
  staghorn(g, r, 770, 392, 40, 92, hex('#4f7fc0'), hex('#d4ecff'), { stems: 7 });
  staghorn(g, r, 30, 418, 34, 88, hex('#c8763a'), hex('#ffe2a8'), { stems: 7 });
  brain(g, maze, 604, 424, 30, 44, hex('#a8b858'), hex('#3f5a34'));
  brain(g, maze, 182, 446, 30, 33, hex('#d8a878'), hex('#7a4238'));
  brain(g, maze, 688, 452, 50, 30, hex('#d88a9a'), hex('#7c3450'));
  shelves(g, r, noise, 742, 430, 84, 32, hex('#a8683c'), hex('#ffdf9c'), 5);
  anemone(g, r, 338, 448, 34, 32, hex('#7fae7a'), hex('#f2b8e0'));
  staghorn(g, r, 474, 452, 20, 44, hex('#b8508a'), hex('#ffd0e6'), { stems: 6 });
  polyps(g, r, 640, 466, 60, 24, hex('#e08a4a'), hex('#5a2418'));
  brain(g, maze, 96, 470, 54, 34, hex('#7fae9a'), hex('#2c5650'));
  polyps(g, r, 150, 474, 60, 20, hex('#d86a88'), hex('#4a1830'));
}

// ---- fish ------------------------------------------------------------------------------

/**
 * A fish seen from the side, nose to the right. `len` and `deep` are in panel pixels. `skin(u, v)`
 * is the colour at u (0 nose, 1 tail root) and v (-1 back, 1 belly).
 */
const ANTHIAS = {
  len: 31, deep: 11.5, w: 42, h: 22, nose: 0.62, peak: 0.36, root: 0.2, tail: { long: 0.34, high: 0.86, fork: 0.72 },
  fin: hex('#ff8a4a'), finTop: 0.42, finLow: 0.4,
  skin: (u, v) => {
    let c = mix(hex('#f4662c'), hex('#ff9e58'), smooth(-0.5, 0.6, v));
    c = mix(c, hex('#e86aa8'), smooth(0.2, 0.9, v) * 0.62 + smooth(0.7, 1, u) * 0.4);
    const cheek = Math.abs(v - 0.1 - (u - 0.12) * 1.6) < 0.12 && u < 0.3 ? 0.7 : 0;
    return mix(c, hex('#c86ad8'), cheek);
  },
};
const ANTHIAS_PALE = {
  ...ANTHIAS, len: 26, deep: 9.6, w: 36, h: 19, fin: hex('#ffb04e'),
  skin: (u, v) => mix(mix(hex('#ff9a54'), hex('#ffc47c'), smooth(-0.6, 0.2, v)), hex('#f0b4cc'), smooth(0.2, 0.9, v)),
};
const CHROMIS = {
  len: 15, deep: 6.6, w: 20, h: 12, nose: 0.6, peak: 0.4, root: 0.2, tail: { long: 0.32, high: 0.8, fork: 0.7 },
  fin: hex('#3f94b4'), finTop: 0.3, finLow: 0.3,
  skin: (u, v) => mix(hex('#2f86ae'), hex('#9fdce0'), smooth(-0.5, 0.7, v)),
};
const TANG = {
  len: 36, deep: 24, w: 48, h: 36, nose: 0.86, peak: 0.42, root: 0.12, tail: { long: 0.24, high: 0.52, fork: 0.25 },
  fin: hex('#ffd21c'), finTop: 0.36, finLow: 0.34, sail: true,
  skin: (u, v) => {
    const c = mix(hex('#ffcf10'), hex('#ffe868'), smooth(-0.6, 0.7, v));
    return u > 0.92 && Math.abs(v) < 0.4 ? hex('#fffbe0') : c;
  },
};
const BUTTERFLY = {
  len: 34, deep: 25, w: 44, h: 34, nose: 1.05, peak: 0.48, root: 0.16, tail: { long: 0.2, high: 0.46, fork: 0.1 },
  fin: hex('#ffc82c'), finTop: 0.24, finLow: 0.22, sail: true,
  skin: (u, v) => {
    let c = mix(hex('#fff6e0'), hex('#ffd23c'), smooth(0.42, 0.86, u + Math.abs(v) * 0.2));
    const line = Math.sin((u * 1.1 - v * 0.42) * 34);
    c = mix(c, hex('#8a7050'), smooth(0.55, 0.95, line) * smooth(0.8, 0.4, u) * smooth(0.2, 0.3, u) * 0.55);
    if (Math.abs(u - 0.13 - (v + 0.1) ** 2 * 0.06) < 0.045) c = hex('#1c1a22');
    if (u > 0.93) c = hex('#2a2420');
    return c;
  },
};
const ANGEL = {
  len: 66, deep: 40, w: 84, h: 54, nose: 0.86, peak: 0.44, root: 0.17, tail: { long: 0.22, high: 0.44, fork: 0.0 },
  fin: hex('#2f5fc0'), tailColor: hex('#ffb41c'), finTop: 0.26, finLow: 0.26, sail: true,
  skin: (u, v) => {
    let c = mix(hex('#2446a8'), hex('#3f8ad8'), smooth(-0.8, 0.8, v));
    const line = Math.sin((v * 0.9 + u * 0.62 + 0.1 * Math.sin(u * 5)) * 25);
    c = mix(c, hex('#ffd84c'), smooth(0.25, 0.75, line) * smooth(0.3, 0.38, u) * smooth(1.02, 0.94, u));
    if (u < 0.3) c = mix(hex('#4f86c8'), hex('#a8d0e0'), smooth(0.2, 0.9, v));
    if (Math.abs(u - 0.33 - v * 0.03) < 0.036) c = hex('#141c3c');
    if (Math.abs(u - 0.15 - (v + 0.2) ** 2 * 0.05) < 0.042 && v < 0.45) c = hex('#16204a');
    return c;
  },
};

const FISH_SS = 6;
const BEATS = 8;

/** Half the body's depth at u, as a share of its greatest depth. */
function outline(f, u) {
  const rise = Math.sin((clamp(u / f.peak) * Math.PI) / 2) ** f.nose;
  const fall = lerp(f.root, 1, Math.cos((clamp((u - f.peak) / (1 - f.peak)) * Math.PI) / 2) ** 1.15);
  return u < f.peak ? rise : fall;
}

/** The still fish at `FISH_SS` times its size, nose at the right. */
function fishPicture(canvas, f) {
  const k = FISH_SS;
  const c = canvas(f.w * k, f.h * k);
  const tail = f.len * f.tail.long;
  const noseX = (f.w + f.len + tail) / 2 - 1;
  const mid = f.h / 2;
  const X = (u) => (noseX - u * f.len) * k;
  const Y = (v) => (mid + v * (f.deep / 2)) * k;
  const fin = (points, color, alpha) => {
    c.save();
    c.beginPath();
    points.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : p.length === 4 ? c.quadraticCurveTo(...p) : c.lineTo(p[0], p[1])));
    c.closePath();
    c.clip();
    c.fillStyle = `rgba(${color.map((n) => n | 0)},${alpha})`;
    c.fillRect(0, 0, f.w * k, f.h * k);
    return () => c.restore();
  };
  const rays = (x0, y0, x1, y1, x2, y2, x3, y3, n) => {
    c.lineWidth = k * 0.28;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      c.strokeStyle = i % 2 ? 'rgba(255,255,255,0.3)' : 'rgba(30,20,50,0.24)';
      c.beginPath();
      c.moveTo(lerp(x0, x1, t), lerp(y0, y1, t));
      c.lineTo(lerp(x2, x3, t), lerp(y2, y3, t));
      c.stroke();
    }
  };
  // Tail.
  const tc = f.tailColor ?? f.fin;
  const high = (f.tail.high * f.deep * k) / 2;
  const end = X(1) - tail * k;
  const notch = lerp(end, X(1), f.tail.fork);
  let done = fin([[X(0.95), Y(-f.root)], [X(1.04), Y(0) - high * 0.6, end, Y(0) - high], [notch, Y(0) - high * 0.3, notch, Y(0)], [notch, Y(0) + high * 0.3, end, Y(0) + high], [X(1.04), Y(0) + high * 0.6, X(0.95), Y(f.root)]], tc, 0.92);
  rays(X(0.96), Y(-f.root * 0.6), X(0.96), Y(f.root * 0.6), end, Y(0) - high, end, Y(0) + high, 11);
  done();
  // Back and belly fins follow the body and sweep towards the tail.
  for (const [side, size, from] of [[-1, f.finTop, 0.24], [1, f.finLow, f.sail ? 0.4 : 0.56]]) {
    const pts = [];
    const last = f.sail ? 0.95 : 0.88;
    for (let i = 0; i <= 14; i++) {
      const u = lerp(from, last, i / 14);
      pts.push([X(u), Y(side * outline(f, u) * 0.9)]);
    }
    const crest = [];
    for (let i = 14; i >= 0; i--) {
      const t = i / 14;
      const u = lerp(from, last, t);
      const lift = size * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * (f.sail ? 0.62 : 0.8)) * (0.92 + 0.08 * Math.cos(i * 3.1));
      crest.push([X(u + size * 0.16 * t), Y(side * (outline(f, u) + lift))]);
    }
    done = fin([...pts, ...crest], f.fin, 0.86);
    c.lineWidth = k * 0.26;
    for (let i = 0; i < 26; i++) {
      const u = lerp(from, last, i / 25);
      c.strokeStyle = i % 2 ? 'rgba(255,255,255,0.26)' : 'rgba(30,20,50,0.24)';
      c.beginPath();
      c.moveTo(X(u), Y(side * outline(f, u) * 0.8));
      c.lineTo(X(u + 0.13), Y(side * (outline(f, u) + size * 1.2)));
      c.stroke();
    }
    done();
  }
  // Body, lit from above as a rounded form.
  const img = c.getImageData(0, 0, f.w * k, f.h * k);
  for (let py = 0; py < f.h * k; py++)
    for (let px = 0; px < f.w * k; px++) {
      const u = (noseX - (px + 0.5) / k) / f.len;
      if (u < 0 || u > 1.02) continue;
      const half = outline(f, u);
      const v = ((py + 0.5) / k - mid) / (f.deep / 2) / half;
      if (Math.abs(v) >= 1) continue;
      const up = Math.sqrt(1 - v * v);
      const base = f.skin(u, v * half);
      const light = 0.4 + 0.66 * clamp(-v * 0.72 + up * 0.5 + 0.12) + 0.1 * smooth(0.6, 1, v);
      const shine = Math.exp(-(((v + 0.52) / 0.2) ** 2)) * 46 * smooth(0, 0.2, u) * smooth(1.05, 0.7, u);
      const i = (py * f.w * k + px) * 4;
      const edge = clamp((1 - Math.abs(v)) * half * (f.deep / 2) * k * 0.8);
      const a0 = img.data[i + 3] / 255;
      const a = edge + a0 * (1 - edge);
      const deep = [10, 40, 80];
      for (let q = 0; q < 3; q++) {
        const lit = Math.min(255, base[q] * light + shine + deep[q] * (1 - light) * 0.4);
        img.data[i + q] = (lit * edge + img.data[i + q] * a0 * (1 - edge)) / a;
      }
      img.data[i + 3] = a * 255;
    }
  c.putImageData(img, 0, 0);
  // Side fin, gill line and eye.
  c.save();
  c.translate(X(0.36), Y(0.16));
  c.rotate(-0.35);
  const pf = f.len * 0.17 * k;
  c.fillStyle = `rgba(${mix(f.fin, [255, 255, 255], 0.18).map((n) => n | 0)},0.5)`;
  c.beginPath();
  c.moveTo(0, -pf * 0.16);
  c.quadraticCurveTo(-pf * 0.7, -pf * 0.55, -pf, -pf * 0.05);
  c.quadraticCurveTo(-pf * 0.8, pf * 0.45, 0, pf * 0.2);
  c.fill();
  c.restore();
  c.strokeStyle = 'rgba(40,20,40,0.28)';
  c.lineWidth = k * 0.35;
  c.beginPath();
  c.ellipse(X(0.17), Y(0.02), f.len * 0.075 * k, f.deep * 0.24 * k, 0, 1.75, 4.5);
  c.stroke();
  const er = Math.max(0.72, f.len * 0.031) * k;
  const [ex, ey] = [X(0.125), Y(-0.16)];
  for (const [r, color, dx, dy] of [[1.45, '#f4ecd0', 0, 0], [1, '#0c0c14', 0, 0], [0.36, '#ffffff', 0.32, -0.36]]) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(ex + dx * er, ey + dy * er, er * r, 0, 7);
    c.fill();
  }
  return { ctx: c, noseX };
}

/**
 * Swimming frames. A wave runs down the body and grows towards the tail. From the side that
 * shows as the tail turning away and back, which narrows it, and as a slight lift.
 */
function fishFrames(canvas, f, facing) {
  const { ctx: still, noseX } = fishPicture(canvas, f);
  const k = FISH_SS;
  const long = f.len * (1 + f.tail.long);
  return Array.from({ length: BEATS }, (_, n) => {
    const phase = (n / BEATS) * TAU;
    const big = canvas(f.w * k, f.h * k);
    let at = noseX * k;
    for (let px = Math.floor(noseX * k); px >= 0; px--) {
      const s = clamp((noseX - px / k) / long, 0, 1.1);
      const slope = 1.15 * s ** 1.7 * Math.cos(phase - s * 3.2);
      const narrow = Math.cos(slope);
      const lift = 0.035 * f.len * s * s * Math.sin(phase - s * 3.2) * k;
      big.drawImage(still.canvas, px, 0, 1, f.h * k, at - narrow, lift, narrow + 0.7, f.h * k);
      at -= narrow;
    }
    const out = canvas(f.w, f.h);
    out.imageSmoothingQuality = 'high';
    if (facing < 0) {
      out.translate(f.w, 0);
      out.scale(-1, 1);
    }
    // Halving in steps keeps every source pixel in the average.
    const half = canvas((f.w * k) / 2, (f.h * k) / 2);
    half.imageSmoothingQuality = 'high';
    half.drawImage(big.canvas, 0, 0, (f.w * k) / 2, (f.h * k) / 2);
    out.drawImage(half.canvas, 0, 0, f.w, f.h);
    return out.getImageData(0, 0, f.w, f.h);
  });
}

/** Several small fish in one picture, each at its own point of the tail beat. */
function shoalFrames(canvas, f, rnd, facing) {
  const one = fishFrames(canvas, f, facing).map((d) => {
    const c = canvas(f.w, f.h);
    c.putImageData(d, 0, 0);
    return c.canvas;
  });
  const [w, h] = [92, 40];
  const spots = [[2, 13], [21, 2], [25, 23], [44, 12], [66, 4], [69, 24]].map(([x, y]) => [x + rnd() * 3, y + rnd() * 3, (rnd() * BEATS) | 0]);
  return Array.from({ length: BEATS }, (_, n) => {
    const c = canvas(w, h);
    for (const [x, y, lag] of spots) c.drawImage(one[(n + lag) % BEATS], Math.round(x), Math.round(y));
    return c.getImageData(0, 0, w, h);
  });
}

// ---- small masks -----------------------------------------------------------------------

function mask(w, h, alphaAt) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.round(255 * clamp(alphaAt(x, y)));
  return { width: w, height: h, data };
}

/** A far fish as a soft shape facing left. */
function distantFish(len) {
  const h = Math.ceil(len * 0.5) + 2;
  return mask(len + 2, h, (x, y) => {
    let sum = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const u = (x + ox - 1) / len;
      const v = Math.abs(y + oy - h / 2) / len;
      const body = u < 0.74 ? 0.19 * Math.sin(clamp(u / 0.76) * Math.PI) ** 0.7 : (u - 0.7) * 0.6;
      if (u > 0 && u < 1 && v < body) sum += 0.25;
    }
    return sum;
  });
}

/** A thin bright ring with a highlight on the sunny side. */
function bubble(r) {
  const size = Math.ceil(r * 2) + 2;
  const c = (size - 1) / 2;
  return mask(size, size, (x, y) => {
    const d = Math.hypot(x - c, y - c);
    const ring = Math.exp(-(((d - r + 0.5) / 0.62) ** 2)) * (0.5 + 0.35 * ((x - c) * 0.4 - (y - c)) / r);
    const spot = Math.exp(-(((x - c - r * 0.32) ** 2 + (y - c + r * 0.38) ** 2) / (r * r * 0.07 + 0.15)));
    return (d < r ? 0.13 : 0) + ring + spot * 0.9;
  });
}

/** A short flat dash of light with soft ends. */
const streak = (rx, ry) =>
  mask(rx * 2 + 1, ry * 2 + 1, (x, y) => Math.max(0, 1 - ((x - rx) / rx) ** 2) ** 1.5 * Math.exp(-(((y - ry - Math.sin(x * 0.4) * 0.6) / 0.8) ** 2)));

/** One slanting sunbeam that brightens and dims over the painted ones. */
function shaftMask({ from, w, seed }) {
  const [top, bottom] = [18, 206];
  const slope = (from - SUN.x) / (top - SUN.y);
  const endX = from + slope * (bottom - top);
  const spread = w * 1.5;
  const x0 = Math.floor(Math.min(from - w, endX - spread) / 2);
  const x1 = Math.ceil(Math.max(from + w, endX + spread) / 2);
  const left = x0 * 2;
  const width = (x1 - x0) * 2;
  const frame = mask(width, bottom - top, (x, y) => {
    const t = y / (bottom - top);
    const mid = from + slope * y - left;
    const half = lerp(w, spread, t) * 0.62;
    const u = (x - mid) / half;
    const grain = 0.75 + 0.25 * Math.sin(u * 5 + seed * 2);
    return Math.exp(-u * u * 1.8) * grain * smooth(0, 0.16, t) * smooth(1, 0.45, t);
  });
  return { frame, x: left + Math.floor(width / 2), y: top + Math.floor((bottom - top) / 2) };
}
