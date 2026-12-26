// Cherry blossom: a pond at dusk under a cherry tree in full bloom. The trunk stands on the
// right bank and its limbs reach over the whole top edge. The last light sits low behind the
// hills, right of the middle, with a wooden bridge in front of it. The left sky stays dark and
// calm for text, so the petals fall mostly on the right and over the water.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, pixels, pool, finish } from '../../lib/paint.mjs';

const SUN = { x: 572, y: 330 };
const SHORE = 354;
const BRIDGE = 506;
const LANTERN = { x: 655, y: 449 };

export default async function blossom({ canvas, masks, random }) {
  const noise = makeNoise(random(71));
  const ctx = canvas(W * SS, H * SS);
  const flowers = flowerStamps(canvas, random(5));

  paintSky(ctx, noise);
  paintHills(ctx, noise, random(8));
  paintFarShore(ctx, noise, random(21));
  paintBridge(ctx, random(4));
  paintPond(ctx, noise);
  paintFloating(ctx, random(17));
  paintBank(ctx, noise, random(33));
  paintLantern(ctx, noise);
  ctx.save();
  ctx.scale(SS, SS);
  grass(ctx, random(41), 170, () => LANTERN.y + 3, LANTERN.x - 24, LANTERN.x + 24);
  ctx.restore();
  paintTree(ctx, noise, random(12), flowers);
  paintReeds(canvas, ctx, random(14));
  const image = finish(canvas, ctx, random(3), 1.4);

  const s = random(90);
  const glints = [];
  while (glints.length < 26) {
    const v = s() ** 1.3;
    const y = SHORE + 5 + v * 112;
    const x = SUN.x - 20 + (s() - 0.5) * (150 + 120 * v);
    if (y < bankTop(x) - 8 && Math.abs(x - LANTERN.x) > 36) glints.push({ x, y, color: glints.length % 2, phase: (s() * 256) | 0 });
  }

  const RING = 40;
  const ring = (w, h) => ({ kind: 'mask', frames: Array.from({ length: RING }, (_, i) => ringMask(w, h, i / RING)) });
  const TURN = 24;
  const petal = (size, tone, seed) => ({ kind: 'sprite', frames: Array.from({ length: TURN }, (_, i) => petalFrame(canvas, size, i / TURN, tone, seed)) });

  // A petal that turns as it crosses. Each has its own path, speed and rate of turning.
  const fall = (asset, x0, y0, x1, y1, travelMs, delayMs, frameMs, bobPx, pauseMs = 0) => ({
    type: 'sprite', asset, from: [x0, y0], to: [x1, y1], travelMs, delayMs, frameMs, bobPx, bobMs: 2100 + ((x0 * 7) % 900), pauseMs,
  });

  return {
    id: 'blossom',
    name: 'Cherry blossom',
    theme: 'nature',
    description: 'Petals drift from a cherry tree in full bloom onto a quiet pond at dusk.',
    fps: 20,
    background: { image },
    text: { x: 258, y: 205, align: 'center', color: '#fff4f0', shadow: 165 },
    assets: {
      glints: { kind: 'points', points: glints },
      glint: { kind: 'mask', frames: [streakMask(27, 3)] },
      streak: { kind: 'mask', frames: [streakMask(63, 5)] },
      streakSmall: { kind: 'mask', frames: [streakMask(41, 3)] },
      ringWide: ring(112, 22),
      ringSmall: ring(64, 12),
      raft: { kind: 'sprite', frames: [raftFrame(canvas, random(7))] },
      far1: { kind: 'sprite', frames: [petalFrame(canvas, 6, 0.1, 0.55, 1)] },
      far2: { kind: 'sprite', frames: [petalFrame(canvas, 7, 0.42, 0.7, 2)] },
      far3: { kind: 'sprite', frames: [petalFrame(canvas, 7, 0.8, 0.62, 3)] },
      small: petal(10, 0.62, 1),
      mid: petal(15, 0.8, 2),
      near: petal(23, 0.95, 3),
      lamp: { kind: 'mask', frames: [masks.glow(15, 0.1)] },
      lampAt: { kind: 'points', points: [{ x: LANTERN.x, y: LANTERN.y - 51, color: 0, phase: 10 }] },
    },
    layers: [
      // Slow bands of light and shade that slide along the surface and fade.
      { type: 'particles', asset: 'streak', region: [190, 402, 270, 72], count: 12, vx: [-5, -2], lifeMs: 9000, blend: 'add', alpha: [26, 52], colors: ['#8f86c4', '#a78bb8'] },
      { type: 'particles', asset: 'streakSmall', region: [20, 364, 560, 40], count: 13, vx: [-3, -1], lifeMs: 8000, blend: 'add', alpha: [30, 60], colors: ['#c79ab4', '#9c90c6'] },
      { type: 'lights', points: 'glints', asset: 'glint', blend: 'add', mode: 'twinkle', periodMs: 4200, alpha: [0, 170], colors: ['#ffc79a', '#ffab94'] },
      { type: 'sprite', asset: 'ringWide', from: [196, 428], frameMs: 140, blend: 'add', alpha: [110, 110], colors: ['#c6b4e0'] },
      { type: 'sprite', asset: 'ringSmall', from: [388, 388], frameMs: 170, blend: 'add', alpha: [120, 120], colors: ['#f0bcc0'] },
      { type: 'sprite', asset: 'ringSmall', from: [330, 452], frameMs: 200, blend: 'add', alpha: [110, 110], colors: ['#c6b4e0'] },
      { type: 'sprite', asset: 'raft', from: [560, 438], to: [-60, 386], travelMs: 150000, delayMs: 0, bobPx: 1, bobMs: 5200 },
      { type: 'lights', points: 'lampAt', asset: 'lamp', blend: 'add', mode: 'twinkle', periodMs: 3600, alpha: [60, 130], colors: ['#ffab52'] },
      { type: 'particles', asset: ['far1', 'far2', 'far3'], region: [430, 40, 370, 330], count: 52, vx: [-16, -7], vy: [13, 24], swayPx: 9, swayMs: 4200, alpha: [150, 220] },
      { type: 'particles', asset: ['far1', 'far2', 'far3'], region: [0, 330, 470, 130], count: 14, vx: [-18, -9], vy: [12, 20], swayPx: 8, swayMs: 4600, alpha: [130, 200] },
      fall('small', 640, -12, 430, 470, 17000, 0, 90, 5),
      fall('small', 560, -12, 380, 490, 19500, 1200, 80, 6, 700),
      fall('small', 760, -12, 520, 490, 18000, 2600, 100, 4),
      fall('small', 812, 90, 470, 490, 21000, 400, 85, 6, 1200),
      fall('small', 700, -12, 540, 490, 16000, 4300, 75, 5, 900),
      fall('small', 520, -12, 300, 490, 22500, 200, 95, 6, 1800),
      fall('small', 812, 170, 380, 490, 20000, 3100, 90, 6, 400),
      fall('mid', 610, -18, 440, 490, 14500, 700, 90, 8),
      fall('mid', 815, 30, 500, 490, 15500, 1800, 100, 7, 1500),
      fall('mid', 720, -18, 470, 490, 13600, 3300, 80, 9, 600),
      fall('mid', 815, 200, 250, 494, 19000, 0, 95, 7, 2300),
      fall('mid', 660, -18, 545, 490, 14000, 5200, 85, 8, 2700),
      fall('mid', 815, 110, 420, 490, 16500, 5600, 105, 8, 900),
      fall('near', 700, -26, 480, 498, 11800, 2100, 80, 10, 5200),
      fall('near', 822, 60, 560, 498, 11000, 1000, 90, 9, 8700),
      fall('near', 820, 260, 330, 498, 12600, 3900, 85, 8, 11500),
    ],
  };
}

// ---- sky and land --------------------------------------------------------------------

function paintSky(ctx, noise) {
  const cool = [[0, hex('#161a3e')], [0.3, hex('#262a5a')], [0.58, hex('#41386f')], [0.82, hex('#6a4a80')], [1, hex('#94607f')]];
  const warm = [[0, hex('#1f2049')], [0.3, hex('#43356c')], [0.55, hex('#824d7c')], [0.75, hex('#cd6f78')], [0.9, hex('#f7a274')], [1, hex('#ffd092')]];
  pixels(ctx, (x, y) => {
    const t = y / 343;
    const near = Math.exp(-(((x - SUN.x) / 235) ** 2));
    let c = mix(ramp(cool, t), ramp(warm, t), near * 0.94);
    // Long evening clouds, lit from below where they are close to the light.
    const wx = x * 0.0042 + 0.5 * fbm(noise, x * 0.006, y * 0.012 + 40, 3);
    const n = fbm(noise, wx + 12, y * 0.026 + x * 0.0016, 6, 0.54);
    const below = fbm(noise, wx + 12, (y + 7) * 0.026 + x * 0.0016, 6, 0.54);
    const body = smooth(0.46, 0.72, n) * smooth(-0.1, 0.35, t);
    const lit = clamp((n - below) * 9 + 0.35);
    const shade = mix(hex('#322d5e'), hex('#7d4b74'), near * t);
    const glow = mix(hex('#7a5b92'), hex('#ffb48a'), clamp(near * 1.1 * smooth(0.2, 0.8, t)));
    c = mix(c, mix(shade, glow, lit), body * (0.34 + 0.4 * near));
    const d = Math.hypot(x - SUN.x, (y - SUN.y) * 1.5);
    const halo = 0.55 * Math.exp(-d / 62) + 0.12 * Math.exp(-d / 190);
    return c.map((v, k) => v + [255, 196, 130][k] * halo);
  }, 0, H);
}

function mist(ctx, y, h, color, alpha, x0 = 0, x1 = W) {
  const g = ctx.createLinearGradient(0, y - h, 0, y + h * 0.4);
  g.addColorStop(0, css(color, 0));
  g.addColorStop(0.72, css(color, alpha));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x0, y - h, x1 - x0, h * 1.4);
}

function paintHills(ctx, noise, rnd) {
  const ranges = [
    { base: 304, tall: 46, f: 0.0052, seed: 3, dark: '#5a4a80', warm: '#d98a86', haze: 0.7, calm: 0.5 },
    { base: 320, tall: 50, f: 0.0068, seed: 19, dark: '#43396c', warm: '#b06a7a', haze: 0.5 },
    { base: 340, tall: 44, f: 0.0088, seed: 37, dark: '#2c2a56', warm: '#7c4a68', haze: 0.4 },
  ];
  for (const r of ranges) {
    const crest = Float32Array.from({ length: W * SS }, (_, i) => {
      const x = i / SS;
      const swell = fbm(noise, x * r.f + r.seed, r.seed * 1.7, 3) - 0.38;
      // Rough woods along the top of each hill.
      const woods = (fbm(noise, x * 0.16 + r.seed, r.seed, 3) - 0.5) * (3 + r.seed * 0.12);
      return r.base - r.tall * swell * 2.1 - woods;
    });
    pixels(ctx, (x, y) => {
      const depth = y - crest[Math.round(x * SS)];
      if (depth < -0.5) return null;
      const near = Math.exp(-(((x - SUN.x) / 210) ** 2));
      const folds = fbm(noise, x * 0.026 + r.seed, y * 0.05 + x * 0.012, 5);
      const leaf = fbm(noise, x * 0.19 + r.seed, y * 0.26, 3);
      let c = mix(hex(r.dark), hex(r.warm), near * 0.72);
      c = mix(c, [18, 18, 50], (smooth(0.5, 0.75, folds) * 0.3 + smooth(0.45, 0.8, leaf) * 0.16) * (r.calm ?? 1));
      const foot = smooth(4, 46, depth);
      c = mix(c, mix(hex('#8a6d9c'), hex('#ffb990'), near), foot * r.haze);
      return [...c, clamp(depth + 0.5)];
    }, 215, SHORE + 2);
  }
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 7; i++) {
    const x = rnd() * W;
    const w = 160 + rnd() * 220;
    ctx.save();
    ctx.translate(x, 316 + rnd() * 28);
    ctx.scale(1, 0.055);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w);
    const c = mix(hex('#a58bb4'), hex('#ffc7a2'), Math.exp(-(((x - SUN.x) / 200) ** 2)));
    g.addColorStop(0, css(c, 0.42));
    g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-w, -w, w * 2, w * 2);
    ctx.restore();
  }
  ctx.restore();
}

/** Cherry trees across the water: a dark fork under a cloud of dabs, soft with distance. */
function farCherry(ctx, rnd, x, y, h, near) {
  ctx.strokeStyle = css(mix(hex('#241a36'), hex('#4a2838'), near));
  ctx.lineCap = 'round';
  for (const [dx, w] of [[-0.2, 0.05], [0.02, 0.07], [0.24, 0.045]]) {
    ctx.lineWidth = h * w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx * h * 0.1, y - h * 0.3, x + dx * h * 1.2, y - h * 0.5);
    ctx.stroke();
  }
  const puffs = Array.from({ length: 9 }, () => {
    const a = rnd() * 7;
    const q = Math.sqrt(rnd());
    return { x: x + Math.cos(a) * q * h * 0.52, y: y - h * 0.66 + Math.sin(a) * q * h * 0.25, r: h * (0.15 + rnd() * 0.1) };
  }).sort((a, b) => a.y - b.y);
  const tones = [hex('#4b2f5a'), hex('#8a5480'), hex('#c98199'), hex('#f3b9bb')];
  for (const p of puffs)
    for (let k = 0; k < 120; k++) {
      const a = rnd() * 7;
      const q = Math.sqrt(rnd());
      const up = -Math.sin(a) * q;
      const side = Math.cos(a) * q * Math.sign(SUN.x - x);
      const v = clamp(0.3 + up * 0.32 + side * 0.22 * near + (k / 120) * 0.28 + (rnd() - 0.5) * 0.36);
      const c = mix(ramp(tones.map((t, i) => [i / 3, t]), v), hex('#ffc090'), near * v * 0.35);
      ctx.fillStyle = css(c, 0.85);
      ctx.beginPath();
      const r = h * (0.012 + rnd() * 0.018) + 0.35;
      ctx.ellipse(p.x + Math.cos(a) * q * p.r, p.y + Math.sin(a) * q * p.r * 0.8, r * 1.25, r, rnd() * 3, 0, 7);
      ctx.fill();
    }
}

function paintFarShore(ctx, noise, rnd) {
  ctx.save();
  ctx.scale(SS, SS);
  const land = (top, a, b) => {
    const g = ctx.createLinearGradient(0, SHORE - 16, 0, SHORE + 1);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-4, SHORE);
    for (let x = -4; x <= W + 4; x += 3) ctx.lineTo(x, Math.min(SHORE, top(x)));
    ctx.lineTo(W + 4, SHORE);
    ctx.fill();
  };
  // The shore opens under the bridge, where the pond runs on towards the light.
  const gap = (x) => smooth(66, 40, Math.abs(x - BRIDGE)) * 16;
  land((x) => SHORE - 4 - 11 * fbm(noise, x * 0.03, 3, 4) + gap(x), '#3a3350', '#1b1c36');
  const trees = [];
  for (let i = 0; i < 26; i++) {
    const x = rnd() * W;
    if (Math.abs(x - BRIDGE) < 78) continue;
    trees.push({ x, h: 22 + 20 * smooth(260, 420, x) + rnd() * 16 + 18 * smooth(560, 640, x) });
  }
  for (const [x, h] of [[414, 60], [388, 44], [604, 72], [638, 58], [352, 34]]) trees.push({ x, h });
  trees.sort((a, b) => a.h - b.h);
  for (const t of trees) farCherry(ctx, rnd, t.x, SHORE - 5, t.h, Math.exp(-(((t.x - SUN.x) / 190) ** 2)));
  mist(ctx, SHORE - 6, 22, hex('#b28aa6'), 0.26);
  // Rough grass on the waterline.
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * W;
    if (gap(x) > 5) continue;
    const near = Math.exp(-(((x - SUN.x) / 170) ** 2));
    ctx.strokeStyle = css(mix(hex('#232544'), mix(hex('#5b4a5c'), hex('#c98a5c'), near), rnd() * 0.8), 0.9);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    const y = SHORE - rnd() * 6;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 2.4, y - 2 - rnd() * 3.5);
    ctx.stroke();
  }
  ctx.restore();
}

function paintBridge(ctx, rnd) {
  const cx = BRIDGE;
  const half = 84;
  const deck = (x) => SHORE - 7 - 23 * (1 - ((x - cx) / half) ** 2);
  ctx.save();
  ctx.scale(SS, SS);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const curve = (dy, x0 = cx - half, x1 = cx + half) => {
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 2) ctx.lineTo(x, deck(x) + dy);
  };
  const line = (dy, w, c, x0, x1) => {
    curve(dy, x0, x1);
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.stroke();
  };
  const post = (x, y0, y1, w, dark, lit) => {
    ctx.fillStyle = dark;
    ctx.fillRect(x - w / 2, y0, w, y1 - y0);
    ctx.fillStyle = lit;
    ctx.fillRect(x + w * 0.16, y0, w * 0.34, y1 - y0);
  };
  // The far railing shows over the deck, a little higher and paler.
  for (let x = cx - half + 6; x <= cx + half - 4; x += 19) post(x + 5, deck(x + 5) - 17, deck(x + 5) - 1, 1.5, '#5a3340', '#96594c');
  line(-17, 1.5, '#7a4646', cx - half + 5);
  // Piles that stand in the water.
  for (const x of [cx - 40, cx - 36, cx + 36, cx + 40]) post(x, deck(x) + 4, SHORE + 3, 3, '#2a1826', '#6b3a38');
  curve(0);
  for (let x = cx + half; x >= cx - half; x -= 2) ctx.lineTo(x, deck(x) + 8 - 2.6 * (1 - ((x - cx) / half) ** 2));
  ctx.closePath();
  const g = ctx.createLinearGradient(0, SHORE - 32, 0, SHORE);
  g.addColorStop(0, '#6e3d36');
  g.addColorStop(1, '#331c2c');
  ctx.fillStyle = g;
  ctx.fill();
  // Plank ends along the edge of the deck.
  for (let x = cx - half; x < cx + half; x += 3.4) {
    ctx.fillStyle = css(mix(hex('#7a4538'), hex('#d08a5c'), rnd()));
    ctx.fillRect(x, deck(x) - 1.2, 2.7, 2.6);
  }
  line(-1.6, 0.9, '#f0ae7c');
  line(5.2, 0.8, 'rgba(24,12,26,.6)');
  for (let x = cx - half + 2; x <= cx + half; x += 20.4) {
    post(x, deck(x) - 18, deck(x) + 3, 3.1, '#3d2029', '#b56c4a');
    ctx.fillStyle = '#e79f6c';
    ctx.fillRect(x - 2.1, deck(x) - 19.4, 4.2, 1.8);
  }
  line(-14.6, 2.6, '#4a2830');
  line(-15.6, 1, '#f2b081');
  line(-8, 1.5, '#4a2830');
  line(-8.6, 0.6, '#c57f58');
  ctx.restore();
}

// ---- water ---------------------------------------------------------------------------

function paintPond(ctx, noise) {
  const w = W * SS;
  const src = ctx.getImageData(0, 0, w, SHORE * SS).data;
  const sample = (x, y, out) => {
    const px = clamp(x * SS, 0, w - 2);
    const py = clamp(y * SS, 0, SHORE * SS - 2);
    const xi = px | 0;
    const yi = py | 0;
    const fx = px - xi;
    const fy = py - yi;
    const i = (yi * w + xi) * 4;
    for (let k = 0; k < 3; k++) out[k] = lerp(lerp(src[i + k], src[i + 4 + k], fx), lerp(src[i + w * 4 + k], src[i + w * 4 + 4 + k], fx), fy);
    return out;
  };
  const at = [0, 0, 0];
  pixels(ctx, (x, y) => {
    const d = y - SHORE;
    const near = d / (H - SHORE);
    // Rows of ripples get longer and further apart towards the viewer.
    const u = x / (14 + 70 * near);
    const v = 15 * Math.log(d + 9);
    const n = fbm(noise, u, v, 4, 0.55) - 0.5;
    const slow = noise(x * 0.006 + 9, v * 0.18) - 0.5;
    const strength = 0.45 + 1.2 * smooth(-0.15, 0.3, slow);
    const dx = n * lerp(2, 20, near) * strength;
    const dy = n * lerp(3, 46, near) * strength;
    sample(x + dx, SHORE - 1 - d * 0.92 - dy, at);
    let c = mix(at, hex('#141b40'), 0.16 + 0.42 * near);
    const path = Math.exp(-(((x - SUN.x + 12) / (34 + 46 * near)) ** 2));
    c = mix(c, hex('#ff9f7c'), path * (0.1 + 0.55 * smooth(-0.06, 0.26, n)) * (1 - 0.35 * near));
    const crest = smooth(0.1, 0.34, n) * strength;
    const glow = Math.exp(-(((x - SUN.x) / (90 + 90 * near)) ** 2));
    c = mix(c, mix(hex('#8d7db4'), hex('#ffb184'), glow), crest * (0.2 + 0.22 * glow));
    c = mix(c, hex('#0c1230'), smooth(0.08, 0.34, -n) * 0.3 * strength);
    // A thin dark line where the water meets the land.
    return mix(c, hex('#141430'), 0.55 * smooth(3, 0, d));
  }, SHORE, H);
}

/** Petals that have already landed: scattered rafts, flat with distance. */
function paintFloating(ctx, rnd) {
  ctx.save();
  ctx.scale(SS, SS);
  const drifts = Array.from({ length: 17 }, () => ({ x: rnd() * 640, v: rnd() ** 0.8, n: 20 + rnd() * 46 }));
  for (const d of drifts) {
    const spread = 26 + d.v * 70;
    for (let i = 0; i < d.n; i++) {
      const along = (rnd() + rnd() + rnd() - 1.5) * spread;
      const v = clamp(d.v + (rnd() + rnd() - 1) * 0.09 + along * 0.0004);
      const r = 0.6 + v * 1.7 * (0.6 + rnd() * 0.6);
      const x = d.x + along;
      const y = SHORE + 6 + v * 122;
      ctx.fillStyle = 'rgba(12,14,40,.4)';
      ctx.beginPath();
      ctx.ellipse(x, y + r * 0.45, r * 1.3, r * 0.5, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = css(mix(hex('#a8698f'), hex('#ffd9dc'), rnd()), 0.95);
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.3, r * 0.52, (rnd() - 0.5) * 0.5, 0, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---- the near bank -------------------------------------------------------------------

/** Where the near bank begins: it rises from the bottom edge to the right. */
const bankTop = (x) => 486 - 62 * smooth(470, 720, x) - 14 * smooth(700, 800, x) + 3 * Math.sin(x * 0.05);

function paintBank(ctx, noise, rnd) {
  pixels(ctx, (x, y) => {
    const depth = y - bankTop(x) - (fbm(noise, x * 0.12, 5, 3) - 0.5) * 5;
    if (depth < -0.5) return null;
    const n = fbm(noise, x * 0.05, y * 0.12, 5);
    const c = mix(hex('#12172a'), hex('#33373f'), clamp(n * 0.9 + 0.25 - depth * 0.006));
    return [...c, clamp(depth + 0.5)];
  }, 390, H);
  for (const s of [
    { x: 520, y: 474, rx: 25, ry: 13, seed: 4 }, { x: 556, y: 464, rx: 19, ry: 12, seed: 9 }, { x: 588, y: 459, rx: 26, ry: 15, seed: 15 },
    { x: 497, y: 481, rx: 14, ry: 8, seed: 22 }, { x: 668, y: 440, rx: 20, ry: 12, seed: 31 },
  ]) stone(ctx, noise, s);
  ctx.save();
  ctx.scale(SS, SS);
  grass(ctx, rnd, 3600, bankTop, 500, 810);
  // Fallen petals lie thickest under the tree.
  for (let i = 0; i < 520; i++) {
    const x = 520 + (1 - rnd() ** 1.5) * 280;
    const y = bankTop(x) + 3 + rnd() * (H - bankTop(x));
    if (y > H + 2) continue;
    const r = 0.9 + ((y - 400) / 80) * 1.1;
    const lamp = Math.exp(-(((x - LANTERN.x) / 64) ** 2 + ((y - LANTERN.y - 6) / 28) ** 2));
    ctx.fillStyle = css(mix(mix(hex('#5d3c60'), hex('#dd9fb4'), rnd() ** 1.3), hex('#ffcf96'), lamp * 0.6), 0.92);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.25, r * 0.7, rnd() * 3, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

/** Blades of grass from the line `top` down, the nearest ones tallest. */
function grass(ctx, rnd, count, top, x0, x1) {
  ctx.lineCap = 'round';
  const blades = Array.from({ length: count }, () => {
    const x = x0 + rnd() * (x1 - x0);
    return { x, y: top(x) + 1 + rnd() ** 1.2 * (H + 8 - top(x)) };
  }).sort((a, b) => a.y - b.y);
  for (const b of blades) {
    const depth = (b.y - bankTop(b.x)) / 60;
    const lamp = Math.exp(-(((b.x - LANTERN.x) / 58) ** 2 + ((b.y - LANTERN.y - 6) / 26) ** 2));
    const edge = smooth(0.25, 0, depth) * smooth(800, 560, b.x);
    let c = mix(hex('#131b2b'), hex('#4a5f4e'), rnd() ** 1.5);
    c = mix(c, hex('#c98f6a'), edge * rnd() * 0.6);
    c = mix(c, hex('#ffb35c'), lamp * (0.3 + rnd() * 0.5));
    const tall = 5 + depth * 7 + rnd() * 6;
    const lean = (rnd() - 0.6) * tall * 0.8;
    ctx.strokeStyle = css(c, 0.95);
    ctx.lineWidth = 0.6 + depth * 0.5;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y + 2);
    ctx.quadraticCurveTo(b.x, b.y - tall * 0.6, b.x + lean, b.y - tall);
    ctx.stroke();
  }
}

/** Dark reeds in the near left corner, slightly out of focus, for depth. */
function paintReeds(canvas, ctx, rnd) {
  const near = canvas(W * SS, H * SS);
  near.scale(SS, SS);
  near.lineCap = 'round';
  for (let i = 0; i < 64; i++) {
    const x = -14 + rnd() ** 1.5 * 190;
    const tall = (34 + rnd() * 62) * smooth(230, 20, x);
    const lean = (rnd() - 0.32) * tall * 0.65;
    near.fillStyle = css(mix(hex('#0b1024'), hex('#2f3658'), rnd()));
    near.beginPath();
    near.moveTo(x - 2.4, H + 4);
    near.quadraticCurveTo(x - 1.6, H - tall * 0.6, x + lean, H - tall);
    near.quadraticCurveTo(x + 2, H - tall * 0.5, x + 2.6, H + 4);
    near.fill();
  }
  ctx.save();
  ctx.filter = 'blur(1.6px)';
  ctx.drawImage(near.canvas, 0, 0);
  ctx.restore();
}

/** A weathered rock, shaded per pixel: light from the lamp and the low sun, moss on top. */
function stone(ctx, noise, s) {
  pixels(ctx, (x, y) => {
    if (Math.abs(x - s.x) > s.rx * 1.3) return null;
    const u = (x - s.x) / s.rx;
    const v = (y - s.y) / s.ry;
    const wob = 1 + (fbm(noise, u * 1.4 + s.seed, v * 1.4 + s.seed, 3) - 0.5) * 0.5;
    const q = Math.hypot(u, v) / wob;
    if (q > 1.04) return null;
    const bump = (dx, dy) => fbm(noise, (u + dx) * 3 + s.seed * 3, (v + dy) * 2.2, 4);
    const nx = u * 0.9 + (bump(0.05, 0) - bump(-0.05, 0)) * 5;
    const ny = v * 0.9 + (bump(0, 0.05) - bump(0, -0.05)) * 4;
    const sun = clamp(0.25 - ny * 0.75 - nx * 0.12);
    let c = mix(hex('#141629'), hex('#77708f'), sun);
    c = mix(c, hex('#3f5140'), smooth(0.1, -0.7, ny) * smooth(0.42, 0.6, bump(0.6, 0.6)) * 0.7);
    const lamp = Math.exp(-(((x - LANTERN.x) / 70) ** 2)) * clamp(Math.sign(LANTERN.x - s.x) * nx + 0.15 - ny * 0.4);
    c = mix(c, hex('#ff9f52'), lamp * 0.7);
    return [...c, clamp((1.02 - q) * s.ry * 0.8)];
  }, s.y - s.ry * 1.3, s.y + s.ry * 1.3);
}

/** A stone garden lantern with a small flame behind its window. */
function paintLantern(ctx, noise) {
  const { x, y } = LANTERN;
  ctx.save();
  ctx.scale(SS, SS);
  const block = (pts, light = 1) => {
    ctx.beginPath();
    for (const [px, py] of pts) ctx.lineTo(x + px, y + py);
    ctx.closePath();
    const g = ctx.createLinearGradient(x - 18, 0, x + 18, 0);
    g.addColorStop(0, css(mix(hex('#23233a'), hex('#a98a90'), 0.62 * light)));
    g.addColorStop(0.4, css(mix(hex('#23233a'), hex('#7d748c'), 0.5 * light)));
    g.addColorStop(1, '#1d1d33');
    ctx.fillStyle = g;
    ctx.fill();
  };
  pool(ctx, x, y - 48, 86, 74, hex('#ff9238'), 0.34, 0.4);
  pool(ctx, x, y + 6, 74, 17, hex('#ff9a44'), 0.36, 0.5);
  block([[-15, 8], [-13, -2], [13, -2], [15, 8]], 0.8);
  block([[-9, -2], [-6, -8], [6, -8], [9, -2]]);
  block([[-5, -7], [-4.4, -34], [4.4, -34], [5, -7]]);
  block([[-6, -33], [-12, -39], [12, -39], [6, -33]], 1.1);
  block([[-9.5, -39], [-9.5, -61], [9.5, -61], [9.5, -39]], 0.7);
  const g = ctx.createRadialGradient(x, y - 48, 1, x, y - 50, 12);
  g.addColorStop(0, '#fff3c4');
  g.addColorStop(0.45, '#ffc163');
  g.addColorStop(1, '#d9691f');
  ctx.fillStyle = g;
  ctx.fillRect(x - 5.6, y - 58, 11.2, 16);
  ctx.fillStyle = '#2b1f2c';
  ctx.fillRect(x - 0.6, y - 58, 1.2, 16);
  ctx.fillRect(x - 5.6, y - 50.6, 11.2, 1.1);
  // The roof: curved eaves and a round finial.
  ctx.beginPath();
  ctx.moveTo(x - 20, y - 60);
  ctx.quadraticCurveTo(x - 8, y - 64, x - 3, y - 74);
  ctx.lineTo(x + 3, y - 74);
  ctx.quadraticCurveTo(x + 8, y - 64, x + 20, y - 60);
  ctx.quadraticCurveTo(x, y - 56.5, x - 20, y - 60);
  const roof = ctx.createLinearGradient(x - 20, y - 74, x + 16, y - 58);
  roof.addColorStop(0, '#a08c9c');
  roof.addColorStop(0.5, '#5b5470');
  roof.addColorStop(1, '#22213a');
  ctx.fillStyle = roof;
  ctx.fill();
  ctx.fillStyle = '#6a607c';
  ctx.beginPath();
  ctx.ellipse(x, y - 77, 3.2, 4.2, 0, 0, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,90,.75)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x - 17, y - 59.4);
  ctx.quadraticCurveTo(x, y - 56.4, x + 17, y - 59.4);
  ctx.stroke();
  ctx.restore();
  // Pitted stone: noise darkens and lightens only the lantern's own pixels.
  pixels(ctx, (px, py, under) => {
    const dx = Math.abs(px - x);
    const top = y - py;
    const wide = top > 58 ? lerp(20, 3, (top - 59) / 16) : top > 38 ? 9.5 : top > 8 ? 5 : 14;
    if (dx > wide || (dx < 6 && top > 41 && top < 59)) return null;
    const n = fbm(noise, px * 0.5, py * 0.5, 3) - 0.5;
    return under.map((v) => v * (1 + n * 0.7));
  }, y - 76, y + 8);
}

// ---- the tree ------------------------------------------------------------------------

/** Flowers drawn large and stamped small: [sky light, sunset light][shade to light][variant]. */
function flowerStamps(canvas, rnd) {
  const SIZE = 44;
  const TONES = 10;
  const scales = [
    ['#351b3f', '#6d335f', '#b45c86', '#ea97b0', '#fdccd6', '#fff4f2'],
    ['#4a2244', '#8c4460', '#cf7482', '#f7a596', '#ffcdb0', '#fff0d8'],
  ].map((list) => list.map((c, i) => [[0, 0.18, 0.38, 0.6, 0.8, 1][i], hex(c)]));
  return scales.map((petals) => Array.from({ length: TONES }, (_, ti) =>
    Array.from({ length: 5 }, () => {
      const tone = ti / (TONES - 1);
      const ctx = canvas(SIZE, SIZE);
      ctx.translate(SIZE / 2, SIZE / 2);
      ctx.rotate(rnd() * 7);
      ctx.scale(1, 0.72 + rnd() * 0.28);
      for (let p = 0; p < 5; p++) {
        ctx.save();
        ctx.rotate((p * Math.PI * 2) / 5 + (rnd() - 0.5) * 0.2);
        const own = clamp(tone + (rnd() - 0.5) * 0.16);
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 21);
        g.addColorStop(0, css(ramp(petals, own * 0.45)));
        g.addColorStop(0.35, css(ramp(petals, own * 0.82)));
        g.addColorStop(1, css(ramp(petals, clamp(own * 1.08))));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-13, -5, -11, -20, -3, -20.5);
        ctx.lineTo(0, -17.5);
        ctx.lineTo(3, -20.5);
        ctx.bezierCurveTo(11, -20, 13, -5, 0, 0);
        ctx.fill();
        ctx.strokeStyle = css(ramp(petals, own * 0.55), 0.5);
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = css(mix(hex('#7a3050'), hex('#ffd27e'), tone));
      for (let k = 0; k < 7; k++) {
        const a = rnd() * 7;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 5, Math.sin(a) * 5, 1.5, 0, 7);
        ctx.fill();
      }
      return ctx.canvas;
    }),
  ));
}

/** Points along a smooth curve through `pts`, about `step` apart, with direction and width. */
function spline(pts, w0, w1, step = 2) {
  const out = [];
  const p = [pts[0], ...pts, pts[pts.length - 1]];
  const total = pts.length - 1;
  for (let i = 0; i < total; i++) {
    const [a, b, c, d] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
    const n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const at = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push({ x: at(0), y: at(1), w: lerp(w0, w1, ((i + t) / total) ** 0.8) });
    }
  }
  out.push({ x: pts[total][0], y: pts[total][1], w: w1 });
  out.forEach((q, i) => {
    const a = out[Math.max(0, i - 1)];
    const b = out[Math.min(out.length - 1, i + 1)];
    q.a = Math.atan2(b.y - a.y, b.x - a.x);
  });
  return out;
}

function paintTree(ctx, noise, rnd, flowers) {
  const limbs = [];
  const tufts = [];
  const twig = (x, y, a, len, w, level) => {
    const bend = (rnd() - 0.5) * 0.9;
    const pts = [[x, y]];
    let px = x;
    let py = y;
    let dir = a;
    for (let i = 0; i < 4; i++) {
      dir += bend * 0.3 + (rnd() - 0.5) * 0.3 + Math.cos(dir) * 0.05;
      px += Math.cos(dir) * (len / 4);
      py += Math.sin(dir) * (len / 4);
      pts.push([px, py]);
    }
    const s = spline(pts, w, Math.max(0.5, w * 0.35));
    limbs.push(s);
    const from = level === 0 ? 0.3 : 0.12;
    for (let t = from; t <= 1; t += 13 / len) {
      const q = s[Math.min(s.length - 1, Math.round(t * (s.length - 1)))];
      tufts.push({ x: q.x + (rnd() - 0.5) * 12, y: q.y + (rnd() - 0.5) * 10, r: 6 + rnd() * 11 });
    }
    if (level < 2)
      for (let k = 0; k < 2 + (rnd() * 2 | 0); k++) {
        const q = s[Math.round((0.25 + rnd() * 0.65) * (s.length - 1))];
        twig(q.x, q.y, q.a + (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.7), len * (0.45 + rnd() * 0.25), q.w * 0.7, level + 1);
      }
  };
  const limb = (pts, w0, w1, every, len, start = 0) => {
    const s = spline(pts, w0, w1);
    limbs.unshift(s);
    let side = 1;
    for (let i = Math.round(start / 2); i < s.length; i += Math.round((every * (0.7 + rnd() * 0.6)) / 2)) {
      side = -side;
      const q = s[i];
      twig(q.x, q.y, q.a + side * (0.45 + rnd() * 0.6), len * (0.7 + rnd() * 0.6), Math.min(3.4, q.w * 0.5), 0);
    }
    const end = s[s.length - 1];
    twig(end.x, end.y, end.a, len, w1, 0);
  };
  // One long limb over the top edge, two that hang in front of the evening sky, and two
  // that leave the frame on the right.
  limb([[716, 190], [660, 118], [566, 58], [440, 24], [300, 14], [150, 0], [10, 12]], 21, 3, 21, 38, 90);
  limb([[700, 160], [690, 90], [640, 30], [600, -20]], 15, 7, 34, 42, 40);
  limb([[722, 200], [664, 168], [612, 152], [574, 160]], 10, 2, 26, 34, 40);
  limb([[728, 180], [752, 90], [790, 30], [820, -10]], 17, 7, 28, 48, 40);
  limb([[738, 236], [770, 190], [812, 170]], 11, 6, 22, 44, 20);
  limbs.unshift(spline([[754, 470], [745, 400], [750, 330], [732, 262], [716, 186]], 50, 23));
  // Roots spread from the foot of the trunk into the grass.
  for (const [x, y, w] of [[694, 474, 20], [722, 486, 24], [790, 484, 24], [812, 468, 19]])
    limbs.push(spline([[752 + (x - 752) * 0.16, 420], [752 + (x - 752) * 0.42, 453], [x, y]], w, 5));

  ctx.save();
  ctx.scale(SS, SS);
  tufts.sort(() => rnd() - 0.5);
  const back = tufts.filter((_, i) => i % 3 === 0);
  const front = tufts.filter((_, i) => i % 3 !== 0);
  for (const t of back) tuft(ctx, noise, rnd, flowers, { ...t, x: t.x + 4, y: t.y - 5, r: t.r * 1.15 }, -0.3);
  drawLimbs(ctx, noise, rnd, limbs);
  front.sort((a, b) => a.y - b.y);
  for (const t of front) tuft(ctx, noise, rnd, flowers, t, 0);
  grass(ctx, rnd, 900, (x) => 459 + 5 * Math.sin(x * 0.09) - 8 * smooth(740, 800, x), 684, 812);
  ctx.restore();
}

function drawLimbs(ctx, noise, rnd, limbs) {
  ctx.lineCap = 'round';
  for (const s of limbs) {
    ctx.fillStyle = '#1c1226';
    for (const q of s) {
      const w = q.w * (1 + (fbm(noise, q.x * 0.06, q.y * 0.06, 2) - 0.5) * 0.35);
      ctx.beginPath();
      ctx.arc(q.x, q.y, w / 2, 0, 7);
      ctx.fill();
    }
    if (s[0].w < 3) continue;
    // Bark: short strokes that run along the limb, warm on the side that faces the low sun.
    const n = s.length * Math.min(26, s[0].w * 1.1);
    for (let i = 0; i < n; i++) {
      const at = (rnd() * (s.length - 1)) | 0;
      const q = s[at];
      const u = rnd() * 2 - 1;
      const nx = -Math.sin(q.a);
      const ny = Math.cos(q.a);
      const x = q.x + nx * u * q.w * 0.46;
      const y = q.y + ny * u * q.w * 0.46;
      const toSun = Math.hypot(SUN.x - x, SUN.y - y);
      const face = clamp(((nx * u * (SUN.x - x) + ny * u * (SUN.y - y)) / toSun) * 0.9 + 0.1);
      const sky = clamp(-(ny * u)) * 0.35;
      const lamp = Math.exp(-Math.hypot((x - LANTERN.x) / 120, (y - LANTERN.y + 50) / 80)) * clamp(-nx * u + 0.2);
      const rough = fbm(noise, x * 0.25, y * 0.08, 3);
      let c = mix(hex('#1a1024'), hex('#5a3f58'), clamp(sky + rough * 0.45));
      c = mix(c, hex('#d98668'), face ** 1.6 * (0.35 + rough * 0.7));
      c = mix(c, hex('#ff9c50'), lamp * 0.55 * rough * 1.6);
      if (rnd() < 0.26) c = hex('#120a1a');
      const len = (2 + rnd() * 7) * Math.min(1, q.w / 12);
      ctx.strokeStyle = css(c, 0.75);
      ctx.lineWidth = 0.5 + rnd() * Math.min(1.5, q.w * 0.07);
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(q.a) * len, y - Math.sin(q.a) * len);
      ctx.lineTo(x + Math.cos(q.a) * len, y + Math.sin(q.a) * len);
      ctx.stroke();
    }
  }
}

/**
 * A tuft of flowers: shaded ones first, then lighter ones on the sides that catch the light.
 * Most sit close together and a few stand out from the edge, so the outline stays loose.
 */
function tuft(ctx, noise, rnd, flowers, t, shift) {
  const toSun = Math.hypot(SUN.x - t.x, SUN.y - t.y);
  const lx = (SUN.x - t.x) / toSun;
  const ly = (SUN.y - t.y) / toSun;
  const warmth = Math.exp(-toSun / 260);
  const n = Math.round(t.r * t.r * 0.27) + 10;
  // Whole boughs lie in light or in shade, which gives the crown its shape.
  const patch = fbm(noise, t.x * 0.014 + 5, t.y * 0.021, 3) - 0.5;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 7;
    const layer = i / n;
    const q = Math.sqrt(rnd()) * (rnd() < 0.12 ? 1.4 : 1) * (1.06 - 0.22 * layer);
    const u = Math.cos(a) * q;
    const v = Math.sin(a) * q;
    const facing = u * lx + v * ly;
    const lit = clamp(0.17 + 0.42 * layer - v * 0.24 + facing * 0.38 * warmth + patch * 1.25 + (rnd() - 0.5) * 0.3 + shift);
    const warm = facing * warmth * 1.9 + (rnd() - 0.5) * 0.3 > 0.34 ? 1 : 0;
    const set = flowers[warm][Math.round(lit * (flowers[warm].length - 1))];
    const size = (4.4 + rnd() ** 2 * 5.6) * (0.8 + 0.32 * layer);
    ctx.drawImage(set[(rnd() * set.length) | 0], t.x + u * t.r - size / 2, t.y + v * t.r * 0.85 - size / 2, size, size);
  }
}

// ---- moving parts --------------------------------------------------------------------

/** A thin bright line on water, soft at both ends. */
function streakMask(w, h) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = Math.abs((x - (w - 1) / 2) / (w / 2));
      const v = Math.abs((y - (h - 1) / 2) / (h / 2));
      data[y * w + x] = Math.round(255 * (1 - u * u) ** 2 * Math.max(0, 1 - v ** 1.6 / (1.05 - u * u * 0.8)));
    }
  return { width: w, height: h, data };
}

/** Two rings that spread from one point and fade: starts and ends empty, so it can repeat. */
function ringMask(w, h, f) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot((x - (w - 1) / 2) / (w / 2), (y - (h - 1) / 2) / (h / 2));
      let v = 0;
      for (const lag of [0, 0.16]) {
        const age = (f - lag) / 0.8;
        if (age <= 0 || age >= 1) continue;
        const r = 0.94 * age ** 0.8;
        const wide = 0.05 + 0.05 * age;
        v = Math.max(v, Math.exp(-(((d - r) / wide) ** 2)) * smooth(0, 0.12, age) * (1 - age) ** 1.2 * (lag ? 0.6 : 1));
      }
      data[y * w + x] = Math.round(255 * v * smooth(1, 0.9, d));
    }
  return { width: w, height: h, data };
}

/**
 * One petal at one moment of its tumble. It turns about its own length once per loop while it
 * rocks from side to side, so the outline opens and closes and the two faces alternate.
 */
function petalFrame(canvas, size, f, tone, seed) {
  const K = 4;
  const ctx = canvas(size * K, size * K);
  const a = f * Math.PI * 2;
  const rock = seed * 1.9 + Math.sin(a) * 0.7;
  const open = Math.cos(a + seed);
  const squash = Math.sign(open || 1) * Math.max(0.16, Math.abs(open));
  const R = (size * K) / 2;
  ctx.translate(R + Math.sin(a) * R * 0.12, R);
  ctx.rotate(rock);
  ctx.transform(1, 0.25 * Math.sin(a), 0, squash, 0, 0);
  const face = 0.5 + 0.5 * open;
  const light = mix(hex('#b9738f'), hex('#fff0ee'), clamp(tone * (0.62 + 0.42 * face)));
  const deep = mix(hex('#7c4569'), hex('#ee9fb6'), clamp(tone * (0.55 + 0.45 * face)));
  const g = ctx.createLinearGradient(-R * 0.8, 0, R * 0.8, 0);
  g.addColorStop(0, css(deep));
  g.addColorStop(0.45, css(light));
  g.addColorStop(1, css(mix(light, [255, 246, 244], 0.3)));
  ctx.fillStyle = g;
  const r = R * 0.84;
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.bezierCurveTo(-r * 0.4, -r * 0.86, r * 0.72, -r * 0.8, r * 0.98, -r * 0.24);
  ctx.lineTo(r * 0.76, 0);
  ctx.lineTo(r * 0.98, r * 0.24);
  ctx.bezierCurveTo(r * 0.72, r * 0.8, -r * 0.4, r * 0.86, -r, 0);
  ctx.fill();
  const out = canvas(size, size);
  out.imageSmoothingQuality = 'high';
  out.drawImage(ctx.canvas, 0, 0, size, size);
  return out.getImageData(0, 0, size, size);
}

/** A few petals that float together. */
function raftFrame(canvas, rnd) {
  const K = 4;
  const ctx = canvas(44 * K, 14 * K);
  ctx.scale(K, K);
  for (let i = 0; i < 9; i++) {
    const x = 6 + rnd() * 32;
    const y = 4 + rnd() * 6;
    ctx.fillStyle = 'rgba(12,14,40,.45)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 3.2, 1.3, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = css(mix(hex('#d391aa'), hex('#ffe6e4'), rnd()));
    ctx.beginPath();
    ctx.ellipse(x, y, 3, 1.3, (rnd() - 0.5) * 0.7, 0, 7);
    ctx.fill();
  }
  const out = canvas(44, 14);
  out.imageSmoothingQuality = 'high';
  out.drawImage(ctx.canvas, 0, 0, 44, 14);
  return out.getImageData(0, 0, 44, 14);
}
