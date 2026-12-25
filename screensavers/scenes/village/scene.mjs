// Snowy village: a moonlit valley with lit cottages, a church and a decorated tree in the
// square. The moon hangs behind the village on the right, so roofs and pines catch light on
// their right side and shadows fall forward and left. The upper left sky is left calm for text.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, ridged, pixels, pool, lampOnSnow, pine, finish } from '../../lib/paint.mjs';

const MOON = { x: 676, y: 82, r: 33 };
const WARM = hex('#ffa63d');
const AMBER = hex('#ff8a2a');

export default async function village({ canvas, masks, random }) {
  const rnd = random(1224);
  const noise = makeNoise(random(77));
  const ctx = canvas(W * SS, H * SS);

  paintSky(ctx, noise, rnd);
  paintMountains(ctx, noise);

  ctx.scale(SS, SS);
  const windows = [];
  const bulbs = [];

  // Far wooded hills, each nearer band darker and clearer.
  const farHill = (x) => 268 + 16 * Math.sin(x * 0.0085 + 0.6) + 7 * Math.sin(x * 0.021 + 2) - 14 * smooth(520, 800, x);
  snow(ctx, noise, { crest: farHill, stops: [[0, hex('#5877ad')], [40, hex('#3a578c')], [110, hex('#2c4576')]], relief: 0.5, scale: 1.7, rim: 0.25 });
  forest(ctx, random(5), farHill, { count: 240, h: [9, 19], depth: 26, needle: hex('#27406b'), deep: hex('#1b2f56'), lit: hex('#7d9ccf'), shade: hex('#41618f') });
  haze(ctx, 262, 330, hex('#5f82bd'), 0.3);

  const midHill = (x) => 306 + 13 * Math.sin(x * 0.0105 + 3.4) + 5 * Math.sin(x * 0.027) - 10 * smooth(300, 0, x);
  snow(ctx, noise, { crest: midHill, stops: [[0, hex('#6f92cb')], [30, hex('#46689f')], [120, hex('#2a4577')]], relief: 0.7, scale: 1.3, rim: 0.4 });
  forest(ctx, random(9), midHill, { count: 95, h: [17, 38], depth: 16, needle: hex('#1c3358'), deep: hex('#0f1f3e'), lit: hex('#92b1e2'), shade: hex('#3d5c90'), skip: (x) => x > 215 && x < 520 && rnd() < 0.75 });
  haze(ctx, 306, 372, hex('#5b7fbd'), 0.22);

  // The village green, warmed by its own windows.
  const green = (x) => 338 + 7 * Math.sin(x * 0.009 + 1.2) + 4 * Math.sin(x * 0.023 + 4) + 12 * smooth(260, 0, x);
  snow(ctx, noise, { crest: green, stops: [[0, hex('#7c9fd8')], [26, hex('#5478b4')], [80, hex('#3a5c97')], [150, hex('#213c6e')]], relief: 1, scale: 1, rim: 0.5, lane: true });

  const things = [];
  const chimneys = [];
  const add = (y, draw) => things.push([y, draw]);
  const house = (x, y, s, o) => {
    const mid = x + (o.flip ? -1 : 1) * o.side * 0.45 * s;
    lampOnSnow(ctx, mid, y + 3 * s, 100 * s, 20 * s, 0.62);
    add(y, () => cottage(ctx, x, y, s, { rnd, windows, chimneys, ...o }));
  };
  house(66, 352, 0.56, { side: 44, wall: '#33231f' });
  house(768, 350, 0.5, { side: 40, wall: '#3a2621', flip: true });
  house(470, 351, 0.66, { side: 48, wall: '#41291f' });
  house(296, 370, 1.02, { side: 54, wall: '#3b2620', flip: true, wreath: true });
  house(126, 398, 1.42, { side: 60, wall: '#472c21', wreath: true });
  house(740, 408, 1.38, { side: 60, wall: '#3e2822', flip: true, wreath: true });
  lampOnSnow(ctx, 600, 371, 105, 17, 0.6);
  add(368, () => church(ctx, 570, 368, 1.2, { windows, rnd }));
  const P = { needle: hex('#1c3b49'), deep: hex('#081426'), lit: hex('#d3e3ff'), shade: hex('#3f609a') };
  for (const [x, y, h] of [
    [22, 356, 56], [104, 352, 50], [200, 352, 70], [218, 356, 50], [352, 354, 66], [372, 351, 44], [528, 354, 74], [512, 351, 48],
    [668, 356, 74], [690, 354, 50], [796, 356, 70], [52, 392, 92], [262, 392, 46], [604, 398, 42],
  ]) add(y, () => (shadow(ctx, x, y, h * 0.3), pine(ctx, rnd, x, y, h, P)));

  // Strings of lights run from the eaves to lamp posts either side of the tree.
  lampOnSnow(ctx, 420, 424, 190, 38, 0.8);
  add(417, () => {
    for (const [a, b, sag] of [[[252, 352], [340, 356], 14], [[340, 356], [502, 356], 26], [[502, 356], [622, 362], 17]]) string(ctx, a, b, sag, bulbs);
    for (const x of [340, 502]) post(ctx, x, 418, 62);
  });
  add(426, () => christmasTree(ctx, rnd, 420, 426, 142, bulbs));
  add(428, () => snowman(ctx, 548, 433, 1.05));
  things.sort((a, b) => a[0] - b[0]).forEach(([, draw]) => draw());
  for (const c of chimneys) plume(ctx, c.x, c.y, c.s);

  foreground(ctx, noise, rnd);

  // Vignette: the corners fall away so the lit green holds the eye.
  const v = ctx.createRadialGradient(430, 270, 250, 430, 250, 560);
  v.addColorStop(0, 'rgba(3,6,18,0)');
  v.addColorStop(1, 'rgba(3,6,18,0.62)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);

  const image = finish(canvas, ctx, random(3));

  const stars = random(41);
  const twinkles = Array.from({ length: 26 }, (_, i) => ({ x: 20 + stars() * 560, y: 12 + stars() ** 1.3 * 200, color: i % 3, phase: (stars() * 256) | 0 }));
  const phase = random(8);
  const order = windows.map((p) => ({ ...p, phase: (phase() * 256) | 0 }));

  return {
    id: 'village',
    name: 'Snowy village',
    theme: 'christmas',
    description: 'A moonlit valley with glowing cottages, a church, a lit tree and falling snow.',
    fps: 20,
    background: { image },
    text: { x: 306, y: 122, align: 'center', color: '#f4f1e6', shadow: 150 },
    assets: {
      twinkles: { kind: 'points', points: twinkles },
      bulbs: { kind: 'points', points: bulbs },
      windows: { kind: 'points', points: order },
      star: { kind: 'mask', frames: [masks.glow(3)] },
      bulb: { kind: 'mask', frames: [masks.glow(7, 0.24)] },
      pane: { kind: 'mask', frames: [masks.soft(9)] },
      puff: { kind: 'mask', frames: [masks.soft(9)] },
      far: { kind: 'mask', frames: [masks.dot(0.6)] },
      mid: { kind: 'mask', frames: [masks.dot(1.1)] },
      near: { kind: 'mask', frames: [masks.soft(4)] },
    },
    layers: [
      { type: 'lights', points: 'twinkles', asset: 'star', blend: 'add', mode: 'twinkle', periodMs: 5200, alpha: [0, 190], colors: ['#ffffff', '#cfe0ff', '#ffe9c8'] },
      { type: 'lights', points: 'windows', asset: 'pane', blend: 'add', mode: 'twinkle', periodMs: 3700, alpha: [0, 80], colors: ['#ff9a30'] },
      ...chimneys.map((c, i) => ({ type: 'particles', asset: 'puff', region: [Math.round(c.x - 1), Math.round(c.y - 22), 8, 22], count: 6, vx: [2, 4], vy: [-8, -5], lifeMs: 5200 + i * 700, alpha: [60, 96], colors: ['#a9bbdc'] })),
      { type: 'lights', points: 'bulbs', asset: 'bulb', blend: 'add', mode: 'show', periodMs: 2600, showMs: 14000, alpha: [70, 255], colors: ['#ff3b2f', '#ffb02e', '#35d46a', '#3f8cff', '#ff5fb0'] },
      { type: 'particles', asset: 'far', count: 80, vx: [-6, -2], vy: [12, 20], swayPx: 4, swayMs: 5200, alpha: [90, 160], colors: ['#c9dcff'] },
      { type: 'particles', asset: 'mid', count: 56, vx: [-10, -3], vy: [24, 38], swayPx: 8, swayMs: 6100, alpha: [130, 210], colors: ['#e4eeff'] },
      { type: 'particles', asset: 'near', count: 16, vx: [-16, -5], vy: [44, 66], swayPx: 14, swayMs: 7000, alpha: [110, 180], colors: ['#f2f7ff'] },
    ],
  };
}

function paintSky(ctx, noise, rnd) {
  const sky = [[0, hex('#050a1d')], [0.3, hex('#0a1838')], [0.62, hex('#173463')], [0.85, hex('#335a93')], [1, hex('#5a80b6')]];
  pixels(
    ctx,
    (x, y) => {
      let c = ramp(sky, y / 290);
      const dx = x - MOON.x;
      const dy = y - MOON.y;
      const d = Math.hypot(dx, dy);
      // Thin high cloud, stretched along the wind and brightest around the moon.
      const wisp = fbm(noise, x * 0.0042 + y * 0.004, y * 0.017 - x * 0.0016, 6, 0.54);
      const cloud = smooth(0.47, 0.8, wisp) * smooth(300, 120, y);
      const near = Math.exp(-d / 120);
      c = mix(c, mix(hex('#3c5a8f'), hex('#c4d6f2'), near), cloud * (0.32 + 0.45 * near));
      const halo = 0.62 * Math.exp(-(d - MOON.r) / 24) + 0.4 * Math.exp(-d / 105) + 0.17 * Math.exp(-d / 270);
      if (d > MOON.r - 1) c = c.map((v, k) => v + [150, 178, 220][k] * halo * (0.86 + 0.28 * wisp));
      return c;
    },
    0,
    340,
  );
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 430; i++) {
    const x = rnd() * W;
    const y = rnd() ** 1.25 * 260;
    const d = Math.hypot(x - MOON.x, y - MOON.y);
    const big = rnd() ** 7;
    const a = (0.2 + 0.7 * rnd()) * smooth(270, 90, y) * smooth(50, 210, d);
    ctx.fillStyle = css(mix(hex('#bcd2ff'), hex('#fff1d8'), rnd()), a);
    ctx.beginPath();
    ctx.arc(x, y, 0.4 + big * 0.85, 0, 7);
    ctx.fill();
    if (big > 0.45) pool(ctx, x, y, 6, 6, hex('#a9c6ff'), 0.4 * a);
  }
  ctx.restore();
  // The moon: a shaded disc with maria and a few bright craters.
  pixels(
    ctx,
    (x, y) => {
      const dx = (x - MOON.x) / MOON.r;
      const dy = (y - MOON.y) / MOON.r;
      const d = Math.hypot(dx, dy);
      const edge = clamp((1 - d) * MOON.r * 1.4 + 0.5);
      if (!edge) return null;
      const bulge = 1 / (0.5 + 0.5 * Math.sqrt(Math.max(0, 1 - d * d)) + 0.2);
      const maria = smooth(0.46, 0.68, fbm(noise, dx * bulge * 1.7 + 40, dy * bulge * 1.7 + 12, 4));
      const rough = fbm(noise, dx * bulge * 8 + 9, dy * bulge * 8, 3) - 0.5;
      const c = mix(hex('#fffaea'), hex('#b7bccb'), maria * 0.72);
      const lit = 0.99 - 0.2 * d ** 4 + rough * 0.12;
      return [...c.map((v) => Math.min(255, v * lit)), edge];
    },
    MOON.y - MOON.r - 2,
    MOON.y + MOON.r + 2,
  );
}

function paintMountains(ctx, noise) {
  const ranges = [
    { base: 232, amp: 50, freq: 0.0062, seed: 3, dark: hex('#274674'), lit: hex('#a9c3ec'), haze: 0.84 },
    { base: 262, amp: 46, freq: 0.0085, seed: 21, dark: hex('#1d3862'), lit: hex('#94b2e2'), haze: 0.55 },
  ];
  for (const m of ranges) {
    const crest = new Float32Array(W * SS);
    for (let i = 0; i < crest.length; i++) {
      const x = i / SS;
      const r = ridged(noise, x * m.freq + m.seed, m.seed * 1.7, 6);
      crest[i] = m.base - m.amp * (r - 0.42) * 1.9;
    }
    const height = (x, y) => {
      // Bent coordinates break up the parallel gullies that plain noise makes.
      const bend = (fbm(noise, x * 0.011 + m.seed, y * 0.014, 3) - 0.5) * 34;
      return ridged(noise, (x + bend) * 0.016 + m.seed + y * 0.005, (y + bend) * 0.017 + m.seed, 5);
    };
    pixels(
      ctx,
      (x, y) => {
        const top = crest[Math.round(x * SS)];
        const depth = y - top;
        if (depth < -0.5) return null;
        const e = 1.3;
        const slope = (height(x - e, y) - height(x + e, y)) * 7 + (height(x, y + e) - height(x, y - e)) * 2;
        const cover = smooth(0.15, -0.5, slope) * smooth(10, 90, depth);
        const light = smooth(-0.25, 1.05, 0.36 + slope * 0.72) * (1 - 0.45 * smooth(0, 90, depth));
        let c = mix(m.dark, m.lit, light);
        c = mix(c, hex('#182f55'), cover * 0.6);
        c = mix(c, hex('#4f75ae'), m.haze * smooth(-10, 80, depth));
        return [...c, clamp(depth + 0.5)];
      },
      130,
      345,
    );
  }
}

/**
 * A snowfield below `crest(x)`: colour by distance under the crest, soft drifts shaded by a
 * height field, sparkle, and a moonlit rim along the top.
 */
function snow(ctx, noise, o) {
  const top = Array.from({ length: W * SS + 1 }, (_, i) => o.crest(i / SS));
  const drift = (x, y) => fbm(noise, x * 0.0075 * o.scale + 5, y * 0.024 * o.scale + 3, 3, 0.34);
  pixels(
    ctx,
    (x, y) => {
      const depth = y - top[Math.round(x * SS)];
      if (depth < -0.5) return null;
      let c = ramp(o.stops, depth);
      const slope = (drift(x - 1.5, y) - drift(x + 1.5, y)) * 9 + (drift(x, y + 1.5) - drift(x, y - 1.5)) * 4;
      let k = slope * 1.5 * o.relief + (o.lane ? lane(x, y, noise) : 0);
      k += o.rim * Math.exp(-depth / 3.4) * (0.55 + 0.45 * smooth(0, 700, x));
      // Moonlight pools below the moon and fades to the left.
      k += 0.34 * o.relief * Math.exp(-(((x - MOON.x) / 300) ** 2)) * Math.exp(-depth / 45);
      if (noise(x * 2.1, y * 2.1) > 0.965) k += 0.16 * o.relief;
      // Highlights lean to white and hollows to deep blue, so drifts look lit, not striped.
      c = k > 0 ? mix(c, hex('#dbe8ff'), clamp(k * 0.75, 0, 0.85)) : mix(c, c.map((v) => v * 0.34), clamp(-k));
      return [...c, clamp(depth + 0.5)];
    },
    Math.min(...top) - 2,
    H,
  );
}

/** Tone added by a sled track that winds from the front of the picture to the tree. */
function lane(x, y, noise) {
  const t = clamp((y - 372) / 108);
  if (y < 372) return 0;
  const mid = 440 + 50 * Math.sin(t * 3.4 + 0.2) - 95 * t * t + (noise(x * 0.02, y * 0.08) - 0.5) * 6;
  const half = 9 + 42 * t;
  const d = (x - mid) / half;
  const rut = Math.exp(-((Math.abs(d) - 0.55) ** 2) * 90) * 0.34;
  const bank = Math.exp(-((d - 1.05) ** 2) * 26) * 0.22 - Math.exp(-((d + 1.05) ** 2) * 26) * 0.16;
  return (bank - 0.12 * smooth(1.05, 0.75, Math.abs(d)) - rut) * smooth(0.15, 0.4, t);
}

function haze(ctx, y0, y1, color, alpha) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, css(color, 0));
  g.addColorStop(0.65, css(color, alpha));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, W, y1 - y0);
}

function forest(ctx, rnd, crest, o) {
  const trees = Array.from({ length: o.count }, () => {
    const x = -10 + rnd() * (W + 20);
    const d = rnd() ** 1.4 * o.depth;
    return { x, y: crest(x) + 3 + d, h: lerp(o.h[0], o.h[1], rnd()) * (0.85 + (0.4 * d) / o.depth) };
  }).filter((t) => !o.skip?.(t.x));
  trees.sort((a, b) => a.y - b.y);
  for (const t of trees) pine(ctx, rnd, t.x, t.y, t.h, { ...o, snow: 0.7, width: 0.46 });
}

function shadow(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x - r * 0.8, y + r * 0.12);
  ctx.transform(1, -0.1, 0, 0.24, 0, 0);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.7);
  g.addColorStop(0, 'rgba(8,18,44,0.6)');
  g.addColorStop(1, 'rgba(8,18,44,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  ctx.restore();
}

function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** Where a local point lands on the panel. */
function onPanel(ctx, x, y) {
  const p = ctx.getTransform().transformPoint(new DOMPoint(x, y));
  return { x: p.x / SS, y: p.y / SS };
}

/** A lit window with glazing bars and snow on the sill. `arch` rounds the top. */
function pane(ctx, x, y, w, h, windows, arch = false) {
  const shape = (g) => {
    ctx.beginPath();
    if (arch) {
      ctx.moveTo(x - g, y + h + g);
      ctx.lineTo(x - g, y + w * 0.5);
      ctx.arc(x + w / 2, y + w * 0.5, w / 2 + g, Math.PI, 0);
      ctx.lineTo(x + w + g, y + h + g);
      ctx.closePath();
    } else ctx.rect(x - g, y - g, w + g * 2, h + g * 2);
  };
  pool(ctx, x + w / 2, y + h / 2, w * 2.3, h * 1.9, WARM, 0.5, 0.6);
  shape(1.3);
  ctx.fillStyle = '#23130d';
  ctx.fill();
  const g = ctx.createRadialGradient(x + w / 2, y + h * 0.62, 0, x + w / 2, y + h * 0.55, Math.max(w, h) * 0.75);
  g.addColorStop(0, '#fff0b8');
  g.addColorStop(0.45, '#ffc75a');
  g.addColorStop(1, '#ec7d1c');
  shape(0);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,32,12,0.85)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y);
  ctx.lineTo(x + w / 2, y + h);
  ctx.moveTo(x, y + h * 0.45);
  ctx.lineTo(x + w, y + h * 0.45);
  ctx.stroke();
  ctx.fillStyle = '#c9d8f4';
  ctx.beginPath();
  ctx.roundRect(x - 2, y + h + 0.6, w + 4, 2.1, 1);
  ctx.fill();
  windows?.push(onPanel(ctx, x + w / 2, y + h / 2));
}

/** Thick snow along a polyline: a shaded underside, then a lit top. */
function snowLine(ctx, pts, thick, lit, shade) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [color, dy, w] of [[shade, 0, thick], [lit, -thick * 0.17, thick * 0.62]]) {
    ctx.strokeStyle = css(color);
    ctx.lineWidth = w;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + dy) : ctx.moveTo(x, y + dy)));
    ctx.stroke();
  }
}

/** A snow-covered roof plane between eave (e0, e1) and ridge (r1, r0), with a heavy lip. */
function roof(ctx, rnd, e0, e1, r1, r0, bright) {
  const lit = mix(hex('#5f82bd'), hex('#dbe8ff'), bright);
  const shade = mix(hex('#2f4c80'), hex('#7898cd'), bright);
  poly(ctx, [e0, e1, r1, r0]);
  const g = ctx.createLinearGradient(0, r0[1], 0, e0[1]);
  g.addColorStop(0, css(mix(lit, [255, 255, 255], 0.25 * bright)));
  g.addColorStop(0.35, css(mix(shade, lit, 0.72)));
  g.addColorStop(0.85, css(mix(shade, lit, 0.12)));
  g.addColorStop(1, css(mix(shade, lit, 0.4)));
  ctx.fillStyle = g;
  ctx.fill();
  // Soft hollows where the snow has settled.
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 22; i++) {
    const u = rnd();
    const v = rnd();
    const x = lerp(lerp(e0[0], e1[0], u), lerp(r0[0], r1[0], u), v);
    const y = lerp(lerp(e0[1], e1[1], u), lerp(r0[1], r1[1], u), v);
    const r = 3 + rnd() * 10;
    const s = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = rnd() < 0.5 ? shade : hex('#f3f8ff');
    s.addColorStop(0, css(c, 0.2 * (0.4 + bright)));
    s.addColorStop(1, css(c, 0));
    ctx.fillStyle = s;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
  const lip = Array.from({ length: 15 }, (_, i) => [lerp(e0[0], e1[0], i / 14), lerp(e0[1], e1[1], i / 14) + (rnd() - 0.4) * 1.5]);
  snowLine(ctx, lip, 5.6, mix(shade, lit, 0.85), mix(shade, [20, 36, 74], 0.35));
  snowLine(ctx, [r0, r1], 4, mix(lit, [255, 255, 255], 0.3), lit);
  // Icicles under the eave.
  ctx.fillStyle = 'rgba(190,212,250,0.75)';
  const n = Math.round(Math.abs(e1[0] - e0[0]) / 4.5);
  for (let i = 1; i < n; i++) {
    if (rnd() < 0.35) continue;
    const x = lerp(e0[0], e1[0], (i + rnd() * 0.5) / n);
    const y = lerp(e0[1], e1[1], i / n) + 2;
    poly(ctx, [[x - 0.7, y], [x + 0.7, y], [x, y + 2.5 + rnd() * 4.5]]);
    ctx.fill();
  }
}

/** A timber cottage in three-quarter view: its gable faces us and one long side recedes. */
function cottage(ctx, x, y, s, o) {
  const { rnd, windows } = o;
  const w = 44;
  const wallH = 27;
  const rise = 27;
  const d = o.side;
  const k = 0.1;
  shadow(ctx, x + (o.flip ? -d * 0.3 : d * 0.3) * s, y, 44 * s);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(o.flip ? -s : s, s);
  const wall = hex(o.wall);
  const far = (px, py, len = d) => [px + len, py - len * k];

  // Side wall, seen at an angle.
  poly(ctx, [[w / 2, 0], far(w / 2, 0), far(w / 2, -wallH), [w / 2, -wallH]]);
  let g = ctx.createLinearGradient(w / 2, 0, w / 2 + d, 0);
  g.addColorStop(0, css(mix(wall, [10, 14, 34], 0.35)));
  g.addColorStop(1, css(mix(wall, [10, 14, 34], 0.62)));
  ctx.fillStyle = g;
  ctx.fill();
  planks(ctx, () => poly(ctx, [[w / 2, 0], far(w / 2, 0), far(w / 2, -wallH), [w / 2, -wallH]]), w / 2, d, wallH, -k);
  ctx.save();
  ctx.transform(1, -k, 0, 1, w / 2, 0);
  const n = d > 50 ? 2 : 1;
  for (let i = 0; i < n; i++) pane(ctx, (d * (i + 0.5)) / n - 5, -20, 10, 11, windows);
  ctx.restore();

  // Gable wall.
  const gable = [[-w / 2, 0], [w / 2, 0], [w / 2, -wallH], [0, -wallH - rise], [-w / 2, -wallH]];
  poly(ctx, gable);
  g = ctx.createLinearGradient(0, -wallH - rise, 0, 0);
  g.addColorStop(0, css(mix(wall, [10, 14, 34], 0.45)));
  g.addColorStop(1, css(mix(wall, [150, 84, 40], 0.28)));
  ctx.fillStyle = g;
  ctx.fill();
  planks(ctx, () => poly(ctx, gable), -w / 2, w, wallH + rise, 0);

  // Door, wreath, front windows.
  pool(ctx, 0, -14, 24, 20, WARM, 0.4, 0.6);
  ctx.fillStyle = '#5b1d17';
  ctx.beginPath();
  ctx.roundRect(-5.5, -19, 11, 19, [5, 5, 0, 0]);
  ctx.fill();
  ctx.strokeStyle = '#1c0d0a';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (o.wreath) {
    ctx.strokeStyle = '#2f7a43';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.arc(0, -12.2, 2.7, 0, 7);
    ctx.stroke();
    ctx.fillStyle = '#ff4436';
    ctx.fillRect(-0.9, -10.4, 1.8, 1.8);
  }
  pane(ctx, -18.5, -19, 9, 10.5, windows);
  pane(ctx, 9.5, -19, 9, 10.5, windows);
  pane(ctx, -3.8, -39, 7.6, 8.6, windows, true);

  // Chimney stands behind the ridge.
  const cx = d * 0.55;
  const cy = -wallH - rise - d * 0.55 * k;
  g = ctx.createLinearGradient(cx - 4, 0, cx + 6, 0);
  g.addColorStop(0, '#2b1a1a');
  g.addColorStop(1, '#6d4a45');
  ctx.fillStyle = g;
  ctx.fillRect(cx - 4, cy - 11, 9, 18);
  snowLine(ctx, [[cx - 4, cy - 12], [cx + 5, cy - 12]], 4, hex('#dce9ff'), hex('#7b98c9'));

  if (s > 0.9) o.chimneys.push({ ...onPanel(ctx, cx, cy - 13), s });

  // The far roof slope shows only as its snowy edge; the near slope faces the moon or not.
  const over = 4;
  const e0 = [w / 2 + over, -wallH + over * 1.1];
  const e1 = [w / 2 + over + d + 3, -wallH + over * 1.1 - (d + 3) * k];
  const r0 = [-0.5, -wallH - rise - 2];
  const r1 = [d + 3, -wallH - rise - 2 - (d + 3) * k];
  roof(ctx, rnd, e0, e1, r1, r0, o.flip ? 0.32 : 0.8);
  // Shadow the overhang throws on the gable, then the snow along its two edges.
  ctx.strokeStyle = 'rgba(6,8,22,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-w / 2 - 1, -wallH + 4);
  ctx.lineTo(0, -wallH - rise + 5);
  ctx.lineTo(w / 2 + 1, -wallH + 4);
  ctx.stroke();
  const left = o.flip ? 0.85 : 0.4;
  const edge = (b) => [mix(hex('#6c8dc6'), hex('#eaf2ff'), b), mix(hex('#38568c'), hex('#8aa8da'), b)];
  snowLine(ctx, [[-w / 2 - over, -wallH + over * 1.1], [0, -wallH - rise - 1]], 6, ...edge(left));
  snowLine(ctx, [[0, -wallH - rise - 1], [w / 2 + over, -wallH + over * 1.1]], 6, ...edge(1.2 - left));

  // Drifts against the walls.
  ctx.fillStyle = 'rgba(150,178,226,0.9)';
  ctx.beginPath();
  ctx.moveTo(-w / 2 - 5, 2.5);
  ctx.quadraticCurveTo(-w / 2 + 2, -5, -7, 0.6);
  ctx.lineTo(7, 0.6);
  ctx.quadraticCurveTo(w / 2 - 4, -4.5, w / 2 + 3, -1.5);
  ctx.quadraticCurveTo(w / 2 + d * 0.5, -d * 0.5 * k - 5, w / 2 + d + 4, -d * k + 0.5);
  ctx.lineTo(w / 2 + d, -d * k + 3);
  ctx.quadraticCurveTo(w / 2, 5, -w / 2 - 5, 2.5);
  ctx.fill();
  pool(ctx, 0, 3, 34, 8, AMBER, 0.6, 0.7);
  ctx.restore();
}

function planks(ctx, clip, x, w, h, k) {
  ctx.save();
  clip();
  ctx.clip();
  ctx.strokeStyle = 'rgba(8,6,14,0.42)';
  ctx.lineWidth = 0.6;
  for (let y = 0; y > -h; y -= 3.1) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + w * k);
    ctx.stroke();
  }
  ctx.restore();
}

/** A small stone church: square tower and spire in front, nave running back to the right. */
function church(ctx, x, y, s, o) {
  shadow(ctx, x + 16, y, 52);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const k = 0.08;
  const d = 62;
  const stone = hex('#4a5066');
  const dark = hex('#1c2340');
  // Nave side wall.
  poly(ctx, [[10, 0], [10 + d, -d * k], [10 + d, -30 - d * k], [10, -30]]);
  let g = ctx.createLinearGradient(10, 0, 10 + d, 0);
  g.addColorStop(0, css(mix(stone, dark, 0.25)));
  g.addColorStop(1, css(mix(stone, dark, 0.65)));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.transform(1, -k, 0, 1, 10, 0);
  for (let i = 0; i < 3; i++) pane(ctx, 11 + i * 17, -23, 7.5, 15, o.windows, true);
  ctx.restore();
  roof(ctx, o.rnd, [8, -28], [10 + d + 4, -28 - d * k], [d + 2, -57 - d * k], [0, -57], 0.85);

  // Tower.
  const half = 13;
  g = ctx.createLinearGradient(-half, 0, half, 0);
  g.addColorStop(0, css(mix(stone, dark, 0.55)));
  g.addColorStop(0.75, css(stone));
  g.addColorStop(1, css(mix(stone, hex('#a9c0ea'), 0.5)));
  ctx.fillStyle = g;
  ctx.fillRect(-half, -82, half * 2, 82);
  ctx.fillStyle = 'rgba(12,16,36,0.28)';
  for (let r = 0; r < 20; r++)
    for (let c = 0; c < 5; c++) if (o.rnd() < 0.5) ctx.fillRect(-half + c * 5.2 + (r % 2) * 1.2, -82 + r * 4.1, 4, 3.3);
  pool(ctx, 0, -12, 26, 24, WARM, 0.45, 0.6);
  ctx.fillStyle = '#5b2018';
  ctx.beginPath();
  ctx.roundRect(-6, -21, 12, 21, [6, 6, 0, 0]);
  ctx.fill();
  ctx.strokeStyle = '#8b92ab';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // A rose window over the door and a lit belfry.
  pool(ctx, 0, -38, 15, 15, WARM, 0.6, 0.6);
  ctx.fillStyle = '#ffcb63';
  ctx.beginPath();
  ctx.arc(0, -38, 5, 0, 7);
  ctx.fill();
  ctx.strokeStyle = '#3a2016';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(-5 * Math.cos(a), -38 - 5 * Math.sin(a));
    ctx.lineTo(5 * Math.cos(a), -38 + 5 * Math.sin(a));
    ctx.stroke();
  }
  pane(ctx, -7.6, -72, 5.6, 14, null, true);
  pane(ctx, 2, -72, 5.6, 14, null, true);
  snowLine(ctx, [[-half - 1.5, -51], [half + 1.5, -51]], 2.6, hex('#d8e6ff'), hex('#6d8cc2'));

  // Spire: a dark left face, a moonlit right face, snow on both.
  poly(ctx, [[-half - 3, -82], [2, -80], [0, -138]]);
  ctx.fillStyle = css(hex('#40609a'));
  ctx.fill();
  poly(ctx, [[2, -80], [half + 3, -82], [0, -138]]);
  g = ctx.createLinearGradient(0, -138, 0, -80);
  g.addColorStop(0, '#eef5ff');
  g.addColorStop(1, '#9fbdec');
  ctx.fillStyle = g;
  ctx.fill();
  snowLine(ctx, [[-half - 3, -82], [2, -80.5], [half + 3, -82]], 4.4, hex('#d9e7ff'), hex('#6f8fc6'));
  ctx.strokeStyle = '#ffd98a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -137);
  ctx.lineTo(0, -149);
  ctx.moveTo(-3.6, -145);
  ctx.lineTo(3.6, -145);
  ctx.stroke();
  ctx.fillStyle = 'rgba(150,178,226,0.9)';
  ctx.beginPath();
  ctx.moveTo(-half - 6, 2);
  ctx.quadraticCurveTo(-half, -5, -7, 0.5);
  ctx.lineTo(7, 0.5);
  ctx.quadraticCurveTo(30, -8, 10 + d + 4, -d * k + 1);
  ctx.lineTo(10 + d, -d * k + 4);
  ctx.quadraticCurveTo(10, 5, -half - 6, 2);
  ctx.fill();
  pool(ctx, 0, 3, 30, 8, AMBER, 0.6, 0.7);
  ctx.restore();
}

function christmasTree(ctx, rnd, x, y, h, bulbs) {
  shadow(ctx, x, y, h * 0.3);
  pool(ctx, x, y - h * 0.42, h * 0.8, h * 0.8, hex('#ff9d3a'), 0.4, 0.8);
  pine(ctx, rnd, x, y, h, { width: 0.56, needle: hex('#2f7a40'), deep: hex('#07231a'), lit: hex('#d8e6f4'), shade: hex('#4d7a78'), snow: 0.16 });
  // Light from the bulbs themselves, inside the branches.
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.7) / 7;
    pool(ctx, x + (rnd() - 0.5) * h * 0.3 * t, y - h * (1 - t * 0.86), h * 0.2, h * 0.14, hex('#ffa640'), 0.36, 0.7);
  }
  // Garlands: rows that sag across the front of the tree.
  const rows = 7;
  for (let r = 0; r < rows; r++) {
    const t = (r + 0.9) / (rows + 0.2);
    const half = h * 0.27 * t;
    const n = 2 + r;
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      const bx = x + u * half * 0.92 + (rnd() - 0.5) * 2;
      const by = y - h * 0.94 + t * h * 0.82 + (1 - u * u) * h * 0.045;
      bulbs.push(bulb(ctx, bx, by, bulbs.length));
    }
  }
  // Star.
  const sy = y - h * 1.0;
  pool(ctx, x, sy, 30, 30, hex('#ffcf78'), 0.8, 0.5);
  ctx.fillStyle = '#fff4cf';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const r = i % 2 ? 2.7 : 6.6;
    ctx.lineTo(x + r * Math.cos(a), sy + r * Math.sin(a));
  }
  ctx.fill();
}

const BULB = ['#a3261f', '#a96f1d', '#1f7f42', '#2a559c', '#9c3a6c'].map(hex);

/** An unlit bulb; the panel adds the light. */
function bulb(ctx, x, y, i) {
  const color = i % BULB.length;
  ctx.fillStyle = css(BULB[color]);
  ctx.beginPath();
  ctx.arc(x, y, 1.5, 0, 7);
  ctx.fill();
  return { x, y, color, phase: (i * 53) & 255 };
}

/** A lamp post with a lantern under a cap of snow. */
function post(ctx, x, y, h) {
  shadow(ctx, x, y, 9);
  const g = ctx.createLinearGradient(x - 2, 0, x + 2, 0);
  g.addColorStop(0, '#0d0a12');
  g.addColorStop(1, '#54484f');
  ctx.fillStyle = g;
  ctx.fillRect(x - 1.3, y - h, 2.6, h);
  const ly = y - h - 11;
  pool(ctx, x, ly + 6, 34, 34, WARM, 0.75, 0.55);
  ctx.fillStyle = '#15101a';
  poly(ctx, [[x - 5, ly], [x + 5, ly], [x + 3.4, ly + 12], [x - 3.4, ly + 12]]);
  ctx.fill();
  ctx.fillStyle = '#ffe3a0';
  poly(ctx, [[x - 3.7, ly + 1.4], [x + 3.7, ly + 1.4], [x + 2.4, ly + 10.6], [x - 2.4, ly + 10.6]]);
  ctx.fill();
  snowLine(ctx, [[x - 4.4, ly - 1], [x + 4.4, ly - 1]], 4.4, hex('#e6eeff'), hex('#7d99cc'));
  ctx.fillStyle = '#c2d3f2';
  ctx.beginPath();
  ctx.ellipse(x, y, 6, 2, 0, 0, 7);
  ctx.fill();
}

function snowman(ctx, x, y, s) {
  shadow(ctx, x, y, 14 * s);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  // The tree lights his left side and the moon his right.
  for (const [cy, r] of [[-8, 10], [-22, 7.4], [-33, 5.4]]) {
    const g = ctx.createLinearGradient(-r, cy, r, cy - r * 0.5);
    g.addColorStop(0, '#ffce96');
    g.addColorStop(0.3, '#8f9fc8');
    g.addColorStop(0.62, '#6f8cc4');
    g.addColorStop(1, '#eff5ff');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, cy, r, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = '#2a1a16';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-6, -24);
  ctx.lineTo(-15, -31);
  ctx.moveTo(6, -24);
  ctx.lineTo(15, -29);
  ctx.stroke();
  ctx.strokeStyle = '#c8312a';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-5, -28);
  ctx.quadraticCurveTo(0, -26, 5, -28);
  ctx.moveTo(3, -27.4);
  ctx.lineTo(5, -19);
  ctx.stroke();
  ctx.fillStyle = '#14101a';
  ctx.fillRect(-7, -38.6, 14, 1.8);
  ctx.fillRect(-4.4, -46, 8.8, 8);
  for (const [px, py] of [[-1.9, -34.4], [1.9, -34.4], [0, -23], [0, -19.5]]) {
    ctx.beginPath();
    ctx.arc(px, py, 0.8, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#c8312a';
  ctx.fillRect(-4.4, -40.4, 8.8, 1.7);
  ctx.fillStyle = '#ff8c2e';
  poly(ctx, [[0, -33.2], [-6, -31.6], [0, -31.4]]);
  ctx.fill();
  ctx.restore();
}

/** Chimney smoke leaning with the wind; drifting puffs are added on top by the panel. */
function plume(ctx, x, y, s) {
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const px = x + 16 * s * t * t + Math.sin(t * 7) * 2.5 * s * t;
    const r = (3 + 11 * t) * s;
    const g = ctx.createRadialGradient(px, y - 46 * s * t, 0, px, y - 46 * s * t, r);
    const a = 0.3 * (1 - t) ** 1.2;
    g.addColorStop(0, `rgba(178,194,226,${a})`);
    g.addColorStop(1, 'rgba(178,194,226,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - r, y - 46 * s * t - r, r * 2, r * 2);
  }
}

function string(ctx, [x0, y0], [x1, y1], sag, bulbs) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2 + sag * 2;
  ctx.strokeStyle = 'rgba(8,10,20,0.85)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();
  const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 12);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const q = (a, b, c) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
    bulbs.push(bulb(ctx, q(x0, cx, x1), q(y0, cy, y1) + 2, bulbs.length));
  }
}

function foreground(ctx, noise, rnd) {
  const bank = (x) => 448 - 34 * smooth(210, 0, x) - 24 * smooth(600, 800, x) + 5 * Math.sin(x * 0.019 + 1);
  const P = { needle: hex('#12303c'), deep: hex('#040a16'), lit: hex('#bdd3f8'), shade: hex('#28427a') };
  for (const [x, y, h] of [[18, 446, 214], [782, 446, 176], [-26, 456, 262], [822, 456, 246]]) {
    shadow(ctx, x, y, h * 0.2);
    pine(ctx, rnd, x, y, h, P);
  }
  const top = (x) => bank(x) + 70 * smooth(150, 0, Math.abs(x - 392));
  snow(ctx, noise, { crest: top, stops: [[0, hex('#4a6cab')], [14, hex('#2f4e88')], [60, hex('#16305f')]], relief: 0.9, scale: 1.2, rim: 0.6 });
  fence(ctx, rnd, top, [[70, 118, 166, 214, 262], [596, 642, 688, 734]]);
}

/** Two runs of split-rail fence along the near bank, capped with snow. */
function fence(ctx, rnd, top, runs) {
  for (const xs of runs) {
    const at = xs.map((x) => [x, top(x) + 9, 25 + rnd() * 3]);
    for (const lift of [0.42, 0.78]) {
      for (let i = 1; i < at.length; i++) {
        const [a, b] = [at[i - 1], at[i]];
        const line = [[a[0], a[1] - a[2] * lift], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - a[2] * lift + 1.2], [b[0], b[1] - b[2] * lift]];
        ctx.strokeStyle = '#1a1420';
        ctx.lineWidth = 3;
        ctx.beginPath();
        line.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        snowLine(ctx, line.map(([x, y]) => [x, y - 2.2]), 2.8, hex('#b9cff5'), hex('#4f6fac'));
      }
    }
    for (const [x, y, h] of at) {
      const g = ctx.createLinearGradient(x - 3, 0, x + 3, 0);
      g.addColorStop(0, '#120e18');
      g.addColorStop(1, '#4d4152');
      ctx.fillStyle = g;
      ctx.fillRect(x - 2.6, y - h, 5.2, h);
      snowLine(ctx, [[x - 2, y - h - 1], [x + 2, y - h - 1]], 5.4, hex('#dbe7ff'), hex('#5f80bd'));
      ctx.fillStyle = '#6484bf';
      ctx.beginPath();
      ctx.ellipse(x, y, 8, 2.6, 0, 0, 7);
      ctx.fill();
    }
  }
}
