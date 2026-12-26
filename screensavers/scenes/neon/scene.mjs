// Neon drive: a striped sun low over a glowing grid that rolls towards the viewer.
//
// Only the crosswise lines of the grid move. The lengthwise ones run to the vanishing point,
// so a roll straight ahead leaves them where they are, and they belong to the background.
//
// A line on the ground at distance z shows `GRID / z` pixels below the horizon. The line that
// is n cells away takes one CYCLE to reach the place where line n - 1 started, so one sprite
// per cell, all repeating every CYCLE, looks like an endless floor. A sprite moves at constant
// speed and a real line speeds up as it nears, so the near cells are split into short legs.

import { H, SS, W, clamp, css, fbm, finish, hex, lerp, makeNoise, mix, pixels, pool, ramp, ridged, smooth } from '../../lib/paint.mjs';

const TAU = Math.PI * 2;
const HORIZON = 296;
const SUN = { x: 588, y: 206, r: 118 };
const GRID = 236;
const LANE = 0.6;
const CYCLE = 3000;
const LAST_CELL = 7;
const LEGS = { 1: 5, 2: 3, 3: 2 };

const NEAR = hex('#35b8ff');
const FAR = hex('#ff4fc3');
/** Grid colour by pixels below the horizon. */
const gridColor = (off) => mix(FAR, NEAR, smooth(18, 130, off));

const toHex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;

export default async function ({ canvas, masks, random }) {
  const rnd = random(1984);
  const range = (lo, hi) => lo + rnd() * (hi - lo);
  const noise = makeNoise(random(8));

  const sheet = () => {
    const c = canvas(W * SS, H * SS);
    c.scale(SS, SS);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    return c;
  };
  const bg = sheet();

  // ---------------------------------------------------------------- sky and sun

  const SKY = [
    [0, hex('#07051c')],
    [0.3, hex('#120a36')],
    [0.58, hex('#2b0f58')],
    [0.8, hex('#64186f')],
    [0.93, hex('#a92a78')],
    [1, hex('#e0527a')],
  ];
  const SUNFACE = [
    [0, hex('#fff0a0')],
    [0.28, hex('#ffc65a')],
    [0.55, hex('#ff8250')],
    [0.8, hex('#ff3f82')],
    [1, hex('#e02a9c')],
  ];
  // Dark bars across the sun: thicker and closer to touching towards the horizon.
  const bars = [];
  for (let i = 0; i < 7; i++) bars.push({ y: SUN.y - 6 + i * 14.6 + i * i * 0.18, h: 1.7 + i * 1.35 });

  const skyAt = (x, y) => {
    const t = clamp(y / HORIZON);
    const c = ramp(SKY, t);
    const dx = (x - SUN.x) / 1.25;
    const near = Math.exp(-(((dx / 270) ** 2) + ((y - SUN.y - 60) / 150) ** 2));
    const cloud = smooth(0.44, 0.78, fbm(noise, x * 0.0042 + 3, y * 0.017, 5)) * smooth(40, 210, y) * smooth(HORIZON + 6, 250, y);
    const milky = fbm(noise, x * 0.008 + y * 0.004 + 40, y * 0.013 - x * 0.003, 5) * smooth(230, 20, y);
    const k = 0.74 + 0.4 * near;
    return [
      c[0] * k + 78 * near + 78 * cloud * (0.35 + near) + 15 * milky,
      c[1] * k + 16 * near + 14 * cloud * (0.35 + near) + 13 * milky,
      c[2] * k + 34 * near + 50 * cloud * (0.35 + near) + 38 * milky,
    ];
  };
  pixels(bg, (x, y) => {
    const sky = skyAt(x, y);
    const d = Math.hypot(x - SUN.x, y - SUN.y);
    const halo = Math.exp(-Math.max(0, d - SUN.r) / 34) * 0.42 + Math.exp(-Math.max(0, d - SUN.r) / 9) * 0.2;
    let c = [sky[0] + 255 * halo * 0.62, sky[1] + 96 * halo * 0.62, sky[2] + 150 * halo * 0.62];
    if (d < SUN.r + 1) {
      let on = clamp((SUN.r - d) * 1.4 + 0.5);
      for (const b of bars) on *= 1 - clamp(b.h / 2 - Math.abs(y - b.y) + 0.5);
      const f = ramp(SUNFACE, (y - SUN.y + SUN.r) / (SUN.r * 2));
      const rim = 1 + 0.1 * smooth(SUN.r * 0.6, SUN.r, d);
      const behind = smooth(SUN.r - 7, SUN.r, d);
      c = mix(mix([sky[0] * 0.72 + 26, sky[1] * 0.6, sky[2] * 0.78 + 18], c, behind), f.map((v) => v * rim), on);
    }
    return c;
  }, 0, HORIZON + 1);

  for (let i = 0; i < 330; i++) {
    const x = range(0, W);
    const y = range(0, 1) ** 1.5 * 236;
    if (Math.hypot(x - SUN.x, y - SUN.y) < SUN.r + 22) continue;
    const r = range(0.3, 0.85);
    bg.fillStyle = css(mix([255, 214, 240], [190, 214, 255], rnd()), range(0.18, 0.8) * smooth(250, 120, y));
    bg.beginPath();
    bg.arc(x, y, r, 0, TAU);
    bg.fill();
  }

  // ---------------------------------------------------------------- mountains

  // A distant ridge, almost lost in the haze.
  pixels(bg, (x, y, under) => {
    const gap = smooth(60, 230, Math.abs(x - SUN.x));
    const top = HORIZON - 7 - gap * 66 * ridged(noise, x * 0.009 + 2, 3.4, 4) ** 2;
    if (y < top) return null;
    const c = mix([58, 18, 88], [150, 40, 118], smooth(top, HORIZON, y));
    const edge = smooth(3.4, 0, y - top);
    return [...mix(c, [255, 120, 176], edge * 0.5), clamp(y - top + 0.5) * 0.86];
  }, 200, HORIZON + 2);

  /** A folded-paper range on the grid's own perspective, painted from the back forward. */
  const range3d = (z0, z1, dz, dx, seed, tall) => {
    const at = (gx, gz) => {
      const z = z0 + gz * dz;
      const x = gx * dx + (hashed(gx, gz + seed) - 0.5) * dx * 0.55;
      const sx = SUN.x + (x * LANE * GRID) / z;
      const side = Math.abs(sx - SUN.x);
      const open = sx < SUN.x ? smooth(120, 420, side) : smooth(104, 236, side);
      const end = Math.sin((Math.PI * (gz + 0.15)) / ((z1 - z0) / dz + 0.3)) ** 0.8;
      const h = tall(sx) * open * end * (0.12 + 1.05 * ridged(noise, x * 0.055 + seed * 3.3, z * 0.09 + seed, 4) ** 2.6);
      return { x: sx, y: HORIZON + GRID / z - (h * z0) / z, h };
    };
    const rows = Math.round((z1 - z0) / dz);
    const reach = Math.ceil((720 * z1) / (LANE * GRID * dx));
    for (let gz = rows - 1; gz >= 0; gz--) {
      const fog = gz / rows;
      for (let gx = -reach; gx < reach; gx++) {
        const a = at(gx, gz);
        const b = at(gx + 1, gz);
        const c = at(gx, gz + 1);
        const d = at(gx + 1, gz + 1);
        if (Math.max(b.x, d.x) < -20 || Math.min(a.x, c.x) > W + 20) continue;
        if (Math.max(a.h, b.h, c.h, d.h) < 1.2) continue;
        for (const [p, q, r] of [[a, b, c], [b, d, c]]) {
          // A face that slopes down towards the sun catches its light.
          const slope = ((q.y - p.y) / (q.x - p.x || 1) + (r.y - p.y) * 0.02) * (p.x < SUN.x ? 1 : -1);
          const lit = clamp(0.32 + slope * 0.55);
          const close = Math.exp(-(((p.x - SUN.x) / 300) ** 2));
          const dark = mix([13, 7, 38], [32, 12, 66], fog);
          bg.fillStyle = css(mix(dark, [214, 52, 128], lit * lit * (0.2 + 0.62 * close)));
          bg.beginPath();
          bg.moveTo(p.x, p.y);
          bg.lineTo(q.x, q.y);
          bg.lineTo(r.x, r.y);
          bg.closePath();
          bg.fill();
          const glow = mix([96, 92, 255], [255, 92, 190], clamp(lit * 0.7 + close * 0.7));
          bg.strokeStyle = css(glow, 0.3 + 0.34 * lit);
          bg.lineWidth = lerp(0.8, 0.5, fog);
          bg.stroke();
        }
      }
    }
    // The skyline of the range: the brightest edge.
    const crest = new Float32Array(W + 1).fill(HORIZON);
    const edge = (p, q) => {
      if (Math.max(p.h, q.h) < 1.2) return;
      const [l, m] = p.x < q.x ? [p, q] : [q, p];
      for (let x = Math.max(0, Math.ceil(l.x)); x <= Math.min(W, m.x); x++) crest[x] = Math.min(crest[x], lerp(l.y, m.y, (x - l.x) / (m.x - l.x || 1)));
    };
    for (let gz = 0; gz <= rows; gz++)
      for (let gx = -reach; gx < reach; gx++) {
        const a = at(gx, gz);
        const b = at(gx + 1, gz);
        edge(a, b);
        if (gz === rows) continue;
        const c = at(gx, gz + 1);
        edge(a, c);
        edge(b, c);
      }
    for (const [width, alpha] of [[5, 0.1], [2.6, 0.22], [1.1, 0.95]]) {
      for (let x = 1; x <= W; x++) {
        if (crest[x] > HORIZON - 3 && crest[x - 1] > HORIZON - 3) continue;
        const close = Math.exp(-(((x - SUN.x) / 330) ** 2));
        bg.strokeStyle = css(mix([120, 150, 255], [255, 150, 196], clamp(close * 1.5)), alpha * (0.5 + 0.5 * close));
        bg.lineWidth = width;
        bg.beginPath();
        bg.moveTo(x - 1, crest[x - 1]);
        bg.lineTo(x, crest[x]);
        bg.stroke();
      }
    }
  };
  const hashed = (a, b) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  range3d(15, 36, 3, 3.1, 4, (x) => (x < SUN.x ? 176 : 190));

  // ---------------------------------------------------------------- a far city

  const windows = [];
  const city = (x0, x1, tallest) => {
    for (let x = x0; x < x1; ) {
      const w = range(7, 15);
      const mid = 1 - Math.abs((x + w / 2 - (x0 + x1) / 2) / ((x1 - x0) / 2));
      const h = 7 + tallest * mid ** 0.8 * range(0.45, 1);
      const top = HORIZON + 3 - h;
      const g = bg.createLinearGradient(0, top, 0, HORIZON + 3);
      g.addColorStop(0, '#1c0c44');
      g.addColorStop(1, '#6a1c74');
      bg.fillStyle = g;
      bg.fillRect(x, top, w - 0.8, h);
      bg.fillStyle = 'rgba(255,132,190,.8)';
      bg.fillRect(x + w - 1.5, top, 0.7, h * 0.8);
      bg.fillStyle = 'rgba(255,132,190,.42)';
      bg.fillRect(x, top, w - 0.8, 0.6);
      if (h > tallest * 0.72) {
        bg.fillStyle = '#2a0f52';
        bg.fillRect(x + w / 2 - 0.5, top - 7, 0.9, 7);
      }
      for (let wy = top + 3; wy < HORIZON - 5; wy += 3)
        for (let wx = x + 1.8; wx < x + w - 2.6; wx += 2.6) {
          if (rnd() > 0.42) continue;
          bg.fillStyle = css(rnd() < 0.7 ? [255, 206, 140] : [130, 226, 255], range(0.35, 0.95));
          bg.fillRect(wx, wy, 1.2, 1.4);
          if (rnd() < 0.2) windows.push({ x: wx + 0.6, y: wy + 0.7, color: rnd() < 0.7 ? 0 : 1, phase: Math.floor(rnd() * 256) });
        }
      x += w;
    }
  };
  city(300, 462, 44);

  // ---------------------------------------------------------------- the floor

  pixels(bg, (x, y) => {
    const off = y - HORIZON;
    const t = off / (H - HORIZON);
    const base = [...ramp([[0, [104, 24, 98]], [0.06, [52, 13, 74]], [0.2, [22, 8, 50]], [0.6, [11, 6, 34]], [1, [8, 5, 26]]], t)];
    // The sun on a polished floor: a column broken into ripples that lengthen towards us.
    const dx = x - SUN.x;
    const ripple = fbm(noise, x * 0.011, 24 * Math.log(off + 6), 3);
    const width = 82 + off * 0.42;
    const col = Math.exp(-((dx / width) ** 2)) * (0.3 + 1.05 * smooth(0.34, 0.62, ripple)) * (0.95 - 0.6 * t ** 0.8);
    const tint = ramp([[0, [255, 96, 128]], [0.35, [232, 44, 140]], [1, [120, 34, 170]]], t);
    // Thin mist lying over the far end of the grid.
    const mist = smooth(0.42, 0.72, fbm(noise, x * 0.012 + 80, y * 0.24, 4)) * smooth(0, 8, off) * smooth(46, 14, off) * 46;
    base[0] += mist;
    base[1] += mist * 0.25;
    base[2] += mist * 0.8;
    let c = [base[0] + tint[0] * col * 0.72, base[1] + tint[1] * col * 0.6, base[2] + tint[2] * col * 0.6];
    // Lengthwise lines, each a thin core in a soft glow, and thinner with distance.
    const space = LANE * off;
    if (space > 1) {
      const u = dx / space;
      const px = Math.abs(u - Math.round(u)) * space;
      const slant = Math.hypot(1, dx / Math.max(off, 1));
      const d = px / slant;
      const core = 0.35 + off * 0.0055;
      // Where the lines crowd together they fade, or they would shimmer into a pattern.
      const strength = smooth(1.6, 11, space / slant) * smooth(1, 40, off) ** 0.5 * (0.62 + 0.38 * Math.exp(-((dx / 260) ** 2)));
      const a = (clamp(core + 0.6 - d) * 0.86 + Math.exp(-d / (1.2 + off * 0.02)) * 0.34) * strength;
      const g = gridColor(off);
      const hot = clamp(core + 0.1 - d) * 0.35 * strength;
      c = [0, 1, 2].map((k) => c[k] + (g[k] + 90 * hot) * a);
    }
    return c;
  }, HORIZON, H);
  // Lines too far off to tell apart melt into one glowing band.
  bg.save();
  bg.globalCompositeOperation = 'lighter';
  const band = bg.createLinearGradient(0, HORIZON - 26, 0, HORIZON + 30);
  band.addColorStop(0, 'rgba(255,90,180,0)');
  band.addColorStop(0.42, 'rgba(255,90,180,.2)');
  band.addColorStop(0.5, 'rgba(255,130,190,.3)');
  band.addColorStop(1, 'rgba(200,60,200,0)');
  bg.fillStyle = band;
  bg.fillRect(0, HORIZON - 26, W, 56);
  bg.restore();
  pool(bg, SUN.x, HORIZON + 2, 330, 26, [255, 130, 150], 0.5, 0.5);

  // ---------------------------------------------------------------- palms

  /** A palm in silhouette. The side towards the sun carries a thin warm edge. */
  const palm = (c, seed, x, y, h, lean, size) => {
    const r = random(seed);
    const sunny = x > SUN.x ? -1 : 1;
    const top = { x: x + lean, y: y - h };
    const bend = { x: x + lean * 0.12, y: y - h * 0.55 };
    const on = (t) => [
      lerp(lerp(x, bend.x, t), lerp(bend.x, top.x, t), t),
      lerp(lerp(y, bend.y, t), lerp(bend.y, top.y, t), t),
    ];
    const thick = (t) => size * (0.034 + 0.03 * (1 - t) ** 2.4);
    const n = Math.max(12, Math.round(h / (size * 0.05)));
    for (let i = 0; i < n; i++) {
      const [x0, y0] = on(i / n);
      const [x1, y1] = on((i + 1) / n);
      const w0 = thick(i / n);
      const w1 = thick((i + 1) / n) * 1.08;
      // Each ring of old bark flares a little at its upper end.
      c.fillStyle = i % 2 ? '#0b0620' : '#0f0828';
      c.beginPath();
      c.moveTo(x0 - w0, y0 + 0.6);
      c.lineTo(x1 - w1, y1);
      c.lineTo(x1 + w1, y1);
      c.lineTo(x0 + w0, y0 + 0.6);
      c.fill();
      c.strokeStyle = css([255, 92, 160], 0.75);
      c.lineWidth = Math.max(0.5, size * 0.007);
      c.beginPath();
      c.moveTo(x0 + sunny * w0, y0);
      c.lineTo(x1 + sunny * w1, y1);
      c.stroke();
    }
    const fronds = 17;
    const order = [];
    for (let i = 0; i < fronds; i++) order.push(((i + 0.5) / fronds) * TAU * 0.72 - Math.PI * 1.22 + (r() - 0.5) * 0.18);
    order.sort((a, b) => Math.sin(a) - Math.sin(b));
    for (const a of order) {
      const len = size * (0.46 + r() * 0.16);
      const ex = top.x + Math.cos(a) * len;
      const drop = len * (0.3 + 0.35 * Math.abs(Math.cos(a)));
      const ey = top.y + Math.sin(a) * len * 0.72 + drop;
      const mx = top.x + Math.cos(a) * len * 0.52;
      const my = top.y + Math.sin(a) * len * 0.78 - len * 0.1;
      const spine = (t) => [lerp(lerp(top.x, mx, t), lerp(mx, ex, t), t), lerp(lerp(top.y, my, t), lerp(my, ey, t), t)];
      c.strokeStyle = '#0b0620';
      c.lineWidth = size * 0.013;
      c.beginPath();
      c.moveTo(top.x, top.y);
      c.quadraticCurveTo(mx, my, ex, ey);
      c.stroke();
      const leaves = 26;
      for (let i = 2; i <= leaves; i++) {
        const t = i / leaves;
        const [px, py] = spine(t);
        const [qx, qy] = spine(Math.min(1, t + 0.02));
        const [ox, oy] = spine(t - 0.02);
        const dir = Math.atan2(qy - oy, qx - ox);
        const leaf = size * 0.17 * Math.sin(Math.PI * (0.12 + 0.84 * t)) ** 0.7 * (0.8 + r() * 0.35);
        for (const side of [-1, 1]) {
          const la = dir + side * (0.95 - 0.35 * t) + (r() - 0.5) * 0.16;
          const tx = px + Math.cos(la) * leaf;
          const ty = py + Math.sin(la) * leaf + leaf * 0.34;
          const wide = size * 0.0085;
          c.fillStyle = '#0a051d';
          c.beginPath();
          c.moveTo(px - Math.cos(dir) * wide, py - Math.sin(dir) * wide);
          c.quadraticCurveTo((px + tx) / 2 + Math.cos(dir) * wide, (py + ty) / 2 - leaf * 0.05, tx, ty);
          c.quadraticCurveTo((px + tx) / 2 + Math.cos(dir) * wide * 2, (py + ty) / 2, px + Math.cos(dir) * wide, py + Math.sin(dir) * wide);
          c.fill();
          if (Math.cos(la) * sunny > 0.1 && r() < 0.8) {
            c.strokeStyle = css(mix([255, 84, 170], [255, 170, 130], r()), 0.5);
            c.lineWidth = Math.max(0.35, size * 0.0036);
            c.beginPath();
            c.moveTo(lerp(px, tx, 0.35), lerp(py, ty, 0.35) - leaf * 0.02);
            c.lineTo(tx, ty);
            c.stroke();
          }
        }
      }
      c.strokeStyle = css([255, 110, 170], 0.38);
      c.lineWidth = Math.max(0.35, size * 0.005);
      c.beginPath();
      c.moveTo(top.x, top.y - size * 0.006);
      c.quadraticCurveTo(mx, my - size * 0.006, ex, ey);
      c.stroke();
    }
  };
  palm(bg, 5, 30, HORIZON + 10, 74, 6, 64);
  palm(bg, 9, 74, HORIZON + 7, 54, -4, 46);
  palm(bg, 12, 108, HORIZON + 5, 40, 3, 34);

  // The near palms and the bushes at their feet stand on the floor, so they are drawn twice:
  // here, and as a sprite above the moving lines.
  const front = sheet();
  palm(front, 31, 704, H + 4, 262, -18, 150);
  palm(front, 22, 770, H + 14, 368, -10, 205);
  front.fillStyle = '#0a051d';
  front.beginPath();
  front.ellipse(772, H + 12, 104, 34, 0, 0, TAU);
  front.fill();
  for (let i = 0; i < 90; i++) {
    const x = range(650, 812);
    const base = H + 6;
    const tall = range(16, 52) * smooth(640, 720, x);
    const tip = x + range(-24, 24);
    front.fillStyle = i % 3 ? '#0a051d' : '#120a30';
    front.beginPath();
    front.moveTo(x - 3.4, base);
    front.quadraticCurveTo(x - 1, base - tall * 0.7, tip, base - tall);
    front.quadraticCurveTo(x + 3, base - tall * 0.6, x + 3.4, base);
    front.fill();
    if (tip < x) {
      front.strokeStyle = css([255, 90, 170], 0.4);
      front.lineWidth = 0.6;
      front.beginPath();
      front.moveTo(x - 1.6, base - tall * 0.45);
      front.quadraticCurveTo(x - 1.4, base - tall * 0.72, tip, base - tall);
      front.stroke();
    }
  }
  bg.save();
  bg.setTransform(1, 0, 0, 1, 0, 0);
  bg.drawImage(front.canvas, 0, 0);
  bg.restore();

  // ---------------------------------------------------------------- bloom

  const soft = canvas(W, H);
  soft.imageSmoothingQuality = 'high';
  soft.filter = 'brightness(.92) contrast(1.6) blur(9px)';
  soft.drawImage(bg.canvas, 0, 0, W, H);
  bg.save();
  bg.setTransform(1, 0, 0, 1, 0, 0);
  bg.globalCompositeOperation = 'screen';
  bg.globalAlpha = 0.32;
  bg.drawImage(soft.canvas, 0, 0, W * SS, H * SS);
  bg.restore();
  const picture = finish(canvas, bg, rnd, 1.8);

  // ---------------------------------------------------------------- the rolling lines

  const assets = {};
  const layers = [];
  /** A crosswise line as it looks `off` pixels below the horizon. */
  const lineMask = (off) => {
    const core = 0.3 + off * 0.0075;
    const spread = 0.8 + off * 0.0125;
    const half = Math.round(core + spread * 1.5);
    const h = half * 2 + 1;
    const data = new Uint8Array(W * h);
    const strength = smooth(20, 58, off);
    for (let y = 0; y < h; y++) {
      const d = Math.abs(y - half);
      const a = clamp(core + 0.55 - d) * 0.8 + Math.exp(-((d / spread) ** 1.4)) * 0.34 * clamp((half + 0.7 - d) / 2);
      for (let x = 0; x < W; x++) {
        const mid = 0.62 + 0.38 * Math.exp(-(((x - SUN.x) / 260) ** 2));
        data[y * W + x] = Math.round(255 * clamp(a * mid * strength));
      }
    }
    return { half, frame: { width: W, height: h, data } };
  };
  for (let cell = LAST_CELL; cell >= 1; cell--) {
    const legs = LEGS[cell] ?? 1;
    const each = CYCLE / legs;
    for (let leg = 0; leg < legs; leg++) {
      const y0 = GRID / (cell + 1 - leg / legs);
      const y1 = GRID / (cell + 1 - (leg + 1) / legs);
      if (HORIZON + y0 > H + 8) continue;
      const { half, frame } = lineMask((y0 + y1) / 2);
      const name = `line${cell}-${leg}`;
      assets[name] = { kind: 'mask', frames: [frame] };
      layers.push({
        type: 'sprite', asset: name, blend: 'add', colors: [toHex(mix(gridColor((y0 + y1) / 2), [255, 255, 255], 0.12))],
        from: [0, Math.round(HORIZON + y0) - half], to: [0, Math.round(HORIZON + y1) - half],
        travelMs: each, pauseMs: CYCLE - each, delayMs: leg * each,
      });
    }
  }

  // Everything that stands in front of the floor, cut out of the finished picture.
  const cut = { x: 640, y: HORIZON, w: W - 640, h: H - HORIZON };
  const small = canvas(W, H);
  small.imageSmoothingQuality = 'high';
  small.drawImage(front.canvas, 0, 0, W, H);
  const shape = small.getImageData(cut.x, cut.y, cut.w, cut.h);
  for (let y = 0; y < cut.h; y++)
    for (let x = 0; x < cut.w; x++) {
      const o = (y * cut.w + x) * 4;
      const p = ((y + cut.y) * W + x + cut.x) * 4;
      for (let k = 0; k < 3; k++) shape.data[o + k] = picture.data[p + k];
    }
  assets.front = { kind: 'sprite', frames: [{ width: cut.w, height: cut.h, data: shape.data }] };
  layers.push({ type: 'sprite', asset: 'front', from: [cut.x, cut.y] });

  // ---------------------------------------------------------------- haze, stars, windows

  const bank = (w, h) => {
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = (x / (w - 1)) * 2 - 1;
        const v = (y / (h - 1)) * 2 - 1;
        const body = Math.max(0, 1 - u * u) ** 1.6 * Math.max(0, 1 - v * v) ** 1.5;
        data[y * w + x] = Math.round(255 * body * (0.45 + 0.75 * fbm(noise, x * 0.03 + w, y * 0.11, 3)));
      }
    return { width: w, height: h, data };
  };
  assets.hazeA = { kind: 'mask', frames: [bank(220, 18)] };
  assets.hazeB = { kind: 'mask', frames: [bank(170, 14)] };
  // Born on the left and gone before the near palms, which it must not cross.
  layers.push({
    type: 'particles', asset: ['hazeA', 'hazeB'], blend: 'add', colors: ['#ff7ab8', '#c86cff'], alpha: [60, 90],
    region: [40, HORIZON - 14, 260, 10], vx: [2, 4], count: 3, lifeMs: 48000,
  });

  const stars = [];
  while (stars.length < 40) {
    const x = range(6, W - 6);
    const y = range(6, 210);
    if (Math.hypot(x - SUN.x, y - SUN.y) < SUN.r + 26) continue;
    // Few behind the clock, and none in the crowns of the near palms.
    if (x > 40 && x < 470 && y > 24 && rnd() < 0.7) continue;
    if (x > 620 && y > 36) continue;
    stars.push({ x, y, color: Math.floor(rnd() * 3), phase: Math.floor(rnd() * 256) });
  }
  assets.spark = { kind: 'mask', frames: [masks.glow(3.2, 0.24)] };
  assets.sparkBig = { kind: 'mask', frames: [masks.glow(5, 0.18)] };
  assets.stars = { kind: 'points', points: stars };
  layers.push({
    type: 'lights', asset: ['spark', 'sparkBig'], points: 'stars', mode: 'twinkle', periodMs: 5200, blend: 'add',
    alpha: [20, 210], colors: ['#ffffff', '#ffc8ee', '#b8d4ff'],
  });
  assets.pane = { kind: 'mask', frames: [masks.glow(2.6, 0.3)] };
  assets.windows = { kind: 'points', points: windows };
  layers.push({
    type: 'lights', asset: 'pane', points: 'windows', mode: 'twinkle', periodMs: 7000, blend: 'add', alpha: [0, 170],
    colors: ['#ffcf90', '#86e4ff'],
  });

  return {
    id: 'neon',
    name: 'Neon drive',
    theme: 'city',
    description: 'A striped sun sinks behind neon mountains while a glowing grid rolls slowly past.',
    fps: 20,
    background: { image: picture },
    text: { x: 246, y: 130, align: 'center', color: '#fff0fa', shadow: 170 },
    assets,
    layers,
  };
}
