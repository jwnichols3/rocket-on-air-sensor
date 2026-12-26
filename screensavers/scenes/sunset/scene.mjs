// Tropical sunset: a low sun over a calm sea, seen from a beach under a palm. Clouds are lit
// from the sun outward, the water mirrors the painted sky, and the glitter on it is live. The
// upper left sky is left dark and quiet for text.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, pixels, pool, finish } from '../../lib/paint.mjs';

const TAU = Math.PI * 2;
const HORIZON = 322;
const SUN = { x: 498, y: 291, r: 31 };
const CROWN = { x: 744, y: 112 };
const LEAF = hex('#150a1e');

/** The palm leaves that move. Their inner parts are painted with the rest of the crown. */
const STIRRING = [{ a: 3.5, len: 188, droop: 1.15, ms: 380 }, { a: 3.02, len: 140, droop: 1.05, ms: 330 }];

/** Where the water meets the sand when the wash is halfway. */
const shore = (x) => 465 - 40 * smooth(250, 800, x) + 4 * Math.sin(x * 0.0145 + 1) + 2 * Math.sin(x * 0.037);

export default async function sunset({ canvas, masks, random }) {
  const noise = makeNoise(random(71));
  const ctx = canvas(W * SS, H * SS);
  paintSky(ctx, noise);
  paintCloudBank(canvas, ctx, noise, random(8));
  paintHeadland(ctx, noise);
  paintSea(ctx, noise, random(21));
  paintBeach(ctx, noise);
  paintPalm(ctx, random(5));
  const trunks = [TRUNK, TRUNK_BACK].map((t) => (y) => {
    const p = trunkAt(t, clamp((t.pts[0][1] - y) / (t.pts[0][1] - t.pts[2][1])));
    return [p[0], p[2] + 0.5];
  });
  const image = finish(canvas, ctx, random(3));

  const assets = {};
  const layers = [];
  const add = (name, asset) => {
    assets[name] = asset;
    return name;
  };

  // Glitter lies in the sun's path: small and dense far out, longer and sparser close in.
  const s = random(40);
  const glitter = (name, count, near, far, size, period, alpha) => {
    const points = Array.from({ length: count }, () => {
      const v = s();
      const y = HORIZON + lerp(near, far, v);
      const spread = pathWidth(y - HORIZON) * 0.8;
      return { x: SUN.x + (s() + s() - 1) * spread, y, color: (s() * 3) | 0, phase: (s() * 256) | 0 };
    });
    add(`${name}Points`, { kind: 'points', points });
    add(name, { kind: 'mask', frames: [glintMask(...size)] });
    layers.push({ type: 'lights', points: `${name}Points`, asset: name, blend: 'add', mode: 'twinkle', periodMs: period, alpha: [0, alpha], colors: ['#ffe9b0', '#ffd27a', '#ffb765'] });
  };
  glitter('glintFar', 70, 3, 26, [4, 1], 1900, 210);
  glitter('glintMid', 70, 20, 62, [8, 1.3], 2500, 210);
  glitter('glintNear', 44, 56, 112, [13, 1.8], 3200, 190);

  // Low swells form off the beach, roll in and melt away.
  add('swell', { kind: 'mask', frames: [swellMask(noise, 128, 7, 0.4, 3)] });
  add('swellB', { kind: 'mask', frames: [swellMask(noise, 92, 6, -0.3, 8)] });
  layers.push({ type: 'particles', asset: ['swell', 'swellB'], count: 12, region: [40, 380, 630, 38], vx: [-1, 1], vy: [3, 5], lifeMs: 8200, alpha: [60, 105], colors: ['#e88a86', '#c9709a', '#ffb08c'] });

  // Two sheets of foam slide over the sand at different rates, so the edge keeps changing.
  for (const [name, seed, lift, bobPx, bobMs, power] of [['lace', 61, 12, 3, 9100, 0.55], ['foam', 17, 0, 5, 7300, 1]]) {
    foamStrip(noise, trunks, seed, lift, power).forEach((part, i) => {
      add(`${name}${i}`, { kind: 'mask', frames: [part.frame] });
      layers.push({ type: 'sprite', asset: `${name}${i}`, from: [part.x, part.y], bobPx, bobMs, colors: ['#ffe3d2'] });
    });
  }

  // The boat needs six minutes to cross. The first layer runs once, so it is already in view
  // when the screensaver starts; the second takes over for good after that.
  add('boat', { kind: 'sprite', frames: boatFrames(canvas) });
  const PACE = 400;
  const boatY = HORIZON + 5 - BOAT.water;
  const boat = (from, extra) => ({ type: 'sprite', asset: 'boat', from: [from, boatY], to: [840, boatY], travelMs: (840 - from) * PACE, frameMs: 260, ...extra });
  layers.push(boat(334, { pauseMs: 4e9 }));
  layers.push(boat(-60, { delayMs: (840 - 334) * PACE + 20000, pauseMs: 60000 }));

  // The palm stands in front of the water, so its trunk is laid over the boat again.
  const patch = { x: 760, y: boatY - 2, w: 40, h: BOAT.h + 4 };
  add('trunk', { kind: 'sprite', frames: [trunkPatch(image, trunks, patch)] });
  layers.push({ type: 'sprite', asset: 'trunk', from: [patch.x, patch.y] });

  // A loose flock crosses under the text, then the sky is empty for a while.
  const flock = [[0, 0, 0, 3], [-34, -13, 1, 4], [-46, 11, 2, 3], [-82, -20, 0, 5], [-96, 17, 1, 4]];
  for (let i = 0; i < 3; i++) add(`bird${i}`, { kind: 'mask', frames: birdFrames(canvas, i * 9, 1 - i * 0.12) });
  flock.forEach(([dx, dy, kind, bobPx], i) =>
    layers.push({ type: 'sprite', asset: `bird${kind}`, from: [dx + 40, 274 + dy], to: [dx + 960, 236 + dy], travelMs: 41000, pauseMs: 34000, bobPx, bobMs: 5200 + i * 700, frameMs: 80, colors: ['#1d0f2a'] }),
  );

  // Two fronds stir in the breeze over the still crown.
  STIRRING.forEach(({ ms, ...f }, i) => {
    const { x, y, frames } = swayFrames(canvas, f, random(90 + i));
    add(`frond${i}`, { kind: 'mask', frames });
    layers.push({ type: 'sprite', asset: `frond${i}`, from: [x, y], frameMs: ms, colors: [css2hex(LEAF)] });
  });

  return {
    id: 'sunset',
    name: 'Tropical sunset',
    theme: 'nature',
    description: 'The sun sets over a calm sea, with a drifting sailboat and small waves on the beach.',
    fps: 20,
    background: { image },
    text: { x: 246, y: 128, align: 'center', color: '#fff3e2', shadow: 150 },
    assets,
    layers,
  };
}

const css2hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
/** Half width of the sun's path on the water, `d` pixels below the horizon. */
const pathWidth = (d) => 24 + 7 * Math.sqrt(d) + d * 0.35;

// ---- sky ---------------------------------------------------------------------------------

const LIT = [[0, hex('#fff0b4')], [0.12, hex('#ffcf74')], [0.28, hex('#ff9a4e')], [0.5, hex('#f2625a')], [0.75, hex('#b24a80')], [1, hex('#6b3b80')]];
const SHADE = [[0, hex('#c2583e')], [0.15, hex('#94405a')], [0.4, hex('#5d2f62')], [0.75, hex('#35235a')], [1, hex('#211a48')]];
/** 0 at the sun, 1 at the far corner of the sky. */
const away = (x, y) => clamp(Math.hypot((x - SUN.x) * 0.82, (y - SUN.y) * 1.12) / 430);

function paintSky(ctx, noise) {
  const far = [[0, hex('#141238')], [0.35, hex('#2a1c56')], [0.62, hex('#5b2c6e')], [0.85, hex('#a24672')], [1, hex('#d9706a')]];
  const near = [[0, hex('#241a52')], [0.3, hex('#54296c')], [0.55, hex('#b04668')], [0.78, hex('#f07a4c')], [0.92, hex('#ffb254')], [1, hex('#ffd98a')]];
  const sheet = (x, y, k) => {
    // Clouds hang on a flat ceiling: features shrink and flatten towards the horizon.
    const h = HORIZON + 34 - y;
    const u = ((x - SUN.x) / h) * 1.5 + k;
    const v = 780 / h + k * 3;
    const bend = fbm(noise, u * 0.9 + 7, v * 0.5, 3) - 0.5;
    return fbm(noise, u * 1.25 + bend * 1.6, v + bend * 1.3 + u * 0.35, 6, 0.52);
  };
  pixels(
    ctx,
    (x, y) => {
      const t = y / HORIZON;
      const dx = x - SUN.x;
      const d = Math.hypot(dx, y - SUN.y);
      let c = mix(ramp(far, t), ramp(near, t), Math.exp(-((dx / 250) ** 2)));
      const q = away(x, y);
      const glow = 0.5 * Math.exp(-d / 46) + 0.3 * Math.exp(-d / 130);
      c = c.map((v, k) => v + [255, 176, 84][k] * glow);
      // The text corner stays nearly clear; cover builds towards the sun and the right.
      const cover = 0.03 + 0.13 * smooth(150, 520, x + y * 0.9) + 0.03 * smooth(0.4, 0.9, t);
      for (const [k, thin] of [[3.7, 0.5], [0, 1]]) {
        const D = (sheet(x, y, k) - 0.56 + cover) * 5.2;
        const a = smooth(0, 0.95, D) * smooth(HORIZON + 4, HORIZON - 40, y) * thin;
        if (a <= 0.01) continue;
        const inv = 9 / (d + 1);
        const D2 = (sheet(x - dx * inv, y + (SUN.y - y) * inv, k) - 0.56 + cover) * 5.2;
        const light = clamp(0.62 + (D - D2) * 0.62 - Math.max(0, D - 0.55) * 0.34 + (1 - D) * 0.22);
        c = mix(c, mix(ramp(SHADE, q), ramp(LIT, q), light ** 1.25), a * 0.92);
      }
      if (d < SUN.r + 1) {
        const hot = mix(hex('#fffbe0'), hex('#ffd873'), smooth(-SUN.r, SUN.r, y - SUN.y));
        c = mix(c, hot, clamp(SUN.r - d + 0.5));
      }
      return c.map((v) => Math.min(255, v));
    },
    0,
    HORIZON + 2,
  );
}

/** Heaped clouds far out at sea, with bright edges turned to the sun. */
function paintCloudBank(canvas, ctx, noise, rnd) {
  const heaps = [
    [60, 316, 150, 54, 0.9], [205, 317, 120, 30, 0.8], [330, 318, 96, 20, 0.7],
    [660, 317, 130, 34, 0.8], [770, 316, 120, 62, 0.9],
  ];
  for (const [cx, base, w, h, power] of heaps) {
    const layer = canvas(W * SS, H * SS);
    layer.scale(SS, SS);
    const puffs = [];
    for (let i = 0; i < 230; i++) {
      const u = (rnd() + rnd() - 1) * 0.98;
      const top = (1 - u * u) ** 1.5 * (0.55 + 0.6 * noise(cx + u * 4.2, 3)) * h;
      const v = rnd() ** 0.8;
      puffs.push([cx + (u * w) / 2, base - top * v, lerp(9, 3.4, v) * (0.6 + rnd() * 0.7) * (0.6 + h / 90), v]);
    }
    // Low puffs are nearest, so they are painted last.
    puffs.sort((a, b) => b[3] - a[3]);
    for (const [x, y, r, v] of puffs) {
      const q = away(x, y);
      const toSun = Math.atan2(SUN.y + 30 - y, SUN.x - x);
      const lx = x + Math.cos(toSun) * r * 0.62;
      const ly = y + Math.sin(toSun) * r * 0.62 - r * 0.2;
      const g = layer.createRadialGradient(lx, ly, 0, lx, ly, r * 1.75);
      const lit = ramp(LIT, q);
      const dark = mix(ramp(SHADE, q), hex('#8a4270'), 0.28);
      g.addColorStop(0, css(mix(dark, lit, 0.45 + 0.5 * v)));
      g.addColorStop(0.45, css(mix(dark, lit, 0.25 * v + 0.12)));
      g.addColorStop(1, css(dark));
      layer.fillStyle = g;
      layer.beginPath();
      layer.arc(x, y, r, 0, 7);
      layer.fill();
    }
    // The bases sink into the haze over the water.
    layer.globalCompositeOperation = 'destination-out';
    const fade = layer.createLinearGradient(0, base - h * 0.55, 0, base + 5);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,.92)');
    layer.fillStyle = fade;
    layer.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = power;
    ctx.filter = 'blur(1.2px)';
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
  }
  // Thin bars of cloud cross the sun.
  pixels(
    ctx,
    (x, y) => {
      const n = fbm(noise, x * 0.0075 + 20, y * 0.16 + x * 0.003, 4);
      const a = smooth(0.55, 0.7, n) * smooth(262, 290, y) * smooth(HORIZON + 2, HORIZON - 12, y) * smooth(420, 120, Math.abs(x - SUN.x));
      if (a < 0.01) return null;
      return [...mix(ramp(SHADE, away(x, y)), hex('#e06a4a'), 0.3), a * 0.62];
    },
    255,
    HORIZON,
  );
}

function paintHeadland(ctx, noise) {
  for (const [from, to, tall, color, seed] of [[-60, 236, 24, '#8a3f6c', 3], [-90, 128, 33, '#54295c', 9]])
    pixels(
      ctx,
      (x, y) => {
        const u = clamp((x - from) / (to - from));
        const top = HORIZON - tall * Math.sin(Math.PI * u) ** 0.8 * (0.62 + 0.6 * fbm(noise, x * 0.03 + seed, seed, 5));
        const depth = y - top;
        if (u <= 0 || u >= 1 || depth < -0.5) return null;
        const c = mix(hex(color), hex('#d9706a'), 0.42 * smooth(0, tall, depth));
        return [...c, clamp(depth + 0.5)];
      },
      HORIZON - 50,
      HORIZON + 1,
    );
}

// ---- sea and sand --------------------------------------------------------------------------

function paintSea(ctx, noise, rnd) {
  const top = HORIZON * SS;
  const src = ctx.getImageData(0, 0, W * SS, top).data;
  const sample = (x, y, out) => {
    const i = (clamp(Math.round(y * SS), 0, top - 1) * W * SS + clamp(Math.round(x * SS), 0, W * SS - 1)) * 4;
    out[0] += src[i];
    out[1] += src[i + 1];
    out[2] += src[i + 2];
  };
  const wave = (x, d) => {
    const k = 900 / (d + 7);
    const u = (x - 400) / (d + 16);
    return fbm(noise, u * 3.1 + 40, k * 1.05 + u * 0.4, 5, 0.58);
  };
  pixels(
    ctx,
    (x, y) => {
      const d = y - HORIZON;
      if (d < 0) return null;
      const n = wave(x, d);
      const slope = (wave(x, d + 0.9 + d * 0.012) - n) * 7;
      const chop = 0.35 + d * 0.016;
      const sum = [0, 0, 0];
      const taps = 9;
      for (let k = 0; k < taps; k++) {
        const u = k / (taps - 1) - 0.5;
        sample(x + (n - 0.5) * 34 * chop + u * (8 + d * 0.5), HORIZON - 2 - d * 1.75 - slope * 95 * chop + u * (6 + d * 0.5), sum);
      }
      let c = sum.map((v) => v / taps);
      // Closer water is seen more steeply, so it mirrors less and shows its own deep colour.
      const deep = mix(hex('#4a2558'), hex('#171a48'), smooth(10, 130, d));
      c = mix(c, deep, clamp(0.2 + 0.42 * smooth(0, 130, d) - slope * 0.9, 0.08, 0.86));
      const across = (x - SUN.x + (n - 0.5) * 60 * chop) / pathWidth(d);
      const path = Math.exp(-across * across * 1.5);
      const facet = smooth(0.44, 0.7, n + slope * 0.35) * 0.85 + 0.24 * Math.exp(-d / 20);
      c = c.map((v, k) => v + [255, 178, 84][k] * path * facet * (1 - 0.35 * smooth(20, 140, d)));
      return c.map((v) => Math.min(255, v));
    },
    HORIZON,
    H,
  );
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 230; i++) {
    const v = rnd() ** 0.8;
    const d = 2 + v * 112;
    ctx.fillStyle = `rgba(255,236,178,${0.12 + 0.4 * rnd()})`;
    ctx.beginPath();
    ctx.ellipse(SUN.x + (rnd() + rnd() - 1) * pathWidth(d) * 0.75, HORIZON + d, 2 + rnd() * (3 + 9 * v), 0.4 + 0.55 * v, 0, 0, 7);
    ctx.fill();
  }
  // A glowing haze line where sea and sky meet.
  const g = ctx.createLinearGradient(0, HORIZON - 7, 0, HORIZON + 7);
  g.addColorStop(0, 'rgba(255,176,110,0)');
  g.addColorStop(0.5, 'rgba(255,176,110,.5)');
  g.addColorStop(1, 'rgba(255,176,110,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON - 7, W, 14);
  pool(ctx, SUN.x, HORIZON, 210, 26, hex('#ffb45c'), 0.5, 0.6);
  ctx.restore();
}

function paintBeach(ctx, noise) {
  const w = W * SS;
  const src = ctx.getImageData(0, 0, w, H * SS).data;
  pixels(
    ctx,
    (x, y, under) => {
      const depth = y - shore(x);
      if (depth < -16) return null;
      const grain = noise(x * 1.7, y * 1.7) - 0.5;
      const lumps = fbm(noise, x * 0.02, y * 0.06 + 9, 4) - 0.5;
      let c = mix(hex('#5b3148'), hex('#2a1730'), smooth(0, 48, depth + lumps * 26));
      c = c.map((v) => v * (1 + grain * 0.22 + lumps * 0.5));
      // Sand the wash has just left is a dull mirror of the sky.
      const sky = [0, 0, 0];
      for (let k = 0; k < 12; k++) {
        const sx = clamp(x + (k - 5.5) * 13 + lumps * 40, 0, W - 1);
        const i = (Math.round((HORIZON - 72 - depth * 2.4 - (k % 3) * 9) * SS) * w + Math.round(sx * SS)) * 4;
        for (let j = 0; j < 3; j++) sky[j] += src[i + j] / 12;
      }
      const wet = smooth(24, 2, depth + lumps * 14);
      const sheen = 1 + 0.55 * Math.exp(-(((x - SUN.x) / 110) ** 2));
      c = mix(c, [sky[0] * 0.8 * sheen, sky[1] * 0.68 * sheen, sky[2] * 0.72], wet * 0.62);
      // Shallow water over sand, clearing towards the edge.
      return [...c, smooth(-16, 3, depth)];
    },
    400,
    H,
  );
}

function glintMask(rx, ry) {
  const w = Math.ceil(rx) * 2 + 1;
  const h = Math.ceil(ry) * 2 + 1;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const q = Math.hypot((x - (w - 1) / 2) / rx, (y - (h - 1) / 2) / ry);
      data[y * w + x] = Math.round(255 * clamp(1.15 - q) ** 0.8);
    }
  return { width: w, height: h, data };
}

/** The lit face of one low swell: a thin arc, brightest in the middle and broken by ripples. */
function swellMask(noise, w, h, bend, seed) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x / (w - 1)) * 2 - 1;
      const mid = (h - 1) / 2 + bend * h * (u * u - 0.4) + 0.5 * Math.sin(u * 9);
      const thick = 0.5 + 1.5 * (1 - u * u);
      const v = y - mid;
      data[y * w + x] = Math.round(255 * clamp(1 - Math.abs(v) / (v > 0 ? thick * 1.7 : thick)) * (1 - u * u) ** 1.1 * smooth(0.22, 0.62, noise(x * 0.11 + seed, y * 0.5 + seed)));
    }
  return { width: w, height: h, data };
}

/**
 * Foam along the whole shoreline, cut into short pieces so each repaints little. `trunks` give
 * [middle, half width] at a height, and the foam leaves room for them.
 */
function foamStrip(noise, trunks, seed, lift, power) {
  const PART = 160;
  const edge = (x) => shore(x) - lift + (fbm(noise, x * 0.021 + seed, seed, 3) - 0.5) * 17;
  const parts = [];
  for (let x0 = 0; x0 < W; x0 += PART) {
    let lo = H;
    let hi = 0;
    for (let x = x0; x < x0 + PART; x++) {
      lo = Math.min(lo, edge(x));
      hi = Math.max(hi, edge(x));
    }
    const y0 = Math.floor(lo - 15);
    const h = Math.ceil(hi + 3) - y0;
    const data = new Uint8Array(PART * h);
    for (let y = 0; y < h; y++)
      for (let i = 0; i < PART; i++) {
        const x = x0 + i;
        const back = edge(x) - (y + y0);
        if (back < -1) continue;
        if (trunks.some((q) => Math.abs(x - q(y + y0)[0]) < q(y + y0)[1])) continue;
        // The edge is thick where the wash piles up and nearly gone in between.
        const pile = smooth(0.3, 0.72, fbm(noise, x * 0.024 + seed * 5, 2, 3));
        const rim = clamp((back + 1) / 1.6) * Math.exp(-Math.max(0, back - 1) / (0.8 + 2.6 * pile)) * (0.3 + 0.7 * pile);
        // Bubbles leave a net behind the edge, over a thin milky film.
        const net = 1 - Math.abs(fbm(noise, x * 0.1 + seed * 3, (y + y0) * 0.21, 3) * 2 - 1) * 4.2;
        const lace = clamp(net) * smooth(17, 3, back) * clamp(back / 2) * (0.35 + 0.65 * pile);
        const film = 0.13 * smooth(17, 0, back) * clamp(back + 1);
        data[y * PART + i] = Math.round(255 * power * clamp(rim * 0.8 + lace * 0.42 + film));
      }
    parts.push({ x: x0, y: y0, frame: { width: PART, height: h, data } });
  }
  return parts;
}

// ---- palm ----------------------------------------------------------------------------------

const HINGE = 0.34;

/**
 * One palm leaf: a curved rib with leaflets that hang more the further out they grow.
 * f = { a: angle at the crown, len, droop: how far it bends down }. `part` draws only that stretch
 * of the rib. `sway` bends the leaf from HINGE outward, so the inner part never moves.
 */
function frond(c, rnd, x, y, f, sway = 0, part = [0, 1]) {
  const n = Math.round(f.len / 2.6);
  const dir = Math.cos(f.a) < 0 ? -1 : 1;
  let a = f.a;
  let px = x;
  let py = y;
  const step = f.len / n;
  c.lineCap = 'round';
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    // Turns towards straight down, faster near the tip, and the breeze bends the tip most.
    a += (dir * (f.droop * (0.35 + 1.3 * s) + sway * 0.3 * Math.max(0, s - HINGE))) / n;
    const nx = px + Math.cos(a) * step;
    const ny = py + Math.sin(a) * step;
    const shown = s >= part[0] && s <= part[1];
    if (shown) {
      c.lineWidth = lerp(3.4, 0.7, s);
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(nx, ny);
      c.stroke();
    }
    px = nx;
    py = ny;
    const reach = f.len * 0.3 * Math.sin(Math.PI * clamp(0.1 + s * 0.82)) ** 0.7;
    for (const side of [-1, 1]) {
      const len = reach * (0.78 + rnd() * 0.4);
      const open = lerp(1.15, 0.42, s) * (0.85 + rnd() * 0.3);
      let la = a + side * open;
      // Gravity pulls each leaflet part of the way down.
      const pull = 0.36 + 0.12 * Math.sin(i * 0.7);
      const gx = lerp(Math.cos(la), 0, pull);
      const gy = lerp(Math.sin(la), 1, pull);
      la = Math.atan2(gy, gx);
      const ex = px + Math.cos(la) * len;
      const ey = py + Math.sin(la) * len + len * 0.12;
      if (!shown) continue;
      const mx = lerp(px, ex, 0.42) + Math.cos(a + side * open) * len * 0.09;
      const my = lerp(py, ey, 0.42) + Math.sin(a + side * open) * len * 0.09;
      const wide = lerp(2.2, 1.1, s) * (f.len / 170) ** 0.5;
      c.beginPath();
      c.moveTo(px - Math.cos(a) * wide, py - Math.sin(a) * wide);
      c.quadraticCurveTo(mx, my, ex, ey);
      c.quadraticCurveTo(mx + Math.cos(a) * wide, my + Math.sin(a) * wide, px + Math.cos(a) * wide, py + Math.sin(a) * wide);
      c.fill();
    }
  }
}

const TRUNK = { pts: [[772, 474], [800, 300], [CROWN.x, CROWN.y + 4]], w: [10, 5.4] };
const TRUNK_BACK = { pts: [[806, 450], [800, 330], [778, 246]], w: [5, 3] };

/** [x, y, half width] at `t`, 0 at the foot and 1 at the crown. */
function trunkAt({ pts: [a, b, d], w }, t) {
  const k = 1 - t;
  return [k * k * a[0] + 2 * k * t * b[0] + t * t * d[0], k * k * a[1] + 2 * k * t * b[1] + t * t * d[1], lerp(w[0], w[1], t ** 0.7) + 7 * Math.exp(-t * 24)];
}

function trunk(c, shape) {
  const n = 150;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, y, half] = trunkAt(shape, t);
    // Rings: each old leaf scar is a little wider than the trunk between scars.
    const ring = 1 + 0.13 * (1 - ((i % 5) / 5));
    const w = half * ring;
    const g = c.createLinearGradient(x - w, 0, x + w, 0);
    g.addColorStop(0, '#c0603f');
    g.addColorStop(0.16, '#7a3440');
    g.addColorStop(0.42, css(mix(LEAF, hex('#3a1a34'), 0.7)));
    g.addColorStop(1, css(LEAF));
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(x, y, w, 2.6, 0, 0, 7);
    c.fill();
  }
}

function paintPalm(ctx, rnd) {
  ctx.save();
  ctx.scale(SS, SS);
  // A second palm leans away behind the first one.
  ctx.fillStyle = ctx.strokeStyle = '#3a1c40';
  trunk(ctx, TRUNK_BACK);
  ctx.fillStyle = ctx.strokeStyle = '#3a1c40';
  for (const f of [[3.5, 82, 1.3], [3.1, 74, 1.1], [3.95, 74, 1.4], [4.45, 66, 1.3], [5.2, 70, 1.3], [5.9, 60, 1.1], [2.6, 56, 0.8]]) frond(ctx, rnd, 778, 246, { a: f[0], len: f[1], droop: f[2] });

  trunk(ctx, TRUNK);
  ctx.fillStyle = ctx.strokeStyle = css(LEAF);
  const crown = [[3.8, 176, 1.5], [4.15, 156, 1.7], [4.5, 138, 1.5], [4.95, 136, 1.3], [5.4, 140, 1.5], [5.9, 130, 1.4], [0.2, 110, 1], [2.55, 98, 0.85], [2.0, 74, 0.4], [1.0, 84, 0.5]];
  for (const f of crown) frond(ctx, rnd, CROWN.x, CROWN.y, { a: f[0], len: f[1], droop: f[2] });
  STIRRING.forEach((f) => frond(ctx, rnd, CROWN.x, CROWN.y, f, 0, [0, HINGE + 0.03]));
  // Dry husks fill the heart of the crown.
  for (let i = 0; i < 90; i++) {
    const a = rnd() * 7;
    const len = 9 + rnd() * 15;
    ctx.lineWidth = 1.2 + rnd() * 2;
    ctx.beginPath();
    ctx.moveTo(CROWN.x, CROWN.y);
    ctx.lineTo(CROWN.x + Math.cos(a) * len, CROWN.y + Math.sin(a) * len * 0.9 + 3);
    ctx.stroke();
  }
  for (const [dx, dy, r] of [[-8, 7, 6.5], [4, 10, 6.5], [-2, 14, 6]]) {
    const g = ctx.createRadialGradient(CROWN.x + dx - 3, CROWN.y + dy + 2, 0, CROWN.x + dx, CROWN.y + dy, r);
    g.addColorStop(0, '#8a3f3c');
    g.addColorStop(0.5, '#3a1a30');
    g.addColorStop(1, css(LEAF));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(CROWN.x + dx, CROWN.y + dy, r, 0, 7);
    ctx.fill();
  }
  const v = ctx.createRadialGradient(SUN.x, 280, 260, 440, 260, 620);
  v.addColorStop(0, 'rgba(10,4,26,0)');
  v.addColorStop(1, 'rgba(10,4,26,.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** The part of the finished picture inside `box` that is palm trunk, with a soft edge. */
function trunkPatch(image, trunks, { x, y, w, h }) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const from = ((y + j) * W + x + i) * 4;
      const to = (j * w + i) * 4;
      for (let k = 0; k < 3; k++) data[to + k] = image.data[from + k];
      const inside = Math.max(...trunks.map((q) => q(y + j)[1] - Math.abs(x + i - q(y + j)[0])));
      data[to + 3] = 255 * clamp(inside + 0.5);
    }
  return { width: w, height: h, data };
}

/** One slow sway of a frond, cropped to the smallest box that holds every frame. */
function swayFrames(canvas, f, seedRnd) {
  const COUNT = 14;
  const table = Array.from({ length: 4096 }, seedRnd);
  const drawn = Array.from({ length: COUNT }, (_, i) => {
    let k = 0;
    const c = canvas(W * SS, H * SS);
    c.scale(SS, SS);
    c.fillStyle = c.strokeStyle = '#000';
    frond(c, () => table[k++ & 4095], CROWN.x, CROWN.y, f, Math.sin((i / COUNT) * TAU), [HINGE, 1]);
    const out = canvas(W, H);
    out.imageSmoothingQuality = 'high';
    out.drawImage(c.canvas, 0, 0, W, H);
    return out;
  });
  let [x0, y0, x1, y1] = [W, H, 0, 0];
  for (const c of drawn) {
    const d = c.getImageData(0, 0, W, H).data;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (d[(y * W + x) * 4 + 3] > 8) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
  }
  return { x: x0, y: y0, frames: drawn.map((c) => c.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1)) };
}

// ---- boat and birds --------------------------------------------------------------------------

const BOAT = { w: 38, h: 70, water: 46 };

/** A sloop seen against the light, with a reflection that breaks up in the ripples. */
function boatFrames(canvas) {
  const FINE = 4;
  const { w, h, water } = BOAT;
  const big = canvas(w * FINE, water * FINE);
  big.scale(FINE, FINE);
  big.translate(19, water);
  const sail = (pts, x0, x1) => {
    const g = big.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, '#6a3350');
    g.addColorStop(1, '#e58a5e');
    big.fillStyle = g;
    big.beginPath();
    big.moveTo(...pts[0]);
    big.quadraticCurveTo(...pts[1], ...pts[2]);
    big.lineTo(...pts[3]);
    big.fill();
  };
  sail([[0, -42], [-15, -20], [-15, -7], [0, -7]], -15, 1);
  sail([[2, -37], [13, -20], [15, -6], [2, -8]], 0, 15);
  big.strokeStyle = '#1d0f2a';
  big.lineWidth = 1;
  big.beginPath();
  big.moveTo(0.8, -44);
  big.lineTo(0.8, -4);
  big.moveTo(-16, -6.4);
  big.lineTo(1, -6.4);
  big.stroke();
  big.fillStyle = '#1d0f2a';
  big.beginPath();
  big.moveTo(-17, -5);
  big.quadraticCurveTo(0, -3.6, 18, -5.6);
  big.quadraticCurveTo(13, 0.4, 9, 0.4);
  big.lineTo(-13, 0.4);
  big.quadraticCurveTo(-16.4, -1, -17, -5);
  big.fill();
  return Array.from({ length: 9 }, (_, i) => {
    const out = canvas(w, h);
    out.imageSmoothingQuality = 'high';
    out.drawImage(big.canvas, 0, 0, w, water);
    const turn = (i / 9) * TAU;
    for (let y = 0; y < h - water; y++) {
      const shift = Math.sin(y * 1.1 - turn) * (0.5 + y * 0.09);
      out.globalAlpha = 0.52 * (1 - y / (h - water)) * (0.72 + 0.28 * Math.sin(y * 1.9 - turn * 2));
      out.drawImage(big.canvas, 0, (water - 1 - y * 1.45) * FINE, w * FINE, FINE, shift, water + y, w, 1);
    }
    return out.getImageData(0, 0, w, h);
  });
}

/** A gull that beats its wings a few times and then glides. `start` shifts it in the cycle. */
function birdFrames(canvas, start, size) {
  const COUNT = 36;
  const FINE = 4;
  const w = 24;
  const h = 18;
  return Array.from({ length: COUNT }, (_, i) => {
    const k = (i + start) % COUNT;
    const beating = smooth(0, 3, k) * smooth(24, 20, k);
    const lift = lerp(0.3, Math.sin((k / 8) * TAU), beating);
    const big = canvas(w * FINE, h * FINE);
    big.scale(FINE, FINE);
    big.translate(w / 2, h / 2 + lift * 1.2);
    big.scale(size, size);
    big.fillStyle = '#000';
    big.beginPath();
    big.ellipse(0.4, 0, 3.4, 1.15, -0.08, 0, 7);
    big.fill();
    for (const side of [-1, 1]) {
      const reach = side * (10.5 - Math.abs(lift) * 1.6);
      const tip = -lift * 6.4 + 0.6;
      big.beginPath();
      big.moveTo(-1.6, 0);
      big.quadraticCurveTo(reach * 0.42, -2.6 - lift * 4.6, reach, tip);
      big.quadraticCurveTo(reach * 0.5, -0.2 - lift * 3.2, 1.8, 0.6);
      big.fill();
    }
    const out = canvas(w, h);
    out.imageSmoothingQuality = 'high';
    out.drawImage(big.canvas, 0, 0, w, h);
    return out.getImageData(0, 0, w, h);
  });
}
