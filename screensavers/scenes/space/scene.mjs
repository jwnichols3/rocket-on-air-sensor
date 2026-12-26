// Deep space: a ringed gas giant lit from the left, in front of a nebula that sweeps from the
// lower left up behind it. The upper left stays a quiet dark cloud for text. The panel adds
// twinkling stars, two moons that drift almost too slowly to see, and a rare shooting star.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, ridged, pixels, pool, finish } from '../../lib/paint.mjs';

const TAU = Math.PI * 2;
const PLANET = { x: 606, y: 262, r: 124 };
/** Ring radii in planet radii, how far the far end is lifted, and how open the ring looks. */
const RING = { inner: 1.3, outer: 2.28, roll: 0.36, open: 0.25 };

// Right-handed axes with y up and z towards the viewer, in planet radii.
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit3 = (a) => {
  const n = Math.hypot(...a);
  return a.map((v) => v / n);
};
const LIGHT = unit3([-0.82, 0.07, 0.42]);
const TILT = Math.asin(RING.open);
/** The planet's axes: U along the ring's long side, POLE through the north pole, V the rest. */
const U = [Math.cos(RING.roll), Math.sin(RING.roll), 0];
const POLE = [-Math.sin(RING.roll) * Math.cos(TILT), Math.cos(RING.roll) * Math.cos(TILT), Math.sin(TILT)];
const V = [U[1] * POLE[2] - U[2] * POLE[1], U[2] * POLE[0] - U[0] * POLE[2], U[0] * POLE[1] - U[1] * POLE[0]];

export default async function space({ canvas, masks, random }) {
  const noise = makeNoise(random(71));
  const ctx = canvas(W * SS, H * SS);

  paintNebula(ctx, noise);
  paintStars(ctx, random(12));
  const ring = ringProfile(noise);
  paintRing(ctx, noise, ring, false);
  paintPlanet(ctx, noise, ring);
  paintRing(ctx, noise, ring, true);
  const image = finish(canvas, ctx, random(3));

  const s = random(404);
  const clear = (x, y, gap) => Math.hypot(x - PLANET.x, y - PLANET.y) > PLANET.r + gap && ringAt(x, y).r > RING.outer + 0.05;
  const small = [];
  while (small.length < 64) {
    const x = 10 + s() * 780;
    const y = 8 + s() * 464;
    // Few of them behind the text.
    const quiet = x < 480 && y < 240 && s() < 0.6;
    if (!quiet && clear(x, y, 10)) small.push({ x, y, color: (s() * 4) | 0, phase: (s() * 256) | 0 });
  }
  const bright = BRIGHT.map(([x, y], i) => ({ x, y, color: i % 4, phase: (i * 83) & 255 }));
  const ice = [];
  while (ice.length < 18) {
    const a = s() * TAU;
    const r = lerp(RING.inner + 0.2, RING.outer - 0.05, s());
    const [x, y] = [0, 1].map((k) => U[k] * Math.cos(a) * r + V[k] * Math.sin(a) * r);
    const px = PLANET.x + x * PLANET.r;
    const py = PLANET.y - y * PLANET.r;
    // Only on the sunlit side, clear of the planet's disc.
    if (px > 330 && px < 560 && Math.hypot(x, y) > 1.06) ice.push({ x: px, y: py, color: 0, phase: (s() * 256) | 0 });
  }

  const moon = sphere(canvas, noise, 21, 5, ['#6d6876', '#aca2a8', '#efe3d2']);
  const moonlet = sphere(canvas, noise, 7, 40, ['#3b3f58', '#8f98b4', '#dfe6f4']);
  const meteor = { type: 'sprite', asset: 'meteor', blend: 'add', colors: ['#dfeaff'], travelMs: METEOR.ms, frameMs: METEOR.ms / METEOR.frames };
  // Each delay and each travel plus pause is a whole number of travels. The frames then start
  // over exactly when a crossing does, and the streak fades in and out in step with it.
  const every = (n) => (n - 1) * METEOR.ms;

  return {
    id: 'space',
    name: 'Deep space',
    theme: 'sky',
    description: 'A ringed planet and its moons in front of a glowing nebula, with twinkling stars and a rare shooting star.',
    fps: 20,
    background: { image },
    text: { x: 244, y: 122, align: 'center', color: '#f1f0fa', shadow: 160 },
    assets: {
      small: { kind: 'points', points: small },
      bright: { kind: 'points', points: bright },
      ice: { kind: 'points', points: ice },
      star: { kind: 'mask', frames: [spikes(5, 0.5)] },
      beacon: { kind: 'mask', frames: [spikes(13, 0.8)] },
      glint: { kind: 'mask', frames: [spikes(4, 0.4)] },
      moon: { kind: 'sprite', frames: [moon] },
      moonlet: { kind: 'sprite', frames: [moonlet] },
      meteor: { kind: 'mask', frames: meteorFrames() },
      dust: { kind: 'mask', frames: [masks.soft(1.4)] },
    },
    layers: [
      { type: 'lights', points: 'small', asset: 'star', blend: 'add', mode: 'twinkle', periodMs: 5200, alpha: [0, 235], colors: ['#ffffff', '#c4d6ff', '#ffdfb8', '#ffc9d8'] },
      { type: 'lights', points: 'bright', asset: 'beacon', blend: 'add', mode: 'twinkle', periodMs: 7400, alpha: [40, 225], colors: ['#dbe7ff', '#ffe9cf', '#c9dcff', '#ffd9e2'] },
      { type: 'lights', points: 'ice', asset: 'glint', blend: 'add', mode: 'twinkle', periodMs: 4300, alpha: [0, 190], colors: ['#fff3e0'] },
      { type: 'particles', asset: 'dust', blend: 'add', count: 16, region: [20, 250, 420, 220], vx: [1, 4], vy: [-3, -1], lifeMs: 14000, alpha: [50, 120], colors: ['#ffc4d0', '#ffe0b8', '#b8dcff'] },
      { ...meteor, from: [-10, 236], to: [270, 348], delayMs: 6 * METEOR.ms, pauseMs: every(47) },
      { ...meteor, from: [500, -8], to: [720, 80], delayMs: 29 * METEOR.ms, pauseMs: every(83) },
      // 1.4 px a second: the crossing takes about ten minutes and passes in front of the planet.
      { type: 'sprite', asset: 'moonlet', from: [-34, 453], to: [804, 128], travelMs: 610000, pauseMs: 40000 },
      { type: 'sprite', asset: 'moon', from: [398, 398], bobPx: 9, bobMs: 64000 },
    ],
  };
}

// ---- sky ------------------------------------------------------------------------------

/** The middle of the nebula: along the bottom on the left, then up behind the planet. */
const spine = (x) => 388 - 40 * smooth(60, 420, x) - 290 * smooth(330, 860, x);

function paintNebula(ctx, noise) {
  const rose = [1.25, 0.24, 0.42];
  const violet = [0.36, 0.2, 0.95];
  const teal = [0.08, 0.62, 0.78];
  const gold = [1.5, 0.98, 0.42];
  pixels(ctx, (x, y) => {
    const u = x * 0.0062;
    const v = y * 0.0062;
    // Noise that is pushed around by noise folds into filaments, as gas does.
    const ax = fbm(noise, u + 3, v + 8, 4) - 0.5;
    const ay = fbm(noise, u + 40, v + 21, 4) - 0.5;
    const wx = u + ax * 1.1;
    const wy = v + ay * 1.1;
    const bx = fbm(noise, wx * 1.7 + 11, wy * 1.7 + 5, 4) - 0.5;
    const by = fbm(noise, wx * 1.7 + 70, wy * 1.7 + 33, 4) - 0.5;
    const gas = fbm(noise, wx * 1.9 + bx * 0.8, wy * 1.9 + by * 0.8, 8, 0.6);
    const veins = ridged(noise, wx * 2.4 + by * 0.7 + 9, wy * 2.4 + bx * 0.7 + 60, 7);

    const off = y + ay * 150 - spine(x);
    const wide = 92 + 46 * smooth(500, 800, x);
    const body = Math.exp(-((off / wide) ** 2));
    const halo = Math.exp(-((off / (wide * 2.1)) ** 2));
    const thick = smooth(0.32, 0.72, gas);
    const hot = Math.exp(-(((x - 176) / 130) ** 2 + ((y - 372) / 74) ** 2)) + 0.5 * Math.exp(-(((x - 742) / 90) ** 2 + ((y - 70) / 74) ** 2));

    const er = body * (1 - 0.55 * Math.min(1, hot)) * (0.16 + 1.4 * thick ** 1.6) * (0.6 + 0.9 * smooth(0.5, 0.85, veins));
    const ev = halo * (1 - 0.8 * Math.min(1, hot)) * (0.12 + 0.7 * thick) + 0.07 * thick;
    const et = Math.exp(-(((off + 92) / 62) ** 2)) * smooth(0.34, 0.74, gas + bx * 0.5) * 0.85 + body * 0.22 * smooth(0.55, 0.8, veins) * (1 - 0.7 * Math.min(1, hot));
    const eg = hot * (0.1 + 0.72 * thick ** 1.5) * (0.5 + 0.7 * veins);

    // Dust: a broken dark lane down the middle, and loose clouds that also cover the text's corner.
    const lane = Math.exp(-(((off - 14 - 30 * bx) / 34) ** 2)) * smooth(0.42, 0.66, fbm(noise, wx * 2.6 + 90, wy * 3.4 + 12, 7, 0.62));
    const cloud = smooth(0.5, 0.74, fbm(noise, wx * 1.5 + 25, wy * 1.5 + 77, 7, 0.6)) * (0.35 + 0.65 * halo);
    const dust = 2.5 * lane + 1.5 * cloud + 0.7 * smooth(0.56, 0.8, veins) * smooth(0.5, 0.35, gas) * body;
    const glow = [0, 1, 2].map((k) => {
      const e = rose[k] * er + violet[k] * ev + teal[k] * et + gold[k] * eg;
      // Dust stops blue light first, so its edges turn brown.
      const through = Math.exp(-dust * [0.8, 1.12, 1.3][k]);
      return [0.012, 0.016, 0.042][k] + e * through * 0.98;
    });
    return glow.map((e) => 255 * (1 - Math.exp(-1.25 * e)) ** 0.94);
  });
}

/** Stars bright enough to have a diffraction cross. The panel brightens and dims them. */
const BRIGHT = [[150, 352], [214, 396], [58, 286], [356, 452], [498, 40], [760, 60], [702, 448], [30, 446], [776, 330], [432, 262]];

function paintStars(ctx, rnd) {
  const tints = ['#ffffff', '#cfdcff', '#a9c4ff', '#fff0d8', '#ffd2a8', '#ffc0b0'].map(hex);
  ctx.save();
  ctx.scale(SS, SS);
  const star = (x, y, r, a, c) => {
    ctx.fillStyle = css(c, a);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  };
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const band = Math.exp(-(((y - spine(x)) / 130) ** 2));
    if (rnd() > 0.3 + 0.7 * band) continue;
    const m = rnd() ** 7;
    const c = tints[(rnd() * tints.length) | 0];
    star(x, y, 0.3 + m * 0.95, 0.16 + 0.55 * rnd() + 0.3 * m, c);
    if (m > 0.45) pool(ctx, x, y, 5 + 6 * m, 5 + 6 * m, c, 0.36 * m, 0.3);
  }
  // Two clusters: young blue stars in the bright gas, and an older golden ball far away.
  for (const [cx, cy, spread, n, palette, size] of [
    [182, 374, 30, 130, [0, 1, 2, 2], 1.15],
    [752, 64, 24, 120, [0, 1, 2], 1],
    [338, 300, 9, 210, [0, 3, 4], 0.62],
  ]) {
    pool(ctx, cx, cy, spread * 2.6, spread * 2.6, tints[palette[palette.length - 1]], 0.26, 0.4);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const q = spread * Math.abs(rnd() + rnd() + rnd() - 1.5) * 1.7;
      const m = rnd() ** 4;
      const c = tints[palette[(rnd() * palette.length) | 0]];
      const x = cx + Math.cos(a) * q;
      const y = cy + Math.sin(a) * q * 0.86;
      star(x, y, (0.34 + m * 0.9) * size, 0.45 + 0.55 * rnd(), c);
      if (m > 0.5) pool(ctx, x, y, 7 * size, 7 * size, c, 0.5 * m, 0.3);
    }
  }
  for (const [x, y] of BRIGHT) {
    star(x, y, 1.1, 0.95, tints[0]);
    pool(ctx, x, y, 15, 15, tints[2], 0.4, 0.3);
  }
  ctx.restore();
}

// ---- planet ---------------------------------------------------------------------------

/** Where a picture position meets the ring's plane: distance from the planet, and side. */
function ringAt(px, py) {
  const x = (px - PLANET.x) / PLANET.r;
  const y = -(py - PLANET.y) / PLANET.r;
  const a = x * U[0] + y * U[1];
  const b = (-x * U[1] + y * U[0]) / RING.open;
  return { r: Math.hypot(a, b), a, b, front: b < 0 };
}

/** Density of the ring by radius: broad bands, fine grooves and three clean gaps. */
function ringProfile(noise) {
  return (r) => {
    if (r < RING.inner || r > RING.outer) return 0;
    const t = (r - RING.inner) / (RING.outer - RING.inner);
    let d = 0.34 + 0.62 * smooth(0.1, 0.34, t) - 0.3 * smooth(0.72, 0.8, t);
    d *= 0.62 + 0.62 * fbm(noise, t * 34 + 7, 2.5, 4, 0.7);
    for (const [at, half, deep] of [[0.3, 0.012, 0.75], [0.7, 0.026, 0.97], [0.9, 0.009, 0.8]]) d *= 1 - deep * smooth(half * 1.5, half * 0.7, Math.abs(t - at));
    return clamp(d * smooth(0, 0.05, t) * smooth(1, 0.985, t));
  };
}

function paintRing(ctx, noise, density, front) {
  const reach = PLANET.r * RING.outer;
  pixels(
    ctx,
    (px, py) => {
      if (Math.abs(px - PLANET.x) > reach) return null;
      const q = ringAt(px, py);
      if (q.front !== front) return null;
      const d = density(q.r);
      if (d < 0.004) return null;
      const t = (q.r - RING.inner) / (RING.outer - RING.inner);
      // In the planet's shadow when the way to the sun passes through the planet.
      const p = [0, 1, 2].map((k) => U[k] * q.a + V[k] * -q.b);
      const along = dot3(p, LIGHT);
      const miss = Math.hypot(...p.map((v, k) => v - along * LIGHT[k]));
      const lit = along > 0 ? 1 : smooth(0.975, 1.03, miss);
      let c = ramp([[0, hex('#7a5f6c')], [0.3, hex('#c79a86')], [0.55, hex('#f3d9b4')], [0.74, hex('#dcb79c')], [1, hex('#a9a3bd')]], t);
      c = c.map((v) => v * (0.82 + 0.36 * fbm(noise, t * 60, 9, 3)) * lerp(0.05, 1.02, lit));
      return [...c.map((v, k) => Math.min(255, v + [1, 3, 7][k])), clamp(d * 1.08) * 0.95];
    },
    PLANET.y - 130,
    PLANET.y + 130,
  );
}

function paintPlanet(ctx, noise, density) {
  const { x: cx, y: cy, r: R } = PLANET;
  const bands = [[0, hex('#0f4458')], [0.22, hex('#1c7284')], [0.42, hex('#58aeb0')], [0.56, hex('#cfe3d2')], [0.68, hex('#f2dcbd')], [0.82, hex('#c98f80')], [1, hex('#6b4f7c')]];
  const storms = [[-0.42, -0.1, 0.2, 0.078], [0.06, 0.4, 0.085, 0.036], [-0.86, 0.42, 0.07, 0.03]];
  pixels(
    ctx,
    (px, py, under) => {
      const x = (px - cx) / R;
      const y = -(py - cy) / R;
      const d = Math.hypot(x, y);
      const facing = (x * LIGHT[0] + y * LIGHT[1]) / Math.max(d, 0.01) / Math.hypot(LIGHT[0], LIGHT[1]);
      if (d > 1.16) return null;
      const edge = clamp((1 - d) * R * SS * 0.7 + 0.5);
      // Air scatters sunlight past the edge of the lit side.
      const air = Math.exp(-Math.max(0, d - 1) * 34) * smooth(-0.35, 0.8, facing) * 0.62;
      const outside = under.map((v, k) => v + (255 - v) * air * [0.34, 0.78, 0.9][k] * smooth(1.16, 1.06, d));
      if (!edge) return outside;
      const p = [x, y, Math.sqrt(Math.max(0, 1 - d * d))];
      let lat = dot3(p, POLE);
      let lon = Math.atan2(dot3(p, U), dot3(p, V));
      let eye = 0;
      for (const [slon, slat, rx, ry] of storms) {
        const ex = (lon - slon) / rx;
        const ey = (lat - slat) / ry;
        const q = Math.hypot(ex, ey);
        if (q > 2.6) continue;
        // Winds part around a storm and wind up inside it.
        const turn = 2.6 * Math.exp(-q * q * 0.8);
        lat = slat + ry * (ey * Math.cos(turn) + ex * Math.sin(turn)) + 0.03 * (ey / (Math.abs(ey) + 0.35)) * Math.exp(-((q - 1.2) ** 2) * 3);
        lon = slon + rx * (ex * Math.cos(turn) - ey * Math.sin(turn));
        eye = Math.max(eye, smooth(1.15, 0.55, q));
      }
      const swirl = fbm(noise, lon * 3.4 + 20, lat * 15 + 4, 5) - 0.5;
      const curl = fbm(noise, lon * 9 + swirl * 5, lat * 34 + swirl * 9, 5, 0.6) - 0.5;
      const l = lat + swirl * 0.085 + curl * 0.026;
      let b = fbm(noise, 3.3, l * 6.5 + 40, 4, 0.62);
      b = clamp((b - 0.5) * 2.1 + 0.42 + curl * 0.18);
      let c = ramp(bands, b);
      c = mix(c, hex('#2a5f86'), 0.72 * smooth(0.6, 0.98, Math.abs(l)));
      c = mix(c, hex('#ffe6cf'), eye * 0.62);

      const sun = dot3(p, LIGHT);
      let lit = smooth(-0.1, 0.95, sun) ** 0.86;
      // The ring's shadow lies across the planet in thin curved bands.
      const h = -dot3(p, POLE) / dot3(LIGHT, POLE);
      if (h > 0) lit *= 1 - 0.8 * density(Math.hypot(...p.map((v, k) => v + h * LIGHT[k])));
      const limb = p[2];
      const day = c.map((v) => v * lit * (0.52 + 0.56 * limb ** 0.6));
      const warm = Math.exp(-(((sun - 0.02) / 0.11) ** 2)) * 0.2;
      const rim = (1 - limb) ** 3 * smooth(-0.1, 0.7, sun);
      const night = (1 - limb) ** 4 * 0.12;
      const sky = [70, 190, 215];
      const out = day.map((v, k) => clamp(v * 1.12 + [150, 58, 40][k] * warm * limb + sky[k] * rim * 0.72 + [96, 40, 110][k] * night + [3, 5, 11][k], 0, 255));
      return mix(outside, out, edge);
    },
    cy - R * 1.17,
    cy + R * 1.17,
  );
}

// ---- moving parts ---------------------------------------------------------------------

/** A small cratered moon in the planet's light, painted at four times its size. */
function sphere(canvas, noise, r, seed, colors) {
  const size = r * 2 + 2;
  const k = 4;
  const [dark, mid, light] = colors.map(hex);
  const craters = Array.from({ length: 34 }, (_, i) => {
    const a = noise(i * 3.7 + seed, 1.5) * 19;
    const q = Math.sqrt(noise(i * 5.1 + seed, 7.5)) * 1.05;
    return [q * Math.cos(a), q * Math.sin(a), 0.07 + 0.2 * noise(i * 2.3 + seed, 12.5) ** 3];
  });
  const relief = (x, y) => {
    let h = fbm(noise, x * 3 + seed, y * 3 + seed, 4) * 0.09;
    for (const [cx, cy, cr] of craters) {
      const q = Math.hypot(x - cx, y - cy) / cr;
      if (q < 1.5) h += cr * (q < 1 ? q * q * 0.6 - 0.4 : 0.2 * (1.5 - q) * 2);
    }
    return h;
  };
  const big = canvas(size * k, size * k);
  const im = big.createImageData(size * k, size * k);
  for (let j = 0; j < size * k; j++)
    for (let i = 0; i < size * k; i++) {
      const x = ((i + 0.5) / k - size / 2) / r;
      const y = -((j + 0.5) / k - size / 2) / r;
      const d = Math.hypot(x, y);
      if (d > 1) continue;
      const e = 0.03;
      const n = unit3([x - ((relief(x + e, y) - relief(x - e, y)) / (2 * e)) * 0.55, y - ((relief(x, y + e) - relief(x, y - e)) / (2 * e)) * 0.55, Math.sqrt(1 - d * d) + 0.02]);
      const lit = smooth(-0.02, 0.95, dot3(n, LIGHT)) * smooth(-0.12, 0.16, dot3([x, y, Math.sqrt(1 - d * d)], LIGHT));
      const tone = fbm(noise, x * 2.2 + seed * 3, y * 2.2, 3);
      const c = mix(mix(dark, mid, smooth(0.3, 0.55, tone)), light, smooth(0.45, 0.75, tone));
      im.data.set([...c.map((v, q) => v * (0.05 + 1.12 * lit) + [2, 3, 8][q]), 255], (j * size * k + i) * 4);
    }
  big.putImageData(im, 0, 0);
  const out = canvas(size, size);
  out.imageSmoothingQuality = 'high';
  out.drawImage(big.canvas, 0, 0, size, size);
  return out.getImageData(0, 0, size, size);
}

/** A point of light with four thin rays. `reach` is the strength of the rays. */
function spikes(r, reach) {
  const size = r * 2 + 1;
  const data = new Uint8Array(size * size);
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) {
      const d = Math.hypot(x, y);
      const fade = Math.max(0, 1 - d / (r + 0.5));
      const ray = Math.max(Math.exp(-((x / 0.62) ** 2)), Math.exp(-((y / 0.62) ** 2))) * fade ** 2.2 * reach;
      const core = Math.exp(-((d / 1.05) ** 2));
      const halo = 0.3 * fade ** 3;
      data[(y + r) * size + x + r] = Math.round(255 * Math.min(1, core + ray + halo));
    }
  return { width: size, height: size, data };
}

const METEOR = { ms: 900, frames: 10, w: 150, h: 64 };

/** A thin streak that brightens and burns out. It points along the line both of them fly. */
function meteorFrames() {
  const { w, h, frames } = METEOR;
  const head = [w - 7, h - 6];
  const dir = [0.928, 0.371];
  return Array.from({ length: frames }, (_, f) => {
    const t = (f + 0.5) / frames;
    const power = Math.sin(Math.PI * t) ** 0.8;
    const len = 142 * smooth(0, 0.5, t);
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = x - head[0];
        const dy = y - head[1];
        const back = -(dx * dir[0] + dy * dir[1]);
        const off = Math.abs(dx * dir[1] - dy * dir[0]);
        const q = back / Math.max(1, len);
        const tail = back > 0 && q < 1 ? (1 - q) ** 1.7 * Math.exp(-((off / (1.6 - 0.9 * q)) ** 2)) : 0;
        const core = Math.exp(-((Math.hypot(dx, dy) / 2.3) ** 2));
        data[y * w + x] = Math.round(255 * power * Math.min(1, tail * 0.9 + core));
      }
    return { width: w, height: h, data };
  });
}
