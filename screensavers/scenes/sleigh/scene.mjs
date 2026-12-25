// Santa's sleigh: a huge moon over a frozen lake and a pine ridge, with aurora low on the
// left. The sleigh climbs from the lower left, passes in front of the moon and leaves at the
// upper right. The upper left sky is left calm for text.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, ridged, pixels, pool, pine, finish } from '../../lib/paint.mjs';

const MOON = { x: 612, y: 196, r: 140 };
const SHORE = 408;

// The team flies along one line: every part starts at an offset along it and shares the same
// travel, so the parts stay together as if they were one very large sprite. Small sprites
// repaint far fewer tiles than one big box around the whole team.
const SPACING = [54, -12];
// It flies on until the trail has left the glass too, and low enough to pass under the date.
const FLIGHT = { from: [-420, 473], by: [1480, -329], travelMs: 11100, pauseMs: 8900 };
const TILT = Math.atan2(SPACING[1], SPACING[0]);

export default async function sleigh({ canvas, masks, random }) {
  const rnd = random(2512);
  const noise = makeNoise(random(31));
  const ctx = canvas(W * SS, H * SS);

  paintSky(ctx, noise, rnd);
  paintMoon(ctx, noise, random(19));
  paintLand(ctx, noise, random(6));
  paintLake(canvas, ctx, noise, random(12));
  paintNear(ctx, noise, random(14));
  const image = finish(canvas, ctx, random(3));

  const s = random(88);
  const stars = [];
  while (stars.length < 30) {
    const x = 14 + s() * 772;
    const y = 10 + s() * 290;
    if (Math.hypot(x - MOON.x, y - MOON.y) > MOON.r + 26) stars.push({ x, y, color: stars.length % 3, phase: (s() * 256) | 0 });
  }
  const glitter = Array.from({ length: 18 }, () => {
    const v = s();
    return { x: MOON.x + (s() - 0.5) * (90 + 70 * v), y: SHORE + 5 + v * 48, color: 0, phase: (s() * 256) | 0 };
  });

  const GAIT = 8;
  const gait = (start, lead) => ({ kind: 'sprite', frames: Array.from({ length: GAIT }, (_, i) => deerFrame(canvas, (i + start) / GAIT, lead)) });
  const at = (k, w, h, dx = 0, dy = 0) => {
    const x = FLIGHT.from[0] + SPACING[0] * k - w / 2 + dx;
    const y = FLIGHT.from[1] + SPACING[1] * k - h / 2 + dy;
    return [Math.round(x), Math.round(y)];
  };
  const fly = (asset, k, w, h, extra = {}) => {
    const { dx, dy, ...rest } = extra;
    const from = at(k, w, h, dx, dy);
    return {
      type: 'sprite',
      asset,
      from,
      to: [from[0] + FLIGHT.by[0], from[1] + FLIGHT.by[1]],
      travelMs: FLIGHT.travelMs,
      pauseMs: FLIGHT.pauseMs,
      bobMs: 2600,
      // The leaders rise and fall most, so the team flexes like a rope.
      bobPx: Math.round(2 + k * 0.7),
      frameMs: 90,
      ...rest,
    };
  };

  return {
    id: 'sleigh',
    name: "Santa's sleigh",
    theme: 'christmas',
    description: "Santa's sleigh crosses a giant moon above a frozen lake, trailing golden sparkle.",
    fps: 20,
    background: { image },
    text: { x: 246, y: 119, align: 'center', color: '#f5efe0', shadow: 150 },
    assets: {
      stars: { kind: 'points', points: stars },
      glitter: { kind: 'points', points: glitter },
      star: { kind: 'mask', frames: [starMask(6)] },
      glint: { kind: 'mask', frames: [glintMask(9, 3)] },
      sleigh: { kind: 'sprite', frames: [sleighFrame(canvas)] },
      pairA: gait(0, false),
      pairB: gait(3, false),
      pairC: gait(6, false),
      lead: gait(1, true),
      trail: { kind: 'mask', frames: trailFrames(random(55)) },
      nose: { kind: 'mask', frames: [masks.glow(9, 0.2)] },
      lamp: { kind: 'mask', frames: [masks.glow(13, 0.12)] },
      far: { kind: 'mask', frames: [masks.dot(0.6)] },
      mid: { kind: 'mask', frames: [masks.dot(1.1)] },
      near: { kind: 'mask', frames: [masks.soft(3.6)] },
    },
    layers: [
      { type: 'lights', points: 'stars', asset: 'star', blend: 'add', mode: 'twinkle', periodMs: 4600, alpha: [0, 230], colors: ['#ffffff', '#cddcff', '#ffe6bd'] },
      { type: 'lights', points: 'glitter', asset: 'glint', blend: 'add', mode: 'twinkle', periodMs: 2800, alpha: [0, 150], colors: ['#ffeec4'] },
      // Painted once as gold and once as light, so the grains stay golden over the aurora and
      // still have hot centres.
      fly('trail', 0, TRAIL.w, TRAIL.h, { colors: ['#ffc861'], dx: -TRAIL.w / 2 - 34, dy: TRAIL.h / 2 - 8, frameMs: TRAIL.frameMs }),
      fly('trail', 0, TRAIL.w, TRAIL.h, { blend: 'add', alpha: [110, 110], colors: ['#ffe9b8'], dx: -TRAIL.w / 2 - 34, dy: TRAIL.h / 2 - 8, frameMs: TRAIL.frameMs }),
      fly('sleigh', 0, SLEIGH.w, SLEIGH.h),
      fly('pairA', 1.75, DEER.w, DEER.h, { dy: -DEER.drop }),
      fly('pairB', 2.75, DEER.w, DEER.h, { dy: -DEER.drop }),
      fly('pairC', 3.75, DEER.w, DEER.h, { dy: -DEER.drop }),
      fly('pairA', 4.75, DEER.w, DEER.h, { dy: -DEER.drop }),
      fly('lead', 5.75, DEER.w, DEER.h, { dy: -DEER.drop }),
      fly('nose', 5.75, 19, 19, { blend: 'add', colors: ['#ff2a1c'], dx: 24, dy: -21 }),
      fly('lamp', 0, 27, 27, { blend: 'add', colors: ['#ffb347'], dx: 42, dy: -12, flicker: true, alpha: [190, 255], frameMs: 160 }),
      { type: 'particles', asset: 'far', count: 46, vx: [-6, -2], vy: [11, 19], swayPx: 4, swayMs: 5200, alpha: [90, 150], colors: ['#c9dcff'] },
      { type: 'particles', asset: 'mid', count: 28, vx: [-10, -3], vy: [22, 34], swayPx: 8, swayMs: 6100, alpha: [130, 200], colors: ['#e4eeff'] },
      { type: 'particles', asset: 'near', count: 7, vx: [-14, -5], vy: [40, 58], swayPx: 14, swayMs: 7000, alpha: [100, 160], colors: ['#f2f7ff'] },
    ],
  };
}

// ---- background ----------------------------------------------------------------------

function paintSky(ctx, noise, rnd) {
  const sky = [[0, hex('#060819')], [0.28, hex('#0b1236')], [0.6, hex('#15265a')], [0.85, hex('#2a4a86')], [1, hex('#4a70a8')]];
  pixels(
    ctx,
    (x, y) => {
      let c = ramp(sky, y / 400);
      const d = Math.hypot(x - MOON.x, y - MOON.y);
      // A faint milky band from the top left towards the moon.
      const across = (y - 40 - x * 0.22) / 70;
      const milky = Math.exp(-across * across) * fbm(noise, x * 0.012, y * 0.02, 5);
      c = mix(c, hex('#7f8fd0'), milky * 0.2);
      // Aurora: two hanging curtains whose lower hem wanders; rays run upward from the hem.
      for (const [hem, seed, tall, power] of [
        [330 - 46 * Math.sin(x * 0.0068 + 0.7) - x * 0.06, 3, 150, 0.62],
        [296 - 30 * Math.sin(x * 0.0092 + 2.4) - x * 0.12, 9, 110, 0.36],
      ]) {
        const edge = hem + (fbm(noise, x * 0.018 + seed, seed, 2) - 0.5) * 34;
        const up = (edge - y) / tall;
        if (up < -0.34) continue;
        const rays = 0.4 + 0.95 * fbm(noise, x * 0.055 + seed * 7 + y * 0.004, seed + y * 0.0016, 4, 0.6);
        const body = smooth(-0.34, 0.16, up) * Math.exp(-Math.max(0, up) * 2.5) * rays * rays;
        const fade = smooth(520, 250, x) * (0.5 + 0.5 * smooth(-60, 130, x)) + 0.1;
        const tint = ramp([[0, hex('#5cf2b0')], [0.3, hex('#2fc6b0')], [0.62, hex('#4f7fe0')], [1, hex('#8a56d8')]], up);
        c = c.map((v, k) => v + tint[k] * body * fade * power);
      }
      const wisp = fbm(noise, x * 0.005 + y * 0.003, y * 0.018, 5);
      const halo = 0.55 * Math.exp(-(d - MOON.r) / 26) + 0.42 * Math.exp(-(d - MOON.r) / 120);
      if (d > MOON.r - 1) c = c.map((v, k) => v + [176, 168, 168][k] * halo * (0.7 + 0.5 * wisp));
      return c;
    },
    0,
    H,
  );
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 620; i++) {
    const x = rnd() * W;
    const y = rnd() * 350;
    const band = Math.exp(-(((y - 40 - x * 0.22) / 70) ** 2));
    if (rnd() > 0.45 + band) continue;
    const big = rnd() ** 8;
    const a = (0.2 + 0.7 * rnd()) * smooth(350, 180, y) * smooth(MOON.r + 4, MOON.r + 110, Math.hypot(x - MOON.x, y - MOON.y));
    ctx.fillStyle = css(mix(hex('#bcd0ff'), hex('#fff0d6'), rnd()), a);
    ctx.beginPath();
    ctx.arc(x, y, 0.38 + big * 0.85, 0, 7);
    ctx.fill();
    if (big > 0.4) pool(ctx, x, y, 6, 6, hex('#a9c0ff'), 0.4 * a);
  }
  ctx.restore();
}

/** Lunar seas and rayed craters, laid out like the near side seen from the north. */
const SEAS = [
  [-0.3, -0.5, 0.31, 0.26], [0.17, -0.42, 0.19, 0.17], [0.36, -0.14, 0.24, 0.2], [0.69, -0.28, 0.1, 0.13], [0.58, 0.1, 0.13, 0.19],
  [0.4, 0.22, 0.1, 0.11], [-0.62, -0.12, 0.22, 0.42], [-0.3, 0.02, 0.24, 0.17], [-0.2, 0.34, 0.2, 0.15], [-0.5, 0.42, 0.11, 0.11],
  [0.02, -0.78, 0.44, 0.06], [0.02, -0.1, 0.12, 0.09],
];
const RAYED = [[-0.1, 0.68, 0.045, 0.75], [-0.3, -0.14, 0.035, 0.26], [-0.56, -0.12, 0.022, 0.16], [0.86, -0.3, 0.02, 0.16], [-0.62, -0.38, 0.025, 0.12]];

function paintMoon(ctx, noise, rnd) {
  const craters = Array.from({ length: 330 }, () => {
    const a = rnd() * 7;
    const q = Math.sqrt(rnd()) * 0.98;
    // The southern highlands are the most heavily cratered.
    const y = q * Math.sin(a);
    return [q * Math.cos(a), y, 0.012 + 0.052 * rnd() ** 3.4 * (y > 0.1 ? 1.25 : 0.7)];
  });
  const cell = new Map();
  craters.concat(RAYED.map(([x, y, r]) => [x, y, r])).forEach((c) => {
    const reach = c[2] * 1.7;
    for (let gy = Math.floor((c[1] - reach) * 8); gy <= Math.floor((c[1] + reach) * 8); gy++)
      for (let gx = Math.floor((c[0] - reach) * 8); gx <= Math.floor((c[0] + reach) * 8); gx++) {
        const key = gx * 100 + gy;
        cell.set(key, [...(cell.get(key) ?? []), c]);
      }
  });
  const seaAt = (x, y) => {
    const wx = x + (fbm(noise, x * 3 + 9, y * 3 + 4, 4) - 0.5) * 0.3;
    const wy = y + (fbm(noise, x * 3 + 50, y * 3 + 21, 4) - 0.5) * 0.3;
    let v = 0;
    for (const [sx, sy, rx, ry] of SEAS) v = Math.max(v, smooth(1.5, 0.4, Math.hypot((wx - sx) / rx, (wy - sy) / ry)));
    return v;
  };
  const relief = (x, y, sea) => {
    let h = fbm(noise, x * 11 + 3, y * 11 + 8, 5, 0.5) * 0.03 * (1 - 0.75 * sea);
    for (const [cx, cy, r] of cell.get(Math.floor(x * 8) * 100 + Math.floor(y * 8)) ?? []) {
      const q = Math.hypot(x - cx, y - cy) / r;
      if (q < 1.7) h += r * 0.62 * (q < 1 ? (q * q - 1) * 0.5 + 0.22 : 0.22 * (1 - (q - 1) / 0.7) ** 2);
    }
    return h;
  };
  pixels(
    ctx,
    (px, py) => {
      const x = (px - MOON.x) / MOON.r;
      const y = (py - MOON.y) / MOON.r;
      const d = Math.hypot(x, y);
      const edge = clamp((1 - d) * MOON.r * 1.4 + 0.5);
      if (!edge) return null;
      const sea = seaAt(x, y);
      const e = 0.006;
      // Light comes from the upper left, so craters show a bright far wall.
      const slope = (relief(x + e, y, sea) - relief(x - e, y, sea) + relief(x, y + e, sea) - relief(x, y - e, sea)) / (2 * e);
      let v = 0.93 + slope * 0.21;
      v -= 0.5 * sea * (0.45 + 1.1 * fbm(noise, x * 5, y * 5 + 30, 5));
      v -= 0.09 * (fbm(noise, x * 4 + 70, y * 4, 5) - 0.4);
      for (const [cx, cy, r, len] of RAYED) {
        const q = Math.hypot(x - cx, y - cy);
        if (q > len) continue;
        const a = Math.atan2(y - cy, x - cx);
        const streak = smooth(0.5, 0.78, noise(a * 5.4 + cx * 40 + 60, 3 + cy * 30)) * (1 - q / len) ** 1.3;
        v += 0.2 * streak + 0.16 * Math.exp(-(((q / r) / 2.1) ** 2));
      }
      const limb = Math.sqrt(Math.max(0, 1 - d * d));
      v *= 0.8 + 0.2 * Math.min(1, limb * 1.8);
      v *= 1 - 0.2 * smooth(-0.1, 1.2, (x + y) * 0.71);
      const c = mix(hex('#5f6480'), hex('#fff3d6'), clamp(v, 0, 1.04));
      return [...c.map((n) => Math.min(255, n)), edge];
    },
    MOON.y - MOON.r - 2,
    MOON.y + MOON.r + 2,
  );
}

function mist(ctx, y, h, color, alpha) {
  const g = ctx.createLinearGradient(0, y - h, 0, y + h * 0.45);
  g.addColorStop(0, css(color, 0));
  g.addColorStop(0.7, css(color, alpha));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, y - h, W, h * 1.45);
}

function paintLand(ctx, noise, rnd) {
  // Snowy peaks far across the lake.
  const crest = Float32Array.from({ length: W * SS }, (_, i) => {
    const x = i / SS;
    return 372 - 62 * (ridged(noise, x * 0.0075 + 4, 2.2, 6) - 0.4) * 1.9 * (0.55 + 0.45 * smooth(520, 180, x));
  });
  const rock = (x, y) => {
    const bend = (fbm(noise, x * 0.011, y * 0.014, 3) - 0.5) * 34;
    return ridged(noise, (x + bend) * 0.018 + y * 0.005, (y + bend) * 0.019 + 7, 5);
  };
  pixels(
    ctx,
    (x, y, under) => {
      const depth = y - crest[Math.round(x * SS)];
      if (depth < -0.5) return null;
      const slope = (rock(x - 1.3, y) - rock(x + 1.3, y)) * 7 + (rock(x, y + 1.3) - rock(x, y - 1.3)) * 2;
      let c = mix(hex('#1b2f5e'), hex('#a4bbe4'), smooth(-0.25, 1.1, 0.3 + slope * 0.75) * (1 - 0.4 * smooth(0, 60, depth)));
      c = mix(c, hex('#3d609c'), 0.72 * smooth(0, 62, depth) + 0.12);
      return [...c, clamp(depth + 0.5) * 0.96];
    },
    280,
    SHORE + 6,
  );
  ctx.save();
  ctx.scale(SS, SS);
  mist(ctx, 392, 42, hex('#6f93c8'), 0.42);

  // Wooded shoulders: low on the left, rising on the right so pines stand against the moon.
  const ridges = [
    { y: (x) => 394 - 40 * smooth(420, 760, x) - 10 * smooth(300, 60, x) + 5 * Math.sin(x * 0.03), h: [11, 24], n: 250, body: '#213c6a', deep: '#152a50', lit: '#6f8fc4', fog: 0.36 },
    { y: (x) => 402 - 58 * smooth(500, 800, x) - 8 * smooth(230, 40, x) + 3 * Math.sin(x * 0.041 + 1), h: [18, 44], n: 170, body: '#122444', deep: '#0a1732', lit: '#86a4d8', fog: 0.2 },
  ];
  for (const r of ridges) {
    const g = ctx.createLinearGradient(0, 335, 0, SHORE);
    g.addColorStop(0, r.deep);
    g.addColorStop(1, css(mix(hex(r.body), hex('#4a6da8'), 0.3)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, SHORE + 4);
    for (let x = 0; x <= W; x += 4) ctx.lineTo(x, r.y(x));
    ctx.lineTo(W, SHORE + 4);
    ctx.fill();
    const trees = Array.from({ length: r.n }, () => {
      const x = -8 + rnd() * (W + 16);
      const drop = rnd() ** 1.3 * Math.max(3, SHORE - 3 - r.y(x));
      return { x, y: r.y(x) + 2 + drop, h: lerp(r.h[0], r.h[1], rnd() ** 1.4) };
    }).sort((a, b) => a.y - b.y);
    for (const t of trees) pine(ctx, rnd, t.x, t.y, t.h, { needle: hex(r.body), deep: hex(r.deep), lit: hex(r.lit), shade: hex('#2a4678'), snow: 0.4, width: 0.42, light: t.x < MOON.x ? 1 : -1 });
    mist(ctx, SHORE - 2, 44, hex('#7b9ccf'), r.fog);
  }
  cabin(ctx, 176, SHORE - 5);
  ctx.restore();
}

/** One lit cabin on the far shore: the only warm light on the ground. */
function cabin(ctx, x, y) {
  pool(ctx, x + 6, y - 8, 62, 46, hex('#ff9a3c'), 0.5, 0.5);
  ctx.fillStyle = '#24161a';
  ctx.fillRect(x - 13, y - 13, 38, 14);
  ctx.beginPath();
  ctx.moveTo(x - 13, y - 13);
  ctx.lineTo(x - 3, y - 26);
  ctx.lineTo(x + 7, y - 13);
  ctx.fill();
  // Roof under snow, lit by the moon from the right.
  const g = ctx.createLinearGradient(x, 0, x + 28, 0);
  g.addColorStop(0, '#8fabd9');
  g.addColorStop(1, '#dfe9ff');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - 3.6, y - 28);
  ctx.lineTo(x + 20, y - 28);
  ctx.lineTo(x + 28.5, y - 12.6);
  ctx.lineTo(x + 7, y - 12);
  ctx.fill();
  ctx.strokeStyle = '#a9c1ea';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 15.5, y - 11.4);
  ctx.lineTo(x - 3.4, y - 27);
  ctx.lineTo(x + 7.5, y - 11.6);
  ctx.stroke();
  ctx.fillStyle = '#3a2226';
  ctx.fillRect(x + 13, y - 34, 5, 8);
  ctx.fillStyle = '#dfe9ff';
  ctx.fillRect(x + 12.4, y - 35.4, 6.2, 2);
  for (const [wx, wy, w, h] of [[-6, -10, 5.4, 6], [11, -9.6, 4.6, 5.4], [18, -9.6, 4.6, 5.4], [-4.6, -19, 3.4, 3.6]]) {
    pool(ctx, x + wx + w / 2, y + wy + h / 2, 10, 10, hex('#ffa63d'), 0.7, 0.6);
    ctx.fillStyle = '#ffdc8c';
    ctx.fillRect(x + wx, y + wy, w, h);
  }
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const r = 2 + 8 * t;
    const px = x + 15.5 + 14 * t * t + Math.sin(t * 7) * 2 * t;
    const py = y - 36 - 42 * t;
    const s = ctx.createRadialGradient(px, py, 0, px, py, r);
    s.addColorStop(0, `rgba(190,205,232,${0.26 * (1 - t)})`);
    s.addColorStop(1, 'rgba(190,205,232,0)');
    ctx.fillStyle = s;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }
}

/** Dark ice that mirrors everything above the shore, squeezed so the moon fits in it. */
function paintLake(canvas, ctx, noise, rnd) {
  const src = ctx.getImageData(0, 0, W * SS, SHORE * SS).data;
  const sample = (x, y) => {
    const i = (clamp(Math.round(y * SS), 0, SHORE * SS - 1) * W * SS + clamp(Math.round(x * SS), 0, W * SS - 1)) * 4;
    return [src[i], src[i + 1], src[i + 2]];
  };
  pixels(
    ctx,
    (x, y) => {
      const d = y - SHORE;
      if (d < 0) return null;
      const ripple = fbm(noise, x * 0.018, y * 0.34, 4) - 0.5;
      const spread = 5 + d * 1.1;
      let r = 0;
      let g = 0;
      let b = 0;
      const n = 11;
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1) - 0.5;
        const s = sample(x + u * spread * 1.9 + ripple * 60, SHORE - 2 - d * 3.6 + ripple * 30 + u * spread * 2.4);
        r += s[0];
        g += s[1];
        b += s[2];
      }
      let c = [(r / n) * 0.5, (g / n) * 0.55, (b / n) * 0.64 + 6];
      // Wind-blown snow lies on the ice in thin streaks.
      const streak = smooth(0.56, 0.74, fbm(noise, x * 0.007 + 60, y * 0.12, 4));
      c = mix(c, hex('#6d8cc4'), streak * 0.42 * smooth(0, 16, d));
      return c;
    },
    SHORE,
    H,
  );
  ctx.save();
  ctx.scale(SS, SS);
  // Broken moon path.
  for (let i = 0; i < 150; i++) {
    const v = rnd();
    const y = SHORE + 3 + v * 62;
    const x = MOON.x + (rnd() + rnd() - 1) * (56 + 56 * v);
    const len = 3 + rnd() * (6 + 14 * v);
    ctx.fillStyle = `rgba(255,238,198,${0.14 + 0.42 * rnd()})`;
    ctx.beginPath();
    ctx.ellipse(x, y, len, 0.45 + 0.5 * v, 0, 0, 7);
    ctx.fill();
  }
  pool(ctx, 184, SHORE + 12, 46, 22, hex('#ff9a3c'), 0.42, 0.6);
  // Snowbanks break up the straight line of the far shore.
  for (let i = 0; i < 46; i++) {
    const x = rnd() * W;
    const rx = 10 + rnd() * 34;
    const near = Math.exp(-(((x - MOON.x) / 220) ** 2));
    const y = SHORE + rnd() * 2.5;
    const g = ctx.createLinearGradient(0, y - 3.5, 0, y + 2);
    g.addColorStop(0, css(mix(hex('#89a6d8'), hex('#e6edfb'), near)));
    g.addColorStop(1, css(hex('#3f5f9a')));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, 1.6 + rnd() * 1.8, 0, 0, 7);
    ctx.fill();
  }
  // A bright frozen edge under the far trees.
  const g = ctx.createLinearGradient(0, SHORE - 3, 0, SHORE + 5);
  g.addColorStop(0, 'rgba(170,196,238,0)');
  g.addColorStop(0.5, 'rgba(178,203,242,0.62)');
  g.addColorStop(1, 'rgba(150,180,228,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, SHORE - 3, W, 8);
  ctx.restore();
}

function paintNear(ctx, noise, rnd) {
  const bank = (x) => 462 - 34 * smooth(250, 0, x) - 42 * smooth(560, 800, x) + 40 * smooth(170, 0, Math.abs(x - 420)) + 4 * Math.sin(x * 0.021);
  ctx.save();
  ctx.scale(SS, SS);
  const P = { needle: hex('#0f2836'), deep: hex('#03070f'), lit: hex('#b9cdf2'), shade: hex('#1f3768'), snow: 0.72 };
  for (const [x, y, h, light] of [[92, 452, 92, 1], [706, 446, 78, -1], [30, 450, 158, 1], [764, 440, 134, -1], [-14, 456, 214, 1], [812, 446, 208, -1]]) pine(ctx, rnd, x, y, h, { ...P, light });
  ctx.restore();
  const drift = (x, y) => fbm(noise, x * 0.009 + 5, y * 0.03 + 3, 3, 0.34);
  pixels(
    ctx,
    (x, y) => {
      const depth = y - bank(x);
      if (depth < -0.5) return null;
      let c = ramp([[0, hex('#4c6cab')], [12, hex('#2d4a84')], [50, hex('#14295a')]], depth);
      let k = ((drift(x - 1.5, y) - drift(x + 1.5, y)) * 9 + (drift(x, y + 1.5) - drift(x, y - 1.5)) * 4) * 1.3;
      k += 0.75 * Math.exp(-depth / 3) * (0.45 + 0.55 * Math.exp(-(((x - MOON.x) / 260) ** 2)));
      if (noise(x * 2.1, y * 2.1) > 0.965) k += 0.15;
      c = k > 0 ? mix(c, hex('#dfe8fb'), clamp(k * 0.75, 0, 0.85)) : mix(c, c.map((v) => v * 0.34), clamp(-k));
      return [...c, clamp(depth + 0.5)];
    },
    400,
    H,
  );
  ctx.save();
  ctx.scale(SS, SS);
  const v = ctx.createRadialGradient(480, 230, 270, 440, 240, 590);
  v.addColorStop(0, 'rgba(3,4,16,0)');
  v.addColorStop(1, 'rgba(3,4,16,0.6)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// ---- the sleigh and its team -----------------------------------------------------------

// Antlers reach higher than hooves reach low, so a deer sits `drop` below its sprite's middle.
const DEER = { w: 70, h: 66, drop: 7 };
const SLEIGH = { w: 128, h: 104 };
const FINE = 4;

/** Draws at four times the size, tilted along the flight line, and shrinks to a sprite. */
function sprite(canvas, { w, h, drop = 0 }, draw) {
  const big = canvas(w * FINE, h * FINE);
  big.scale(FINE, FINE);
  big.translate(w / 2, h / 2 + drop);
  big.rotate(TILT);
  draw(big);
  const out = canvas(w, h);
  out.imageSmoothingQuality = 'high';
  out.drawImage(big.canvas, 0, 0, w, h);
  return out.getImageData(0, 0, w, h);
}

/** Moonlight along the upper right edges of whatever `draw` paints. */
function rimLit(canvas, ctx, size, draw, color, alpha, width = 1) {
  const w = size.w * FINE;
  const h = size.h * FINE;
  const layer = canvas(w, h);
  layer.setTransform(ctx.getTransform());
  draw(layer);
  layer.setTransform(1, 0, 0, 1, 0, 0);
  const rim = canvas(w, h);
  rim.fillStyle = css(color, alpha);
  rim.fillRect(0, 0, w, h);
  rim.globalCompositeOperation = 'destination-out';
  rim.drawImage(layer.canvas, -0.7 * FINE * width, FINE * width);
  layer.globalCompositeOperation = 'source-atop';
  layer.drawImage(rim.canvas, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
}

const MOONLIGHT = hex('#b8ccf6');

function deerFrame(canvas, phase, lead) {
  return sprite(canvas, DEER, (c) => {
    if (!lead) {
      c.save();
      c.translate(5, -4.5);
      rimLit(canvas, c, DEER, (l) => deer(l, phase + 0.37, '#1b1f3b'), MOONLIGHT, 0.4, 0.8);
      c.restore();
    }
    rimLit(canvas, c, DEER, (l) => deer(l, phase, '#0d0c1a'), MOONLIGHT, 0.85);
    antlers(c);
    // Reins run through the whole team at one height, so neighbouring sprites join up.
    c.lineWidth = 0.9;
    c.strokeStyle = '#8a5a2c';
    c.beginPath();
    c.moveTo(-60, -5.4);
    c.lineTo(lead ? 9 : 21, -5.4);
    c.stroke();
    // Collar and saddle strap with bells.
    c.strokeStyle = '#a8202a';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(8.5, -9.5);
    c.quadraticCurveTo(13.5, -4, 13.6, 2.2);
    c.moveTo(-1, -5.6);
    c.lineTo(-0.6, 5.2);
    c.stroke();
    c.fillStyle = '#ffd173';
    for (const [x, y] of [[10.6, -6.8], [12.8, -3], [13.7, 1], [-0.9, -2], [-0.7, 2]]) {
      c.beginPath();
      c.arc(x, y, 0.95, 0, 7);
      c.fill();
    }
    if (lead) {
      c.fillStyle = '#ff4a35';
      c.beginPath();
      c.arc(29.2, -15.6, 1.9, 0, 7);
      c.fill();
    }
  });
}

/** A reindeer in full gallop, facing right. `phase` 0-1 runs through one stride. */
function deer(c, phase, color) {
  const a = phase * Math.PI * 2;
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const leg = (x, y, swing, base, reach, fold) => {
    const s = Math.sin(swing);
    const upper = base + reach * s;
    const lower = upper - fold * (0.5 - 0.5 * Math.cos(swing + 0.9)) - 0.12;
    const kx = x + 10 * Math.sin(upper);
    const ky = y + 10 * Math.cos(upper);
    const fx = kx + 11 * Math.sin(lower);
    const fy = ky + 11 * Math.cos(lower);
    c.lineWidth = 4.2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(lerp(x, kx, 0.55), lerp(y, ky, 0.55));
    c.stroke();
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(kx, ky);
    c.stroke();
    c.lineWidth = 1.7;
    c.beginPath();
    c.moveTo(kx, ky);
    c.lineTo(fx, fy);
    c.lineTo(fx + 1.7 * Math.sin(lower + 0.7), fy + 1.7 * Math.cos(lower + 0.7));
    c.stroke();
  };
  leg(10.5, 0.5, a, 0.62, 0.72, 1.5);
  leg(9, 1, a - 0.7, 0.55, 0.72, 1.5);
  leg(-11.5, 0, a + 2.7, -0.42, 0.74, 0.95);
  leg(-10, 0.5, a + 2.1, -0.36, 0.74, 0.95);
  // Body, neck and head in one outline.
  c.beginPath();
  c.moveTo(-15.5, -3.5);
  c.bezierCurveTo(-11, -8, -4, -5.4, 2, -5.8);
  c.bezierCurveTo(8, -6.4, 11, -10, 14.5, -17);
  c.bezierCurveTo(16, -20.6, 19.5, -21.6, 22, -20.4);
  c.lineTo(28.6, -17);
  c.bezierCurveTo(30.4, -15.8, 29.6, -13.8, 27.6, -13.8);
  c.lineTo(21.8, -13.6);
  c.bezierCurveTo(19, -10, 17, -4, 14.4, 1);
  c.bezierCurveTo(11, 6.4, 4, 5.6, -2, 4.6);
  c.bezierCurveTo(-8, 3.6, -12, 6, -14.6, 3.6);
  c.bezierCurveTo(-17, 1.4, -17, -1.6, -15.5, -3.5);
  c.fill();
  // Tail and ear.
  c.beginPath();
  c.moveTo(-14.6, -4.4);
  c.quadraticCurveTo(-19.6, -8.4, -19, -3.4);
  c.quadraticCurveTo(-17.6, -1.6, -15.4, -1);
  c.fill();
  c.beginPath();
  c.moveTo(17.4, -19.6);
  c.quadraticCurveTo(12.4, -23.4, 12, -20.8);
  c.quadraticCurveTo(13.6, -18.4, 16.6, -18);
  c.fill();
}

/**
 * One wide pair of antlers. Only the near deer of a pair carries them: at this size a second
 * set turns both into a tangle. The brown is light enough to show on the sky and on the moon.
 */
function antlers(c) {
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [dx, lean, color] of [[2.4, 5.4, '#55424a'], [0, 0, '#7d5f55']]) {
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(18 + dx, -20);
    c.bezierCurveTo(14 + dx, -24, 8 + dx + lean, -28, 10 + dx + lean * 1.2, -37);
    c.moveTo(12.6 + dx + lean * 0.5, -26);
    c.quadraticCurveTo(7.4 + dx + lean * 0.5, -27, 5.4 + dx + lean * 0.8, -31.4);
    c.stroke();
    if (dx) continue;
    c.beginPath();
    c.moveTo(14.4, -24);
    c.quadraticCurveTo(18, -24.6, 19.4, -28);
    c.stroke();
  }
}

function sleighFrame(canvas) {
  return sprite(canvas, SLEIGH, (c) => {
    // Everything sits low in the frame so the reins meet the team's at the same height.
    const line = (l, pts) => {
      l.beginPath();
      pts.forEach(([x, y], i) => (i ? l.lineTo(x, y) : l.moveTo(x, y)));
    };
    // Sack of presents.
    rimLit(canvas, c, SLEIGH, (l) => {
      l.fillStyle = '#2c1a1c';
      l.beginPath();
      l.moveTo(-38, 8);
      l.bezierCurveTo(-52, -10, -40, -31, -25, -28);
      l.bezierCurveTo(-22, -32, -17, -33, -15, -29);
      l.bezierCurveTo(-6, -24, -4, -6, -8, 8);
      l.fill();
      l.fillStyle = '#1f3b2c';
      l.save();
      l.translate(-33, -28);
      l.rotate(-0.35);
      l.fillRect(-6, -8, 12, 12);
      l.fillStyle = '#c79a45';
      l.fillRect(-1, -8, 2, 12);
      l.restore();
      l.fillStyle = '#541722';
      l.save();
      l.translate(-19, -31);
      l.rotate(0.3);
      l.fillRect(-5, -7, 10, 11);
      l.fillStyle = '#c79a45';
      l.fillRect(-0.9, -7, 1.8, 11);
      l.restore();
    }, MOONLIGHT, 0.6);

    // Santa: coat, belly, arm, head, beard and a hat blown back by the wind.
    rimLit(canvas, c, SLEIGH, (l) => {
      l.fillStyle = '#5c121b';
      l.beginPath();
      l.moveTo(-10, 6);
      l.bezierCurveTo(-14, -10, -9, -22, 1, -23);
      l.bezierCurveTo(12, -23, 18, -8, 16, 6);
      l.fill();
      l.fillStyle = '#12080c';
      l.fillRect(-13, -4.6, 30, 3.6);
      l.fillStyle = '#e0ac4c';
      l.fillRect(8.4, -5.2, 4.8, 4.8);
      l.strokeStyle = '#5c121b';
      l.lineCap = 'round';
      l.lineWidth = 6.4;
      line(l, [[4, -16], [13, -9], [22, -11]]);
      l.stroke();
      l.fillStyle = '#d9c7b4';
      l.beginPath();
      l.arc(20, -10.8, 3.3, 0, 7);
      l.fill();
      l.fillStyle = '#15090d';
      l.beginPath();
      l.arc(24, -11.4, 3, 0, 7);
      l.fill();
      l.fillStyle = '#b98469';
      l.beginPath();
      l.arc(5.6, -28.4, 5.8, 0, 7);
      l.fill();
      l.fillStyle = '#e4dccf';
      l.beginPath();
      l.moveTo(1, -28);
      l.bezierCurveTo(0, -20, 5, -15.6, 9.6, -17);
      l.bezierCurveTo(13.4, -19, 13.4, -24, 11.6, -26.6);
      l.bezierCurveTo(8, -25, 4, -26, 1, -28);
      l.fill();
      l.fillStyle = '#7a1722';
      l.beginPath();
      l.moveTo(-0.6, -30.6);
      l.bezierCurveTo(1, -39, 7, -40, 11, -33);
      l.bezierCurveTo(8, -37, 0, -42, -10, -35.6);
      l.bezierCurveTo(-6, -37, -2, -35, -0.6, -30.6);
      l.fill();
      l.strokeStyle = '#ece4d8';
      l.lineWidth = 3.3;
      line(l, [[0, -30.4], [11, -32.4]]);
      l.stroke();
      l.fillStyle = '#ece4d8';
      l.beginPath();
      l.arc(-11, -34.8, 2.7, 0, 7);
      l.fill();
    }, MOONLIGHT, 0.75);

    // Sleigh body with scrolled ends.
    rimLit(canvas, c, SLEIGH, (l) => {
      const g = l.createLinearGradient(0, -14, 0, 20);
      g.addColorStop(0, '#7c1622');
      g.addColorStop(1, '#2a0911');
      l.fillStyle = g;
      l.beginPath();
      l.moveTo(-47, -19);
      l.bezierCurveTo(-54, -20, -55, -11, -49, -11);
      l.bezierCurveTo(-46, 2, -45, 17, -30, 18);
      l.lineTo(24, 18);
      l.bezierCurveTo(38, 17, 42, 6, 43, -6);
      l.bezierCurveTo(47, -6, 48, -13, 42.5, -13);
      l.bezierCurveTo(36, -13, 37, -3, 28, 0);
      l.bezierCurveTo(12, 4, -14, 3, -26, 0);
      l.bezierCurveTo(-37, -3, -38, -18, -47, -19);
      l.fill();
    }, MOONLIGHT, 0.75);
    c.strokeStyle = '#e0ac4c';
    c.lineCap = 'round';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(-48, -16);
    c.bezierCurveTo(-39, -14, -39, 0, -26, 4);
    c.bezierCurveTo(-12, 7, 12, 7.6, 29, 4);
    c.bezierCurveTo(38, 1, 38, -8, 42.4, -9.6);
    c.stroke();
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(-30, 13.6);
    c.lineTo(23, 13.6);
    for (const x of [-20, -4, 12]) {
      c.moveTo(x + 3.4, 10);
      c.arc(x, 10, 3.4, 0, 6.3);
    }
    c.stroke();
    // Runners on struts, curling up in front.
    rimLit(canvas, c, SLEIGH, (l) => {
      l.strokeStyle = '#9a7434';
      l.lineCap = 'round';
      l.lineWidth = 2;
      line(l, [[-28, 18], [-31, 27]]);
      l.moveTo(-2, 18);
      l.lineTo(-2, 27);
      l.moveTo(22, 18);
      l.lineTo(25, 27);
      l.stroke();
      l.lineWidth = 2.6;
      l.beginPath();
      l.moveTo(-46, 27);
      l.lineTo(34, 27);
      l.bezierCurveTo(52, 27, 57, 12, 48, 9);
      l.bezierCurveTo(43, 8, 42, 14, 46, 15);
      l.stroke();
    }, hex('#fff0c8'), 0.7, 0.7);
    // Reins from the mitten towards the team.
    c.strokeStyle = '#8a5a2c';
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(24, -11);
    c.quadraticCurveTo(42, -5.6, 70, -5.4);
    c.stroke();
    // Lantern on the prow.
    c.fillStyle = '#ffe6a6';
    c.beginPath();
    c.arc(44, -1, 2, 0, 7);
    c.fill();
  });
}

// Sparkle behind the sleigh. The sprite moves with the sleigh, but the grains must hang in
// the air, so each frame slides them back by the distance flown. The pattern repeats after
// one full set of frames, which makes the loop seamless.
const TRAIL = { w: 192, h: 84, frames: 16, frameMs: 50 };

function trailFrames(rnd) {
  const speed = FLIGHT.by[0] / FLIGHT.travelMs;
  const loop = speed * TRAIL.frames * TRAIL.frameMs;
  const rise = FLIGHT.by[1] / FLIGHT.by[0];
  const grains = Array.from({ length: 150 }, () => ({
    x: rnd() * loop,
    y: (rnd() + rnd() + rnd() - 1.5) / 1.5,
    size: 0.75 + rnd() ** 4 * 1.3,
    twinkle: rnd() * 7,
    rate: 1 + Math.floor(rnd() * 3),
    fall: 6 + rnd() * 18,
    reach: 0.45 + 0.55 * rnd(),
  }));
  return Array.from({ length: TRAIL.frames }, (_, f) => {
    const a = new Float32Array(TRAIL.w * TRAIL.h);
    const spot = (cx, cy, r, v) => {
      const R = Math.ceil(r * 2.4);
      for (let y = Math.floor(cy - R); y <= cy + R; y++)
        for (let x = Math.floor(cx - R); x <= cx + R; x++) {
          if (x < 0 || y < 0 || x >= TRAIL.w || y >= TRAIL.h) continue;
          a[y * TRAIL.w + x] += v * Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (r * r)));
        }
    };
    const t = f / TRAIL.frames;
    for (const g of grains)
      for (let lap = 0; lap * loop < TRAIL.w + loop; lap++) {
        const back = g.x + (t + lap) * loop - loop;
        const age = back / (TRAIL.w * g.reach);
        if (back < 0 || age >= 1) continue;
        const x = TRAIL.w - 6 - back;
        // Behind the sleigh is down and to the left, on the line it has flown.
        const y = 20 - back * rise + g.y * (6 + 15 * age ** 0.7) + g.fall * 0.7 * age * age;
        const v = (1 - age) ** 0.9 * smooth(0, 0.06, age) * (0.62 + 0.38 * Math.sin(g.twinkle + t * Math.PI * 2 * g.rate));
        spot(x, y, g.size, v * 1.5);
        spot(x, y, g.size * 3.2, v * 0.24);
      }
    const data = new Uint8Array(a.length);
    a.forEach((v, i) => (data[i] = Math.round(255 * Math.min(1, v))));
    return { width: TRAIL.w, height: TRAIL.h, data };
  });
}

/** A star with four fine points. */
function starMask(r) {
  const size = r * 2 + 1;
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - r);
      const dy = Math.abs(y - r);
      const core = Math.exp(-(dx * dx + dy * dy) / 1.6);
      const point = Math.exp(-dx * 1.7) * (1 - dy / (r + 1)) ** 1.6 + Math.exp(-dy * 1.7) * (1 - dx / (r + 1)) ** 1.6;
      data[y * size + x] = Math.round(255 * Math.min(1, core + point * 0.42));
    }
  return { width: size, height: size, data };
}

/** A flat dash of light, for moonlight on ice. */
function glintMask(rx, ry) {
  const w = rx * 2 + 1;
  const h = ry * 2 + 1;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data[y * w + x] = Math.round(255 * Math.max(0, 1 - ((x - rx) / rx) ** 2) ** 1.5 * Math.exp(-((y - ry) ** 2) / 0.9));
  return { width: w, height: h, data };
}
