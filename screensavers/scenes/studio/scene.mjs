// Recording studio: a control room at night, seen from the engineer's chair.
//
// The room is a small 3D model. Every pixel follows a ray through distance functions until it
// meets a surface, so lamps, shadows and reflections agree everywhere. There are four passes,
// back to front: the live room behind the glass, the wall with its window, the console, and
// the microphone. They add up in linear light and share one bloom and one tone curve.
//
// The meters are painted fully lit. The panel moves a dark cover over the segments that are
// off, and swings the needles, in time with the same eight-beat phrase.

import { W, H, SS, clamp, fbm, lerp, makeNoise, mix, smooth } from '../../lib/paint.mjs';

const TAU = Math.PI * 2;
const PW = W * SS;
const PH = H * SS;

// ------------------------------------------------------------------ camera, metres

const EYE = 1.55;
const FOCAL = 800;
const PITCH = (11 * Math.PI) / 180;
const CP = Math.cos(PITCH);
const SP = Math.sin(PITCH);

/** World point to panel pixels. */
const project = (x, y, z) => {
  const dy = y - EYE;
  const depth = z * CP - dy * SP;
  return [W / 2 + (FOCAL * x) / depth, H / 2 - (FOCAL * (dy * CP + z * SP)) / depth];
};

// ------------------------------------------------------------------ layout

const WALL = 4.2;
const HOLE = { x0: 0.5, x1: 3.2, y0: 0.86, y1: 1.72 };
// The console's playing surface: near edge, far edge and slope.
const DESK = { z0: 1.24, y0: 0.857, z1: 1.75, y1: 0.98 };
const SLOPE = Math.atan2(DESK.y1 - DESK.y0, DESK.z1 - DESK.z0);
const CS = Math.cos(SLOPE);
const SN = Math.sin(SLOPE);
const DESK_LEN = Math.hypot(DESK.y1 - DESK.y0, DESK.z1 - DESK.z0);
const STRIP = 0.052;
// The meter bridge faces the camera squarely, so its meters are exact rectangles of pixels.
const BRIDGE = { top: 258, bottom: 338, depth: DESK.z1 * CP + (EYE - DESK.y1) * SP };
const SEG = { n: 12, w: 9, h: 3, pitch: 4, top: 278 };
const LADDERS = [];
for (let i = 0; i < 12; i++) LADDERS.push(34 + i * 19);
for (let i = 0; i < 12; i++) LADDERS.push(557 + i * 19);
const VU = [{ x: 296, y: 270 }, { x: 412, y: 270 }];
const VU_W = 96;
const VU_H = 58;
const NEEDLE = { dx: 14, dy: 11, w: 68, h: 36, px: 34, py: 56, len: 45 };

const STEPS = 48;
const STEP_MS = 100;

// ------------------------------------------------------------------ distance functions

let mat = 0;
let cellX = 0;
let cellV = 0;

const rbox = (x, y, z, hx, hy, hz, r) => {
  const qx = Math.abs(x) - hx + r;
  const qy = Math.abs(y) - hy + r;
  const qz = Math.abs(z) - hz + r;
  const ax = qx > 0 ? qx : 0;
  const ay = qy > 0 ? qy : 0;
  const az = qz > 0 ? qz : 0;
  return Math.sqrt(ax * ax + ay * ay + az * az) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
/** Upright cylinder with rounded rims. */
const tube = (x, y, z, r, h, round = 0) => {
  const dx = Math.sqrt(x * x + z * z) - r + round;
  const dy = Math.abs(y) - h + round;
  const ax = dx > 0 ? dx : 0;
  const ay = dy > 0 ? dy : 0;
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(dx, dy), 0) - round;
};
const rod = (x, y, z, a, b, r) => {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - r;
};
const hash = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function march(map, o, d, near, far, steps = 110) {
  let t = near;
  for (let i = 0; i < steps; i++) {
    const h = map(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
    if (h < 0.0004 * t + 0.00005) return t;
    t += h;
    if (t > far) return -1;
  }
  return t;
}

function normal(map, x, y, z, e) {
  const a = map(x + e, y - e, z - e);
  const b = map(x - e, y - e, z + e);
  const c = map(x - e, y + e, z - e);
  const d = map(x + e, y + e, z + e);
  const nx = a - b - c + d;
  const ny = -a - b + c + d;
  const nz = -a + b - c + d;
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  return [nx / l, ny / l, nz / l];
}

function shadow(map, x, y, z, dx, dy, dz, far, k, near) {
  let res = 1;
  let t = near;
  for (let i = 0; i < 26 && t < far; i++) {
    const h = map(x + dx * t, y + dy * t, z + dz * t);
    if (h < near * 0.02) return 0;
    res = Math.min(res, (k * h) / t);
    t += Math.max(h, near * 0.5);
  }
  return res;
}

function occlusion(map, x, y, z, n, size) {
  let o = 0;
  let w = 1;
  for (let i = 1; i <= 4; i++) {
    const h = (size * i) / 4;
    o += Math.max(0, h - map(x + n[0] * h, y + n[1] * h, z + n[2] * h)) * w;
    w *= 0.62;
  }
  return clamp(1 - (o * 1.5) / size);
}

/**
 * Lights one point. `m` = { c: albedo, s: shine 0-1, g: gloss exponent, metal }.
 * A light is { p: position, c: colour, k: shadow hardness }.
 */
function light(map, p, n, d, m, lights, ambient, env, scale) {
  const ao = occlusion(map, p[0], p[1], p[2], n, scale);
  const up = 0.5 + 0.5 * n[1];
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) out[k] = m.c[k] * ambient[k] * (0.45 + 0.55 * up) * ao * (m.metal ? 0.3 : 1);
  for (const l of lights) {
    let lx = l.p[0] - p[0];
    let ly = l.p[1] - p[1];
    let lz = l.p[2] - p[2];
    const dist = Math.sqrt(lx * lx + ly * ly + lz * lz);
    lx /= dist;
    ly /= dist;
    lz /= dist;
    const nl = n[0] * lx + n[1] * ly + n[2] * lz;
    if (nl <= 0) continue;
    const sh = l.k ? shadow(map, p[0] + n[0] * scale * 0.03, p[1] + n[1] * scale * 0.03, p[2] + n[2] * scale * 0.03, lx, ly, lz, Math.min(dist, scale * 14), l.k, scale * 0.06) : 1;
    if (sh <= 0) continue;
    const fall = sh / (dist * dist);
    let hx = lx - d[0];
    let hy = ly - d[1];
    let hz = lz - d[2];
    const hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
    const spec = m.s * Math.max(0, (n[0] * hx + n[1] * hy + n[2] * hz) / hl) ** m.g * (m.g * 0.12 + 0.4);
    for (let k = 0; k < 3; k++) out[k] += l.c[k] * fall * nl * ((m.metal ? 0.25 : 1) * m.c[k] + spec * (m.metal ? m.c[k] : 1));
  }
  if (env) {
    const dn = 2 * (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
    const e = env(d[0] - dn * n[0], d[1] - dn * n[1], d[2] - dn * n[2]);
    const f = m.metal ? 1 : 0.04 + 0.5 * (1 + dn / 2) ** 4;
    for (let k = 0; k < 3; k++) out[k] += e[k] * m.s * f * (0.35 + 0.65 * ao) * (m.metal ? m.c[k] : 1);
  }
  return out;
}

// The buttons are shared by the picture and by the glows the panel moves over them.
const master = (i) => i === 3 || i === 4 || i === 5;
const GLOW = { green: [0.04, 0.62, 0.16], amber: [0.95, 0.4, 0.04], cyan: [0.03, 0.44, 0.75], white: [0.8, 0.6, 0.36], violet: [0.36, 0.13, 0.85] };
/** The colour of a lit button, or null for one that is off. */
const button = (i, row) => {
  const h = hash(i + 0.5, row + 7);
  if (master(i)) return h < 0.16 ? null : [GLOW.violet, GLOW.cyan, GLOW.white, GLOW.amber][Math.floor(hash(i, row + 31) * 4)];
  if (row === 0) return h < 0.72 ? GLOW.green : null;
  if (row === 1) return h < 0.34 ? GLOW.amber : null;
  return null;
};

// ------------------------------------------------------------------ the picture

function paint(rnd) {
  const noise = makeNoise(rnd);
  const film = new Float32Array(PW * PH * 3);

  /** Runs `at(px, py, under)` for every pixel in rows y0..y1; it returns linear [r, g, b, alpha]. */
  const pass = (y0, y1, at, target = film, x0 = 0, x1 = W) => {
    for (let j = Math.max(0, Math.floor(y0 * SS)); j < Math.min(PH, y1 * SS); j++)
      for (let i = Math.max(0, Math.floor(x0 * SS)); i < Math.min(PW, x1 * SS); i++) {
        const c = at((i + 0.5) / SS, (j + 0.5) / SS, i, j);
        if (!c) continue;
        const o = (j * PW + i) * 3;
        const a = c[3] ?? 1;
        for (let k = 0; k < 3; k++) target[o + k] += (c[k] - target[o + k]) * a;
      }
  };
  const eye = [0, EYE, 0];
  const ray = (px, py) => {
    const x = (px - W / 2) / FOCAL;
    const y = -(py - H / 2) / FOCAL;
    const l = Math.sqrt(x * x + y * y + 1);
    return [x / l, (y * CP - SP) / l, (y * SP + CP) / l];
  };
  /** Three box blurs: close to a Gaussian of about `r` pixels. */
  const blur = (src, r) => {
    let a = Float32Array.from(src);
    let b = new Float32Array(src.length);
    const run = (from, to, n, m, stepN, stepM) => {
      for (let j = 0; j < m; j++)
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          const idx = (i) => (j * stepM + clamp(i, 0, n - 1) * stepN) * 3 + k;
          for (let i = -r; i <= r; i++) sum += from[idx(i)];
          for (let i = 0; i < n; i++) {
            to[idx(i)] = sum / (2 * r + 1);
            sum += from[idx(i + r + 1)] - from[idx(i - r)];
          }
        }
    };
    for (let q = 0; q < 3; q++) {
      run(a, b, PW, PH, 1, PW);
      run(b, a, PH, PW, PW, 1);
    }
    return a;
  };

  // ---------------------------------------------------------------- the live room

  const bulbs = [];
  for (const [x, y, z] of [[1.25, 1.62, 6.4], [2.05, 1.5, 6.9], [2.75, 1.66, 6.2], [3.6, 1.56, 7]]) bulbs.push({ x, y, z });
  const KIT = [2.45, 0.42, 6.35];
  const drum = (x, y, z, cx, cy, cz, r, h, tilt) => {
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    const Y = (y - cy) * c - (z - cz) * s;
    const Z = (y - cy) * s + (z - cz) * c;
    return [tube(x - cx, Y, Z, r, h, 0.01), Math.abs(Y) - h + 0.03];
  };
  const live = (x, y, z) => {
    let best = 8.2 - z;
    mat = 1;
    // Upright slats on the far wall.
    const s = Math.abs(((x + 40) % 0.16) - 0.08);
    const slat = Math.max(Math.abs(z - 8.15) - 0.06, s - 0.05);
    if (slat < best) { best = slat; mat = 2; }
    if (y < best) { best = y; mat = 3; }
    const side = 4.6 - x;
    if (side < best) { best = side; mat = 1; }
    const put = (d, m) => { if (d < best) { best = d; mat = m; } };
    put(rbox(x - KIT[0], y - 0.2, z - KIT[2], 1.1, 0.2, 0.8, 0.02), 4);
    const kx = x - KIT[0];
    const ky = y - KIT[1];
    const kz = z - KIT[2];
    if (Math.hypot(kx, ky - 0.5, kz) < 1.6) {
      const kick = tube(kx, kz, ky - 0.3, 0.3, 0.2, 0.015);
      put(kick, Math.abs(kz) > 0.17 ? (kz < 0 && Math.hypot(kx, ky - 0.3) < 0.26 ? 6 : 7) : 5);
      for (const [cx, cy, cz, r, h, tilt] of [[-0.22, 0.78, -0.05, 0.16, 0.11, -0.35], [0.2, 0.78, -0.05, 0.17, 0.12, -0.35], [0.66, 0.42, 0.05, 0.22, 0.2, 0], [-0.62, 0.56, 0, 0.19, 0.08, 0]]) {
        const [d, rim] = drum(kx, ky, kz, cx, cy, cz, r, h, tilt);
        put(d, rim > 0 ? 7 : 5);
      }
      for (const [cx, cy, cz, r, tilt] of [[-0.72, 1.02, 0.1, 0.24, -0.28], [0.72, 1.12, 0.05, 0.27, -0.3], [-1.0, 0.82, -0.05, 0.19, -0.05]]) {
        const c = Math.cos(tilt);
        const q = Math.sin(tilt);
        const Y = (ky - cy) * c - (kz - cz) * q;
        const Z = (ky - cy) * q + (kz - cz) * c;
        const rr = Math.hypot(kx - cx, Z);
        put(tube(kx - cx, Y + rr * 0.12, Z, r, 0.008) * 0.8, 8);
        put(rod(kx, ky, kz, [cx, 0, cz + 0.05], [cx, cy, cz], 0.012), 7);
      }
    }
    // A guitar on a stand, and an amplifier.
    const gx = x - 1.02;
    const gy = y - 0.95;
    const gz = z - 5.9;
    if (Math.hypot(gx, gy - 0.2, gz) < 1.1) {
      const lean = gz - gy * 0.12;
      const body = Math.min(Math.hypot(gx, gy + 0.12) - 0.2, Math.hypot(gx, gy - 0.16) - 0.15, Math.hypot(gx * 1.4, gy - 0.02) - 0.16);
      put(Math.max(body, Math.abs(lean) - 0.05) * 0.8, Math.hypot(gx, gy - 0.07) < 0.055 ? 10 : 9);
      put(rbox(gx, gy - 0.58, lean + 0.05, 0.028, 0.36, 0.015, 0.005), 10);
      put(rbox(gx, gy - 0.99, lean + 0.05, 0.042, 0.08, 0.012, 0.005), 9);
    }
    put(rbox(x - 1.62, y - 0.7, z - 7.2, 0.34, 0.3, 0.16, 0.03), 11);
    for (const b of bulbs) {
      put(rod(x, y, z, [b.x, b.y + 0.12, b.z], [b.x, 3, b.z], 0.008), 10);
      put(tube(x - b.x, y - b.y - 0.1, z - b.z, 0.03, 0.04, 0.01), 7);
      const r = Math.hypot(x - b.x, (y - b.y) * 0.85, z - b.z) - 0.06;
      if (r < best) { best = r; mat = 12; }
    }
    return best;
  };
  const liveMats = {
    1: { c: [0.1, 0.055, 0.04], s: 0, g: 8 },
    2: { c: [0.42, 0.21, 0.1], s: 0.08, g: 20 },
    3: { c: [0.2, 0.1, 0.06], s: 0.2, g: 30 },
    4: { c: [0.2, 0.12, 0.12], s: 0.02, g: 10 },
    5: { c: [0.05, 0.2, 0.24], s: 0.5, g: 50 },
    6: { c: [0.75, 0.68, 0.58], s: 0.05, g: 20 },
    7: { c: [0.7, 0.66, 0.6], s: 0.8, g: 40, metal: true },
    8: { c: [0.95, 0.68, 0.3], s: 0.9, g: 24, metal: true },
    9: { c: [0.62, 0.27, 0.08], s: 0.4, g: 50 },
    10: { c: [0.05, 0.03, 0.025], s: 0.2, g: 30 },
    11: { c: [0.09, 0.08, 0.08], s: 0.05, g: 20 },
  };
  const liveLights = bulbs.map((b) => ({ p: [b.x, b.y - 0.05, b.z - 0.12], c: [0.72, 0.34, 0.13], k: 0 }));
  liveLights.push({ p: [1.0, 2.6, 4.7], c: [1.5, 0.8, 0.42], k: 9 });
  liveLights.push({ p: [4.2, 1.2, 7.6], c: [0.35, 0.3, 1.1], k: 0 });
  const liveEnv = (x, y) => {
    const t = clamp(y * 0.8 + 0.3);
    return [0.55 * t, 0.3 * t, 0.16 * t];
  };
  const beyond = new Float32Array(film.length);
  const [holeL] = project(HOLE.x0, 1.3, WALL);
  pass(20, 262, (px, py) => {
    const d = ray(px, py);
    const t = march(live, eye, d, 4.3, 10, 90);
    if (t < 0) return [0.02, 0.01, 0.01];
    const p = [d[0] * t, EYE + d[1] * t, d[2] * t];
    live(p[0], p[1], p[2]);
    if (mat === 12) return [9, 5.4, 2.4];
    const m = liveMats[mat];
    const n = normal(live, p[0], p[1], p[2], 0.004);
    if (mat === 2) {
      const g = 0.75 + 0.5 * fbm(noise, p[0] * 40, p[1] * 3, 3);
      m.g = 20;
      return light(live, p, n, d, { ...m, c: m.c.map((v) => v * g) }, liveLights, [0.07, 0.045, 0.06], null, 0.2);
    }
    return light(live, p, n, d, m, liveLights, [0.07, 0.045, 0.06], liveEnv, 0.2);
  }, beyond, holeL - 12);
  const liveSoft = blur(beyond, 2);
  const liveGlow = blur(beyond, 15);

  // ---------------------------------------------------------------- wall and window

  const TILE = 0.62;
  const wall = (x, y, z) => {
    let best = WALL - z;
    mat = 1;
    const inHole = rbox(x - (HOLE.x0 + HOLE.x1) / 2, y - (HOLE.y0 + HOLE.y1) / 2, z - WALL, (HOLE.x1 - HOLE.x0) / 2, (HOLE.y1 - HOLE.y0) / 2, 3, 0.02);
    best = Math.max(best, -inHole);
    const frame = Math.max(rbox(x - (HOLE.x0 + HOLE.x1) / 2, y - (HOLE.y0 + HOLE.y1) / 2, z - WALL, (HOLE.x1 - HOLE.x0) / 2 + 0.07, (HOLE.y1 - HOLE.y0) / 2 + 0.07, 0.07, 0.012), -inHole);
    if (x < HOLE.x0 - 0.1) {
      const u = (x + 31 * TILE - (HOLE.x0 - 0.13)) / TILE;
      const v = (y + 0.24) / TILE;
      cellX = Math.floor(u);
      cellV = Math.floor(v);
      const lx = (u - cellX - 0.5) * TILE;
      const ly = (v - cellV - 0.5) * TILE;
      const wedge = (cellX + cellV) % 2 === 0;
      const depth = wedge ? 0.05 : 0.075;
      let d = rbox(lx, ly, z - WALL, TILE / 2 - 0.016, TILE / 2 - 0.016, depth, 0.018);
      if (wedge) {
        // Foam wedges standing on a thin base.
        const s = 0.0755;
        const w = Math.abs((((lx + 5 * s) % s) + s) % s - s / 2);
        const ridge = Math.max(rbox(lx, ly, z - WALL, TILE / 2 - 0.02, TILE / 2 - 0.02, 0.12, 0.004), (WALL - 0.12 - z + w * 1.75) * 0.5);
        d = Math.min(d, ridge);
      }
      if (d < best) { best = d; mat = wedge ? 3 : 2; }
    }
    if (frame < best) { best = frame; mat = 4; }
    return best;
  };
  const wallLights = [
    { p: [-2.1, 2.75, 3.72], c: [0.36, 0.17, 1.15], k: 7 },
    { p: [-0.7, 2.75, 3.72], c: [0.62, 0.17, 0.62], k: 7 },
    { p: [0.6, 2.7, 3.7], c: [0.95, 0.4, 0.24], k: 7 },
    { p: [-2.6, 0.5, 3.4], c: [0.05, 0.36, 0.5], k: 0 },
    { p: [1.5, 1.3, 3.2], c: [0.36, 0.2, 0.09], k: 0 },
  ];
  const wallMats = {
    1: { c: [0.05, 0.045, 0.06], s: 0, g: 8 },
    2: { c: [0.2, 0.19, 0.24], s: 0, g: 8 },
    3: { c: [0.13, 0.125, 0.16], s: 0, g: 8 },
    4: { c: [0.2, 0.1, 0.05], s: 0.25, g: 26 },
  };
  pass(0, 270, (px, py, i, j) => {
    const d = ray(px, py);
    const t = march(wall, eye, d, 3.7, 5.4, 90);
    const o = (j * PW + i) * 3;
    if (t < 0) {
      // Glass: the live room, its glow, and a faint slanting reflection.
      const sheen = smooth(0.35, 0.5, Math.sin((px + py * 0.55) * 0.021 + 0.6)) * 0.012;
      return [0, 1, 2].map((k) => liveSoft[o + k] * 0.78 + liveGlow[o + k] * 0.16 + sheen * [0.9, 0.8, 1.2][k]);
    }
    const p = [d[0] * t, EYE + d[1] * t, d[2] * t];
    wall(p[0], p[1], p[2]);
    const m = { ...wallMats[mat] };
    const id = mat;
    const tone = id === 2 || id === 3 ? 0.8 + 0.4 * hash(cellX, cellV) : 1;
    const weave = id === 2 ? 0.86 + 0.28 * noise(p[0] * 160, p[1] * 160) : id === 4 ? 0.7 + 0.6 * fbm(noise, p[0] * 6, p[1] * 60, 3) : 0.9 + 0.2 * noise(p[0] * 60, p[1] * 60);
    m.c = m.c.map((v) => v * tone * weave);
    const n = normal(wall, p[0], p[1], p[2], 0.002);
    const c = light(wall, p, n, d, m, wallLights, [0.05, 0.045, 0.08], null, 0.12);
    // Light spilling out of the live room onto the frame and the panels beside it.
    const spill = Math.exp(-Math.max(0, HOLE.x0 - p[0]) * 3) * 0.035;
    return [c[0] + spill * m.c[0] * 9, c[1] + spill * m.c[1] * 5, c[2] + spill * m.c[2] * 2.6];
  });

  // ---------------------------------------------------------------- the console

  const bridgeBox = (x, y, z) => {
    const dy = y - EYE;
    const cz = z * CP - dy * SP;
    const cy = dy * CP + z * SP;
    const s = BRIDGE.depth / FOCAL;
    const top = (H / 2 - BRIDGE.top) * s;
    const bottom = (H / 2 - BRIDGE.bottom) * s;
    return rbox(x, cy - (top + bottom) / 2, cz - BRIDGE.depth - 0.07, 3, (top - bottom) / 2, 0.07, 0.006);
  };
  /** How far each fader is pushed up, 0 to 1: neighbours sit in loose groups. */
  const push = (i) => clamp(0.5 + 0.28 * Math.sin(i * 0.7 + 1) + (hash(i, 3) - 0.5) * 0.4, 0.06, 0.94);
  const FADER = [0.06, 0.27];
  const desk = (x, y, z) => {
    const dz = z - DESK.z0;
    const dy = y - DESK.y0;
    const v = dz * CS + dy * SN;
    const w = -dz * SN + dy * CS;
    let best = w;
    mat = 1;
    const ci = Math.floor(x / STRIP);
    const lx = x - (ci + 0.5) * STRIP;
    if (w < 0.045 && v < DESK_LEN) {
      cellX = ci;
      let d = 9;
      let m = 0;
      let edge = STRIP / 2 - Math.abs(lx);
      // A groove between channel strips.
      best = Math.max(w, 0.0016 - edge);
      if (v > FADER[0] - 0.02 && v < FADER[1] + 0.02) {
        cellV = -1;
        const slot = Math.max(Math.abs(lx) - 0.0022, Math.abs(v - (FADER[0] + FADER[1]) / 2) - 0.105);
        best = Math.max(best, -Math.max(slot, -w - 0.006));
        const at = lerp(FADER[0] + 0.02, FADER[1] - 0.02, push(ci));
        const saddle = 0.004 * (1 - Math.min(1, Math.abs(v - at) / 0.017));
        d = rbox(lx, w - 0.009, v - at, 0.0115, 0.0095, 0.019, 0.003) + saddle;
        m = Math.abs(v - at) < 0.0017 ? 4 : 3;
      } else if (v > 0.285) {
        const row = Math.floor((v - 0.285) / 0.046);
        const lv = v - 0.285 - (row + 0.5) * 0.046;
        cellV = row;
        edge = Math.min(edge, 0.023 - Math.abs(lv));
        if (row < 2 || master(ci)) {
          d = rbox(lx, w - 0.003, lv, 0.0155, 0.006, 0.0125, 0.003);
          m = 5;
        } else if (v < DESK_LEN - 0.012) {
          const r = Math.hypot(lx, lv);
          d = Math.min(tube(lx, w - 0.003, lv, 0.0175, 0.003, 0.0015), tube(lx, w - 0.013, lv, 0.0135 - w * 0.12, 0.012, 0.002));
          const a = (hash(ci, row) - 0.5) * 4.2;
          const along = lx * Math.sin(a) + lv * Math.cos(a);
          const off = Math.abs(lx * Math.cos(a) - lv * Math.sin(a));
          m = off < 0.0017 && along > 0.002 && w > 0.01 ? 4 : w > 0.0235 && r < 0.0105 ? 7 : 6;
        }
      }
      if (d < best) { best = d; mat = m; }
      // Never step past this cell while something in the next one could be nearer.
      best = Math.min(best, Math.max(edge + 0.0025, w - 0.03));
    } else best = w - 0.03;
    const b = bridgeBox(x, y, z);
    if (b < best) { best = b; mat = 8; }
    return best * 0.92;
  };
  const CAPS = [[0.05, 0.22, 0.3], [0.5, 0.3, 0.08], [0.32, 0.33, 0.36], [0.12, 0.28, 0.12], [0.3, 0.16, 0.42]];
  const deskLights = [
    { p: [0.62, 1.95, 1.75], c: [0.76, 0.43, 0.2], k: 10 },
    { p: [-1.5, 1.7, 2.1], c: [0.3, 0.2, 0.75], k: 8 },
    { p: [0.1, 1.2, 1.62], c: [0.02, 0.013, 0.007], k: 0 },
  ];
  const deskEnv = (x, y, z) => {
    const warm = Math.exp(-((x - 0.25) ** 2) * 6) * smooth(0.1, 0.7, y);
    const cool = smooth(0.2, -0.8, x) * smooth(0, 0.6, y);
    return [0.03 + 0.7 * warm + 0.12 * cool, 0.028 + 0.4 * warm + 0.08 * cool, 0.045 + 0.2 * warm + 0.34 * cool];
  };
  pass(BRIDGE.top - 14, H, (px, py) => {
    const d = ray(px, py);
    const t = march(desk, eye, d, 1.0, 2.6, 150);
    if (t < 0) return null;
    const p = [d[0] * t, EYE + d[1] * t, d[2] * t];
    desk(p[0], p[1], p[2]);
    const id = mat;
    const cx = cellX;
    const cv = cellV;
    if (id === 8 && py > BRIDGE.top + 1 && py < BRIDGE.bottom) return null;
    const m = {
      1: { c: [0.075, 0.075, 0.088], s: 0.35, g: 26 },
      3: { c: [0.42, 0.42, 0.45], s: 0.5, g: 40 },
      4: { c: [0.9, 0.88, 0.82], s: 0.1, g: 20 },
      5: { c: [0.13, 0.13, 0.15], s: 0.4, g: 40 },
      6: { c: [0.045, 0.045, 0.052], s: 0.6, g: 36 },
      7: { c: CAPS[(cv * 2 + (hash(cx >> 3, 5) > 0.5 ? 1 : 0)) % CAPS.length], s: 0.5, g: 40 },
      8: { c: [0.07, 0.068, 0.08], s: 0.4, g: 40 },
    }[id];
    const n = normal(desk, p[0], p[1], p[2], 0.0004);
    const c = light(desk, p, n, d, m, deskLights, [0.07, 0.06, 0.11], deskEnv, 0.03);
    if (id === 5) {
      const g = button(cx, cv);
      if (g) for (let k = 0; k < 3; k++) c[k] = c[k] * 0.4 + g[k] * (n[1] > 0.6 ? 1.15 : 0.5);
    }
    return c;
  });

  // The face of the meter bridge, with a hood shadow along its top edge.
  const face = (px, py) => {
    const v = (py - BRIDGE.top) / (BRIDGE.bottom - BRIDGE.top);
    const brush = 0.85 + 0.3 * noise(px * 0.05, py * 2.2);
    const warm = Math.exp(-(((px - 560) / 230) ** 2));
    const k = (0.02 + 0.03 * smooth(0, 0.25, v)) * brush;
    let c = [k * (0.7 + warm * 1.3), k * (0.66 + warm * 0.75), k * (1.05 + warm * 0.25)];
    for (const vu of VU) {
      const x = px - vu.x;
      const y = py - vu.y;
      if (x < -5 || y < -5 || x > VU_W + 5 || y > VU_H + 5) continue;
      if (x < 0 || y < 0 || x > VU_W || y > VU_H) { c = y < 0 ? [0.012, 0.011, 0.012] : [0.07, 0.055, 0.045]; continue; }
      // Lit from below behind a cream card.
      const r = Math.hypot((x - VU_W / 2) / 62, (y - VU_H - 6) / 64);
      const b = 0.7 * Math.exp(-r * r * 1.3) + 0.06;
      c = [b * 1.0, b * 0.6, b * 0.23];
      const ax = x - NEEDLE.dx - NEEDLE.px;
      const ay = NEEDLE.dy + NEEDLE.py - y;
      const a = Math.atan2(ax, ay);
      const q = Math.hypot(ax, ay);
      const span = Math.abs(a) < 0.82;
      const hot = a > 0.42;
      const line = span ? smooth(1.3, 0.5, Math.abs(q - 47)) : 0;
      const u = ((a + 0.82) / 0.82) * 5;
      const near = Math.abs(u - Math.round(u)) * (0.82 / 5) * q;
      const tick = span && q > 47 && q < (Math.round(u) % 5 === 0 ? 54 : 51.5) ? smooth(1.1, 0.4, near) : 0;
      const ink = Math.max(line * (hot ? 1 : 0.8), tick * 0.85);
      const to = hot ? [0.42, 0.07, 0.02] : [0.03, 0.018, 0.012];
      c = mix(c, to, ink * 0.9);
      const hub = Math.hypot(x - VU_W / 2, (y - VU_H - 3) * 1.2);
      c = mix(c, [0.012, 0.01, 0.01], smooth(17, 15, hub));
      c = mix(c, [0.02, 0.012, 0.008], smooth(3.5, 0, Math.min(x, y, VU_W - x)) * 0.75);
      const glass = smooth(0, 30, 30 - y - x * 0.32) * 0.05;
      c = [c[0] + glass, c[1] + glass * 0.9, c[2] + glass];
    }
    for (const lx of LADDERS) {
      const x = Math.abs(px - lx);
      const y = py - SEG.top;
      const high = SEG.n * SEG.pitch;
      if (x < SEG.w / 2 + 3 && y > -4 && y < high + 3) c = x < SEG.w / 2 + 2 && y > -3 && y < high + 2 ? [0.006, 0.007, 0.008] : [0.05, 0.045, 0.05];
      // The strip of light each ladder throws on the panel around it.
      const spread = Math.exp(-((x / 13) ** 2)) * smooth(-4, 26, y) * smooth(high + 14, high, y);
      c = [c[0] + spread * 0.006, c[1] + spread * 0.032, c[2] + spread * 0.01];
    }
    return c;
  };
  pass(BRIDGE.top + 1, BRIDGE.bottom, face);

  // ---------------------------------------------------------------- the microphone

  // Modelled in panel pixels, seen from slightly above, around the middle of its body.
  const MIC = { x: 632, y: 168, roll: 0.1, tip: 0.2 };
  const cr = Math.cos(MIC.roll);
  const sr = Math.sin(MIC.roll);
  const ct = Math.cos(MIC.tip);
  const st = Math.sin(MIC.tip);
  const ARM = [[52, -44, 6], [84, -22, 10], [300, 96, 40]];
  const mic = (x, y, z) => {
    let best = 1e9;
    const put = (d, m) => { if (d < best) { best = d; mat = m; } };
    if (Math.hypot(x, y, z) < 130) {
      // Head: a flattened basket. Body: a tube with rings.
      const flat = z * 1.18;
      const head = tube(x, y - 46, flat, 33, 42, 20) * 0.85;
      put(head, 1);
      put(tube(x, y - 4, z, 34.5, 4.5, 1.5), 2);
      put(tube(x, y - 12, z, 34.5, 1.6, 1), 2);
      put(tube(x, y + 42, z, 31, 42, 5), 3);
      put(tube(x, y + 34, z, 32, 1.2, 0.8), 2);
      put(tube(x, y + 88, z, 13, 9, 2), 2);
      put(Math.hypot(x, y + 20, z + 31) - 3.6, 5);
      for (const h of [-26, -66]) {
        const q = Math.hypot(x, z) - 52;
        put(Math.sqrt(q * q + (y - h) * (y - h)) - 3.2, 4);
        put(tube(x, y - h + (h === -26 ? 5 : -5), z, 33.5, 2, 1), 4);
      }
      // Elastic cords zigzag between the ring and the body clamp.
      const a = Math.atan2(z, x);
      for (const h of [-26, -66]) {
        const s = TAU / 8;
        const k = Math.round(a / s) * s;
        const rx = x * Math.cos(k) + z * Math.sin(k);
        const rz = -x * Math.sin(k) + z * Math.cos(k);
        const y1 = h === -26 ? -31 : -61;
        put(rod(rx, y, rz, [33, y1, -4], [52, h, 5], 1.3), 6);
        put(rod(rx, y, rz, [33, y1, 4], [52, h, -5], 1.3), 6);
      }
      for (const k of [0.0, 2.2, 4.1]) put(rod(x, y, z, [52 * Math.cos(k), -26, 52 * Math.sin(k)], [52 * Math.cos(k), -66, 52 * Math.sin(k)], 2.4), 4);
    } else best = Math.hypot(x, y, z) - 118;
    put(rod(x, y, z, ARM[0], ARM[1], 5), 4);
    put(Math.hypot(x - ARM[1][0], y - ARM[1][1], z - ARM[1][2]) - 10, 2);
    put(rod(x, y, z, ARM[1], ARM[2], 5.6), 4);
    put(rod(x, y, z, [ARM[1][0] + 22, ARM[1][1] + 24, 10], [ARM[2][0], ARM[2][1] + 14, 40], 2.6), 7);
    return best * 0.9;
  };
  const micLights = [
    { p: [260, 150, 170], c: [115000, 62000, 25000], k: 0 },
    { p: [-240, 180, 120], c: [22000, 13000, 52000], k: 0 },
    { p: [120, 260, -260], c: [26000, 17500, 11500], k: 9 },
  ];
  const micEnv = (x, y, z) => {
    const box = Math.exp(-((x - 0.78) ** 2) * 16) * smooth(-0.75, 0.1, y) * smooth(0.98, 0.6, y);
    const cool = Math.exp(-((x + 0.86) ** 2) * 26) * smooth(-0.8, 0.2, y);
    const key = Math.exp(-((x - 0.2) ** 2) * 60 - (z + 0.9) ** 2 * 3) * 0.32;
    const low = smooth(-0.2, -0.9, y);
    // Lamps behind the microphone draw a bright line down each edge.
    const behind = smooth(0.35, 0.85, z);
    const right = behind * smooth(-0.05, 0.25, x) * 2.6;
    const left = behind * smooth(0.05, -0.25, x) * 1.1;
    return [
      0.035 + right + 0.42 * left + 2.0 * box + 0.4 * cool + key + 0.1 * low,
      0.03 + 0.56 * right + 0.25 * left + 1.08 * box + 0.27 * cool + key * 0.76 + 0.08 * low,
      0.045 + 0.2 * right + left + 0.46 * box + 1.0 * cool + key * 0.58 + 0.06 * low,
    ];
  };
  const micMats = {
    1: { c: [0.62, 0.56, 0.5], s: 0.55, g: 14, metal: true },
    2: { c: [0.95, 0.76, 0.5], s: 0.95, g: 60, metal: true },
    3: { c: [0.5, 0.47, 0.46], s: 0.62, g: 22, metal: true },
    4: { c: [0.05, 0.05, 0.056], s: 0.55, g: 30 },
    5: { c: [1, 0.72, 0.36], s: 1, g: 60, metal: true },
    6: { c: [0.14, 0.12, 0.12], s: 0.1, g: 14 },
    7: { c: [0.5, 0.48, 0.5], s: 0.8, g: 40, metal: true },
  };
  pass(0, 330, (px, py) => {
    const X = px - MIC.x;
    const Y = MIC.y - py;
    // Undo the roll, then the tip, for both the ray's start and its direction.
    const x = X * cr + Y * sr;
    const y0 = -X * sr + Y * cr;
    const o = [x, y0 * ct + 200 * st, y0 * st - 200 * ct];
    const d = [0, -st, ct];
    let t = 0;
    let hit = false;
    let near = 1e9;
    for (let i = 0; i < 90 && t < 460; i++) {
      const h = mic(o[0], o[1] + d[1] * t, o[2] + d[2] * t);
      near = Math.min(near, h);
      if (h < 0.05) { hit = true; break; }
      t += h;
    }
    if (!hit) return null;
    const p = [o[0], o[1] + d[1] * t, o[2] + d[2] * t];
    mic(p[0], p[1], p[2]);
    const id = mat;
    const n = normal(mic, p[0], p[1], p[2], 0.25);
    const m = { ...micMats[id] };
    if (id === 1) {
      // Woven wire: bright crossings over a dark inside, with the gold capsule behind it.
      const u = Math.atan2(p[2] * 1.18, p[0]) * 33;
      const s = TAU / 9.6;
      const a = Math.abs(Math.sin((u + p[1]) * s));
      const b = Math.abs(Math.sin((u - p[1]) * s));
      const wire = smooth(0.35, 0.9, Math.max(a, b));
      const c = light(mic, p, n, d, m, micLights, [0.05, 0.045, 0.07], micEnv, 14);
      const capsule = smooth(24, 14, Math.hypot(p[0], p[1] - 46)) * 0.16;
      return [0, 1, 2].map((k) => lerp(c[k] * 0.12 + capsule * [0.85, 0.5, 0.2][k], c[k] * 1.15, wire));
    }
    if (id === 3) m.c = m.c.map((v) => v * (0.93 + 0.14 * noise(p[0] * 0.2, p[1] * 5)));
    return light(mic, p, n, d, m, micLights, [0.05, 0.045, 0.07], micEnv, 14);
  }, film, 520, W);

  // ---------------------------------------------------------------- bloom and tone

  const bright = new Float32Array(film.length);
  for (let i = 0; i < film.length; i++) bright[i] = Math.max(0, film[i] - 0.55);
  const tight = blur(bright, 4);
  const wide = blur(bright, 22);
  const out = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  const tone = (v) => {
    const x = v * 1.25;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)) ** (1 / 2.2);
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const vignette = 1 - 0.42 * smooth(0.55, 1.15, Math.hypot((x - 430) / 460, (y - 250) / 330));
      const grain = (rnd() - 0.5) * 2.6;
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (let j = 0; j < SS; j++)
          for (let i = 0; i < SS; i++) {
            const o = ((y * SS + j) * PW + x * SS + i) * 3 + k;
            sum += tone((film[o] + tight[o] * 0.34 + wide[o] * 0.3) * vignette);
          }
        out.data[(y * W + x) * 4 + k] = (255 * sum) / (SS * SS) + grain;
      }
      out.data[(y * W + x) * 4 + 3] = 255;
    }

  // The ladders, every segment lit: crisp bars with a hot middle.
  for (const lx of LADDERS)
    for (let s = 0; s < SEG.n; s++) {
      const c = s >= SEG.n - 1 ? [255, 74, 52] : s >= SEG.n - 4 ? [255, 184, 52] : [66, 232, 110];
      const y0 = SEG.top + (SEG.n - 1 - s) * SEG.pitch;
      for (let y = y0; y < y0 + SEG.h; y++)
        for (let x = lx - 4; x <= lx + 4; x++) {
          const hot = (1 - Math.abs(x - lx) / 5) * (y === y0 + 1 ? 0.42 : 0.16);
          const o = (y * W + x) * 4;
          for (let k = 0; k < 3; k++) out.data[o + k] = lerp(c[k] * 0.92, 255, hot);
        }
    }
  return out;
}

// The builder asks for the scene twice, and the picture takes a while to trace.
let picture;

export default async function ({ masks, random }) {
  const rnd = random(1977);
  picture ??= paint(random(48));

  // ------------------------------------------------------------ the music

  /**
   * One instrument's level over the phrase, 0 to 1. `hits` are [step, strength]; each rings
   * out at `decay` per step over a sustained `bed`. The phrase loops without a seam.
   */
  const level = (hits, decay, bed, seed) => {
    const r = random(seed);
    const p = [r() * TAU, r() * TAU];
    let v = 0;
    const list = [];
    for (let i = 0; i < STEPS * 2; i++) {
      const s = i % STEPS;
      const u = (s / STEPS) * TAU;
      const under = bed * (0.72 + 0.2 * Math.sin(u * 2 + p[0]) + 0.12 * Math.sin(u * 5 + p[1]));
      let target = 0;
      for (const [at, k] of hits) if (at === s) target = k;
      v = target > v ? target : Math.max(under, v * decay);
      list[s] = v;
    }
    // Averaging over neighbouring steps turns each hit into a swell of three steps.
    const near = (i, k) => list[(i + k + STEPS) % STEPS];
    return list.map((_, i) => clamp(near(i, 0) * 0.34 + near(i, 1) * 0.3 + near(i, 2) * 0.14 + near(i, -1) * 0.22));
  };
  const beats = (from, every, k, off = 0) => {
    const list = [];
    for (let s = from; s < STEPS; s += every) list.push([s, k - (list.length % 2) * off]);
    return list;
  };
  const parts = [
    level(beats(0, 12, 0.95, 0.08), 0.87, 0.16, 1),
    level(beats(6, 12, 0.92), 0.86, 0.16, 2),
    level(beats(0, 3, 0.6, 0.16), 0.86, 0.2, 3),
    level([[0, 0.78], [9, 0.62], [18, 0.74], [24, 0.8], [33, 0.6], [42, 0.7]], 0.9, 0.3, 4),
    level([[3, 0.72], [15, 0.66], [27, 0.76], [36, 0.6]], 0.94, 0.4, 5),
    level([[6, 0.66], [12, 0.9], [21, 0.7], [30, 0.84], [39, 0.94]], 0.91, 0.2, 6),
    level([], 0.9, 0.66, 7),
    level([[0, 0.5], [24, 0.58]], 0.96, 0.44, 8),
    level([[12, 0.72], [15, 0.6], [36, 0.76], [39, 0.62]], 0.9, 0.18, 9),
    level([[0, 0.6], [12, 0.74], [24, 0.64], [36, 0.82]], 0.93, 0.26, 10),
    level(beats(3, 6, 0.62, 0.12), 0.88, 0.22, 11),
    level([[18, 0.7], [42, 0.8]], 0.95, 0.34, 12),
  ];

  // ------------------------------------------------------------ meters

  const cw = SEG.w;
  const ch = SEG.n * SEG.pitch - 1;
  /** Dark over every segment above the level, except a held peak. */
  const cover = (list) => {
    let peak = 0;
    let held = 0;
    const peaks = [];
    for (let i = 0; i < STEPS * 2; i++) {
      const v = list[i % STEPS] * SEG.n;
      if (v >= peak) { peak = v; held = 0; } else if (++held > 7) peak = Math.max(v, peak - 0.34);
      peaks[i % STEPS] = peak;
    }
    return list.map((v, i) => {
      const data = new Uint8Array(cw * ch);
      const on = v * SEG.n;
      for (let s = 0; s < SEG.n; s++) {
        let lit = clamp(on - s + 0.2);
        const hold = clamp(1.2 - Math.abs(peaks[i] - 0.5 - s) * 1.4);
        lit = Math.max(lit, hold * 0.85);
        const y0 = (SEG.n - 1 - s) * SEG.pitch;
        for (let y = y0; y < y0 + SEG.h; y++) data.fill(Math.round(232 * (1 - lit)), y * cw, (y + 1) * cw);
      }
      return { width: cw, height: ch, data };
    });
  };

  const needle = (list) => {
    // A needle has weight: it leans after the level instead of jumping to it.
    let a = 0;
    let v = 0;
    const angles = [];
    for (let i = 0; i < STEPS * 3; i++) {
      v = v * 0.5 + (list[i % STEPS] - a) * 0.3;
      a += v;
      angles[i % STEPS] = lerp(-0.74, 0.62, clamp(a, 0, 1.05));
    }
    return angles.map((t) => {
      const data = new Uint8Array(NEEDLE.w * NEEDLE.h);
      const sx = Math.sin(t);
      const cx = Math.cos(t);
      for (let y = 0; y < NEEDLE.h; y++)
        for (let x = 0; x < NEEDLE.w; x++) {
          const dx = x + 0.5 - NEEDLE.px;
          const dy = NEEDLE.py - y - 0.5;
          const along = dx * sx + dy * cx;
          const off = Math.abs(dx * cx - dy * sx);
          data[y * NEEDLE.w + x] = Math.round(245 * clamp(1.35 - off) * clamp(NEEDLE.len + 0.5 - along));
        }
      return { width: NEEDLE.w, height: NEEDLE.h, data };
    });
  };
  const bus = (weights) => parts[0].map((_, i) => clamp(weights.reduce((sum, w, k) => sum + w * parts[k][i], 0)));

  const assets = {};
  parts.forEach((p, i) => { assets[`meter${i}`] = { kind: 'mask', frames: cover(p) }; });
  assets.needleL = { kind: 'mask', frames: needle(bus([0.3, 0.2, 0.05, 0.25, 0.3, 0.1, 0.05, 0.05, 0])) };
  assets.needleR = { kind: 'mask', frames: needle(bus([0.3, 0.2, 0.1, 0.12, 0.08, 0.35, 0.05, 0.05, 0.1])) };

  const layers = LADDERS.map((x, i) => ({
    type: 'sprite', asset: `meter${i < 12 ? i : (i * 5 + 3) % 12}`, colors: ['#0a0f0d'], from: [x - 4, SEG.top], frameMs: STEP_MS,
  }));
  VU.forEach((v, i) => layers.push({
    type: 'sprite', asset: i ? 'needleR' : 'needleL', colors: ['#1a0d08'], from: [v.x + NEEDLE.dx, v.y + NEEDLE.dy], frameMs: STEP_MS,
  }));

  // ------------------------------------------------------------ buttons that breathe

  const glows = [];
  const spot = (i, row) => {
    const v = 0.285 + (row + 0.5) * 0.046;
    const w = 0.009;
    const [x, y] = project((i + 0.5) * STRIP, DESK.y0 + v * SN + w * CS, DESK.z0 + v * CS - w * SN);
    return { x, y };
  };
  const names = Object.keys(GLOW);
  for (let i = -15; i < 15; i++)
    for (let row = 0; row < 5; row++) {
      const lit = row < 2 || master(i) ? button(i, row) : null;
      if (!lit || rnd() > (master(i) ? 0.7 : 0.4)) continue;
      const at = spot(i, row);
      if (at.x < 4 || at.x > W - 4) continue;
      glows.push({ ...at, color: names.findIndex((n) => GLOW[n] === lit), phase: Math.floor(rnd() * 256) });
    }
  assets.halo = { kind: 'mask', frames: [masks.soft(11)] };
  assets.glows = { kind: 'points', points: glows };
  layers.push({
    type: 'lights', asset: 'halo', points: 'glows', mode: 'twinkle', periodMs: 9000, blend: 'add', alpha: [0, 130],
    colors: ['#3cff78', '#ffae3c', '#3cc8ff', '#ffe0b0', '#9a62ff'],
  });

  // ------------------------------------------------------------ dust in the lamplight

  assets.mote = { kind: 'mask', frames: [masks.soft(1.6)] };
  assets.moteBig = { kind: 'mask', frames: [masks.soft(2.4)] };
  layers.push({
    type: 'particles', asset: ['mote', 'moteBig'], blend: 'add', colors: ['#ffc88a', '#ffdcb0'], alpha: [40, 120],
    region: [500, 20, 290, 220], vx: [-3, 3], vy: [-4, 2], count: 16, swayPx: 5, swayMs: 9000, lifeMs: 11000,
  });

  return {
    id: 'studio',
    name: 'Recording studio',
    theme: 'city',
    description: 'A control room at night: meters move with the music and a microphone waits in warm light.',
    fps: 20,
    background: { image: picture },
    text: { x: 242, y: 130, align: 'center', color: '#fff1de', shadow: 170 },
    assets,
    layers,
  };
}
