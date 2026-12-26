// A summer meadow just after sunset. The last glow sits low behind a tree line, mist lies on
// the far grass, and tall grass and wildflowers stand dark in front. A big oak frames the left
// side; the dusky sky to its right is left calm for text.
import { W, H, SS, clamp, smooth, hex, mix, css, ramp, makeNoise, fbm, pixels, pool, finish } from '../../lib/paint.mjs';

const GLOW = { x: 560, y: 300 };
const FIELD = 306;
const TAU = Math.PI * 2;

export default async function fireflies({ canvas, random }) {
  const noise = makeNoise(random(204));
  const ctx = canvas(W * SS, H * SS);
  paintSky(ctx, noise, random(5));
  ctx.save();
  ctx.scale(SS, SS);
  paintHills(ctx, noise);
  paintTreeLine(ctx, noise, random(61));
  ctx.restore();
  paintMist(ctx, noise, { top: 262, bottom: 330, middle: 306, thick: 17, strength: 0.62, seed: 2 });
  paintField(ctx, noise, random(33));
  ctx.save();
  ctx.scale(SS, SS);
  paintOak(ctx, random(77));
  ctx.restore();
  paintMist(ctx, noise, { top: 318, bottom: 400, middle: 350, thick: 20, strength: 0.3, seed: 8 });
  paintNear(canvas, ctx, noise, random(18));
  const image = finish(canvas, ctx, random(3), 1.3);

  const s = random(41);
  const stars = [];
  while (stars.length < 20) {
    const x = 8 + s() * 784;
    const y = 6 + s() ** 1.4 * 170;
    // None in front of the oak, and few where the text goes.
    const inText = x > 316 && x < 760 && y > 12;
    if (Math.hypot((x - 130) / 200, (y - 160) / 142) > 1 && (!inText || s() < 0.2)) stars.push({ x, y, color: stars.length % 3, phase: (s() * 256) | 0 });
  }
  // Fireflies that sit in the grass and pulse in place.
  const resting = Array.from({ length: 20 }, () => ({ x: 20 + s() * 760, y: 372 + s() * 84, color: 0, phase: (s() * 256) | 0 }));

  return {
    id: 'fireflies',
    name: 'Firefly meadow',
    theme: 'nature',
    description: 'Fireflies glow and wander over a misty summer meadow as the last light fades.',
    fps: 20,
    background: { image },
    text: { x: 536, y: 124, align: 'center', color: '#fff4e2', shadow: 150 },
    assets: {
      stars: { kind: 'points', points: stars },
      resting: { kind: 'points', points: resting },
      star: { kind: 'mask', frames: [starMask(4)] },
      far: { kind: 'sprite', frames: [firefly(4.6, 1)] },
      farther: { kind: 'sprite', frames: [firefly(3.2, 0.8)] },
      mid: { kind: 'sprite', frames: [firefly(11, 1.4)] },
      midSmall: { kind: 'sprite', frames: [firefly(8, 1.15)] },
      near: { kind: 'sprite', frames: [firefly(18, 2)] },
      lace: { kind: 'sprite', frames: swayFrames(canvas, 44, 128, 16, 5, drawLace) },
      spire: { kind: 'sprite', frames: swayFrames(canvas, 34, 120, 16, 4, drawSpire) },
    },
    layers: [
      { type: 'lights', points: 'stars', asset: 'star', blend: 'add', mode: 'twinkle', periodMs: 5200, alpha: [16, 180], colors: ['#ffffff', '#cfd8ff', '#ffe2c4'] },
      { type: 'particles', asset: ['far', 'farther'], count: 62, region: [170, 282, 624, 62], vx: [-4, 4], vy: [-3, 1.5], swayPx: 5, swayMs: 5200, lifeMs: 4600, alpha: [120, 230], blend: 'add' },
      { type: 'particles', asset: ['far', 'farther'], count: 13, region: [24, 150, 220, 150], vx: [-3, 3], vy: [-3, 1], swayPx: 4, swayMs: 4700, lifeMs: 5200, alpha: [110, 220], blend: 'add' },
      { type: 'particles', asset: ['mid', 'midSmall'], count: 30, region: [10, 306, 780, 112], vx: [-9, 9], vy: [-7, 2], swayPx: 9, swayMs: 5600, lifeMs: 5400, alpha: [150, 250], blend: 'add' },
      { type: 'lights', points: 'resting', asset: 'midSmall', blend: 'add', mode: 'twinkle', periodMs: 5000, alpha: [0, 170] },
      { type: 'sprite', asset: 'lace', from: [596, 352], frameMs: 290 },
      { type: 'sprite', asset: 'spire', from: [226, 360], frameMs: 250 },
      { type: 'particles', asset: 'near', count: 7, region: [20, 270, 760, 150], vx: [-14, 14], vy: [-9, 3], swayPx: 14, swayMs: 6400, lifeMs: 6800, alpha: [190, 255], blend: 'add' },
    ],
  };
}

const css3 = (c, a = 1) => css(c.map((v) => clamp(v, 0, 255)), a);

// ---- sky -------------------------------------------------------------------------------

/** The sky from the zenith (0) to the horizon (1), away from the glow and through it. */
const COOL = [[0, hex('#070b22')], [0.3, hex('#101a40')], [0.6, hex('#25305e')], [0.82, hex('#4a4672')], [1, hex('#76607c')]];
const WARM = [[0, hex('#0a0f2a')], [0.3, hex('#19214a')], [0.55, hex('#3a3564')], [0.74, hex('#7a4c70')], [0.88, hex('#cf7558')], [0.96, hex('#f5a660')], [1, hex('#ffd08a')]];

function paintSky(ctx, noise, rnd) {
  pixels(ctx, (x, y) => {
    const t = clamp(y / 304);
    const side = Math.exp(-(((x - GLOW.x) / 330) ** 2));
    let c = mix(ramp(COOL, t), ramp(WARM, t), 0.18 + 0.82 * side);
    // Long thin clouds, lit from below where they lie near the glow.
    const drift = fbm(noise, x * 0.0045 + 3, y * 0.03 + x * 0.002, 5, 0.55);
    const wisp = fbm(noise, x * 0.012 + 30, y * 0.085 + x * 0.006, 4, 0.55);
    const cloud = smooth(0.5, 0.74, drift * 0.68 + wisp * 0.34) * smooth(70, 190, y) * smooth(306, 262, y);
    const under = fbm(noise, x * 0.0045 + 3, (y + 7) * 0.03 + x * 0.002, 5, 0.55);
    const edge = clamp((drift - under) * 9 + 0.4);
    const body = mix(hex('#2a2a52'), hex('#6e4668'), side * smooth(120, 260, y));
    const rim = mix(hex('#6a5a86'), hex('#ffa870'), side * smooth(110, 230, y));
    c = mix(c, mix(body, rim, edge), cloud * 0.72);
    return c;
  }, 0, 320);
  for (let i = 0; i < 230; i++) {
    const x = rnd() * W;
    const y = rnd() ** 1.5 * 200;
    const a = (0.2 + 0.7 * rnd() ** 4) * smooth(215, 60, y) * (x > 300 && x < 770 && y > 10 ? 0.55 : 1);
    ctx.fillStyle = `rgba(226,232,255,${a})`;
    ctx.beginPath();
    ctx.arc(x * SS, y * SS, (0.35 + rnd() ** 5 * 0.7) * SS, 0, 7);
    ctx.fill();
  }
  pool(ctx, GLOW.x * SS, GLOW.y * SS, 330 * SS, 90 * SS, [255, 150, 80], 0.42, 0.6);
}

function paintHills(ctx, noise) {
  for (const [base, rise, color, warm, seed] of [[282, 34, '#5b4c70', '#c8745e', 3], [292, 26, '#403c60', '#8d5560', 9]]) {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, color);
    g.addColorStop(GLOW.x / W, warm);
    g.addColorStop(1, color);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, FIELD + 20);
    for (let x = 0; x <= W; x += 2) ctx.lineTo(x, base - rise * (fbm(noise, x * 0.006 + seed, seed, 4) - 0.32) * 1.6);
    ctx.lineTo(W, FIELD + 20);
    ctx.fill();
  }
}

/** A round tree far away: a heap of small leaf clumps, warm where the glow gets through. */
function farTree(ctx, rnd, x, base, h, wide) {
  const near = Math.exp(-(((x - GLOW.x) / 190) ** 2));
  const dark = mix(hex('#121a30'), hex('#2a1c30'), near);
  const lit = mix(hex('#2c3350'), hex('#7a4444'), near);
  ctx.fillStyle = css3(dark);
  ctx.fillRect(x - h * 0.025, base - h * 0.4, h * 0.05, h * 0.42);
  const heaps = Array.from({ length: 9 }, (_, i) => {
    const a = i * 2.4;
    const d = Math.sqrt(i / 9);
    return [x + Math.cos(a) * d * wide * 0.34, base - h * 0.62 + Math.sin(a) * d * h * 0.27, wide * (0.2 + rnd() * 0.1)];
  });
  for (const [hx, hy, r] of heaps)
    for (let i = 0; i < 46; i++) {
      const a = rnd() * TAU;
      const d = Math.sqrt(rnd()) * r;
      const px = hx + Math.cos(a) * d;
      const py = hy + Math.sin(a) * d * 0.86;
      const toGlow = Math.sign(GLOW.x - x) * Math.cos(a) * 0.5 + 0.3;
      ctx.fillStyle = css3(mix(dark, lit, clamp(toGlow * (d / r) * rnd() * 1.3)));
      ctx.beginPath();
      ctx.ellipse(px, py, 0.8 + rnd() * 1.5, 0.6 + rnd() * 1, rnd() * 3, 0, 7);
      ctx.fill();
    }
}

function farPine(ctx, rnd, x, base, h) {
  const near = Math.exp(-(((x - GLOW.x) / 190) ** 2));
  ctx.fillStyle = css3(mix(hex('#0f172c'), hex('#25192c'), near));
  ctx.beginPath();
  ctx.moveTo(x, base - h);
  const tiers = 9 + ((h / 6) | 0);
  const side = (dir) => {
    for (let k = 1; k <= tiers; k++) {
      const i = dir > 0 ? k : tiers + 1 - k;
      const t = i / tiers;
      const y = base - h + h * t * 0.95;
      const r = h * 0.19 * t ** 0.85 * (0.75 + rnd() * 0.45);
      if (dir > 0) ctx.lineTo(x + r, y), ctx.lineTo(x + r * 0.42, y - h * 0.012);
      else ctx.lineTo(x - r * 0.42, y - h * 0.012), ctx.lineTo(x - r, y);
    }
  };
  side(1);
  ctx.lineTo(x + 0.8, base);
  ctx.lineTo(x - 0.8, base);
  side(-1);
  ctx.fill();
}

function paintTreeLine(ctx, noise, rnd) {
  const list = [];
  for (let x = -10; x < W + 14; x += 7 + rnd() * 9) {
    const mass = fbm(noise, x * 0.013 + 6, 4, 3);
    // Lower in front of the glow, so the brightest sky stays open.
    const dip = 1 - 0.5 * Math.exp(-(((x - GLOW.x) / 95) ** 2));
    list.push([x, (20 + mass * 62) * dip * (0.8 + rnd() * 0.4), rnd()]);
  }
  for (const [x, h, kind] of list.sort((a, b) => b[1] - a[1])) {
    if (kind < 0.36) farPine(ctx, rnd, x, FIELD + 4, h * 1.12);
    else farTree(ctx, rnd, x, FIELD + 4, h, h * (0.85 + rnd() * 0.4));
  }
  // Undergrowth closes the gaps at the foot of the trees.
  for (let i = 0; i < 7000; i++) {
    const x = rnd() * W;
    const y = FIELD + 5 - rnd() ** 1.5 * 17;
    ctx.fillStyle = css3(mix(hex('#10182c'), hex('#2c1f30'), Math.exp(-(((x - GLOW.x) / 170) ** 2)) * rnd()));
    ctx.beginPath();
    ctx.ellipse(x, y, 1 + rnd() * 2, 0.8 + rnd() * 1.3, rnd() * 3, 0, 7);
    ctx.fill();
  }
}

function paintMist(ctx, noise, { top, bottom, middle, thick, strength, seed }) {
  pixels(ctx, (x, y) => {
    const wave = (fbm(noise, x * 0.006 + seed, seed, 3) - 0.5) * thick * 1.6;
    const layer = Math.exp(-(((y - middle - wave) / thick) ** 2));
    const rag = fbm(noise, x * 0.009 + seed * 3, y * 0.05 + seed, 5, 0.55);
    const a = layer * smooth(0.26, 0.72, rag) * strength * smooth(top, top + 14, y) * smooth(bottom, bottom - 14, y);
    if (a < 0.004) return null;
    const warm = Math.exp(-(((x - GLOW.x) / 220) ** 2));
    return [...mix(hex('#7f86ac'), hex('#f0b08e'), warm * 0.85), a];
  }, top, bottom);
}

// ---- meadow ----------------------------------------------------------------------------

/** One blade of grass: a thin curved wedge from its root to its tip. */
function blade(ctx, x, y, h, lean, wide, color) {
  const tx = x + lean;
  const ty = y - h;
  const mx = x + lean * 0.22;
  const my = y - h * 0.62;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - wide / 2, y);
  ctx.quadraticCurveTo(mx - wide * 0.42, my, tx, ty);
  ctx.quadraticCurveTo(mx + wide * 0.42, my, x + wide / 2, y);
  ctx.fill();
}

const BROOK = { top: 325, bottom: 478 };

/** How far inside the brook a point is, in pixels; negative on the banks. */
function inBrook(noise, x, y) {
  if (y < BROOK.top || y > BROOK.bottom) return -99;
  const s = (y - BROOK.top) / (BROOK.bottom - BROOK.top);
  const middle = 596 - 128 * s + 46 * Math.sin(s * 6.2);
  const half = 8 + 62 * s ** 1.1 + 88 * Math.exp(-(((y - 332) / 6) ** 2)) * smooth(BROOK.top, BROOK.top + 4, y);
  return half - Math.abs(x - middle) + (noise(x * 0.07, y * 0.3) - 0.5) * (6 + 10 * s);
}

/** Still water: the sky upside down, streaked by ripples, dark under the far bank. */
function brookColor(noise, x, y) {
  const s = (y - BROOK.top) / (BROOK.bottom - BROOK.top);
  const streak = fbm(noise, x * 0.02, y * 0.55, 3);
  const t = clamp(1 - s * 0.72 + (streak - 0.5) * 0.22);
  const c = mix(ramp(COOL, t), ramp(WARM, t), 0.3 + 0.7 * Math.exp(-(((x - GLOW.x) / 230) ** 2)));
  const dusk = mix(c, hex('#4a4a68'), smooth(0.1, 0.75, s) * 0.5);
  return mix(mix(dusk, [255, 214, 170], smooth(0.62, 0.78, streak) * 0.22 * (1 - s)), hex('#241c30'), smooth(0.05, 0, s) * 0.8);
}

function paintField(ctx, noise, rnd) {
  const ground = [[0, hex('#5c5a72')], [0.12, hex('#44505e')], [0.35, hex('#263a42')], [0.7, hex('#14242c')], [1, hex('#0b141c')]];
  const shade = (x, y) => {
    const t = clamp((y - FIELD) / (H - FIELD));
    const warm = Math.exp(-(((x - GLOW.x) / (130 + t * 160)) ** 2)) * (1 - t) ** 1.6;
    return mix(ramp(ground, t), hex('#b07a62'), warm * 0.62);
  };
  pixels(ctx, (x, y) => {
    const edge = FIELD + (fbm(noise, x * 0.01, 7, 3) - 0.5) * 8;
    if (y < edge) return null;
    const t = clamp((y - FIELD) / (H - FIELD));
    const patch = fbm(noise, x * 0.012 / (0.3 + t), y * 0.05 / (0.3 + t), 4);
    const land = mix(shade(x, y), [6, 12, 20], (0.62 - patch) * 0.6);
    const wet = inBrook(noise, x, y);
    // A dark wet lip runs along the banks.
    const c = wet > -4 ? mix(mix(land, [8, 12, 20], smooth(-4, 0, wet) * 0.7), brookColor(noise, x, y), smooth(0, 2, wet)) : land;
    return [...c, smooth(edge, edge + 3, y)];
  }, FIELD - 8);
  ctx.save();
  ctx.scale(SS, SS);
  for (let y = FIELD + 2; y < 452; y += 0.7 + (y - FIELD) * 0.035) {
    const t = (y - FIELD) / (H - FIELD);
    const size = 2.4 + t * 40;
    const count = Math.round(W / (0.8 + t * 3.4));
    for (let i = 0; i < count; i++) {
      const x = rnd() * W;
      if (inBrook(noise, x, y) > -1) continue;
      const clump = fbm(noise, x * 0.014 / (0.3 + t), y * 0.03, 3);
      const h = size * (0.45 + rnd() * 0.75) * (0.55 + clump * 0.9);
      const near = shade(x, y - h * 0.7);
      const bright = rnd() ** 2;
      const glow = Math.exp(-(((x - GLOW.x) / 260) ** 2)) * (1 - t * 0.55);
      const c = mix(mix(near, [8, 16, 22], 0.42 * rnd()), mix(hex('#7c93a0'), hex('#e8a67c'), glow), bright * (0.12 + 0.3 * glow));
      blade(ctx, x, y + 1, h, (rnd() - 0.42) * h * 0.55, 0.35 + t * 1.7, css3(c, 0.9));
    }
    // Wildflowers grow in drifts; from here they are only points of dim colour.
    for (let i = 0; i < 26 * (1 - t * 0.5); i++) {
      const x = rnd() * W;
      const kind = fbm(noise, x * 0.011 + 50, y * 0.02 / (0.25 + t), 3);
      if (kind < 0.52 || inBrook(noise, x, y) > -3) continue;
      const tint = noise(x * 0.012 + 80, y * 0.02) > 0.5 ? hex('#b9b4d2') : rnd() < 0.5 ? hex('#a486c0') : hex('#d0a25c');
      const r = 0.45 + t * 2.1;
      const fy = y - size * (0.5 + rnd() * 0.5);
      ctx.fillStyle = css3(mix(shade(x, fy), tint, 0.62), 0.9);
      ctx.beginPath();
      ctx.ellipse(x, fy, r * (0.8 + rnd() * 0.5), r * 0.62, 0, 0, 7);
      ctx.fill();
    }
  }
  // Sedge crowds the banks and hangs over the water.
  const sedge = [];
  while (sedge.length < 1000) {
    const x = 330 + rnd() * 420;
    const y = BROOK.top - 1 + rnd() * (BROOK.bottom - BROOK.top);
    const wet = inBrook(noise, x, y + 1);
    if (wet > -7 && wet < 1.5) sedge.push([x, y]);
  }
  for (const [x, y] of sedge.sort((a, b) => a[1] - b[1])) {
    const t = (y - FIELD) / (H - FIELD);
    const h = (3 + t * 15) * (0.5 + rnd() * 0.8);
    const lit = rnd() ** 2 * Math.exp(-(((x - GLOW.x) / 200) ** 2));
    blade(ctx, x, y + 1, h, (rnd() - 0.45) * h * 0.7, 0.5 + t * 1.8, css3(mix(mix(shade(x, y), [10, 16, 24], 0.5), hex('#d8987a'), lit * 0.5), 0.92));
  }
  ctx.restore();
}

/** The oak: limbs that fork down to twigs, then thousands of leaves in three depths. */
function paintOak(ctx, rnd) {
  const twigs = [];
  const bark = hex('#0d101e');
  const limb = (x, y, a, len, r, level) => {
    const steps = 5;
    let [cx, cy, ca] = [x, y, a];
    for (let k = 0; k < steps; k++) {
      const nx = cx + Math.sin(ca) * (len / steps);
      const ny = cy - Math.cos(ca) * (len / steps);
      const w = r * (1 - 0.09 * k);
      ctx.strokeStyle = css3(bark);
      ctx.lineCap = 'round';
      ctx.lineWidth = w * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      if (w > 1.6) {
        // Afterglow along the side of the wood that faces it.
        ctx.strokeStyle = `rgba(190,120,110,${0.2 * clamp(Math.cos(ca) + 0.2)})`;
        ctx.lineWidth = Math.min(1.2, w * 0.2);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ca) * w * 0.8, cy + Math.sin(ca) * w * 0.8);
        ctx.lineTo(nx + Math.cos(ca) * w * 0.74, ny + Math.sin(ca) * w * 0.74);
        ctx.stroke();
      }
      [cx, cy] = [nx, ny];
      ca += (rnd() - 0.5) * 0.34;
      if (level < 3 && k > 0 && rnd() < 0.55) limb(cx, cy, ca + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), len * 0.62, r * 0.46, level + 1);
      if (level >= 2) twigs.push([cx, cy]);
    }
    if (level < 5) for (const turn of [-1, 1]) limb(cx, cy, ca + turn * (0.24 + rnd() * 0.36), len * 0.74, r * 0.62, level + 1);
  };
  // Roots flare into the grass.
  ctx.fillStyle = css3(bark);
  ctx.beginPath();
  ctx.moveTo(70, 352);
  ctx.bezierCurveTo(92, 340, 93, 316, 94, 268);
  ctx.lineTo(118, 268);
  ctx.bezierCurveTo(119, 316, 122, 340, 146, 352);
  ctx.fill();
  for (let i = 0; i < 520; i++) {
    const x = 108 + (rnd() + rnd() - 1) * 66;
    const lit = rnd() ** 2;
    blade(ctx, x, 345 + rnd() * 17, 7 + rnd() * 13, (rnd() - 0.45) * 8, 1 + rnd() * 0.7, css3(mix(hex('#101c26'), hex('#3c5058'), lit), 0.95));
  }
  limb(106, 274, 0.02, 44, 12, 0);
  limb(100, 266, -0.85, 66, 7.5, 1);
  limb(112, 262, 0.95, 70, 7.5, 1);
  limb(114, 250, 0.55, 74, 7, 1);
  limb(98, 246, -0.4, 72, 7, 1);
  const mid = { x: 104, y: 146 };
  for (const [share, tone, spread, size] of [[0.45, 0.32, 12, 2.5], [0.9, 0.12, 10, 2.3], [1.1, 0, 9, 2.1]])
    for (const [x, y] of twigs) {
      const count = Math.round(7.4 * share * (0.6 + rnd() * 0.8));
      for (let i = 0; i < count; i++) {
        const a = rnd() * TAU;
        const d = Math.sqrt(rnd()) * spread;
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d * 0.8;
        // Leaves on the rim that faces the glow pick up a little rose.
        const out = clamp(((px - mid.x) * 0.8 + (py - mid.y) * 0.55) / 120);
        const c = mix(mix(hex('#0a121e'), hex('#33385c'), tone), hex('#a8646a'), out ** 1.4 * rnd() ** 3 * 0.6);
        ctx.fillStyle = css3(c);
        ctx.beginPath();
        ctx.ellipse(px, py, size * (0.5 + rnd() * 0.6), size * (0.28 + rnd() * 0.26), rnd() * 3.2, 0, 7);
        ctx.fill();
      }
    }
}

// ---- in front --------------------------------------------------------------------------

const INK = hex('#070c14');
const RIM = hex('#c98a70');

/** A stem that bends towards its tip. Returns the tip and the direction it points. */
function stem(ctx, x, y, h, lean, wide, color = css3(INK)) {
  const tx = x + lean;
  const ty = y - h;
  ctx.strokeStyle = color;
  ctx.lineWidth = wide;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + lean * 0.15, y - h * 0.6, tx, ty);
  ctx.stroke();
  return { x: tx, y: ty, a: Math.atan2(lean * 0.85, h * 0.4) };
}

/** Queen Anne's lace: ribs that open like an umbrella, with a cloud of tiny flowers on top. */
function drawLace(ctx, x, y, h, lean, k = 1, seed = 1) {
  const tip = stem(ctx, x, y, h, lean, 1.3 * k);
  blade(ctx, x + lean * 0.1, y - h * 0.4, h * 0.2, 9 * k, 1.6 * k, css3(INK));
  blade(ctx, x + lean * 0.03, y - h * 0.24, h * 0.18, -10 * k, 1.7 * k, css3(INK));
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(tip.a * 0.6);
  const ribs = 11;
  for (let i = 0; i < ribs; i++) {
    const u = (i / (ribs - 1)) * 2 - 1;
    const ex = u * 15 * k;
    const ey = -(9 - 4.6 * u * u) * k;
    ctx.strokeStyle = css3(INK);
    ctx.lineWidth = 0.6 * k;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(ex * 0.45, ey * 0.35, ex, ey);
    ctx.stroke();
    for (let q = 0; q < 13; q++) {
      const w = Math.sin(i * 12.9 + q * 78.2 + seed) * 43758.5;
      const r = w - Math.floor(w);
      const v = Math.sin(i * 39.3 + q * 11.1 + seed) * 24634.6;
      const r2 = v - Math.floor(v);
      ctx.fillStyle = css3(mix(hex('#2b3046'), hex('#a898ac'), r2 * 0.75 + (q > 7 ? 0.2 : 0)));
      ctx.beginPath();
      ctx.arc(ex + (r - 0.5) * 5.2 * k, ey - (q / 13) * 2.6 * k + r2 * 1.2 * k, (0.45 + r2 * 0.45) * k, 0, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** A lupine: whorls of small buds that get smaller up the spike. */
function drawSpire(ctx, x, y, h, lean, k = 1, seed = 1) {
  stem(ctx, x, y, h, lean, 1.5 * k);
  const rows = 14;
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const v = 0.5 + t * 0.5;
    const px = x + lean * (0.3 * v * (1 - v) + v * v);
    const py = y - h * (1.2 * v * (1 - v) + v * v);
    const half = (4.9 * (1 - t ** 1.8) + 0.8) * k;
    const size = (1.75 - t * 0.85) * k;
    for (const u of [-0.45, 0.4, -1, 1]) {
      const wob = Math.sin(i * 7.7 + u * 5 + seed);
      const bx = px + u * half + wob * 0.4 * k;
      const by = py - Math.abs(u) * 1.1 * k + (u > 0 ? 1.1 * k : 0);
      ctx.fillStyle = css3(mix(hex('#191733'), hex('#5c4a80'), 0.45 + u * 0.25 + wob * 0.2));
      ctx.beginPath();
      ctx.ellipse(bx, by, size * 1.25, size * 0.85, -u * 0.6, 0, 7);
      ctx.fill();
      // The banner petal of each bud catches the glow.
      ctx.fillStyle = css3(mix(hex('#6d5a98'), hex('#d49ab0'), clamp(0.4 + u * 0.5)), 0.75);
      ctx.beginPath();
      ctx.ellipse(bx + u * size * 0.5, by - size * 0.45, size * 0.62, size * 0.34, -u * 0.6, 0, 7);
      ctx.fill();
    }
  }
  for (const [at, dir] of [[0.12, 1], [0.2, -1], [0.3, 1]])
    for (let f = -2; f <= 2; f++) blade(ctx, x + lean * at * 0.3, y - h * at, (9 - Math.abs(f)) * k, (dir * 7 + f * 4) * k, 1.9 * k, css3(INK));
}

function drawDaisy(ctx, x, y, h, lean, k, tilt) {
  const tip = stem(ctx, x, y, h, lean, 1.2 * k);
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(tip.a * 0.5 + tilt * 0.4);
  const petal = (a, dark) => {
    const [px, py] = [Math.cos(a), Math.sin(a) * 0.42];
    ctx.fillStyle = css3(dark ? hex('#4c4c68') : mix(hex('#66647e'), hex('#c2a09a'), clamp(0.5 + px * 0.5)));
    ctx.beginPath();
    ctx.ellipse(px * 5.4 * k, py * 5.4 * k - 0.6 * k, 3.6 * k, 1.15 * k, Math.atan2(py, px), 0, 7);
    ctx.fill();
  };
  for (let i = 0; i < 15; i++) if (Math.sin((i / 15) * TAU) < 0) petal((i / 15) * TAU, true);
  for (let i = 0; i < 15; i++) if (Math.sin((i / 15) * TAU) >= 0) petal((i / 15) * TAU, false);
  ctx.fillStyle = '#5a4028';
  ctx.beginPath();
  ctx.ellipse(0, -1.4 * k, 2.6 * k, 1.7 * k, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#a87440';
  ctx.beginPath();
  ctx.ellipse(0.5 * k, -1.9 * k, 1.8 * k, 0.9 * k, 0, 0, 7);
  ctx.fill();
  ctx.restore();
}

/** A slim grass head that nods, with fine bristles lit from behind. */
function drawSeed(ctx, x, y, h, lean, k, rnd) {
  const tip = stem(ctx, x, y, h, lean, 0.8 * k);
  let [px, py, a] = [tip.x, tip.y, tip.a];
  const turn = Math.sign(lean || 1) * 0.045;
  for (let i = 0; i < 15; i++) {
    const thick = Math.sin(((i + 1) / 16) * Math.PI) ** 0.6 * k;
    for (const side of [-1, 1]) {
      const b = a + side * 0.42;
      ctx.strokeStyle = css3(mix(hex('#4a4a60'), RIM, side > 0 ? 0.75 : 0.2), 0.55);
      ctx.lineWidth = 0.3 * k;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.sin(b) * 6 * k, py - Math.cos(b) * 6 * k);
      ctx.stroke();
      ctx.fillStyle = css3(mix(hex('#10141f'), RIM, side > 0 ? 0.1 + rnd() * 0.32 : rnd() * 0.08));
      ctx.beginPath();
      ctx.ellipse(px + Math.sin(b) * 1.1 * thick, py - Math.cos(b) * 1.1 * thick, 0.62 * thick, 1.6 * thick, b, 0, 7);
      ctx.fill();
    }
    px += Math.sin(a) * 1.55 * k;
    py -= Math.cos(a) * 1.55 * k;
    a += turn;
  }
}

function paintNear(canvas, ctx, noise, rnd) {
  // The grass in front stands tall at the sides and opens in the middle.
  const rise = (x) => 40 + 74 * smooth(0.25, 1, Math.abs(x - 430) / 430) + 34 * (fbm(noise, x * 0.012 + 70, 3, 3) - 0.5);
  ctx.save();
  ctx.scale(SS, SS);
  for (const [layer, tone, count] of [[0, 0.62, 900], [1, 0.36, 760], [2, 0.12, 560]]) {
    const base = mix(INK, hex('#2a4048'), tone);
    for (let i = 0; i < count; i++) {
      const x = -20 + rnd() * (W + 40);
      const h = rise(x) * (1.18 - layer * 0.16) * (0.42 + rnd() ** 1.4 * 0.95);
      const lean = (rnd() - 0.4) * h * 0.55;
      const wide = 1.5 + rnd() * 2.2 + layer * 0.5;
      blade(ctx, x, H + 6, h + 6, lean, wide, css3(mix(base, hex('#33505a'), rnd() ** 3 * 0.5)));
      // A thread of last light down the side that faces the glow.
      if (rnd() < 0.34) {
        const glow = Math.exp(-(((x - GLOW.x) / 340) ** 2));
        ctx.strokeStyle = css3(mix(hex('#5d7a92'), RIM, glow), 0.16 + 0.3 * rnd());
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(x + lean * 0.2, H - h * 0.55);
        ctx.quadraticCurveTo(x + lean * 0.42, H - h * 0.8, x + lean, H - h);
        ctx.stroke();
      }
    }
    const plants = [
      () => { for (const [x, h, l, k] of [[36, 150, 8, 1.15], [742, 158, -10, 1.2], [690, 118, 7, 0.95], [168, 112, -6, 0.9]]) drawLace(ctx, x, H, h, l, k, x); },
      () => {
        for (const [x, h, l, k] of [[78, 138, 6, 1.15], [102, 112, 9, 1], [776, 128, -5, 1.1], [662, 96, 5, 0.9], [318, 84, 5, 0.85], [204, 92, -4, 0.9]]) drawSpire(ctx, x, H, h, l, k, x);
        for (let i = 0; i < 26; i++) {
          const x = rnd() * W;
          drawSeed(ctx, x, H, rise(x) * (1.1 + rnd() * 0.45), (rnd() - 0.35) * 26, 0.85 + rnd() * 0.3, rnd);
        }
      },
      () => { for (const [x, h, l, k] of [[136, 92, 8, 1.15], [14, 104, 7, 1.2], [280, 62, -7, 0.95], [384, 54, 6, 0.9], [402, 44, -5, 0.8], [520, 60, 7, 0.95], [566, 72, -6, 1], [716, 90, -8, 1.15], [632, 62, 6, 0.95], [786, 84, -6, 1.1], [462, 48, 5, 0.85]]) drawDaisy(ctx, x, H, h, l, k, (rnd() - 0.5) * 1.2); },
    ];
    plants[layer]();
  }
  ctx.restore();
  // A few blades almost against the lens, out of focus.
  const blur = canvas(W * SS, H * SS);
  blur.filter = `blur(${3.4 * SS}px)`;
  blur.scale(SS, SS);
  for (const [x, h, lean, wide] of [[-8, 170, 40, 17], [22, 120, -20, 15], [60, 80, 30, 14], [808, 165, -40, 17], [778, 112, 22, 15], [736, 74, -26, 14], [420, 34, 16, 13], [250, 40, -14, 12], [560, 38, 18, 13]])
    blade(blur, x, H + 20, h + 20, lean, wide, 'rgba(4,8,14,0.94)');
  ctx.drawImage(blur.canvas, 0, 0);
  pixels(ctx, (x, y, under) => {
    const k = 1 - 0.42 * smooth(0.6, 1.15, Math.hypot((x - 470) / 560, (y - 250) / 330)) - 0.16 * smooth(440, 480, y);
    return [under[0] * k, under[1] * k, under[2] * k];
  });
}

/** One plant rocking in a light wind: a full swing over all frames, so it loops. */
function swayFrames(canvas, w, h, count, reach, draw) {
  return Array.from({ length: count }, (_, i) => {
    const c = canvas(w * 4, h * 4);
    c.scale(4, 4);
    draw(c, w / 2, h + 1, h - 18, 2 + Math.sin((i / count) * TAU) * reach * 0.5);
    const half = canvas(w * 2, h * 2);
    half.imageSmoothingQuality = 'high';
    half.drawImage(c.canvas, 0, 0, w * 2, h * 2);
    const out = canvas(w, h);
    out.imageSmoothingQuality = 'high';
    out.drawImage(half.canvas, 0, 0, w, h);
    return out.getImageData(0, 0, w, h);
  });
}

// ---- lights ----------------------------------------------------------------------------

/** A firefly for additive drawing: a pale hot point inside a yellow-green glow. */
function firefly(r, core) {
  const size = Math.ceil(r) * 2 + 1;
  const c = (size - 1) / 2;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      const hot = Math.exp(-((d / core) ** 2));
      const halo = (0.56 * Math.exp(-((d / (r * 0.26)) ** 2)) + 0.3 * Math.exp(-((d / (r * 0.56)) ** 2))) * smooth(r, r * 0.6, d);
      const a = clamp(hot + halo);
      const tint = mix(hex('#c4f03a'), hex('#fffbd0'), clamp(hot * 1.1));
      data.set([...tint, a * 255], (y * size + x) * 4);
    }
  return { width: size, height: size, data };
}

/** A small star with a hint of four points. */
function starMask(r) {
  const size = r * 2 + 1;
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [dx, dy] = [Math.abs(x - r), Math.abs(y - r)];
      const point = Math.exp(-dx * 2) * (1 - dy / (r + 1)) ** 2 + Math.exp(-dy * 2) * (1 - dx / (r + 1)) ** 2;
      data[y * size + x] = 255 * clamp(Math.exp(-(dx * dx + dy * dy) / 1.2) + point * 0.3);
    }
  return { width: size, height: size, data };
}
