// A rainy evening seen through a wet window: a street of out-of-focus lights, drops on the
// glass that each hold a small upside-down picture of it, and a warm mug on the sill inside.
// The upper left, where the near houses are dark, is left calm for text.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, pixels, pool, finish } from '../../lib/paint.mjs';

const SILL = 416;
// Where the two sides of the street meet.
const VP = { x: 548, y: 300 };
// The band of glass that car lights cross. Its drops are drawn again on top of the cars.
const BAND = { y: 304, h: 80 };
const MUG = { x: 604, y: 322, w: 136, h: 132 };

const AMBER = hex('#ff9a2e');
const GOLD = hex('#ffc04d');
const ROSE = hex('#ff5a6e');
const RED = hex('#ff4a3a');
const TEAL = hex('#2fd0c4');
const BLUE = hex('#4a8dff');
const VIOLET = hex('#9a6cff');
const WHITE = hex('#ffe3b0');

export default async function rain({ canvas, masks, random }) {
  const noise = makeNoise(random(41));
  const lights = streetLights(random(7));

  // The street twice: far out of focus for the glass, and nearly sharp for the drops, which
  // act as tiny wide-angle lenses.
  const soft = paintStreet(canvas, lights, random(5), false);
  const sharp = paintStreet(canvas, lights, random(5), true);
  const see = sampler(sharp.getImageData(0, 0, W, H));

  const ctx = canvas(W * SS, H * SS);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(soft.canvas, 0, 0, W * SS, H * SS);
  paintMist(ctx, noise);

  const glass = canvas(W * SS, H * SS);
  paintDrops(glass, see, noise, random(23));
  ctx.drawImage(glass.canvas, 0, 0);

  const room = canvas(W * SS, H * SS);
  paintSill(room, noise, random(3));
  paintMug(room, noise);
  ctx.drawImage(room.canvas, 0, 0);
  const image = finish(canvas, ctx, random(9), 1.4);

  const cut = (source, x, y, w, h) => {
    const c = canvas(w, h);
    c.imageSmoothingQuality = 'high';
    c.drawImage(source.canvas, x * SS, y * SS, w * SS, h * SS, 0, 0, w, h);
    return c.getImageData(0, 0, w, h);
  };

  const runners = {};
  const r = random(64);
  for (let i = 0; i < 6; i++) runners[`run${i}`] = { kind: 'sprite', frames: [runnerFrame(canvas, see, r, i)] };

  const breathing = lights.filter((l) => l.breathe).map((l, i) => ({ x: l.x, y: l.y, color: l.breathe - 1, phase: (i * 71) & 255 }));
  const car = (from, to, y, color, gap, travelMs, pauseMs, delayMs) =>
    [0, gap].map((dx) => ({
      type: 'sprite', asset: 'carLight', blend: 'add', colors: [color], alpha: [150, 150],
      from: [from + dx, y], to: [to + dx, y], travelMs, pauseMs, delayMs,
    }));

  return {
    id: 'rain',
    name: 'Rain on the window',
    theme: 'city',
    description: 'Street lights glow softly through a wet window while drops slide slowly down the glass.',
    fps: 20,
    background: { image },
    text: { x: 246, y: 140, align: 'center', color: '#fff4e2', shadow: 170 },
    assets: {
      breathing: { kind: 'points', points: breathing },
      signal: { kind: 'points', points: [{ x: 652, y: 210, color: 0, phase: 0 }, { x: 652, y: 241, color: 1, phase: 0 }] },
      breath: { kind: 'mask', frames: [masks.soft(26)] },
      signalDisc: { kind: 'mask', frames: [discMask(14)] },
      carLight: { kind: 'mask', frames: [discMask(13)] },
      band: { kind: 'sprite', frames: [feather(cut(glass, 0, BAND.y, W, BAND.h), 14)] },
      sill: { kind: 'image', frames: [crop(image, 0, SILL, W, H - SILL)] },
      mug: { kind: 'sprite', frames: [cut(room, MUG.x, MUG.y, MUG.w, SILL - MUG.y)] },
      streak: { kind: 'mask', frames: [streakMask(4, 13)] },
      steam: { kind: 'mask', frames: steamFrames(20) },
      ...runners,
    },
    layers: [
      { type: 'lights', points: 'breathing', asset: 'breath', blend: 'add', mode: 'twinkle', periodMs: 11000, alpha: [0, 130], colors: ['#ffb04a', '#46d6d0', '#ff6f7d', '#5a9bff'] },
      { type: 'lights', points: 'signal', asset: 'signalDisc', blend: 'add', mode: 'alternate', periodMs: 13000, alpha: [0, 190], colors: ['#ff4436', '#35dfa0'] },
      ...car(-60, 860, 330, '#ffe2ae', 34, 23000, 16000, 0),
      ...car(860, -60, 316, '#ff4632', 26, 31000, 21000, 3000),
      { type: 'particles', asset: 'streak', count: 40, region: [0, 0, W, SILL], vx: [-34, -26], vy: [250, 330], alpha: [26, 58], colors: ['#b9cbe8', '#e8d9c4'] },
      { type: 'sprite', asset: 'band', from: [0, BAND.y] },
      // Only a couple slide down the left, where the text is.
      { type: 'particles', asset: Object.keys(runners), count: 2, region: [0, 0, 470, SILL + 60], vy: [7, 14], swayPx: 2, swayMs: 9000, alpha: [255, 255] },
      { type: 'particles', asset: Object.keys(runners), count: 7, region: [470, 0, 330, SILL + 60], vy: [7, 20], swayPx: 2, swayMs: 9000, alpha: [255, 255] },
      { type: 'particles', asset: Object.keys(runners), count: 5, region: [470, 0, 330, SILL + 60], vy: [20, 42], swayPx: 2, swayMs: 7000, alpha: [255, 255] },
      { type: 'sprite', asset: 'sill', from: [0, SILL] },
      { type: 'sprite', asset: 'mug', from: [MUG.x, MUG.y] },
      { type: 'sprite', asset: 'steam', from: [632, 252], alpha: [215, 215], colors: ['#ffeede'], frameMs: 150 },
    ],
  };
}

/** Fades the top and bottom rows, so a drop that is only half inside the band shows no seam. */
const feather = (frame, rows) => {
  for (let i = 3; i < frame.data.length; i += 4) {
    const y = ((i / 4 / frame.width) | 0) + 0.5;
    frame.data[i] *= smooth(0, rows, Math.min(y, frame.height - y));
  }
  return frame;
};

const crop = (image, x, y, w, h) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) data.set(image.data.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
  return { width: w, height: h, data };
};

// ---- the street ----------------------------------------------------------------------

/** Every lamp, as { x, y, r, color, a, breathe }. `breathe` is 1 + its colour in the slow layer. */
function streetLights(rnd) {
  const out = [];
  const add = (x, y, r, color, a, breathe = 0) => out.push({ x, y, r, color, a, breathe });
  // Street lamps on both pavements, larger and wider apart towards the viewer.
  [[0.1, 0.5], [0.17, 0.55], [0.28, 0.6], [0.46, 0.62], [0.76, 0.6]].forEach(([s, a], i) => {
    add(VP.x + 252 * s * 1.1, VP.y - 232 * s, 7 + 34 * s, i % 2 ? GOLD : AMBER, a, i === 2 ? 1 : 0);
  });
  [[0.12, 0.5], [0.22, 0.5], [0.36, 0.42], [0.56, 0.3]].forEach(([s, a]) => add(VP.x - 470 * s, VP.y - 76 * s - 4, 6 + 24 * s, AMBER, a));
  // Shop fronts: a low run of mixed colours down the left side and a shorter one on the right.
  for (let i = 0; i < 25; i++) {
    const s = 0.1 + 0.98 * (i / 24) ** 1.15;
    const color = [AMBER, GOLD, ROSE, WHITE, TEAL, AMBER, VIOLET, GOLD, BLUE][i % 9];
    add(VP.x - 560 * s + (rnd() - 0.5) * 16, VP.y + 6 + 46 * s + (rnd() - 0.5) * 40 * (0.3 + s), 6 + 17 * s * (0.7 + 0.6 * rnd()), color, 0.3 + 0.3 * rnd(), i % 6 === 3 ? 1 + (i % 4) : 0);
  }
  for (let i = 0; i < 17; i++) {
    const s = 0.16 + 0.92 * (i / 16);
    const color = [ROSE, GOLD, BLUE, AMBER, TEAL, WHITE, AMBER, VIOLET][i % 8];
    add(VP.x + 256 * s + (rnd() - 0.5) * 18, VP.y + 4 + (rnd() - 0.62) * 150 * s, 7 + 22 * s * (0.6 + 0.6 * rnd()), color, 0.28 + 0.3 * rnd(), i % 5 === 2 ? 1 + (i % 4) : 0);
  }
  // A string of lamps hung across the near end of the street.
  [[512, 96, 17], [560, 128, 20], [618, 138, 23], [684, 124, 27], [752, 34, 34]].forEach(([x, y, r], i) => add(x, y, r, i === 3 ? hex('#ff7a4a') : AMBER, 0.56, i === 1 || i === 3 ? 1 : 0));
  // Traffic waiting where the street narrows.
  for (let i = 0; i < 9; i++) add(VP.x - 42 + i * 11 + rnd() * 5, VP.y + 12 + rnd() * 16, 5 + rnd() * 4, i % 3 === 1 ? WHITE : RED, 0.5);
  // Keep the glass behind the mug's steam plain, or the steam would not show.
  const clear = out.filter((l) => Math.abs(l.x - 662) > 36 + l.r * 0.6 || Math.abs(l.y - 292) > 34 + l.r * 0.5);
  out.length = 0;
  out.push(...clear);
  // A few lit rooms in the dark houses, faint enough to sit behind the clock.
  [[56, 60, 15, VIOLET], [150, 34, 11, BLUE], [330, 92, 12, AMBER], [408, 150, 10, TEAL], [28, 196, 17, AMBER], [452, 60, 9, ROSE]].forEach(([x, y, r, c]) => add(x, y, r, c, 0.13));
  return out;
}

function paintStreet(canvas, lights, rnd, sharp) {
  const flat = canvas(W, H);
  const sky = flat.createLinearGradient(0, 0, 0, 330);
  [[0, '#1b2a62'], [0.38, '#3a3878'], [0.72, '#94507a'], [1, '#ec9560']].forEach(([p, c]) => sky.addColorStop(p, c));
  flat.fillStyle = sky;
  flat.fillRect(0, 0, W, H);

  const wall = (pts, from, to) => {
    const g = flat.createLinearGradient(pts[0][0], 0, pts[1][0], 0);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    flat.fillStyle = g;
    flat.beginPath();
    pts.forEach(([x, y]) => flat.lineTo(x, y));
    flat.fill();
  };
  // Far houses, then the two sides of the street, each stepping down towards the far end.
  wall([[440, 212], [660, 200], [660, 330], [440, 330]], '#4a3c62', '#5a4260');
  wall([[380, 130], [500, 214], [520, 330], [380, 340]], '#1c2348', '#3a3560');
  wall([[-10, -80], [390, 116], [390, 344], [-10, 420]], '#0a1026', '#1a2145');
  wall([[640, 170], [590, 226], [590, 326], [640, 338]], '#33315a', '#46395f');
  wall([[810, -90], [636, 128], [636, 338], [810, 420]], '#10152f', '#262a52');

  // Windows in rows that follow the perspective of their wall.
  for (const [x0, x1, top0, top1, n] of [[-10, 480, -60, 196, 15], [810, 600, -60, 190, 9]])
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 5; k++) {
        const u = ((i + 0.3) / n) ** 0.82;
        const x = lerp(x0, x1, u);
        const y = lerp(lerp(top0, top1, u), lerp(320, 300, u), (k + 0.45) / 5.6);
        if (rnd() > 0.36) continue;
        const s = 1 - u * 0.78;
        const quiet = x < 470 && y < 268;
        flat.fillStyle = css(mix(hex('#ffb45e'), rnd() > 0.7 ? hex('#8fb4ff') : hex('#ffdf9e'), rnd()), (quiet ? 0.42 : 0.8) * (0.6 + 0.4 * rnd()));
        flat.fillRect(x - 9 * s, y - 15 * s, 18 * s, 30 * s);
      }

  // Light spilling out of the shops on to the pavement.
  for (let i = 0; i < 12; i++) {
    const s = 0.12 + i / 13;
    pool(flat, VP.x - 560 * s, VP.y + 40 * s + 6, 40 + 80 * s, 20 + 44 * s, i % 4 === 1 ? hex('#d0405a') : hex('#ff8a2c'), 0.5);
    pool(flat, VP.x + 262 * s, VP.y + 30 * s, 30 + 60 * s, 20 + 60 * s, i % 4 === 2 ? hex('#3a70d0') : hex('#ff8a3c'), 0.42);
  }
  pool(flat, VP.x, VP.y, 230, 120, hex('#ff9a50'), 0.8);

  // The wet road: a dark sheet that repeats the lights as long smears.
  const road = flat.createLinearGradient(0, 330, 0, H);
  road.addColorStop(0, 'rgba(58,34,52,0.45)');
  road.addColorStop(1, 'rgba(16,16,36,0.95)');
  flat.fillStyle = road;
  flat.beginPath();
  [[VP.x - 14, 318], [VP.x + 20, 318], [810, 384], [810, H], [-10, H], [-10, 384]].forEach(([x, y]) => flat.lineTo(x, y));
  flat.fill();
  for (const l of lights) {
    if (l.y < 60 && l.x < 480) continue;
    const drop = 340 + Math.abs(l.x - VP.x) * 0.09;
    pool(flat, l.x, drop + 26, l.r * 1.25, 78, l.color, l.a * 1.05, 0.5);
  }

  const out = canvas(W, H);
  out.filter = `blur(${sharp ? 1.2 : 11}px)`;
  out.drawImage(flat.canvas, -14, -14, W + 28, H + 28);
  out.filter = 'none';
  // Halos first, then the discs painted over them: adding amber light to a blue evening
  // would only give grey.
  for (const l of lights) if (!sharp) pool(out, l.x, l.y, l.r * 3.4, l.r * 3.4, mix(l.color, [255, 120, 40], 0.25), l.a * 0.34);
  for (const l of lights) {
    if (sharp) pool(out, l.x, l.y, l.r * 1.7, l.r * 1.7, l.color, Math.min(1, l.a * 1.9), 0.6);
    else {
      bokeh(out, l.x, l.y, l.r, l.color, Math.min(0.94, l.a * 1.45));
      pool(out, l.x, l.y, l.r, l.r, l.color, l.a * 0.4, 1.4);
    }
  }
  return out;
}

/** A lens disc: nearly even, with the slightly brighter edge of a real out-of-focus lamp. */
function bokeh(ctx, x, y, r, color, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r + 1);
  const pale = mix(color, [255, 255, 255], 0.22);
  g.addColorStop(0, css(mix(color, [255, 255, 255], 0.1), a * 0.86));
  g.addColorStop(0.7, css(color, a * 0.84));
  g.addColorStop(0.9, css(pale, a));
  g.addColorStop(0.96, css(pale, a * 0.8));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r + 1, 0, 7);
  ctx.fill();
}

const discMask = (r) => {
  const size = r * 2 + 3;
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - r - 1, y - r - 1) / r;
      data[y * size + x] = 255 * clamp((0.74 + 0.26 * smooth(0.6, 0.92, d)) * smooth(1.06, 0.93, d));
    }
  return { width: size, height: size, data };
};

/**
 * Steam: three ribbons that sway as they climb and widen. Every wave moves a whole number of
 * turns in the set of frames, so the last frame leads back into the first.
 */
const steamFrames = (n) =>
  Array.from({ length: n }, (_, i) => {
    const w = 60;
    const h = 92;
    const at = (i / n) * Math.PI * 2;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const up = 1 - y / h;
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (const [base, phase, turns, gain] of [[-9, 0, 1, 0.75], [3, 2.1, 1, 1], [11, 4.4, 2, 0.6]]) {
          const mid = w / 2 + base * (1 + up * 0.3) + Math.sin(up * 7.5 + phase - at * turns) * (1.5 + 8 * up);
          const wide = 2.2 + 6.5 * up;
          const body = Math.exp(-(((x - mid) / wide) ** 2)) * (0.62 + 0.38 * Math.sin(up * 11 + phase * 2 - at));
          v += (body * gain * 2) / wide ** 0.45;
        }
        v *= smooth(0, 0.12, up) * smooth(1, 0.42, up) * smooth(0, 8, Math.min(x, w - 1 - x));
        data[y * w + x] = 255 * clamp(v * 0.75);
      }
    }
    return { width: w, height: h, data };
  });

/** One raindrop in the air: a slanted hairline that fades at both ends. */
const streakMask = (w, h) => {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const cx = lerp(w - 1.2, 0.2, y / (h - 1));
    for (let x = 0; x < w; x++) data[y * w + x] = 255 * clamp(1.1 - Math.abs(x - cx)) * Math.sin((Math.PI * (y + 0.5)) / h);
  }
  return { width: w, height: h, data };
};

// ---- the glass -----------------------------------------------------------------------

/** Condensation: a pale film, thickest along the bottom and in the corners. */
function mistAt(noise, x, y) {
  const low = smooth(SILL - 130, SILL, y) * 0.75;
  const side = smooth(90, 0, Math.min(x, W - x)) * 0.4;
  return clamp((low + side) * (0.35 + 1.1 * fbm(noise, x * 0.012, y * 0.016, 4)));
}

function paintMist(ctx, noise) {
  pixels(ctx, (x, y, u) => {
    const m = mistAt(noise, x, y) * 0.34;
    const fleck = (noise(x * 0.9, y * 0.9) - 0.5) * 26 * m;
    const light = (u[0] + u[1] + u[2]) / 3;
    const film = [92 + light * 0.62, 90 + light * 0.6, 112 + light * 0.56];
    return [lerp(u[0], film[0], m) + fleck, lerp(u[1], film[1], m) + fleck, lerp(u[2], film[2], m) + fleck];
  });
}

/** Bilinear lookup in the street picture, clamped at its edges. */
function sampler(img) {
  const d = img.data;
  return (x, y) => {
    x = clamp(x, 0, W - 1.01);
    y = clamp(y, 0, H - 1.01);
    const i = ((y | 0) * W + (x | 0)) * 4;
    const fx = x % 1;
    const fy = y % 1;
    return [0, 1, 2].map((k) => lerp(lerp(d[i + k], d[i + 4 + k], fx), lerp(d[i + W * 4 + k], d[i + W * 4 + 4 + k], fx), fy));
  };
}

/** Pushes a colour away from grey, so the small pictures in the drops still read from afar. */
const vivid = (c) => {
  const grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return c.map((v) => clamp(grey * 0.82 + (v - grey) * 1.6, 0, 255));
};

/**
 * One drop, drawn straight into RGBA data at twice the panel's size. It bends the street
 * behind it: the picture inside is upside down and wide, dark at the rim where the light is
 * bent away, with a bright edge below and a small reflection of the room lamp.
 */
function drop(img, scale, see, d) {
  const { x, y, rx, ry, wob = 0, turn = 0, strength = 1 } = d;
  const reach = 1.35;
  const seen = d.at ?? [x, y];
  // A drop sees almost the whole street, so its view leans towards the lights.
  const vx = lerp(seen[0], VP.x, 0.16);
  const vy = lerp(seen[1], 300, 0.72);
  // The light gathered along the lower edge has the colour of the lamps around the drop.
  const glint = [-60, 0, 60].map((dx) => vivid(see(vx + dx, 306))).reduce((p, c) => (c[0] + c[1] > p[0] + p[1] ? c : p));
  const x0 = Math.max(0, Math.floor((x - rx * reach) * scale));
  const x1 = Math.min(img.width - 1, Math.ceil((x + rx * reach) * scale));
  const y0 = Math.max(0, Math.floor((y - ry * reach) * scale));
  const y1 = Math.min(img.height - 1, Math.ceil((y + ry * reach) * scale));
  for (let py = y0; py <= y1; py++)
    for (let px = x0; px <= x1; px++) {
      const v = ((py + 0.5) / scale - y) / ry;
      // Gravity: narrower at the top, fuller below.
      const u = ((px + 0.5) / scale - x) / (rx * (1 + 0.16 * v));
      const ang = Math.atan2(v, u);
      const q = Math.hypot(u, v) / (1 + wob * (Math.sin(ang * 2 + turn) + 0.6 * Math.sin(ang * 3 + turn * 2.3)));
      const i = (py * img.width + px) * 4;
      const edge = clamp((1 - q) * Math.min(rx, ry) * scale + 0.5);
      let c;
      let a;
      if (edge > 0) {
        const bend = 0.5 + 0.5 * q * q;
        const s = vivid(see(vx - u * bend * 190, vy - v * bend * 128));
        const rim = 1 - 0.82 * smooth(0.6, 1, q) * (1 - 0.55 * smooth(-0.1, 0.9, v));
        const crescent = smooth(0.52, 0.8, q) * smooth(1.02, 0.86, q) * smooth(0.15, 0.95, v);
        const lamp = smooth(0.3, 0.12, Math.hypot(u + 0.34, v + 0.42));
        c = [0, 1, 2].map((k) => (s[k] * 1.18 + 10) * rim + crescent * (glint[k] * 0.62 + 34) * strength + lamp * [235, 215, 185][k] * strength);
        a = edge * (0.6 + 0.4 * strength);
      } else {
        // The shadow the drop throws on the film of water around it.
        a = 0.3 * strength * smooth(1.34, 1, Math.hypot(u, v - 0.1));
        c = [6, 8, 22];
      }
      if (a <= 0) continue;
      const under = img.data[i + 3] / 255;
      const total = a + under * (1 - a);
      for (let k = 0; k < 3; k++) img.data[i + k] = (c[k] * a + img.data[i + k] * under * (1 - a)) / total;
      img.data[i + 3] = total * 255;
    }
}

function paintDrops(ctx, see, noise, rnd) {
  const img = ctx.getImageData(0, 0, W * SS, H * SS);
  const quiet = (x, y) => smooth(500, 440, x) * smooth(282, 250, y);
  const placed = [];
  const cells = new Map();
  const near = (x, y) => {
    const list = [];
    for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) list.push(...(cells.get(((x / 40) | 0) + gx + (((y / 40) | 0) + gy) * 100) ?? []));
    return list;
  };
  const place = (r, tries, gap) => {
    for (let t = 0; t < tries; t++) {
      const x = rnd() * W;
      const y = rnd() * (SILL + 4);
      const calm = quiet(x, y);
      if (calm * 0.45 > rnd()) continue;
      const size = r * (1 - 0.4 * calm);
      if (near(x, y).some((p) => Math.hypot(p.x - x, p.y - y) < p.rx + size + gap)) continue;
      const d = {
        x, y, rx: size, ry: size * (1 + 0.32 * rnd() * smooth(3, 8, size)),
        wob: 0.02 + 0.09 * rnd() * smooth(2, 7, size), turn: rnd() * 7, strength: 1 - 0.5 * calm,
      };
      placed.push(d);
      const key = ((x / 40) | 0) + ((y / 40) | 0) * 100;
      cells.set(key, [...(cells.get(key) ?? []), d]);
      return;
    }
  };
  for (let i = 0; i < 16; i++) place(11 + rnd() * 5, 40, 12);
  for (let i = 0; i < 80; i++) place(6 + rnd() * 4, 30, 5);
  for (let i = 0; i < 330; i++) place(2.8 + rnd() * 2.8, 20, 2.5);
  for (let i = 0; i < 1500; i++) place(0.9 + rnd() * 1.5, 8, 0.8);
  placed.forEach((d) => drop(img, SS, see, d));
  ctx.putImageData(img, 0, 0);
}

/**
 * A drop on its way down, with the clear, beaded track it leaves above it. The panel shows
 * the same picture wherever the drop is, so its view is taken from the middle of the street.
 */
function runnerFrame(canvas, see, rnd, i) {
  const r = [5.5, 6.5, 4.6, 7.2, 5, 6][i];
  const w = Math.ceil(r * 2.7);
  const h = [58, 70, 46, 76, 40, 64][i];
  const big = canvas(w * 4, h * 4);
  const cx = w / 2;
  const headY = h - r * 1.75;
  const img = big.getImageData(0, 0, w * 4, h * 4);
  for (let py = 0; py < headY * 4; py++) {
    const y = py / 4;
    const t = y / headY;
    const half = r * (0.24 + 0.34 * t * t);
    const mid = cx + Math.sin(y * 0.09 + i) * 0.9 * (1 - t);
    for (let px = 0; px < w * 4; px++) {
      const u = (px / 4 - mid) / half;
      if (Math.abs(u) > 1.25) continue;
      const lit = smooth(0.2, 0.75, u) * smooth(1.2, 0.8, u);
      const dark = smooth(-0.2, -0.8, u) * smooth(-1.25, -0.85, u);
      const o = (py * w * 4 + px) * 4;
      const c = mix([16, 18, 42], [214, 200, 206], lit);
      for (let k = 0; k < 3; k++) img.data[o + k] = c[k];
      img.data[o + 3] = 255 * clamp(0.16 + 0.62 * lit + 0.5 * dark) * smooth(0, 0.5, t) * smooth(1.25, 1, Math.abs(u));
    }
  }
  for (let k = 0; k < 4; k++) {
    const y = headY * (0.1 + 0.2 * k + rnd() * 0.08);
    const s = 0.9 + rnd() * 0.9;
    drop(img, 4, see, { x: cx + (rnd() - 0.5) * 2, y, rx: s, ry: s * 1.25, at: [480 + rnd() * 160, 300] });
  }
  drop(img, 4, see, { x: cx, y: headY, rx: r, ry: r * 1.28, wob: 0.02, turn: i, at: [430 + i * 50, 300] });
  big.putImageData(img, 0, 0);
  const out = canvas(w, h);
  out.imageSmoothingQuality = 'high';
  out.drawImage(big.canvas, 0, 0, w, h);
  return out.getImageData(0, 0, w, h);
}

// ---- the room ------------------------------------------------------------------------

/** The window frame's lower rail and a wooden sill, lit by a lamp somewhere to the right. */
function paintSill(ctx, noise) {
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, SILL * SS, W * SS, (H - SILL) * SS);
  ctx.restore();
  const wood = [[0, hex('#1c0f0c')], [0.35, hex('#4a2816')], [0.7, hex('#8a4e26')], [1, hex('#c98544')]];
  pixels(
    ctx,
    (x, y) => {
      const lamp = Math.exp(-(((x - 700) / 330) ** 2));
      if (y < SILL + 12) {
        const v = (y - SILL) / 12;
        const face = 0.2 + 0.16 * lamp + 0.3 * smooth(0.22, 0.02, v) * (0.5 + lamp) - 0.16 * smooth(0.7, 1, v);
        return ramp(wood, face + (fbm(noise, x * 0.02, y * 0.6, 3) - 0.5) * 0.1);
      }
      const v = (y - SILL - 12) / (H - SILL - 12);
      const warp = fbm(noise, x * 0.006, v * 3, 3) * 5;
      const ring = 0.5 + 0.5 * Math.sin((v * 7 + warp) * 5);
      const pore = fbm(noise, x * 0.03, y * 1.6, 4);
      const light = 0.25 + 0.42 * lamp + 0.1 * v - 0.2 * smooth(0.16, 0, v);
      const c = ramp(wood, light + ring * 0.09 + (pore - 0.5) * 0.26);
      // The street's glow lies faintly on the varnish.
      const cool = 0.16 * smooth(0.5, 0.05, v) * (0.5 + 0.5 * fbm(noise, x * 0.02, 4, 2));
      return mix(c, [120, 104, 150], cool);
    },
    SILL,
    H,
  );
}

function paintMug(ctx, noise) {
  const cx = 660;
  const top = 340;
  const base = 446;
  const rx = 39;
  const g = ctx;
  g.save();
  g.scale(SS, SS);
  // Its shadow and the warm light around it on the wood.
  g.save();
  g.filter = 'blur(7px)';
  g.fillStyle = 'rgba(14,6,8,0.75)';
  g.beginPath();
  g.ellipse(cx - 22, base - 1, 56, 8, 0, 0, 7);
  g.fill();
  g.restore();

  // The handle, on the left, away from the lamp.
  for (const [width, color] of [[13, '#4a2024'], [11, '#5c2a29'], [9, '#6f342d'], [7, '#823f33'], [5, '#96503c'], [3, '#ab6248'], [1.4, '#c98660']]) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - rx + 3, top + 24);
    g.bezierCurveTo(cx - rx - 27, top + 18, cx - rx - 26, top + 74, cx - rx + 6, top + 74);
    g.stroke();
  }
  g.restore();

  const body = (x, y) => {
    const v = (y - top) / (base - top);
    const half = rx * (1 - 0.1 * smooth(0.62, 1, v) - 0.03 * Math.sin(v * 3));
    const u = (x - cx) / half;
    const bottom = base - 9 + 9 * Math.sqrt(Math.max(0, 1 - u * u));
    if (Math.abs(u) > 1 || y > bottom || y < top) return null;
    return [u, v];
  };
  const glaze = [[0, hex('#2a1018')], [0.3, hex('#6e2c26')], [0.62, hex('#b8573a')], [0.85, hex('#ec9a5c')], [1, hex('#ffd9a0')]];
  const img = g.getImageData(0, 0, W * SS, H * SS);
  const put = (px, py, c, a) => {
    const i = (py * W * SS + px) * 4;
    const under = img.data[i + 3] / 255;
    const total = a + under * (1 - a);
    for (let k = 0; k < 3; k++) img.data[i + k] = (c[k] * a + img.data[i + k] * under * (1 - a)) / total;
    img.data[i + 3] = 255 * total;
  };
  for (let py = top * SS - 24; py < (base + 4) * SS; py++)
    for (let px = (cx - rx - 3) * SS; px < (cx + rx + 3) * SS; px++) {
      const x = px / SS;
      const y = py / SS;
      const b = body(x, y);
      if (b) {
        const [u, v] = b;
        const turn = Math.asin(clamp(u, -1, 1));
        let l = 0.2 + 0.56 * smooth(-0.9, 1, Math.sin(turn + 0.05)) - 0.16 * smooth(0.82, 1, u);
        l += 0.38 * Math.exp(-(((u - 0.56) / 0.09) ** 2)) * smooth(0.05, 0.2, v) * smooth(0.8, 0.5, v);
        l += (fbm(noise, x * 0.25, y * 0.25, 3) - 0.5) * 0.09;
        l -= 0.16 * smooth(0.86, 1, v);
        let c = ramp(glaze, l);
        // Cream glaze that ran down from the lip before the firing.
        const run = 0.15 + 0.17 * (0.5 + 0.5 * Math.sin(turn * 5.5 + 1)) ** 2.2 + 0.07 * (0.5 + 0.5 * Math.sin(turn * 9 + 4)) ** 2;
        const cream = smooth(run + 0.02, run - 0.02, v);
        c = mix(c, ramp([[0, hex('#4a3440')], [0.5, hex('#c09a7c')], [1, hex('#fff0d2')]], l + 0.1), cream);
        // Cool street light on the side that faces away from the lamp.
        const cool = smooth(-0.72, -0.98, u) * 0.5;
        put(px, py, mix(c, [120, 130, 200], cool), 1);
      }
      // The opening: a cream lip, the inside wall and the tea.
      const e = Math.hypot((x - cx) / rx, (y - top) / 9.5);
      if (e < 1) {
        const side = (x - cx) / rx;
        const lip = mix([150, 116, 104], [255, 240, 212], smooth(-1, 0.8, side + (y < top ? 0.3 : 0)));
        put(px, py, lip, clamp((1 - e) * 20));
        const inner = Math.hypot((x - cx) / (rx - 3), (y - top - 0.4) / 7.6);
        if (inner < 1) {
          const wall = mix([84, 48, 44], [214, 158, 116], smooth(0.6, -1, side));
          const tea = mix([92, 36, 14], [214, 116, 44], smooth(-0.3, 0.9, side) * 0.7 + 0.2 * smooth(0, 5, y - top));
          put(px, py, mix(wall, tea, smooth(1.03, 0.97, Math.hypot(side / 0.86, (y - top - 2.2) / 5.4))), clamp((1 - inner) * 16));
        }
      }
    }
  g.putImageData(img, 0, 0);
}
