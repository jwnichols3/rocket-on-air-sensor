// Autumn creek: a forest creek that drops over two ledges between mossy stones. Low sun comes
// in from the upper right through gold and red leaves, so everything on that side glows. The
// upper left stays in deep shade for text, and most leaves fall to the right of it.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, ridged, pixels, finish } from '../../lib/paint.mjs';

const SUN = { x: 668, y: 36 };

// The water, from back to front. Each moving part covers the same place in the painting.
const FALL = { x: 548, y: 254, w: 96, h: 76 };
const STEP = { x: 474, y: 358, w: 150, h: 36 };
// Rocks that stand in the drops, as [x, y, half width, half height]. The water parts around them.
const SPLIT = [[584, 303, 12, 10], [545, 377, 17, 11], [604, 384, 11, 8]];

/** Left and right edge of the creek at a height on the picture. */
const EDGES = [
  [243, 606, 634], [250, 574, 642], [258, 552, 642], [330, 540, 650], [346, 500, 668], [360, 482, 640], [394, 462, 622], [412, 408, 640], [440, 300, 646], [482, 150, 640],
];
function banks(y) {
  for (let i = 1; i < EDGES.length; i++) {
    const [a, b] = [EDGES[i - 1], EDGES[i]];
    if (y <= b[0]) {
      const t = smooth(a[0], b[0], y);
      return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    }
  }
  return EDGES[EDGES.length - 1].slice(1);
}

/** How much sun reaches a place: strong at the upper right, almost none at the upper left. */
const sunAt = (x, y) => Math.exp(-(Math.hypot((x - SUN.x) / 235, (y - SUN.y - 40) / 265) ** 1.35));

const PALETTES = {
  gold: ['#1d160c', '#5c3a10', '#b8741a', '#f2b238', '#ffe98c'],
  orange: ['#1e120c', '#65300f', '#bd5818', '#f58d2e', '#ffd070'],
  red: ['#1c0e0e', '#561812', '#a32c18', '#e2562a', '#ffa45c'],
  green: ['#12170f', '#2e3a18', '#66702a', '#b0a83c', '#f2e07c'],
};
for (const k in PALETTES) PALETTES[k] = PALETTES[k].map((c, i) => [i / 4, hex(c)]);

export default async function autumn({ canvas, masks, random }) {
  const noise = makeNoise(random(214));
  const ctx = canvas(W * SS, H * SS);

  paintDepths(canvas, ctx, noise, random(3));
  paintWoods(canvas, ctx, noise, random(18));
  paintBeams(ctx, noise, 0.44);
  paintGround(ctx, noise, random(27));
  paintWater(ctx, noise);
  paintStones(ctx, noise, random(40));
  paintBeams(ctx, noise, 0.2);
  paintNear(canvas, ctx, noise, random(52), leafStamps(canvas, random(6)));
  const image = finish(canvas, ctx, random(3), 1.4);

  const periodic = makePeriodic(random(77));
  const loop = (n, w, h, draw) => ({ kind: 'mask', frames: Array.from({ length: n }, (_, i) => waterMask(w, h, (x, y) => draw(x, y, i / n))) });
  const TURN = 24;
  const leaf = (shape, size, palette, tone, seed) => ({
    kind: 'sprite',
    frames: Array.from({ length: TURN }, (_, i) => leafFrame(canvas, shape, size, i / TURN, PALETTES[palette], tone, seed)),
  });
  const still = (shape, size, palette, tone, f, seed, flat = 1) => ({ kind: 'sprite', frames: [leafFrame(canvas, shape, size, f, PALETTES[palette], tone, seed, flat)] });

  // A leaf that tumbles as it crosses. Each has its own path, speed and rate of turning.
  const fall = (asset, x0, y0, x1, y1, travelMs, delayMs, frameMs, bobPx, pauseMs = 0) => ({
    type: 'sprite', asset, from: [x0, y0], to: [x1, y1], travelMs, delayMs, frameMs, bobPx, bobMs: 2300 + ((x0 * 7) % 900), pauseMs,
  });

  return {
    id: 'autumn',
    name: 'Autumn creek',
    theme: 'nature',
    description: 'Leaves fall through sunbeams onto a small waterfall in a golden forest.',
    fps: 20,
    background: { image },
    text: { x: 256, y: 146, align: 'center', color: '#fff3dc', shadow: 165 },
    assets: {
      fall: loop(24, FALL.w, FALL.h, (x, y, f) => fallAlpha(periodic, x, y, f)),
      step: loop(16, STEP.w, STEP.h, (x, y, f) => stepAlpha(periodic, x, y, f)),
      foam: loop(12, 128, 24, (x, y, f) => foamAlpha(periodic, x, y, f, 128, 24, 3)),
      foamWide: loop(12, 184, 26, (x, y, f) => foamAlpha(periodic, x, y, f, 184, 26, 8)),
      ripple: { kind: 'mask', frames: [lineMask(31, 3)] },
      rippleWide: { kind: 'mask', frames: [lineMask(53, 5)] },
      mote: { kind: 'mask', frames: [masks.soft(1.6)] },
      moteBig: { kind: 'mask', frames: [masks.soft(2.8)] },
      far1: still('oval', 7, 'orange', 0.62, 0.06, 1),
      far2: still('oval', 8, 'red', 0.68, 0.4, 2),
      far3: still('oval', 7, 'gold', 0.72, 0.83, 3),
      float1: still('oval', 13, 'gold', 0.8, 0, 1, 0.42),
      float2: still('maple', 15, 'orange', 0.8, 0, 4, 0.42),
      float3: still('oval', 11, 'red', 0.85, 0, 2.6, 0.42),
      small: leaf('oval', 14, 'orange', 0.7, 1),
      gold: leaf('oval', 19, 'gold', 0.9, 2),
      maple: leaf('maple', 21, 'red', 0.78, 3),
      near: leaf('maple', 29, 'orange', 0.8, 4),
    },
    layers: [
      { type: 'sprite', asset: 'fall', from: [FALL.x, FALL.y], frameMs: 100, colors: ['#fbf3df'], alpha: [225, 225] },
      { type: 'sprite', asset: 'step', from: [STEP.x, STEP.y], frameMs: 100, colors: ['#f4eedd'], alpha: [215, 215] },
      { type: 'sprite', asset: 'foam', from: [532, 320], frameMs: 150, colors: ['#fff6e2'], alpha: [210, 210] },
      { type: 'sprite', asset: 'foamWide', from: [446, 384], frameMs: 150, colors: ['#f6efdf'], alpha: [200, 200] },
      // Light and dark ripples that slide down the creek with the current.
      { type: 'particles', asset: 'ripple', region: [440, 402, 180, 22], count: 16, vx: [-13, -5], vy: [5, 9], lifeMs: 3600, blend: 'add', alpha: [60, 130], colors: ['#d9a75a', '#a99872'] },
      { type: 'particles', asset: 'rippleWide', region: [330, 420, 270, 34], count: 15, vx: [-17, -7], vy: [6, 11], lifeMs: 3600, blend: 'add', alpha: [50, 110], colors: ['#c98a40', '#8d8468'] },
      { type: 'particles', asset: 'rippleWide', region: [330, 418, 270, 36], count: 9, vx: [-17, -7], vy: [6, 11], lifeMs: 3600, alpha: [70, 130], colors: ['#14150f'] },
      { type: 'particles', asset: ['float1', 'float2', 'float3'], region: [470, 404, 90, 8], count: 6, vx: [-20, -13], vy: [5.5, 7.5], swayPx: 4, swayMs: 5000, lifeMs: 9500, alpha: [235, 255] },
      { type: 'particles', asset: 'mote', region: [470, 90, 270, 230], count: 34, vx: [-5, 3], vy: [-3, 5], swayPx: 6, swayMs: 6500, lifeMs: 8000, blend: 'add', alpha: [110, 230], colors: ['#ffe3a0', '#ffd077'] },
      { type: 'particles', asset: 'moteBig', region: [500, 80, 230, 220], count: 9, vx: [-6, 2], vy: [-3, 4], swayPx: 8, swayMs: 7000, lifeMs: 9000, blend: 'add', alpha: [90, 170], colors: ['#ffe3a0'] },
      { type: 'particles', asset: ['far1', 'far2', 'far3'], region: [480, 20, 300, 330], count: 26, vx: [-14, -4], vy: [15, 27], swayPx: 11, swayMs: 3800, alpha: [170, 240] },
      fall('small', 640, -14, 500, 400, 15000, 0, 80, 7),
      fall('small', 720, -14, 590, 392, 17000, 1700, 95, 6, 800),
      fall('small', 560, -14, 470, 494, 18500, 700, 85, 7, 1300),
      fall('small', 812, 60, 540, 494, 19000, 2600, 75, 6, 400),
      fall('gold', 690, -20, 520, 494, 15500, 500, 90, 9, 600),
      fall('gold', 600, -20, 505, 494, 14200, 2900, 80, 8, 2100),
      fall('gold', 815, 20, 610, 494, 16000, 1300, 100, 8),
      fall('gold', 815, 150, 380, 494, 18000, 0, 85, 8, 2400),
      fall('maple', 660, -20, 560, 494, 14800, 1900, 95, 9, 1500),
      fall('maple', 760, -20, 640, 494, 13800, 100, 85, 8, 3100),
      fall('maple', 815, 90, 470, 494, 17200, 3700, 90, 9, 700),
      fall('near', 740, -30, 545, 500, 12000, 1200, 80, 11, 6100),
      fall('near', 822, 120, 420, 500, 13000, 2300, 95, 10, 9400),
    ],
  };
}

// ---- the forest ----------------------------------------------------------------------

/** The glow behind the trees, and leaves so far away that they blur into it. */
function paintDepths(canvas, ctx, noise, rnd) {
  const glow = [[0, hex('#141611')], [0.12, hex('#251f13')], [0.32, hex('#5a3a14')], [0.55, hex('#b06f1f')], [0.78, hex('#efb145')], [1, hex('#fff0b4')]];
  pixels(ctx, (x, y) => {
    const n = fbm(noise, x * 0.012, y * 0.014, 5) - 0.5;
    const c = ramp(glow, clamp(0.05 + sunAt(x, y) * 0.98 + n * 0.3));
    const cool = smooth(420, 100, x) * smooth(300, 40, y);
    return mix(c, hex('#1b2621'), cool * 0.5);
  }, 0, H);
  const far = canvas(W * SS, H * SS);
  far.scale(SS, SS);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * W;
    const y = rnd() * 300;
    const n = fbm(noise, x * 0.02 + 30, y * 0.026, 4);
    if (n < 0.4) continue;
    const light = clamp(sunAt(x, y) * 0.95 + (n - 0.5) * 0.9 + (rnd() - 0.5) * 0.25 + 0.06);
    const p = PALETTES[['gold', 'gold', 'orange', 'green'][(fbm(noise, x * 0.01, y * 0.01 + 60, 2) * 6 + rnd()) % 4 | 0]];
    far.fillStyle = css(ramp(p, light), 0.55);
    far.beginPath();
    far.arc(x, y, 1.6 + rnd() * 4.4, 0, 7);
    far.fill();
  }
  ctx.save();
  ctx.filter = 'blur(3.4px)';
  ctx.drawImage(far.canvas, 0, 0);
  ctx.restore();
}

/** Points along a smooth curve through `pts`, with direction and width. */
function spline(pts, w0, w1, step = 2) {
  const out = [];
  const p = [pts[0], ...pts, pts[pts.length - 1]];
  const total = pts.length - 1;
  for (let i = 0; i < total; i++) {
    const [a, b, c, d] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
    const n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k <= n; k++) {
      if (k === n && i < total - 1) break;
      const t = k / n;
      const at = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push({ x: at(0), y: at(1), w: lerp(w0, w1, ((i + t) / total) ** 0.8) });
    }
  }
  out.forEach((q, i) => {
    const a = out[Math.max(0, i - 1)];
    const b = out[Math.min(out.length - 1, i + 1)];
    q.a = Math.atan2(b.y - a.y, b.x - a.x);
  });
  return out;
}

/** A trunk or limb with bark, lit along the side that faces the sun. `haze` 0-1 fades it. */
function limb(ctx, noise, rnd, s, o) {
  const tint = (c, x, y) => mix(c, ramp([[0, hex('#20211a')], [0.4, hex('#7a4f1e')], [1, hex('#ffd98a')]], sunAt(x, y)), o.haze ?? 0);
  ctx.lineCap = 'round';
  const widthAt = (q) => q.w * (1 + (fbm(noise, q.x * 0.05, q.y * 0.05, 2) - 0.5) * 0.3);
  for (const q of s) {
    const w = widthAt(q);
    ctx.fillStyle = css(tint(hex('#15100d'), q.x, q.y));
    ctx.beginPath();
    ctx.arc(q.x, q.y, w / 2, 0, 7);
    ctx.fill();
  }
  const n = s.length * Math.min(40, s[0].w * 1.35) * (o.detail ?? 1);
  for (let i = 0; i < n; i++) {
    const q = s[(rnd() * s.length) | 0];
    // Strokes crowd towards both edges, where a round trunk turns away from the viewer.
    const u = Math.sin((rnd() * 2 - 1) * 1.45);
    const nx = -Math.sin(q.a);
    const ny = Math.cos(q.a);
    const half = widthAt(q) * 0.49;
    const x = q.x + nx * u * half;
    const y = q.y + ny * u * half;
    const away = Math.hypot(SUN.x - x, SUN.y - y) + 1;
    const face = clamp(((nx * (SUN.x - x) + ny * (SUN.y - y)) / away) * u);
    const sun = sunAt(x, y);
    const rough = fbm(noise, x * 0.22, y * 0.06, 3);
    let c = mix(hex('#17110e'), hex('#4c3a2a'), clamp(rough * 0.9 + sun * 0.3));
    c = mix(c, hex('#ffb552'), face ** 1.4 * clamp(sun * 2.2 + 0.1) * (0.35 + rough));
    // A bright rim where the sun grazes the side of the trunk.
    const rim = smooth(0.35, 0.98, u * nx * Math.sign(SUN.x - q.x)) * Math.exp(-away / 300);
    c = mix(c, hex('#ffc068'), rim * (o.rim ?? 0) * (0.45 + rough));
    c = mix(c, hex('#5d6a2c'), smooth(0.52, 0.7, fbm(noise, x * 0.06 + 9, y * 0.03, 3)) * (o.moss ?? 0.4) * (0.35 + sun));
    if (rnd() < 0.17) c = mix(c, hex('#0d0a08'), 0.85);
    const len = (2 + rnd() * 8) * Math.min(1, q.w / 14);
    ctx.strokeStyle = css(tint(c, x, y), 0.8);
    ctx.lineWidth = 0.5 + rnd() * Math.min(1.7, q.w * 0.06);
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(q.a) * len, y - Math.sin(q.a) * len);
    ctx.lineTo(x + Math.cos(q.a) * len, y + Math.sin(q.a) * len);
    ctx.stroke();
  }
}

/** A mass of small leaves: dark ones first, then lighter ones on the side towards the sun. */
function foliage(ctx, noise, rnd, f) {
  const lx = (SUN.x - f.x) / (Math.hypot(SUN.x - f.x, SUN.y - f.y) + 1);
  const ly = (SUN.y - f.y) / (Math.hypot(SUN.x - f.x, SUN.y - f.y) + 1);
  const p = PALETTES[f.palette];
  const n = Math.round(((f.rx * f.ry) / f.size ** 2) * 1.5 * (f.dense ?? 1));
  for (let i = 0; i < n; i++) {
    const a = rnd() * 7;
    const q = Math.sqrt(rnd()) * (rnd() < 0.14 ? 1.3 : 1);
    const u = Math.cos(a) * q;
    const v = Math.sin(a) * q;
    const x = f.x + u * f.rx;
    const y = f.y + v * f.ry;
    const clump = fbm(noise, x * 0.07 + f.rx, y * 0.09, 3) - 0.5;
    const light = clamp((0.1 + sunAt(x, y) * 0.86) * (0.62 + (0.55 * i) / n) + (u * lx + v * ly) * 0.12 + clump * (0.25 + sunAt(x, y) * 0.8) + (rnd() - 0.5) * 0.16);
    ctx.fillStyle = css(ramp(p, light), f.alpha ?? 0.92);
    const r = f.size * (0.6 + rnd() * 0.7);
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.4 + rnd() * 0.35), rnd() * 3.2, 0, 7);
    ctx.fill();
  }
}

function paintWoods(canvas, ctx, noise, rnd) {
  // Slender trunks far back, hazy where the sun is behind them.
  const back = canvas(W * SS, H * SS);
  back.scale(SS, SS);
  for (let i = 0; i < 30; i++) {
    const x = rnd() * W;
    const w = 3 + rnd() * 6;
    limb(back, noise, rnd, spline([[x, 312], [x + (rnd() - 0.5) * 14, 160], [x + (rnd() - 0.5) * 40, -20]], w, w * 0.7), { haze: 0.62, detail: 0.5 });
  }
  for (let i = 0; i < 64; i++) {
    const x = rnd() * W;
    foliage(back, noise, rnd, { x, y: rnd() * 235, rx: 24 + rnd() * 36, ry: 12 + rnd() * 18, size: 2.2, palette: pickPalette(rnd, x), alpha: 0.75, dense: 0.6 });
  }
  ctx.save();
  ctx.filter = 'blur(1.7px)';
  ctx.drawImage(back.canvas, 0, 0);
  ctx.restore();

  ctx.save();
  ctx.scale(SS, SS);
  for (const [x, w, lean] of [[92, 19, 12], [206, 13, -10], [318, 16, 14], [428, 12, -8], [497, 17, -22], [706, 15, 10]])
    limb(ctx, noise, rnd, spline([[x, 322], [x + lean * 0.3, 190], [x + lean, 70], [x + lean * 1.6, -20]], w, w * 0.66), { haze: 0.24, moss: 0.5, rim: 0.8 });
  // Bushes and young trees along the back of the ground.
  for (let i = 0; i < 46; i++) {
    const x = rnd() * W;
    if (Math.abs(x - 602) < 34) continue;
    foliage(ctx, noise, rnd, { x, y: 262 + rnd() * 34, rx: 20 + rnd() * 30, ry: 9 + rnd() * 17, size: 1.7, palette: rnd() < 0.3 ? 'green' : pickPalette(rnd, x), dense: 0.8 });
  }
  // Boughs that hang into the light.
  for (const [x, y, rx, ry, palette] of [
    [560, 52, 54, 24, 'gold'], [612, 116, 44, 18, 'orange'], [736, 128, 62, 30, 'gold'], [778, 196, 48, 26, 'orange'], [700, 206, 36, 15, 'red'],
    [520, 150, 34, 14, 'orange'], [540, 214, 40, 15, 'gold'], [664, 160, 34, 13, 'gold'], [470, 60, 44, 20, 'orange'], [760, 60, 60, 30, 'gold'],
  ])
    for (let k = 0; k < 4; k++)
      foliage(ctx, noise, rnd, { x: x + (rnd() - 0.5) * rx * 1.2, y: y + (rnd() - 0.5) * ry * 1.2, rx: rx * 0.6, ry: ry * 0.62, size: 2, palette, dense: 0.8 });
  ctx.restore();
}

const pickPalette = (rnd, x) => {
  const v = rnd();
  if (x < 380) return v < 0.4 ? 'green' : v < 0.75 ? 'orange' : 'red';
  return v < 0.5 ? 'gold' : v < 0.82 ? 'orange' : v < 0.94 ? 'red' : 'green';
};

/** Shafts of light that fan out from the sun through the gaps in the leaves. */
function paintBeams(ctx, noise, strength) {
  const from = { x: 742, y: -90 };
  pixels(ctx, (x, y, under) => {
    const a = Math.atan2(from.x - x, y - from.y);
    if (a < -0.1 || a > 1.25) return null;
    const d = Math.hypot(x - from.x, y - from.y);
    const shaft = smooth(0.42, 0.78, noise(a * 15 + 4, 2.5)) * 0.75 + smooth(0.45, 0.8, noise(a * 41 + 9, 7.5)) * 0.35;
    const dust = 0.75 + 0.5 * fbm(noise, x * 0.012, y * 0.012 + 80, 3);
    const v = shaft * dust * strength * smooth(-0.1, 0.12, a) * smooth(1.2, 0.72, a) * smooth(560, 170, d);
    return under.map((c, k) => c + [255, 196, 104][k] * v);
  }, 0, 420);
}

// ---- the ground ----------------------------------------------------------------------

const groundTop = (x) => 296 - 26 * smooth(560, 800, x) + 14 * smooth(120, 440, x) - 12 * smooth(130, 0, x) + 4 * Math.sin(x * 0.03);

/** Sun on the forest floor: patches where the light finds a gap. */
const floorLight = (noise, x, y) =>
  clamp(0.1 + 0.95 * Math.exp(-(Math.hypot((x - 650) / 210, (y - 290) / 120) ** 1.4)) * smooth(0.32, 0.6, fbm(noise, x * 0.016 + 3, y * 0.05, 3)) + 0.2 * Math.exp(-Math.hypot((x - 640) / 260, (y - 300) / 150)));

function paintGround(ctx, noise, rnd) {
  pixels(ctx, (x, y) => {
    const depth = y - groundTop(x) - (fbm(noise, x * 0.06, 8, 3) - 0.5) * 9;
    if (depth < -2) return null;
    const n = fbm(noise, x * 0.04, y * 0.1, 5);
    const c = mix(mix(hex('#100d0a'), hex('#33241a'), n), hex('#b8702a'), floorLight(noise, x, y) * 0.62 * (0.5 + n));
    return [...c, clamp((depth + 2) / 3)];
  }, 250, H);
  ctx.save();
  ctx.scale(SS, SS);
  const bits = Array.from({ length: 15000 }, () => {
    const x = rnd() * W;
    return { x, y: groundTop(x) + rnd() ** 1.35 * (H + 4 - groundTop(x)) };
  }).sort((a, b) => a.y - b.y);
  for (const b of bits) {
    const near = clamp((b.y - 270) / 210);
    const r = lerp(0.9, 4.4, near ** 1.2) * (0.7 + rnd() * 0.6);
    const drift = fbm(noise, b.x * 0.02, b.y * 0.05 + 20, 3);
    const palette = PALETTES[rnd() < 0.42 ? 'orange' : rnd() < 0.55 ? 'gold' : rnd() < 0.8 ? 'red' : 'green'];
    const light = clamp(0.12 + floorLight(noise, b.x, b.y) * 0.72 + (drift - 0.5) * 0.4 + (rnd() - 0.5) * 0.24);
    ctx.fillStyle = 'rgba(8,6,5,.35)';
    ctx.beginPath();
    ctx.ellipse(b.x - r * 0.2, b.y + r * 0.28, r, r * 0.42, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = css(ramp(palette, light));
    ctx.beginPath();
    ctx.ellipse(b.x, b.y, r, r * (0.28 + rnd() * 0.24), (rnd() - 0.5) * 1.3, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

// ---- water, as painted ---------------------------------------------------------------

function paintWater(ctx, noise) {
  // The rock behind both drops: dark, wet, with ledges.
  pixels(ctx, (x, y) => {
    const [l, r] = banks(y);
    const inside = Math.min(x - l, r - x) + (fbm(noise, x * 0.06, y * 0.06, 3) - 0.5) * 16;
    if (inside < 0) return null;
    const s = (x - l) / (r - l);
    const soft = smooth(0, 6, inside);
    const gold = Math.exp(-(((x - 604) / 90) ** 2)) * (y < FALL.y + 6 ? 0.2 : 1);
    if ((y > FALL.y + 4 && y < FALL.y + FALL.h - 3) || (y > STEP.y + 8 && y < STEP.y + STEP.h - 4)) {
      const upper = y < STEP.y;
      const f = upper ? (y - FALL.y) / FALL.h : (y - STEP.y) / STEP.h;
      const bend = (fbm(noise, x * 0.04, y * 0.04 + 7, 3) - 0.5) * 40;
      const rock = ridged(noise, (x + bend) * 0.035, (y + bend * 0.6) * 0.05 + 3, 5);
      const veil = fbm(noise, x * 0.22 + (upper ? 0 : 40), y * 0.02 + 5, 4, 0.6);
      let c = mix(hex('#0f0e0b'), hex('#4d4230'), smooth(0.45, 0.95, rock));
      c = mix(c, mix(hex('#8f8c7c'), hex('#f2d9a0'), gold * 0.8), smooth(0.34, 0.72, veil) * (0.3 + 0.24 * f));
      return [...c, soft];
    }
    // Flat water: dark, with the colours of the wood smeared down it and lines of current.
    const near = clamp((y - 330) / 150);
    const v = y < FALL.y + 6 ? y * 0.7 : 11 * Math.log(Math.max(6, y - 318));
    const flow = fbm(noise, s * lerp(5, 11, near) + 0.6 * noise(x * 0.02, y * 0.03), v * 0.9, 5, 0.56);
    const smear = fbm(noise, x * 0.03 + (flow - 0.5) * 1.6 + 11, y * 0.008, 3);
    const lit = clamp(0.02 + gold * 0.56 * (1 - near * 0.45) + (smear - 0.46) * 1.1 + 0.2 * smooth(260, 560, x));
    let c = ramp([[0, hex('#11160f')], [0.28, hex('#2c2a18')], [0.55, hex('#7a4c1c')], [0.8, hex('#d08a34')], [1, hex('#ffd684')]], lit);
    c = mix(c, hex('#0b0f0c'), smooth(0.5, 0.3, flow) * 0.55);
    c = mix(c, mix(hex('#7f8670'), hex('#ffdc98'), gold), smooth(0.56, 0.74, flow) * (0.22 + 0.4 * gold));
    // Foam lines trail away from the foot of each drop.
    const foam = Math.max(smooth(26, 0, Math.abs(y - 334)), smooth(34, 0, y - 394) * smooth(388, 394, y));
    c = mix(c, hex('#efe6cf'), foam * smooth(0.46, 0.66, fbm(noise, x * 0.09, y * 0.2 + 13, 4)) * 0.75);
    c = mix(c, hex('#0c0e0a'), 0.6 * smooth(16, 0, inside));
    return [...c, soft];
  }, 240, H);
}

// ---- stones --------------------------------------------------------------------------

/**
 * A boulder, shaded per pixel. The outline and the surface come from noise, the light from the
 * upper right. Moss grows where the surface faces up, and the foot is dark and wet.
 */
function stone(ctx, noise, s) {
  const moss = s.moss ?? 0.8;
  const sun = clamp(0.24 + 1.05 * Math.exp(-(Math.hypot((s.x - 650) / 190, (s.y - 260) / 160) ** 1.4)));
  const surface = (u, v) => ridged(noise, u * 1.5 + s.seed * 3.1, v * 1.3 + s.seed, 5) * 0.5 + fbm(noise, u * 5 + s.seed, v * 4, 4) * 0.22;
  // Each stone darkens the ground and the stones behind it, which seats it in the pile.
  ctx.save();
  ctx.scale(SS, SS);
  ctx.translate(s.x - s.rx * 0.08, s.y + s.ry * 0.3);
  ctx.scale(1, (s.ry * 1.15) / (s.rx * 1.3));
  const shadow = ctx.createRadialGradient(0, 0, s.rx * 0.6, 0, 0, s.rx * 1.3);
  shadow.addColorStop(0, 'rgba(5,6,4,.72)');
  shadow.addColorStop(1, 'rgba(5,6,4,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(-s.rx * 1.3, -s.rx * 1.3, s.rx * 2.6, s.rx * 2.6);
  ctx.restore();
  const x0 = s.x - s.rx * 1.3;
  const x1 = s.x + s.rx * 1.3;
  pixels(ctx, (x, y) => {
    if (x < x0 || x > x1) return null;
    const u = (x - s.x) / s.rx;
    const v = (y - s.y) / s.ry;
    const wob = 1 + (fbm(noise, u * 1.3 + s.seed * 2.3, v * 1.3 + s.seed, 3) - 0.5) * 0.62;
    const q = (Math.abs(u) ** 2.5 + Math.abs(v) ** 2.5) ** 0.4 / wob;
    if (q > 1.05) return null;
    const e = 0.045;
    const bulge = Math.min(1, q) ** 2.2;
    const nx = u * bulge * 1.15 - (surface(u + e, v) - surface(u - e, v)) * 3.4;
    const ny = v * bulge * 1.15 - 0.22 - (surface(u, v + e) - surface(u, v - e)) * 3.4;
    const len = Math.hypot(nx, ny, 0.75);
    const direct = clamp((nx * 0.52 - ny * 0.74 + 0.75 * 0.3) / len);
    const grain = fbm(noise, x * 0.5, y * 0.5, 3);
    const green = smooth(0.28, -0.4, ny / len) * smooth(0.62 - moss * 0.3, 0.78 - moss * 0.3, fbm(noise, u * 2.4 + s.seed * 5, v * 2.4, 4));
    let shade = mix(hex('#0e0f0f'), hex(s.tone ?? '#66635a'), clamp(0.1 + direct * 0.78 + (grain - 0.5) * 0.34));
    shade = mix(shade, hex('#e8b06a'), direct ** 1.7 * sun * 0.95);
    let fur = mix(hex('#12180a'), hex('#56632a'), clamp(0.1 + direct * 0.85 + (grain - 0.5) * 0.9));
    fur = mix(fur, hex('#e8c558'), direct ** 1.7 * sun * 0.98);
    let c = mix(shade, fur, green);
    c = mix(c, hex('#0a0b09'), smooth(0.45, 1, v) * 0.72);
    return [...c, clamp((1.03 - q) * Math.min(s.rx, s.ry) * 0.9)];
  }, s.y - s.ry * 1.35, s.y + s.ry * 1.35);
}

/** Leaves that have come to rest on a boulder, or around its foot. */
function resting(ctx, rnd, noise, x, y, rx, ry, count, size) {
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < count; i++) {
    const a = rnd() * 7;
    const q = Math.sqrt(rnd());
    const px = x + Math.cos(a) * q * rx;
    const py = y + Math.sin(a) * q * ry;
    const light = clamp(0.36 + sunAt(px, py - 120) * 0.6 + (rnd() - 0.5) * 0.4);
    const r = size * (0.7 + rnd() * 0.6);
    ctx.fillStyle = 'rgba(6,6,4,.5)';
    ctx.beginPath();
    ctx.ellipse(px, py + r * 0.4, r, r * 0.5, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = css(ramp(PALETTES[['gold', 'orange', 'red'][(rnd() * 3) | 0]], light));
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.46, (rnd() - 0.5) * 1.6, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

function paintStones(ctx, noise, rnd) {
  // x, y, half width, half height, how much moss 0-1.
  const stones = [
    // Behind the lip, where the creek comes out of the wood.
    [574, 247, 17, 9, 0.7], [600, 241, 10, 5, 0.4], [650, 243, 20, 11, 0.7], [545, 252, 22, 14, 0.9],
    // Around the upper drop.
    [506, 266, 27, 17, 0.8], [668, 258, 25, 18, 0.5], [530, 292, 27, 34, 0.35], [668, 296, 31, 38, 0.8], [492, 312, 40, 22, 0.95], [702, 322, 40, 24, 0.95],
    [530, 326, 13, 8, 0.2], [652, 332, 15, 9, 0.3],
    // Beside the pool and the lower drop.
    [462, 344, 30, 17, 0.4], [690, 354, 30, 18, 0.35], [440, 372, 42, 22, 0.9], [656, 374, 34, 29, 0.85], [478, 386, 14, 9, 0.2], [628, 397, 16, 9, 0.2],
    // Along the near creek, larger towards the viewer.
    [396, 392, 24, 14, 0.3], [364, 410, 46, 21, 0.9], [420, 404, 13, 7, 0.2], [700, 404, 40, 25, 0.5], [664, 424, 36, 23, 0.9], [306, 428, 30, 17, 0.35],
    [258, 444, 50, 24, 0.95], [334, 440, 15, 8, 0.2], [622, 432, 15, 8, 0.2], [716, 452, 52, 32, 0.8], [196, 466, 40, 24, 0.4], [146, 480, 46, 26, 0.9], [652, 466, 44, 26, 0.6], [598, 474, 18, 10, 0.25],
    ...SPLIT.map(([x, y, rx, ry]) => [x, y, rx, ry, 0.3]),
  ];
  stones.sort((a, b) => a[1] + a[3] - b[1] - b[3]);
  stones.forEach(([x, y, rx, ry, moss], i) => {
    stone(ctx, noise, { x, y, rx, ry, moss, seed: 3 + i * 1.7, tone: ['#66635a', '#706352', '#585c5c'][i % 3] });
    if (rx > 22) resting(ctx, rnd, noise, x, y - ry * 0.35, rx * 0.8, ry * 0.4, 3 + rnd() * 5, lerp(1.4, 3.6, clamp((y - 260) / 200)));
  });
  // Spray hangs over the foot of each drop.
  ctx.save();
  ctx.scale(SS, SS);
  for (const [x, y, rx, ry, a] of [[596, 326, 62, 17, 0.34], [540, 392, 92, 14, 0.26]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(255,240,208,${a})`);
    g.addColorStop(1, 'rgba(255,240,208,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  }
  ctx.restore();
}

// ---- the near frame ------------------------------------------------------------------

function mapleLeaf(ctx, r) {
  const half = [[0, -1], [0.13, -0.62], [0.3, -0.72], [0.27, -0.36], [0.62, -0.5], [0.58, -0.32], [0.95, -0.16], [0.62, 0.02], [0.66, 0.2], [0.3, 0.2], [0.34, 0.42], [0.04, 0.3]];
  ctx.beginPath();
  for (const [x, y] of half) ctx.lineTo(x * r, y * r);
  ctx.lineTo(0.03 * r, 0.8 * r);
  ctx.lineTo(-0.03 * r, 0.8 * r);
  for (const [x, y] of half.slice().reverse()) ctx.lineTo(-x * r, y * r);
  ctx.closePath();
}

function ovalLeaf(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.bezierCurveTo(r * 0.62, -r * 0.5, r * 0.66, r * 0.34, r * 0.05, r * 0.66);
  ctx.lineTo(r * 0.04, r);
  ctx.lineTo(-r * 0.04, r);
  ctx.lineTo(-r * 0.05, r * 0.66);
  ctx.bezierCurveTo(-r * 0.66, r * 0.34, -r * 0.62, -r * 0.5, 0, -r);
  ctx.closePath();
}

/** One leaf with veins. `light` 0-1 runs along the palette. */
function drawLeaf(ctx, shape, r, palette, light) {
  const outline = shape === 'maple' ? mapleLeaf : ovalLeaf;
  const g = ctx.createLinearGradient(-r * 0.6, -r, r * 0.6, r * 0.8);
  g.addColorStop(0, css(ramp(palette, clamp(light * 0.86))));
  g.addColorStop(0.5, css(ramp(palette, clamp(light * 1.08))));
  g.addColorStop(1, css(ramp(palette, clamp(light * 0.7))));
  ctx.fillStyle = g;
  outline(ctx, r);
  ctx.fill();
  ctx.strokeStyle = css(ramp(palette, clamp(light * 0.5)), 0.75);
  ctx.lineWidth = r * 0.055;
  ctx.beginPath();
  const veins = shape === 'maple' ? [[0, -0.85], [0.75, -0.14], [-0.75, -0.14], [0.5, -0.42], [-0.5, -0.42]] : [[0, -0.85]];
  for (const [x, y] of veins) {
    ctx.moveTo(0, r * 0.3);
    ctx.lineTo(x * r, y * r);
  }
  if (shape === 'oval')
    for (let k = -2; k <= 2; k++)
      for (const side of [-1, 1]) {
        ctx.moveTo(0, k * r * 0.2 + r * 0.14);
        ctx.lineTo(side * r * 0.36, k * r * 0.2 - r * 0.08);
      }
  ctx.stroke();
}

/** Leaves drawn large and stamped small: [palette][dark to light][variant]. */
function leafStamps(canvas, rnd) {
  const out = {};
  for (const k in PALETTES)
    out[k] = Array.from({ length: 8 }, (_, ti) =>
      Array.from({ length: 4 }, () => {
        const ctx = canvas(56, 56);
        ctx.translate(28, 28);
        ctx.rotate(rnd() * 7);
        ctx.scale(1, 0.6 + rnd() * 0.4);
        drawLeaf(ctx, 'maple', 26, PALETTES[k], clamp(0.06 + ti / 7.4));
        return ctx.canvas;
      }),
    );
  return out;
}

/** A mossy log that lies in the litter on the left bank. */
function fallenLog(ctx, noise, rnd) {
  ctx.save();
  ctx.translate(208, 371);
  ctx.scale(1, 0.12);
  const g = ctx.createRadialGradient(0, 0, 40, 0, 0, 140);
  g.addColorStop(0, 'rgba(4,4,3,.9)');
  g.addColorStop(1, 'rgba(4,4,3,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-140, -140, 280, 280);
  ctx.restore();
  limb(ctx, noise, rnd, spline([[112, 367], [170, 363], [240, 355], [312, 347]], 27, 20), { moss: 1.5, detail: 1.3 });
  limb(ctx, noise, rnd, spline([[236, 350], [252, 334], [256, 322]], 9, 5), { moss: 0.8 });
  // The broken end, with its rings.
  ctx.save();
  ctx.translate(313, 347);
  ctx.rotate(-0.1);
  for (let k = 5; k > 0; k--) {
    ctx.fillStyle = css(mix(hex('#c08a4c'), hex('#4a2e1a'), k % 2 ? 0.55 : 0.15));
    ctx.beginPath();
    ctx.ellipse(0, 0, k * 1.15, k * 2.05, 0, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

/** A clump of fern: arching fronds with small paired leaflets. */
function fern(ctx, noise, rnd, x, y, size) {
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const lean = (i / 8) * 2 - 1 + (rnd() - 0.5) * 0.2;
    const tall = size * (1 - 0.35 * Math.abs(lean)) * (0.8 + rnd() * 0.3);
    const ex = x + lean * size * 0.95;
    const ey = y - tall * 0.72;
    const cx = x + lean * size * 0.25;
    const cy = y - tall * 1.15;
    const light = clamp(0.12 + 0.6 * sunAt(x + 120, y - 180) + 0.14 * lean + rnd() * 0.2);
    const dark = mix(hex('#10180c'), hex('#8f8a34'), light);
    for (let k = 1; k <= 13; k++) {
      const t = k / 13;
      const px = lerp(lerp(x, cx, t), lerp(cx, ex, t), t);
      const py = lerp(lerp(y, cy, t), lerp(cy, ey, t), t);
      const a = Math.atan2(lerp(cy - y, ey - cy, t), lerp(cx - x, ex - cx, t));
      const len = size * 0.2 * Math.sin(Math.PI * (0.12 + 0.86 * t)) + 0.6;
      for (const side of [-1, 1]) {
        ctx.strokeStyle = css(mix(dark, hex('#d2b850'), side * lean > 0 ? 0 : light * 0.45));
        ctx.lineWidth = size * 0.042;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a + side * 1.05) * len, py + Math.sin(a + side * 1.05) * len + len * 0.12);
        ctx.stroke();
      }
    }
  }
}

function paintNear(canvas, ctx, noise, rnd, stamps) {
  const spray = (target, f) => {
    for (let i = 0; i < f.n; i++) {
      const a = rnd() * 7;
      const q = Math.sqrt(rnd()) * (rnd() < 0.12 ? 1.35 : 1);
      const x = f.x + Math.cos(a) * q * f.rx;
      const y = f.y + Math.sin(a) * q * f.ry;
      const sun = sunAt(x, y);
      const light = clamp(0.1 + sun * 0.72 + (0.22 * i) / f.n + (fbm(noise, x * 0.04, y * 0.05, 3) - 0.5) * 0.9 * (0.2 + sun) + (rnd() - 0.5) * 0.2);
      const set = stamps[f.palette][Math.round(light * 7)];
      const size = f.size * (0.75 + rnd() * 0.5);
      target.drawImage(set[(rnd() * set.length) | 0], x - size / 2, y - size / 2, size, size);
    }
  };
  ctx.save();
  ctx.scale(SS, SS);
  ctx.imageSmoothingQuality = 'high';
  fallenLog(ctx, noise, rnd);
  // Fallen leaves big enough to show their shape, thicker towards the viewer.
  const carpet = Array.from({ length: 620 }, () => {
    const right = rnd() < 0.16;
    const x = right ? 690 + rnd() * 116 : rnd() * 430;
    return { x, y: 352 + rnd() ** 0.8 * 134 };
  }).filter((b) => b.x > 680 || b.x < banks(b.y)[0] - 40 || b.y < 352).sort((a, b) => a.y - b.y);
  for (const b of carpet) {
    const size = lerp(5, 17, clamp((b.y - 340) / 140) ** 1.2) * (0.8 + rnd() * 0.4);
    const light = clamp(0.24 + floorLight(noise, b.x, b.y) * 0.5 + 0.16 * smooth(80, 360, b.x) + (rnd() - 0.5) * 0.36);
    const set = stamps[['orange', 'red', 'gold', 'orange'][(rnd() * 4) | 0]][Math.round(light * 7)];
    ctx.fillStyle = 'rgba(6,4,3,.4)';
    ctx.beginPath();
    ctx.ellipse(b.x - 1, b.y + size * 0.14, size * 0.42, size * 0.18, 0, 0, 7);
    ctx.fill();
    ctx.drawImage(set[(rnd() * set.length) | 0], b.x - size / 2, b.y - size * 0.28, size, size * 0.56);
  }
  for (const [x, y, size] of [[118, 384, 30], [342, 352, 26], [44, 452, 46], [84, 474, 52], [430, 334, 22]]) fern(ctx, noise, rnd, x, y, size);
  // A tall maple on the right bank, and one whose edge closes the picture on the left.
  limb(ctx, noise, rnd, spline([[766, 470], [752, 380], [752, 250], [764, 120], [752, -20]], 60, 40), { moss: 0.45, rim: 1.1 });
  for (const [x, y, w] of [[704, 470, 20], [738, 492, 26], [782, 494, 26], [816, 472, 24]])
    limb(ctx, noise, rnd, spline([[758 + (x - 758) * 0.2, 402], [758 + (x - 758) * 0.5, 440], [x, y]], w, 6), { moss: 0.6 });
  limb(ctx, noise, rnd, spline([[-6, 420], [2, 300], [-4, 150], [8, -20]], 58, 44), { moss: 0.5, rim: 1.3 });
  limb(ctx, noise, rnd, spline([[758, 118], [700, 66], [630, 40], [560, 22]], 15, 3), { moss: 0.3 });
  limb(ctx, noise, rnd, spline([[2, 92], [50, 40], [130, 16], [220, 4]], 14, 3), { moss: 0.3 });
  for (const [x, y, rx, ry, n, palette] of [
    [566, 12, 60, 20, 90, 'orange'], [640, 26, 56, 24, 100, 'gold'], [704, 40, 44, 28, 80, 'orange'], [774, 20, 46, 34, 100, 'red'], [784, 84, 36, 30, 60, 'orange'],
    [600, 52, 36, 14, 40, 'red'], [470, 2, 60, 12, 60, 'orange'], [34, 14, 60, 24, 100, 'red'], [120, 6, 64, 17, 90, 'orange'], [210, -2, 60, 13, 60, 'red'], [18, 60, 32, 26, 40, 'orange'],
    [340, -6, 90, 12, 70, 'red'],
  ])
    spray(ctx, { x, y, rx, ry, n, palette, size: 13 });
  ctx.restore();
}

// ---- moving parts --------------------------------------------------------------------

/** Value noise that repeats after `period` whole steps in y, so moving water can loop. */
function makePeriodic(rnd) {
  const grid = Float32Array.from({ length: 16384 }, rnd);
  return (x, y, period) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const wrap = (n) => ((n % period) + period) % period;
    const at = (a, b) => grid[((wrap(b) * 131 + a * 17) & 16383)];
    return lerp(lerp(at(xi, yi), at(xi + 1, yi), fx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), fx), fy);
  };
}

function waterMask(w, h, alphaAt) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.round(255 * clamp(alphaAt(x, y)));
  return { width: w, height: h, data };
}

/** 1 in open water, 0 on a rock that stands in it, for a point in panel coordinates. */
const clearOf = (x, y) => SPLIT.reduce((v, [cx, cy, rx, ry]) => v * smooth(0.82, 1.15, Math.hypot((x - cx) / rx, (y - cy) / ry)), 1);

/** The upper drop: strands that thin out and speed up as they fall. `f` 0-1 is one loop. */
function fallAlpha(noise, x, y, f) {
  const u = x / FALL.w;
  const v = y / FALL.h;
  const wander = (noise(3, v * 3, 64) - 0.5) * 2;
  // Distance fallen grows with time squared, so streaks stretch towards the foot.
  const along = 7.5 * v ** 0.72 - f * 6;
  const fine = noise(x * 0.46 + wander, along, 6);
  const broad = noise(x * 0.17 + 20 + wander * 0.4, along, 6);
  // Some places carry much water and some almost none, so the rock shows between strands.
  const strand = 0.1 + 0.95 * smooth(0.3, 0.62, noise(x * 0.11 + 41 + v * 0.5, 1.5 + v * 0.4, 64));
  const lip = smooth(0, 0.08, v - 0.07 * noise(x * 0.12, 9, 64));
  const ragged = 0.05 + 0.09 * noise(7, v * 7, 64);
  const edge = smooth(0, 0.07, u - ragged * v) * smooth(0, 0.07, 1 - u - ragged * 0.8);
  const sheet = 0.12 + 0.45 * smooth(0.2, 0, v);
  return edge * lip * smooth(1.02, 0.92, v) * strand * clearOf(FALL.x + x, FALL.y + y) * (sheet + 0.95 * smooth(0.36, 0.74, fine * 0.55 + broad * 0.45));
}

/** The lower drop: a wide, broken slide between the stones. */
function stepAlpha(noise, x, y, f) {
  const u = x / STEP.w;
  const v = y / STEP.h;
  const lip = 0.06 + 0.3 * noise(x * 0.05, 3.5, 64);
  const along = 3.4 * Math.max(0, v - lip) ** 0.8 - f * 4;
  const slant = x + (v - 0.5) * 14;
  const n = noise(slant * 0.34, along, 4) * 0.55 + noise(slant * 0.13 + 30, along, 4) * 0.45;
  const strand = 0.06 + 0.94 * smooth(0.28, 0.58, noise(x * 0.085 + 17, 2.5, 64));
  const edge = smooth(0, 0.12, u) * smooth(1, 0.88, u);
  return edge * smooth(lip - 0.06, lip + 0.12, v) * smooth(1.02, 0.86, v) * strand * clearOf(STEP.x + x, STEP.y + y) * (0.2 + 0.85 * smooth(0.36, 0.74, n));
}

/** Churning foam at the foot of a drop: it boils up and thins out as it spreads forward. */
function foamAlpha(noise, x, y, f, w, h, seed) {
  const u = (x / w) * 2 - 1;
  const v = y / h;
  const n = noise(x * 0.13 + seed * 9, v * 2.4 - f * 2, 2) * 0.4 + noise(x * 0.31 + seed * 5, v * 5 - f * 4, 4) * 0.35 + noise(x * 0.62 + seed, v * 9 - f * 6, 6) * 0.25;
  const shape = (1 - Math.abs(u) ** 2.6) * smooth(0, 0.34, v + (n - 0.5) * 0.3) * smooth(1, 0.24, v);
  return shape * (0.18 + 1.1 * smooth(0.36, 0.72, n + shape * 0.1));
}

/** A short line of light on water, soft at both ends. */
function lineMask(w, h) {
  return waterMask(w, h, (x, y) => {
    const u = Math.abs((x - (w - 1) / 2) / (w / 2));
    const bend = ((w > 40 ? 1 : 0.4) * (u * u - 0.4));
    const v = Math.abs((y - (h - 1) / 2 + bend) / (h / 2));
    return (1 - u * u) ** 2 * (1 - v ** 1.5);
  });
}

/**
 * One leaf at one moment of its tumble: it rolls over once per loop and swings from side to
 * side. `flat` below 1 lays it on the water instead.
 */
function leafFrame(canvas, shape, size, f, palette, tone, seed, flat = 1) {
  const K = 4;
  const ctx = canvas(size * K, size * K);
  const R = (size * K) / 2;
  const a = f * Math.PI * 2;
  const roll = Math.cos(a + seed);
  const squash = Math.sign(roll || 1) * Math.max(0.24, Math.abs(roll));
  ctx.translate(R + (flat < 1 ? 0 : Math.sin(a) * R * 0.1), R);
  if (flat < 1) ctx.scale(1, flat);
  ctx.rotate(seed * 1.7 + (flat < 1 ? 0 : Math.sin(a) * 0.8));
  if (flat === 1) ctx.transform(1, 0.22 * Math.sin(a), 0, squash, 0, 0);
  // The face that turns to the sun is brighter than the back.
  drawLeaf(ctx, shape, R * 0.86, palette, clamp(tone * (flat < 1 ? 0.95 : 0.74 + 0.28 * roll)));
  const out = canvas(size, size);
  out.imageSmoothingQuality = 'high';
  out.drawImage(ctx.canvas, 0, 0, size, size);
  return out.getImageData(0, 0, size, size);
}
