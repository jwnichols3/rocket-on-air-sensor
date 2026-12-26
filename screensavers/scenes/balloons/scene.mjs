// Balloons at sunrise: hot-air balloons over a misty river valley. The sun has just cleared the
// far hills on the left, so every ridge, tree and balloon is lit from that side. The upper left
// sky is left dark and quiet for text, and the large balloons keep to the right of it.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, pixels, pool, finish } from '../../lib/paint.mjs';

const SUN = { x: 316, y: 272, r: 17 };

export default async function balloons({ canvas, random }) {
  const noise = makeNoise(random(29));
  const ctx = canvas(W * SS, H * SS);
  paintSky(ctx, noise);
  paintHills(ctx, noise, random(33));
  paintNear(ctx, noise, random(14));
  const image = finish(canvas, ctx, random(3));

  const assets = {};
  const layers = [];

  const s = random(52);
  const glints = Array.from({ length: 44 }, () => {
    const y = lerp(RIVER.top + 2, RIVER.bottom - 14, s() ** 0.7);
    return { x: river(y) + (s() - 0.5) * riverWidth(y) * 0.86, y, color: (s() * 2) | 0, phase: (s() * 256) | 0 };
  });
  assets.glints = { kind: 'points', points: glints };
  assets.glint = { kind: 'mask', frames: [softEllipse(1.9, 0.7, 1)] };
  layers.push({ type: 'lights', points: 'glints', asset: 'glint', blend: 'add', mode: 'twinkle', periodMs: 3000, alpha: [0, 95], colors: ['#ffd9a0', '#ffc79a'] });

  // Shreds of mist creep along the valley floor.
  assets.wispA = { kind: 'mask', frames: [wispMask(noise, 176, 20, 4)] };
  assets.wispB = { kind: 'mask', frames: [wispMask(noise, 136, 16, 23)] };
  layers.push({ type: 'particles', asset: ['wispA', 'wispB'], count: 5, region: [130, 338, 560, 52], vx: [2, 4], vy: [0, 0], lifeMs: 17000, alpha: [70, 110], colors: ['#ffd9bd', '#f3c4c0'] });

  // Far balloons first. `at` is how far along its path each one is when the screensaver starts.
  const fleet = [
    { id: 'tiny', w: 17, look: LOOKS.amber, haze: 0.5, from: [-20, 262], to: [804, 236], pace: 1.1, at: 0.71, bob: [1, 9000] },
    { id: 'speck', w: 23, look: LOOKS.checks, haze: 0.4, from: [804, 246], to: [-26, 258], pace: 1.3, at: 0.69, bob: [1, 8000] },
    { id: 'small', w: 34, look: LOOKS.berry, haze: 0.28, from: [-38, 262], to: [804, 226], pace: 1.6, at: 0.5, bob: [2, 9500] },
    { id: 'low', w: 46, look: LOOKS.swirl, haze: 0.18, from: [-50, 258], to: [804, 252], pace: 1.9, at: 0.14, bob: [2, 8700] },
    { id: 'ruby', w: 76, look: LOOKS.ruby, haze: 0.08, from: [-80, 300], to: [804, 180], pace: 2.1, at: 0.66, bob: [2, 10500], burn: ['mid', 250] },
    { id: 'lagoon', w: 76, look: LOOKS.lagoon, haze: 0.05, from: [552, 484], to: [806, 70], pace: 2, at: 0.55, bob: [3, 9800], burn: ['mid', 310] },
    { id: 'festival', w: 112, look: LOOKS.festival, haze: 0, from: [806, 214], to: [384, -156], pace: 2.2, at: 0.43, bob: [3, 11500], burn: ['big', 270] },
  ];
  assets.big = { kind: 'mask', frames: burnFrames(112, random(5)) };
  assets.mid = { kind: 'mask', frames: burnFrames(76, random(6)) };
  for (const b of fleet) {
    assets[b.id] = { kind: 'sprite', frames: [balloon(b.w, b.look, b.haze)] };
    const length = Math.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]);
    const whole = Math.round((length / b.pace) * 1000);
    const start = b.from.map((v, i) => Math.round(lerp(v, b.to[i], b.at)));
    const rest = Math.round(whole * (1 - b.at));
    const fly = (asset, dx, dy, extra) => {
      const shift = ([x, y]) => [x + dx, y + dy];
      const common = { type: 'sprite', asset, bobPx: b.bob[0], bobMs: b.bob[1], ...extra };
      // The first layer finishes the crossing that is under way at the start and never returns.
      // The second then repeats the whole path.
      layers.push({ ...common, from: shift(start), to: shift(b.to), travelMs: rest, pauseMs: 4e9 });
      layers.push({ ...common, from: shift(b.from), to: shift(b.to), travelMs: whole, delayMs: rest + 15000, pauseMs: 15000 });
    };
    fly(b.id, 0, 0, {});
    if (b.burn) {
      const g = burnBox(b.w);
      fly(b.burn[0], g.x, g.y, { blend: 'add', frameMs: b.burn[1], colors: ['#ffa64a'] });
    }
  }

  return {
    id: 'balloons',
    name: 'Balloons at sunrise',
    theme: 'sky',
    description: 'Hot-air balloons drift over a misty river valley as the sun comes up.',
    fps: 20,
    background: { image },
    text: { x: 246, y: 126, align: 'center', color: '#fff6ea', shadow: 165 },
    assets,
    layers,
  };
}

// ---- landscape -----------------------------------------------------------------------------

/** 1 at the sun, falling to 0 across the picture. */
const nearSun = (x, y = SUN.y) => Math.exp(-(((x - SUN.x) / 250) ** 2) - ((y - SUN.y) / 190) ** 2);

function paintSky(ctx, noise) {
  const sky = [[0, hex('#152556')], [0.3, hex('#2b437f')], [0.55, hex('#5a689e')], [0.74, hex('#a583a2')], [0.88, hex('#e69c8c')], [1, hex('#ffc48e')]];
  const cirrus = (x, y) => {
    const u = x * 0.0058 + y * 0.004;
    const v = y * 0.021 - x * 0.0042;
    const bend = fbm(noise, u * 1.2 + 5, v * 0.7, 3) - 0.5;
    return fbm(noise, u + bend * 0.8, v + bend * 1.1, 6, 0.55);
  };
  pixels(
    ctx,
    (x, y) => {
      const dx = x - SUN.x;
      const dy = y - SUN.y;
      const d = Math.max(0.1, Math.hypot(dx, dy));
      let c = ramp(sky, y / 300);
      c = mix(c, hex('#ffac68'), 0.66 * Math.exp(-((dx / 300) ** 2) - (dy / 74) ** 2));
      // Thin high cloud, gathered on the right where there is no text.
      const n = cirrus(x, y);
      const cover = smooth(200, 620, x + y * 0.5);
      const a = smooth(0.5 - 0.05 * cover, 0.78, n) * (0.26 + 0.6 * cover);
      const lit = smooth(-0.02, 0.05, n - cirrus(x - (dx / d) * 6, y - (dy / d) * 6) + 0.012);
      const warm = clamp(y / 270);
      const cloud = mix(mix(hex('#7382b4'), hex('#b0788f'), warm), mix(hex('#e5a9a8'), hex('#ffd6a0'), warm), 0.25 + 0.75 * lit);
      c = mix(c, cloud, a);
      const glow = 0.5 * Math.exp(-(d - SUN.r) / 14) + 0.3 * Math.exp(-(d - SUN.r) / 85);
      c = c.map((v, k) => v + [255, 190, 110][k] * Math.min(1, glow));
      if (d < SUN.r + 1) c = mix(c, hex('#fffbe4'), clamp(SUN.r - d + 0.5));
      return c.map((v) => Math.min(255, v));
    },
    0,
    H,
  );
}

const RIVER = { top: 356, bottom: 452 };
const river = (y) => {
  const k = Math.max(0, y - RIVER.top) / (RIVER.bottom - RIVER.top);
  return 452 + 92 * Math.sin(0.4 + 8.6 * k ** 0.6) * (0.3 + 0.8 * k) + 10 * k;
};
const riverWidth = (y) => (2.4 + Math.max(0, y - RIVER.top) * 0.42) * (1 + 0.3 * Math.sin(y * 0.19));

/**
 * Ridges from far to near. `y` is the crest, `body` the colour in shadow, `lit` where the sun
 * reaches, `fog` how thickly mist lies at the foot and `deep` how far down it starts.
 */
const RIDGES = [
  { y: (x, n) => 291 - 62 * clamp(n(0.009, 1) - 0.32) - 18 * smooth(480, 760, x), body: '#a78ba9', lit: '#f3b09a', fog: 0.8, deep: 40, rough: 0 },
  { y: (x, n) => 304 - 76 * clamp(n(0.0082, 3) - 0.3) * (0.5 + smooth(330, 700, x)), body: '#86769f', lit: '#eaa28e', fog: 0.84, deep: 44, rough: 0.15 },
  { y: (x, n) => 324 - 88 * clamp(n(0.0074, 5) - 0.3) * (0.55 + 0.8 * smooth(300, 20, x) + 0.3 * smooth(500, 800, x)), body: '#5f6491', lit: '#d38c80', fog: 0.86, deep: 46, rough: 0.4 },
  { y: (x, n) => 343 - 90 * clamp(n(0.0085, 7) - 0.28) * (0.3 + 1.2 * smooth(470, 760, x)), body: '#43547d', lit: '#b97c70', fog: 0.86, deep: 46, rough: 0.7 },
  { y: (x, n) => 361 - 108 * clamp(n(0.009, 9) - 0.24) * smooth(400, 70, x), body: '#2f4568', lit: '#a87560', fog: 0.76, deep: 50, rough: 1 },
];

function paintHills(ctx, noise, rnd) {
  const crests = RIDGES.map((r, i) =>
    Float32Array.from({ length: W * SS + 8 }, (_, k) => {
      const x = k / SS;
      const n = (f, seed) => fbm(noise, x * f + seed * 13.7, seed * 5.3, 4);
      // Woods give the nearer crests a finely ragged edge.
      const trees = r.rough * 4.2 * Math.abs(noise(x * 0.42 + i * 9, i) - 0.5) * 2 * smooth(0.35, 0.6, noise(x * 0.03 + i * 4, 7));
      return r.y(x, n) - trees;
    }),
  );
  const mistAt = (x, y) => mix(mix(hex('#b79db4'), hex('#8f97b8'), smooth(330, 440, y)), hex('#ffcf9f'), 0.9 * nearSun(x, y));
  pixels(
    ctx,
    (x, y, under) => {
      const col = Math.round(x * SS);
      const side = clamp((x - SUN.x) / 90, -1, 1);
      const lean = 0.03 * Math.sin(x * 0.011 + 2);
      let c = under;
      for (let i = 0; i < RIDGES.length; i++) {
        const depth = y - crests[i][col];
        if (depth < -0.5 || (i + 1 < RIDGES.length && y - crests[i + 1][col] > 0.5)) continue;
        const r = RIDGES[i];
        // Spurs run down from the crest. One flank of each faces the sun, the other is in shade.
        const spur = (px) => fbm(noise, px * (0.021 + 0.003 * i) + depth * lean + i * 31, depth * 0.05 + i * 7, 4, 0.5);
        const slope = (spur(x + 3) - spur(x - 3)) * 3.6 * side;
        const woods = r.rough * smooth(0.45, 0.62, fbm(noise, x * 0.03 + i * 11, y * 0.075 + i, 4));
        const canopy = (noise(x * 1.1 + i * 50, y * 1.5) - 0.5) * 0.42 * woods - woods * 0.12;
        const light = clamp(0.34 + slope + canopy + 0.4 * Math.exp(-depth / 3)) * (0.3 + 0.8 * nearSun(x, SUN.y));
        let h = mix(hex(r.body), hex(r.lit), clamp(light));
        const drift = fbm(noise, x * 0.011 + i * 17, y * 0.05 + i * 3, 4) - 0.5;
        h = mix(h, mistAt(x, y), r.fog * smooth(0, r.deep, depth + drift * 34));
        c = mix(c, h, clamp(depth + 0.5));
      }
      return c;
    },
    220,
    372,
  );
  // The valley floor: meadows, hedges and the river, half lost in mist.
  pixels(
    ctx,
    (x, y) => {
      const top = 355;
      if (y < top) return null;
      // Meadows seen at a low angle: long soft bands, with damp hollows between them.
      const z = 60 / (y - top + 9);
      const u = (x - 430) * z * 0.05;
      const v = z * 4;
      const patch = fbm(noise, u + 3, v + 20, 4);
      let c = mix(hex('#294a52'), hex('#8d9160'), smooth(0.34, 0.68, patch));
      const tex = fbm(noise, x * 0.09, y * 0.34, 4) - 0.5;
      c = c.map((k) => k * (0.92 + tex * 0.7));
      c = mix(c, hex('#f3ad78'), 0.36 * nearSun(x, SUN.y) * smooth(0.3, 0.7, patch));
      const off = Math.abs(x - river(y) - (fbm(noise, y * 0.12, 4, 2) - 0.5) * 6) + (noise(x * 0.35, y * 0.5) - 0.5) * 0.09 * (y - top) ** 0.9;
      const w = riverWidth(y) / 2;
      c = mix(c, hex('#1c3040'), 0.6 * smooth(w + 2 + w * 0.3, w, off) * smooth(top + 8, top + 30, y));
      // Far water mirrors the sunrise and near water the blue overhead, crossed by thin ripples.
      const ripple = fbm(noise, x * 0.035, y * 0.55, 4) - 0.5;
      let water = ramp([[356, hex('#ffe3b4')], [384, hex('#ffd0a0')], [408, hex('#c99ea6')], [432, hex('#7f86b4')], [452, hex('#4d5f94')]], y + ripple * 40);
      water = water.map((k) => k * (1 + ripple * 0.5 - 0.35 * smooth(w * 0.55, w, off)));
      c = mix(c, water, clamp(w - off + 0.5));
      const n = fbm(noise, x * 0.0085 + 40, y * 0.045, 5);
      const mist = clamp(1.05 * smooth(420, 352, y) + 0.9 * smooth(0.44, 0.72, n) * smooth(470, 380, y));
      c = mix(c, mix(hex('#b6a4bc'), hex('#ffcfa2'), 0.95 * nearSun(x, y - 50)), 0.86 * mist);
      return [...c, smooth(top, top + 6, y)];
    },
    354,
    H,
  );
  ctx.save();
  ctx.scale(SS, SS);
  // Hedgerows and lone trees stand in the mist, each with a long shadow away from the sun.
  for (let i = 0; i < 130; i++) {
    const k = rnd() ** 1.3;
    const y = lerp(361, 430, k);
    const x = rnd() * W;
    const size = lerp(3, 13, k) * (0.7 + rnd() * 0.6);
    // Nothing stands in the river or between it and the viewer.
    if ([0, 0.5, 1].some((up) => Math.abs(x + size - river(y - up * size)) < riverWidth(y) * 0.6 + size * 2.4)) continue;
    const away = Math.sign(x - SUN.x);
    const veil = mix(hex('#b6a0b8'), hex('#f5c49e'), nearSun(x));
    const dark = mix(hex('#20383f'), veil, lerp(0.72, 0.12, k));
    const lit = mix(hex('#cf9a58'), veil, lerp(0.6, 0.1, k));
    ctx.fillStyle = css(dark, 0.26);
    ctx.beginPath();
    ctx.ellipse(x + away * size * 1.1, y, size * 1.4, size * 0.13, 0, 0, 7);
    ctx.fill();
    const row = rnd() < 0.45 ? 2 + ((rnd() * 5) | 0) : 1;
    for (let j = 0; j < row; j++) tree(ctx, rnd, x + j * size * 0.62, y + j * 0.2, size * (0.75 + rnd() * 0.4), dark, mix(dark, lit, 0.4 + 0.6 * nearSun(x)));
  }
  pool(ctx, SUN.x, SUN.y + 26, 300, 60, hex('#ffb070'), 0.36, 0.6);
  // Long, faint shafts of light fan out over the mist.
  ctx.globalCompositeOperation = 'lighter';
  for (const [a, spread, power] of [[0.2, 0.05, 0.15], [0.42, 0.035, 0.12], [0.66, 0.06, 0.12], [1.05, 0.05, 0.08], [2.2, 0.05, 0.08], [2.62, 0.06, 0.12], [2.9, 0.035, 0.12]]) {
    const g = ctx.createRadialGradient(SUN.x, SUN.y, 16, SUN.x, SUN.y, 330);
    g.addColorStop(0, `rgba(255,205,140,${power})`);
    g.addColorStop(1, 'rgba(255,170,110,0)');
    ctx.fillStyle = g;
    ctx.filter = 'blur(6px)';
    ctx.beginPath();
    ctx.moveTo(SUN.x, SUN.y);
    ctx.lineTo(SUN.x + Math.cos(a - spread) * 340, SUN.y + Math.sin(a - spread) * 340);
    ctx.lineTo(SUN.x + Math.cos(a + spread) * 340, SUN.y + Math.sin(a + spread) * 340);
    ctx.fill();
  }
  ctx.restore();
}

/** A broadleaf tree built from leafy clumps, lit on the side of the sun. */
function tree(ctx, rnd, x, y, h, dark, lit) {
  const side = x > SUN.x ? -1 : 1;
  ctx.fillStyle = css(mix(dark, [10, 8, 16], 0.5));
  ctx.fillRect(x - h * 0.03, y - h * 0.4, h * 0.06, h * 0.42);
  const clumps = Array.from({ length: Math.round(26 + h * 0.6) }, () => {
    const a = rnd() * 7;
    const q = Math.sqrt(rnd());
    return [Math.cos(a) * q * h * 0.33, -h * 0.6 + Math.sin(a) * q * h * 0.36, h * (0.07 + 0.08 * rnd())];
  }).sort((a, b) => a[0] * side - b[0] * side + (b[1] - a[1]) * 0.4);
  for (const [cx, cy, r] of clumps) {
    const face = clamp(0.4 + (cx * side) / (h * 0.55) - (cy + h * 0.55) / (h * 1.5));
    for (let k = 0; k < 7; k++) {
      const px = x + cx + (rnd() - 0.5) * r * 1.8;
      const py = y + cy + (rnd() - 0.5) * r * 1.6;
      const up = clamp(face + (rnd() - 0.55) * 0.5 + ((px - x - cx) * side) / (r * 5));
      ctx.fillStyle = css(mix(dark, lit, up ** 1.8));
      ctx.beginPath();
      ctx.ellipse(px, py, r * (0.3 + rnd() * 0.35), r * (0.22 + rnd() * 0.25), rnd() * 3, 0, 7);
      ctx.fill();
    }
  }
}

function paintNear(ctx, noise, rnd) {
  const slopes = [
    { y: (x) => 404 + 70 * smooth(110, 400, x) + 200 * smooth(400, 520, x), body: '#1f3f4c', lit: '#c98f58', trees: [[0, 330], 60, 13, 26] },
    { y: (x) => 396 + 90 * smooth(800, 560, x) + 200 * smooth(560, 470, x), body: '#1e3750', lit: '#b98060', trees: [[600, 800], 46, 14, 28] },
    { y: (x) => 452 - 16 * smooth(170, 0, x) + 14 * smooth(140, 420, x) - 34 * smooth(560, 800, x) + 5 * Math.sin(x * 0.02), body: '#10252f', lit: '#a8743f', trees: [[-10, 810], 52, 18, 50] },
  ];
  slopes.forEach((s, i) => {
    const grass = (x, y) => fbm(noise, x * 0.03 + i * 20, y * 0.07, 4);
    pixels(
      ctx,
      (x, y) => {
        const depth = y - s.y(x) - (noise(x * 0.7, i) - 0.5) * 1.6;
        if (depth < -0.5) return null;
        const side = x > SUN.x ? 1 : -1;
        const slope = (grass(x + side * 2, y) - grass(x - side * 2, y)) * 5;
        const blade = (noise(x * 1.6, y * 0.6) - 0.5) * 0.3;
        const light = clamp(0.1 + slope + blade + 0.6 * Math.exp(-depth / 5)) * (0.35 + 0.75 * nearSun(x));
        let c = mix(hex(s.body), hex(s.lit), light);
        c = mix(c, hex(s.body).map((v) => v * 0.45), smooth(6, 60, depth));
        return [...c, clamp(depth + 0.5)];
      },
      390,
      H,
    );
    ctx.save();
    ctx.scale(SS, SS);
    const [[a, b], count, small, tall] = s.trees;
    const list = Array.from({ length: count }, () => {
      const x = lerp(a, b, rnd());
      // Woods thin out towards the middle so the river stays in view.
      const open = i === 2 ? smooth(60, 240, Math.abs(x - 440)) : 1;
      return { x, y: s.y(x) + 3 + rnd() * 12, h: lerp(small, tall, rnd() ** 1.7) * (0.45 + 0.55 * open) };
    }).sort((p, q) => p.y - q.y);
    for (const t of list) {
      const glow = 0.3 + 0.7 * nearSun(t.x);
      tree(ctx, rnd, t.x, t.y, t.h, mix(hex(s.body), hex('#0a1a20'), 0.45), mix(hex('#47684e'), hex('#eab25e'), glow));
    }
    if (i < 2) {
      const g = ctx.createLinearGradient(0, 400, 0, 462);
      const at = i ? 700 : 150;
      g.addColorStop(0, 'rgba(200,165,175,0)');
      g.addColorStop(0.75, 'rgba(200,165,175,.26)');
      g.addColorStop(1, 'rgba(200,165,175,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(at, 440, 270, 36, 0, 0, 7);
      ctx.filter = 'blur(14px)';
      ctx.fill();
    }
    ctx.restore();
  });
  ctx.save();
  ctx.scale(SS, SS);
  const v = ctx.createRadialGradient(440, 270, 260, 420, 250, 600);
  v.addColorStop(0, 'rgba(6,10,34,0)');
  v.addColorStop(1, 'rgba(6,10,34,.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function softEllipse(rx, ry, power) {
  const w = Math.ceil(rx) * 2 + 1;
  const h = Math.ceil(ry) * 2 + 1;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data[y * w + x] = Math.round(255 * clamp(1.15 - Math.hypot((x - (w - 1) / 2) / rx, (y - (h - 1) / 2) / ry)) ** power);
  return { width: w, height: h, data };
}

function wispMask(noise, w, h, seed) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x / (w - 1)) * 2 - 1;
      const v = (y / (h - 1)) * 2 - 1;
      const n = fbm(noise, x * 0.028 + seed, y * 0.1 + seed, 4);
      data[y * w + x] = Math.round(255 * smooth(0.22, 0.75, n) * clamp(1 - u * u) ** 1.2 * clamp(1 - v * v) ** 1.3);
    }
  return { width: w, height: h, data };
}

// ---- balloons --------------------------------------------------------------------------------

/** Envelope half width, 0-1, from the crown (`v` 0) to the mouth (`v` 1). */
const profile = (v) => (v < 0.42 ? Math.sqrt(Math.max(0, 1 - ((0.42 - v) / 0.42) ** 2)) : 1 - 0.86 * ((v - 0.42) / 0.58) ** 1.75);
const ENVELOPE = 1.16;
const GORES = 20;

const pal = (...list) => list.map(hex);
/** Each look gives the cloth colour at gore `g` (whole number), `f` across it (0-1) and height `v`. */
const LOOKS = {
  festival: (() => {
    const c = pal('#c8283c', '#ef6a2e', '#f8b936', '#f7e3b0', '#1f8f8c', '#234a94', '#5a2f86');
    return (g, f, v) => {
      const zig = Math.abs(f - 0.5) * 0.17;
      return c[clamp(Math.floor((v * 1.08 + zig) * c.length), 0, c.length - 1)];
    };
  })(),
  ruby: (() => {
    const [red, cream, navy, gold] = pal('#c22436', '#f4e4c4', '#24346e', '#f0ae3c');
    return (g, f, v) => {
      if (v < 0.1) return navy;
      if (v > 0.44 && v < 0.62) return Math.abs(f - 0.5) * 2 + Math.abs(v - 0.53) / 0.075 < 1 ? gold : navy;
      if (v > 0.9) return navy;
      return g & 1 ? red : cream;
    };
  })(),
  lagoon: (() => {
    const c = pal('#127f8e', '#35b6a6', '#f6d86a', '#f08a3c', '#0f4f7a');
    return (g, f, v) => c[(((Math.floor(g + f + v * 9) >> 1) % 5) + 5) % 5];
  })(),
  swirl: (() => {
    const c = pal('#e8453c', '#f7b63c', '#f6ead0');
    return (g, f, v) => c[(((Math.floor(g + f - v * 7) >> 1) % 3) + 3) % 3];
  })(),
  berry: (() => {
    const [plum, pink, cream] = pal('#6a2c86', '#e2588a', '#f7dcc0');
    return (g, f, v) => {
      const scallop = 0.07 * Math.sin(Math.PI * f);
      return v < 0.26 + scallop ? plum : v < 0.5 + scallop ? pink : v < 0.62 + scallop ? cream : plum;
    };
  })(),
  checks: (() => {
    const [blue, cream] = pal('#2a5cae', '#f3ead8');
    return (g, f, v) => ((g >> 1) + Math.floor(v * 6)) & 1 ? blue : cream;
  })(),
  amber: (() => {
    const [gold, red] = pal('#f2a632', '#c4362c');
    return (g, f, v) => (v > 0.6 || (g >> 1) & 1 ? red : gold);
  })(),
};

/** Sprite size and the parts of a balloon `w` pixels wide. */
function plan(w) {
  const tall = w * ENVELOPE;
  const basketTop = tall + w * 0.105;
  return { tall, basketTop, basket: w * 0.115, h: Math.ceil(basketTop + w * 0.12) + 1 };
}

/** One balloon in the light of the low sun on its left. `haze` fades it with distance. */
function balloon(w, look, haze) {
  const { tall, basketTop, basket, h } = plan(w);
  const N = 4;
  const cx = w / 2;
  const R = w / 2 - 0.5;
  const sun = [-0.8, 0.3, 0.52];
  const air = hex('#d3a3a4');
  const data = new Uint8ClampedArray(w * h * 4);

  const cloth = (x, y) => {
    const v = y / tall;
    if (v < 0 || v > 1) return null;
    const r = profile(v);
    const u = (x - cx) / (R * r + 0.001);
    if (Math.abs(u) > 1) return null;
    const turn = (Math.asin(u) / Math.PI + 0.5) * (GORES / 2) + 0.35;
    const g = Math.floor(turn);
    const f = turn - g;
    const steep = ((profile(Math.min(1, v + 0.01)) - profile(Math.max(0, v - 0.01))) / 0.02) * (R / tall);
    const flat = Math.sqrt(1 - u * u);
    // Each gore bulges between its seams, which turns its surface left and right.
    const bulge = (f - 0.5) * 0.55;
    const len = Math.hypot(1, steep);
    const nx = (u + bulge * flat) / len;
    const nz = (flat - bulge * u) / len;
    const ny = -steep / len;
    const lamb = nx * sun[0] + ny * sun[1] + nz * sun[2];
    const direct = Math.max(0, lamb * 0.8 + 0.2);
    // Thin cloth passes some sunlight through from behind on the lit side.
    const through = 0.2 * smooth(0.5, -1, u) * smooth(0.2, 0.9, v);
    const c = look(g, f, v);
    const seam = 1 - 0.3 * Math.exp(-(((0.5 - Math.abs(f - 0.5)) * R * r * flat * 0.32) ** 2) / 0.1);
    const lit = [1.24, 1.02, 0.78].map((k, i) => (direct * 0.95 + through) * k + [0.27, 0.3, 0.45][i]);
    let out = c.map((k, i) => k * lit[i] * seam);
    // Sunlight grazes the left edge, and cool sky light the right one.
    const rimL = smooth(0.72, 1, -u) * 0.5;
    const rimR = smooth(0.82, 1, u) * 0.22;
    out = mix(mix(out, hex('#ffd9a0'), rimL), hex('#8fa3d8'), rimR);
    const shine = Math.max(0, lamb) ** 14 * 0.26;
    return mix(out, hex('#fff0d2'), shine);
  };
  const below = (x, y) => {
    const dx = x - cx;
    const mouth = R * profile(1);
    if (y < tall - 0.5) return null;
    if (y < basketTop) {
      // Ropes run from the mouth to the corners of the basket.
      const t = (y - tall) / (basketTop - tall);
      const half = lerp(mouth, basket / 2 - 0.3, t);
      const thick = Math.max(0.28, w * 0.005);
      for (const k of [-1, -0.35, 0.35, 1]) if (Math.abs(dx - k * half) < thick) return hex('#3a2a34');
      return null;
    }
    const k = (y - basketTop) / (w * 0.12);
    const half = (basket / 2) * (1 - 0.14 * k);
    if (k > 1 || Math.abs(dx) > half) return null;
    if (k < 0.16) return mix(hex('#5a2f22'), hex('#d08a50'), smooth(half, -half, dx));
    const weave = 0.86 + 0.24 * (Math.sin(y * 3.1) * Math.sin(dx * 3.1 + (Math.floor(y) & 1) * 1.6) * 0.5 + 0.5);
    return mix(hex('#3c2020'), hex('#c98548'), smooth(half, -half, dx) ** 1.2).map((c) => c * weave);
  };

  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0];
      let hits = 0;
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const px = x + (i + 0.5) / N;
          const py = y + (j + 0.5) / N;
          const c = cloth(px, py) ?? below(px, py);
          if (!c) continue;
          hits++;
          for (let k = 0; k < 3; k++) sum[k] += Math.min(255, c[k]);
        }
      if (!hits) continue;
      const at = (y * w + x) * 4;
      const c = mix(sum.map((v) => v / hits), air, haze);
      for (let k = 0; k < 3; k++) data[at + k] = c[k];
      data[at + 3] = (255 * hits) / (N * N);
    }
  return { width: w, height: h, data };
}

/** The part of a balloon that a burner lights up, relative to its top left corner. */
function burnBox(w) {
  const bw = Math.round(w * 0.56) & ~1;
  const y = Math.round(w * 0.6);
  return { x: Math.round((w - bw) / 2), y, w: bw, h: Math.round(plan(w).basketTop) - y };
}

/**
 * A long and a short pull on the burner, then darkness for the rest of the cycle. The light
 * fills the lower envelope from inside, and a small flame shows under the mouth.
 */
function burnFrames(w, rnd) {
  const COUNT = 36;
  const box = burnBox(w);
  const { tall } = plan(w);
  const R = w / 2 - 0.5;
  const power = Array.from({ length: COUNT }, (_, i) => {
    const pull = (from, to) => smooth(from - 2, from + 1, i) * smooth(to + 4, to, i);
    return clamp(pull(4, 8) + 0.75 * pull(18, 19)) * (0.92 + 0.08 * rnd());
  });
  return power.map((p) => {
    const data = new Uint8Array(box.w * box.h);
    if (p > 0.01)
      for (let y = 0; y < box.h; y++)
        for (let x = 0; x < box.w; x++) {
          const dx = x + 0.5 - box.w / 2;
          const at = y + box.y + 0.5;
          const v = at / tall;
          const flame = 1.1 * Math.exp(-((dx / (w * 0.016)) ** 2) - ((at - tall * 1.01) / (w * 0.045)) ** 2);
          let glow = 0;
          if (v < 1) {
            const u = Math.abs(dx) / (R * profile(v));
            const d = Math.hypot(dx / (box.w / 2), (at - tall * 0.93) / (box.h * 0.82));
            glow = u < 1 ? 0.72 * clamp(1 - d) ** 1.25 * smooth(1, 0.8, u) : 0;
          }
          data[y * box.w + x] = Math.round(255 * p * clamp(glow + flame));
        }
    return { width: box.w, height: box.h, data };
  });
}
