// An invented city at night, seen across a bay: a layered skyline with hundreds of windows on
// the right, a cable-stayed bridge reaching it from the left, and everything mirrored in the
// water. The sky above the bridge is left calm for text.
import { W, H, SS, clamp, lerp, smooth, hex, mix, css, ramp, makeNoise, fbm, pixels, pool, finish } from '../../lib/paint.mjs';

const SHORE = 338;
const DECK = 311;
const BRIDGE_END = 452;
const PYLONS = [{ x: 96, top: 262 }, { x: 306, top: 262 }];

const WARM = ['#ffc670', '#ffab4c', '#ffdf9e', '#ffb85c'].map(hex);
const COOL = ['#cfe2ff', '#a8d4ff', '#e6efff'].map(hex);
const HAZE = hex('#6a4684');

export default async function city({ canvas, masks, random }) {
  const noise = makeNoise(random(77));
  const ctx = canvas(W * SS, H * SS);
  paintSky(ctx, noise, random(4));
  paintFarShore(ctx, noise, random(12));
  const town = paintTown(canvas, ctx, random(2031));
  paintBridge(ctx);
  const lamps = paintQuay(ctx, random(15));
  const col = (x, color, power, wide, reach) => ({ x, color: hex(color), power, wide, reach });
  paintWater(ctx, noise, [
    ...lamps.map((x) => col(x, '#ff9430', 0.95, 2.8, 0.22)),
    ...PYLONS.map((p) => col(p.x, '#ffb060', 0.5, 5, 0.42)),
    ...town.crowned.map((b) => col(b.x, b.color, b.color === '#6fa8ff' ? 0.36 : 0.5, 11, 0.6)),
  ]);
  const image = finish(canvas, ctx, random(3), 1.4);

  const r = random(58);
  const windows = town.dark.filter((w) => w.y < SHORE - 18).sort(() => r() - 0.5).slice(0, 130);
  const panes = windows.map((w) => ({ x: w.x, y: w.y, color: r() < 0.75 ? (r() * 3) | 0 : 3, phase: (r() * 256) | 0 }));
  const stars = Array.from({ length: 24 }, (_, i) => ({ x: 12 + r() * 776, y: 6 + 190 * r() ** 1.4, color: i % 2, phase: (r() * 256) | 0 })).filter((s) => town.clear(s.x, s.y, 9));
  const shimmer = shimmerPoints(image, r, 175);

  const LANE = 12;
  const lane = (y, vx, colors, count) => ({ type: 'particles', asset: 'car', count, region: [0, y, BRIDGE_END, 2], vx, alpha: [170, 255], colors });

  return {
    id: 'city',
    name: 'City at night',
    theme: 'city',
    description: 'A city skyline glitters across the water while cars cross the bridge and a ferry goes by.',
    fps: 20,
    background: { image },
    text: { x: 246, y: 142, align: 'center', color: '#f4efff', shadow: 150 },
    assets: {
      panes: { kind: 'points', points: panes },
      beacons: { kind: 'points', points: town.beacons.concat(PYLONS.map((p) => ({ x: p.x, y: p.top - 3 }))).map((b, i) => ({ ...b, color: 0, phase: (i * 83) & 255 })) },
      stars: { kind: 'points', points: stars },
      shimmer: { kind: 'points', points: shimmer },
      pane: { kind: 'mask', frames: [paneMask()] },
      beacon: { kind: 'mask', frames: [masks.glow(8, 0.16)] },
      star: { kind: 'mask', frames: [masks.glow(3, 0.2)] },
      dashA: { kind: 'mask', frames: [dashMask(17, 3)] },
      dashB: { kind: 'mask', frames: [dashMask(25, 3)] },
      dashC: { kind: 'mask', frames: [dashMask(11, 3)] },
      // Taller than its lane, which cuts it to two rows: every car then rides at deck height,
      // whatever height the engine picks for it.
      car: { kind: 'mask', frames: [{ width: 3, height: LANE, data: Uint8Array.from({ length: 3 * LANE }, (_, i) => [130, 255, 130][i % 3]) }] },
      ferry: { kind: 'sprite', frames: ferryFrames(canvas, noise, 6) },
      plane: { kind: 'sprite', frames: planeFrames(canvas, 16) },
      yacht: { kind: 'sprite', frames: [yachtFrame(canvas, 1)] },
      sloop: { kind: 'sprite', frames: [yachtFrame(canvas, 0.72)] },
    },
    layers: [
      { type: 'lights', points: 'stars', asset: 'star', blend: 'add', mode: 'twinkle', periodMs: 6400, alpha: [10, 170], colors: ['#ffffff', '#c8d4ff'] },
      { type: 'lights', points: 'panes', asset: 'pane', mode: 'twinkle', periodMs: 46000, alpha: [0, 255], colors: ['#ffc670', '#ffab4c', '#ffdf9e', '#cfe2ff'] },
      { type: 'lights', points: 'beacons', asset: 'beacon', blend: 'add', mode: 'twinkle', periodMs: 4600, alpha: [40, 255], colors: ['#ff3326'] },
      { type: 'lights', points: 'shimmer', asset: ['dashA', 'dashB', 'dashC'], blend: 'add', mode: 'twinkle', periodMs: 4200, alpha: [0, 190], colors: SHIMMER },
      lane(DECK - 4, [13, 21], ['#ff5a42', '#ff4636'], 15),
      lane(DECK - 2, [-22, -14], ['#fff3d2', '#ffe6b0'], 17),
      { type: 'sprite', asset: 'plane', from: [812, 26], to: [-40, 6], travelMs: 41000, pauseMs: 52000, frameMs: 120 },
      { type: 'sprite', asset: 'ferry', from: [812, 340], to: [-130, 352], travelMs: 98000, pauseMs: 34000, delayMs: 8000, bobPx: 1, bobMs: 6400, frameMs: 260 },
      // Moored nearer than the ferry's course, so they are drawn over it.
      { type: 'sprite', asset: 'sloop', from: [212, 344], bobPx: 1, bobMs: 5200 },
      { type: 'sprite', asset: 'yacht', from: [24, 356], bobPx: 1, bobMs: 6100 },
    ],
  };
}

// ---- sky and far shore ---------------------------------------------------------------

function paintSky(ctx, noise, rnd) {
  const sky = [[0, hex('#070a24')], [0.3, hex('#121446')], [0.58, hex('#2e2468')], [0.8, hex('#6a3b80')], [0.93, hex('#b25a7c')], [1, hex('#e0846e')]];
  pixels(ctx, (x, y) => {
    // The glow in the haze is strongest behind the towers.
    const glow = Math.exp(-(((x - 610) / 260) ** 2));
    const t = y / (SHORE + 6);
    let c = ramp(sky, t + 0.09 * glow * smooth(0.2, 0.9, t));
    // Long thin clouds, lit from below by the city.
    const cloud = smooth(0.5, 0.78, fbm(noise, x * 0.0052 + y * 0.004, y * 0.026, 5)) * smooth(0.12, 0.5, t);
    const under = fbm(noise, x * 0.0052 + 0.03, (y + 7) * 0.026, 5) - fbm(noise, x * 0.0052, y * 0.026, 5);
    c = mix(c, mix(hex('#3b2f70'), hex('#d2708c'), clamp(t * t * 0.9 + under * 2.4)), cloud * (0.42 + 0.2 * glow));
    return c;
  }, 0, SHORE + 8);
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 360; i++) {
    const x = rnd() * W;
    const y = rnd() * 230;
    const big = rnd() ** 7;
    ctx.fillStyle = css(mix(hex('#c3ccff'), hex('#fff0dc'), rnd()), (0.16 + 0.6 * rnd()) * smooth(235, 60, y));
    ctx.beginPath();
    ctx.arc(x, y, 0.36 + big * 0.7, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

/** Low hills beyond the bridge, with the scattered lights of a suburb. */
function paintFarShore(ctx, noise, rnd) {
  const ridge = (x, base, tall, f, seed) => base - tall * fbm(noise, x * f + seed, seed, 4);
  pixels(ctx, (x, y) => {
    const back = ridge(x, 330, 74, 0.0085, 5) + smooth(300, 520, x) * 26;
    const front = ridge(x, 342, 46, 0.013, 11);
    if (y > front) return mix(hex('#241f4e'), hex('#54356e'), smooth(front, SHORE, y) * 0.7);
    if (y > back) return [...mix(hex('#4b3474'), hex('#8c4c7c'), smooth(back, SHORE, y)), smooth(0, 1.2, y - back)];
    return null;
  }, 240, SHORE + 6);
  ctx.save();
  ctx.scale(SS, SS);
  for (let i = 0; i < 150; i++) {
    const x = rnd() * 470;
    const front = ridge(x, 342, 46, 0.013, 11);
    const y = lerp(front + 3, SHORE - 1, rnd() ** 0.6);
    ctx.fillStyle = css(rnd() < 0.8 ? WARM[(rnd() * 4) | 0] : COOL[0], 0.35 + 0.55 * rnd());
    ctx.fillRect(x, y, 1, 1);
    if (rnd() < 0.12) pool(ctx, x, y, 7, 5, WARM[1], 0.35);
  }
  ctx.restore();
}

// ---- the town ------------------------------------------------------------------------

/**
 * Draws the skyline from back to front. Returns the tower-top beacons, the floodlit crowns
 * (`crowned`), the dark windows that can be seen (`dark`, by centre), and `clear(x, y, r)`, true where only sky is around a point.
 */
function paintTown(canvas, ctx, rnd) {
  const owner = new Int16Array(W * H);
  const beacons = [];
  const dark = [];
  const crowned = [];
  const glowing = canvas(W * SS, H * SS);
  glowing.scale(SS, SS);
  let id = 0;
  const build = (b) => {
    id++;
    if (b.crown) crowned.push({ x: b.x + b.w / 2, color: b.crown });
    ctx.save();
    ctx.scale(SS, SS);
    building(ctx, glowing, rnd, { ...b, x: Math.round(b.x), w: Math.round(b.w), h: Math.round(b.h) }, (x, y, w, h) => {
      for (let yy = Math.max(0, y | 0); yy < y + h && yy < H; yy++) owner.fill(id, yy * W + clamp(x | 0, 0, W), yy * W + clamp(Math.ceil(x + w), 0, W));
    }, dark, beacons, id);
    ctx.restore();
  };

  // How high each row reaches: low by the bridge, highest right of the middle.
  const envelope = (x) => smooth(330, 590, x) * (1 - 0.3 * smooth(660, 800, x));
  for (let x = 356; x < 806; ) {
    const w = 15 + rnd() * 17;
    build({ x, w, h: 34 + envelope(x) * (74 + 92 * rnd()), depth: 0, style: ['flat', 'step', 'flat', 'spire', 'slant'][(rnd() * 5) | 0], fill: 0.3 + 0.25 * rnd(), cool: rnd() < 0.3 });
    x += w * (0.8 + rnd() * 0.5);
  }
  // Tall towers, placed by hand for the outline.
  build({ x: 486, w: 34, h: 142, depth: 1, style: 'step', fill: 0.5, cool: false, crown: '#ffb45a' });
  build({ x: 742, w: 40, h: 186, depth: 1, style: 'round', fill: 0.5, cool: true, crown: '#57d3e8' });
  build({ x: 538, w: 38, h: 198, depth: 1, style: 'slant', fill: 0.46, cool: true, crown: '#6fa8ff', mast: true });
  build({ x: 640, w: 42, h: 214, depth: 1, style: 'fins', fill: 0.5, cool: false, crown: '#ff7fae', mast: true });
  build({ x: 588, w: 46, h: 244, depth: 1.25, style: 'spire', fill: 0.56, cool: false, crown: '#ffc56a', mast: true });
  for (let x = 420; x < 806; ) {
    const w = 24 + rnd() * 16;
    build({ x, w, h: 40 + envelope(x) * (46 + 74 * rnd()), depth: 1.5, style: ['flat', 'step', 'flat', 'slant'][(rnd() * 4) | 0], fill: 0.4 + 0.3 * rnd(), cool: rnd() < 0.22 });
    x += w * (0.95 + rnd() * 0.5);
  }
  build({ x: 694, w: 44, h: 156, depth: 1.8, style: 'step', fill: 0.52, cool: false, crown: '#ffd08a' });
  for (let x = 404; x < 810; ) {
    const w = 26 + rnd() * 26;
    build({ x, w, h: 20 + (0.35 + envelope(x)) * (16 + 38 * rnd()), depth: 2, style: 'flat', fill: 0.42 + 0.3 * rnd(), cool: rnd() < 0.12 });
    x += w + rnd() * 9;
  }

  // Bloom: the lit windows once more, blurred and added.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [radius, strength] of [[4, 0.55], [22, 0.5]]) {
    ctx.filter = `blur(${radius}px)`;
    ctx.globalAlpha = strength;
    ctx.drawImage(glowing.canvas, 0, 0);
  }
  ctx.restore();

  return {
    // A beacon on a roof that a nearer building hides is left out.
    beacons: beacons.filter((b) => !b.id || owner[(b.y + 5) * W + b.x] === b.id).map(({ x, y }) => ({ x, y })),
    crowned,
    dark: dark.filter((d) => owner[(d.y | 0) * W + (d.x | 0)] === d.id && d.x > 2 && d.x < W - 3),
    clear: (x, y, r) => {
      for (let yy = Math.max(0, y - r) | 0; yy < y + r; yy++) for (let xx = Math.max(0, x - r) | 0; xx < x + r && xx < W; xx++) if (owner[yy * W + xx]) return false;
      return true;
    },
  };
}

/**
 * One building with two visible faces. `depth` runs from 0, pale in the haze, to 2, dark and
 * near. All windows sit on whole panel pixels, so the ones that switch on later line up.
 */
function building(ctx, glowing, rnd, b, claim, dark, beacons, id) {
  const { x, w, h, depth, style } = b;
  const near = depth / 2;
  const base = SHORE;
  const top = base - h;
  const body = mix(hex('#4d3a7c'), hex('#080a22'), near ** 0.6);
  const lit = mix(hex('#6d4e92'), hex('#1f1e4c'), near ** 0.6);
  const foot = mix(HAZE, hex('#2a1a40'), near ** 0.7);
  const corner = Math.round(w * (0.56 + 0.2 * rnd()));

  // Stacked blocks, bottom first: [x, width, top, bottom].
  const blocks = [];
  if (style === 'step' || style === 'spire') {
    const n = style === 'spire' ? 4 : 3;
    let bx = x;
    let bw = w;
    for (let i = 0; i < n; i++) {
      const t0 = i === n - 1 ? top : base - h * (0.55 + (0.42 * (i + rnd() * 0.5)) / n);
      blocks.push([bx, bw, Math.round(t0), i ? blocks[i - 1][2] : base]);
      const cut = Math.max(2, Math.round(w * (style === 'spire' ? 0.1 : 0.13)));
      // The tall tower steps back on one side only.
      bx += style === 'spire' ? Math.round(cut * 0.2) : cut;
      bw -= cut * 2;
    }
  } else blocks.push([x, w, top, base]);

  const face = (path, from, to) => {
    const g = ctx.createLinearGradient(0, top, 0, base);
    g.addColorStop(0, css(from));
    g.addColorStop(0.55, css(mix(from, to, 0.3)));
    g.addColorStop(1, css(to));
    ctx.fillStyle = g;
    ctx.beginPath();
    path.forEach(([px, py]) => ctx.lineTo(px, py));
    ctx.fill();
  };

  let roof = () => top;
  blocks.forEach(([bx, bw, bt, bb], i) => {
    const cx = clamp(x + corner, bx + 2, bx + bw - 2);
    if (style === 'slant') {
      const rise = Math.min(w * 0.7, h * 0.2);
      roof = (px) => bt + rise * (1 - (px - bx) / bw);
      face([[bx, roof(bx)], [cx, roof(cx)], [cx, bb], [bx, bb]], lit, foot);
      face([[cx, roof(cx)], [bx + bw, bt], [bx + bw, bb], [cx, bb]], body, mix(body, foot, 0.7));
    } else if (style === 'round') {
      roof = (px) => bt + (bw * 0.55) * (1 - Math.sqrt(Math.max(0, 1 - ((bx + bw - px) / bw) ** 2)));
      const arc = Array.from({ length: 21 }, (_, k) => [bx + (bw * k) / 20, roof(bx + (bw * k) / 20)]);
      face([...arc.filter((p) => p[0] <= cx), [cx, roof(cx)], [cx, bb], [bx, bb]], lit, foot);
      face([[cx, roof(cx)], ...arc.filter((p) => p[0] > cx), [bx + bw, bb], [cx, bb]], body, mix(body, foot, 0.7));
    } else {
      face([[bx, bt], [cx, bt], [cx, bb], [bx, bb]], lit, foot);
      face([[cx, bt], [bx + bw, bt], [bx + bw, bb], [cx, bb]], body, mix(body, foot, 0.7));
      // A parapet that catches the light of the sky.
      ctx.fillStyle = css(mix(lit, hex('#c78fc0'), 0.4), 0.8);
      ctx.fillRect(bx, bt, bw, 0.6);
    }
    ctx.fillStyle = css(mix(lit, hex('#d596b8'), 0.45), 0.55);
    ctx.fillRect(bx, style === 'slant' || style === 'round' ? roof(bx) : bt, 0.6, bb - bt);
    claim(bx, bt, bw, bb - bt);
    if (i === 0 && style === 'flat' && depth > 0.5) {
      // Plant rooms and a tank on the roof.
      for (let k = 0; k < 2; k++) {
        const rw = 4 + rnd() * w * 0.25;
        const rx = bx + 2 + rnd() * (bw - rw - 4);
        ctx.fillStyle = css(mix(body, lit, 0.4));
        ctx.fillRect(rx, bt - 2 - rnd() * 4, rw, 7);
      }
    }
    windows(ctx, glowing, rnd, b, bx, bw, bt, bb, cx, roof, dark, id, i);
  });

  if (style === 'fins') {
    for (let k = 0; k <= 6; k++) {
      const fx = x + (w * k) / 6;
      const tall = 12 - Math.abs(k - 3) * 2.4;
      ctx.fillStyle = css(mix(lit, hex(b.crown), 0.5));
      ctx.fillRect(fx - 0.5, top - tall, 1, tall + 5);
      glowing.fillStyle = css(hex(b.crown), 0.3);
      glowing.fillRect(fx - 0.5, top - tall, 1, tall + 3);
    }
  }
  const last = blocks[blocks.length - 1];
  const mid = style === 'slant' ? last[0] + last[1] - 3 : Math.round(last[0] + last[1] / 2);
  if (b.crown) {
    // Floodlights washing the crown from below.
    const c = hex(b.crown);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [bx, bw, bt] of blocks.slice(-2)) {
      const g = ctx.createLinearGradient(0, bt, 0, bt + 20);
      g.addColorStop(0, css(c, 0.5));
      g.addColorStop(1, css(c, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      if (style === 'slant' || style === 'round') {
        for (let k = 0; k <= 12; k++) ctx.lineTo(bx + (bw * k) / 12, roof(bx + (bw * k) / 12));
        for (let k = 12; k >= 0; k--) ctx.lineTo(bx + (bw * k) / 12, roof(bx + (bw * k) / 12) + 3);
        ctx.fillStyle = css(c, 0.7);
      } else ctx.rect(bx, bt, bw, 20);
      ctx.fill();
    }
    pool(ctx, last[0] + last[1] / 2, last[2] + 4, w * 1.7, w * 1.3, c, 0.24);
    ctx.restore();
  }
  if (b.mast || style === 'spire') {
    const tall = b.mast ? 26 + depth * 8 : 10;
    const g = ctx.createLinearGradient(0, top - tall, 0, top);
    g.addColorStop(0, css(mix(body, hex('#b887b8'), 0.5)));
    g.addColorStop(1, css(b.crown ? mix(lit, hex(b.crown), 0.6) : lit));
    ctx.fillStyle = g;
    ctx.beginPath();
    [[mid - 1.8, top + 1], [mid - 0.4, top - tall], [mid + 0.4, top - tall], [mid + 1.8, top + 1]].forEach(([px, py]) => ctx.lineTo(px, py));
    ctx.fill();
    if (b.mast) beacons.push({ x: mid, y: Math.round(top - tall) });
  } else if (depth >= 1 && h > 128) beacons.push({ x: mid, y: Math.round(roof(mid)) - 3, id });
}

function windows(ctx, glowing, rnd, b, bx, bw, bt, bb, cx, roof, dark, id, block) {
  const far = b.depth < 0.5;
  const [pw, ph, sx, sy] = far ? [1, 2, 3, 4] : [2, 3, 4, 5];
  const palette = b.cool ? COOL : WARM;
  const crowded = b.depth > 1.9 ? 0.2 : 0;
  for (let y = bt + (block || !b.crown ? 4 : 6); y < bb - (block ? 0 : 7); y += sy) {
    // Offices light whole floors; homes light single rooms.
    const floor = rnd() < 0.12 ? 0.95 : b.fill * (0.45 + 0.9 * rnd()) + crowded;
    for (let x = bx + 2; x + pw <= bx + bw - 1; x += sx) {
      if (x < cx && x + pw > cx) continue;
      if (y < roof(x) + 5) continue;
      const side = x < cx ? 1 : 0.72;
      if (rnd() < floor) {
        const other = rnd() < 0.12;
        const c = other ? (b.cool ? WARM : COOL)[(rnd() * 3) | 0] : palette[(rnd() * palette.length) | 0];
        const a = (far ? 0.62 : 1) * side * (0.42 + 0.58 * Math.sqrt(rnd()));
        ctx.fillStyle = css(c, a);
        ctx.fillRect(x, y, pw, ph);
        glowing.fillStyle = css(mix(c, [255, 140, 70], b.cool ? 0 : 0.3), a * 0.9);
        glowing.fillRect(x, y, pw, ph);
      } else {
        ctx.fillStyle = css(hex('#8f7cc4'), far ? 0.1 : 0.12 * side);
        ctx.fillRect(x, y, pw, ph);
        if (!far) dark.push({ x: x + 1, y: y + 1, id });
      }
    }
  }
}

/** A window as the background draws it: two by three pixels, one pixel up and left of its centre. */
const paneMask = () => ({ width: 2, height: 3, data: new Uint8Array(6).fill(235) });

// ---- bridge and quay -----------------------------------------------------------------

function paintBridge(ctx) {
  ctx.save();
  ctx.scale(SS, SS);
  const steel = hex('#8f7fc0');
  // Piers down to the water.
  for (const x of [12, 201, 392]) {
    ctx.fillStyle = '#1a1840';
    ctx.fillRect(x - 2, DECK, 4, SHORE - DECK + 2);
  }
  for (const p of PYLONS) {
    // Fans of cables, lit from the deck.
    for (let k = 1; k <= 9; k++)
      for (const side of [-1, 1]) {
        const x = p.x + side * k * 10.6;
        const y0 = p.top + 6 + k * 1.6;
        const g = ctx.createLinearGradient(p.x, y0, x, DECK);
        g.addColorStop(0, css(steel, 0.75));
        g.addColorStop(1, css(hex('#ffd9a0'), 0.5));
        ctx.strokeStyle = g;
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(p.x, y0);
        ctx.lineTo(x, DECK - 1);
        ctx.stroke();
      }
    // The pylon: two legs that meet, floodlit from the deck.
    const g = ctx.createLinearGradient(0, p.top, 0, SHORE);
    g.addColorStop(0, '#7f6fb4');
    g.addColorStop(0.5, '#e6b48e');
    g.addColorStop(0.66, '#ffd79c');
    g.addColorStop(0.7, '#5a4470');
    g.addColorStop(1, '#241f4a');
    ctx.fillStyle = g;
    ctx.beginPath();
    [[p.x - 1.4, p.top], [p.x + 1.4, p.top], [p.x + 2, p.top + 22], [p.x + 6.5, SHORE + 1], [p.x + 3.4, SHORE + 1], [p.x, p.top + 30], [p.x - 3.4, SHORE + 1], [p.x - 6.5, SHORE + 1], [p.x - 2, p.top + 22]].forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.fill();
    pool(ctx, p.x, DECK - 8, 26, 34, hex('#ffb060'), 0.3);
  }
  // The deck, with a lamp-lit edge.
  const deck = ctx.createLinearGradient(0, DECK - 5, 0, DECK + 5);
  deck.addColorStop(0, '#4a3a68');
  deck.addColorStop(0.45, '#2a2450');
  deck.addColorStop(1, '#12122e');
  ctx.fillStyle = deck;
  ctx.fillRect(-2, DECK - 5, BRIDGE_END + 2, 9);
  ctx.fillStyle = 'rgba(255,200,130,0.35)';
  ctx.fillRect(-2, DECK + 1.4, BRIDGE_END + 2, 0.7);
  for (let x = 8; x < BRIDGE_END; x += 21) {
    ctx.fillStyle = '#ffe3b0';
    ctx.fillRect(x, DECK - 9, 1.4, 1.2);
    pool(ctx, x + 0.7, DECK - 7, 9, 7, hex('#ffb45e'), 0.5);
  }
  ctx.restore();
}

/** The embankment on the town's side: trees, a wall and a row of lamps. Returns the lamps. */
function paintQuay(ctx, rnd) {
  const from = BRIDGE_END - 58;
  const lamps = [];
  ctx.save();
  ctx.scale(SS, SS);
  for (let x = from; x < W + 8; x += 5 + rnd() * 5) {
    const r = 4 + rnd() * 5;
    const y = SHORE - 3 - r * 0.8;
    const g = ctx.createRadialGradient(x - r * 0.2, y + r * 0.5, 0, x, y, r);
    g.addColorStop(0, '#5a4038');
    g.addColorStop(0.55, '#2a2440');
    g.addColorStop(1, '#17153a');
    ctx.fillStyle = g;
    for (let k = 0; k < 9; k++) {
      ctx.beginPath();
      ctx.arc(x + (rnd() - 0.5) * r * 1.5, y + (rnd() - 0.5) * r * 1.3, r * (0.3 + 0.3 * rnd()), 0, 7);
      ctx.fill();
    }
  }
  const wall = ctx.createLinearGradient(0, SHORE - 3, 0, SHORE + 3);
  wall.addColorStop(0, '#8a5f62');
  wall.addColorStop(0.3, '#3c2c4c');
  wall.addColorStop(1, '#100f2a');
  ctx.fillStyle = wall;
  ctx.fillRect(from - 6, SHORE - 3, W, 6);
  for (let x = from + 6; x < W; x += 15) {
    lamps.push(x);
    ctx.fillStyle = '#fff0cc';
    ctx.fillRect(x, SHORE - 9, 1.6, 1.6);
    pool(ctx, x + 0.8, SHORE - 7, 13, 10, hex('#ffa84e'), 0.62);
  }
  ctx.restore();
  return lamps;
}

// ---- water ---------------------------------------------------------------------------

/**
 * Mirrors everything above the shore, drawn out into long columns and broken by ripples that
 * grow towards the viewer. `columns` are the strongest lights, { x, wide, color, power, reach }:
 * they lay a track of their own, as a lamp over water does.
 */
function paintWater(ctx, noise, columns) {
  const src = ctx.getImageData(0, 0, W * SS, SHORE * SS).data;
  const at = (x, y) => (clamp(Math.round(y * SS), 0, SHORE * SS - 1) * W * SS + clamp(Math.round(x * SS), 0, W * SS - 1)) * 4;
  const deep = [[0, hex('#5a3568')], [0.1, hex('#33255a')], [0.4, hex('#161844')], [1, hex('#070920')]];
  const N = 16;
  pixels(ctx, (x, y) => {
    const d = y - SHORE;
    if (d < (x > BRIDGE_END - 64 ? 2.4 : 0)) return null;
    const t = d / (H - SHORE);
    // Perspective: rows of ripples crowd together towards the far shore.
    const v = 4200 / (d + 22);
    const u = ((x - 400) * 4.6) / (d + 22);
    const swell = noise(u * 0.55 + 50, v * 0.5) - 0.5;
    const chop = fbm(noise, u * 1.5 + v * 0.16, v * 1.15 + 30, 3) - 0.5;
    const slope = swell * 0.6 + chop;
    const calm = smooth(0, 0.14, t);
    const shift = slope * (3 + 26 * t);
    const c = [0, 0, 0];
    for (let k = 0; k < N; k++) {
      const f = k / (N - 1);
      const i = at(x + shift * (0.6 + 0.8 * f), SHORE - 3 - d * (0.5 + 1.7 * f) - slope * 26 * t);
      // Bright pixels count for more than an even average: lamps leave long tracks.
      for (let j = 0; j < 3; j++) c[j] += (src[i + j] / 255) ** 1.5;
    }
    // The side of a ripple that faces the town shines, the other shows deep water.
    const facet = lerp(0.9, 0.4 + 1.15 * smooth(-0.24, 0.3, slope), calm);
    const water = ramp(deep, t);
    const seen = c.map((n) => 255 * (n / N) ** (1 / 1.5));
    const grey = (seen[0] + seen[1] + seen[2]) / 3;
    const tint = [1.12, 0.94, 0.84];
    const out = seen.map((n, j) => water[j] * (0.74 + 0.5 * (facet - 0.6)) + clamp(grey + (n - grey) * 1.5, 0, 255) * tint[j] * facet * (0.62 - 0.46 * t));
    for (const l of columns) {
      const wide = l.wide * (0.8 + t * 1.6);
      const off = (x + shift * 1.5 - l.x) / wide;
      if (Math.abs(off) > 3) continue;
      const power = l.power * Math.exp(-off * off) * Math.exp(-t / l.reach) * facet ** 1.5;
      for (let j = 0; j < 3; j++) out[j] += l.color[j] * power;
    }
    return out;
  }, SHORE, H);
}

const SHIMMER = ['#ffb75e', '#ffe2b0', '#ff8f5a', '#a8d4ff', '#ff86b0', '#8f86ff', '#ffd08a', '#e6c0ff'];

/** Glints on the water, more of them where the reflections are bright, in the nearest colour. */
function shimmerPoints(image, rnd, n) {
  const palette = SHIMMER.map(hex);
  const out = [];
  for (let tries = 0; out.length < n && tries < 20000; tries++) {
    const x = 8 + rnd() * (W - 16);
    const y = SHORE + 6 + (H - SHORE - 12) * rnd() ** 1.3;
    const i = ((y | 0) * W + (x | 0)) * 4;
    const c = [0, 1, 2].map((k) => image.data[i + k]);
    const light = (c[0] + c[1] + c[2]) / 765;
    if (rnd() > light ** 1.6 * 2.4) continue;
    const top = Math.max(...c);
    const hue = c.map((v) => (v / top) * 255);
    let best = 0;
    palette.forEach((p, k) => {
      const far = (q) => Math.hypot(q[0] - hue[0], q[1] - hue[1], q[2] - hue[2]);
      if (far(p) < far(palette[best])) best = k;
    });
    out.push({ x, y, color: best, phase: (rnd() * 256) | 0 });
  }
  return out;
}

const dashMask = (w, h) => {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data[y * w + x] = 255 * [0.35, 1, 0.35][y] * Math.sin((Math.PI * (x + 0.5)) / w) ** 1.5;
  return { width: w, height: h, data };
};

// ---- boats and a plane ---------------------------------------------------------------

/** Draws at four times the size and shrinks, for clean edges at a few pixels. */
function small(canvas, w, h, draw) {
  const big = canvas(w * 4, h * 4);
  big.scale(4, 4);
  draw(big);
  const out = canvas(w, h);
  out.imageSmoothingQuality = 'high';
  out.drawImage(big.canvas, 0, 0, w, h);
  return out.getImageData(0, 0, w, h);
}

/** A ferry heading left, with its lights trembling in the water below it. */
function ferryFrames(canvas, noise, n) {
  const w = 112;
  const h = 46;
  const line = 28;
  const lamps = [];
  for (let x = 24; x < 96; x += 5) lamps.push([x, 18.5]);
  for (let x = 34; x < 86; x += 5) lamps.push([x, 12.5]);
  return Array.from({ length: n }, (_, f) =>
    small(canvas, w, h, (c) => {
      const poly = (pts, fill) => {
        c.fillStyle = fill;
        c.beginPath();
        pts.forEach(([x, y]) => c.lineTo(x, y));
        c.fill();
      };
      // Reflection first: the dark hull, then one broken track for each lit window.
      const shade = c.createLinearGradient(0, line, 0, line + 12);
      shade.addColorStop(0, 'rgba(8,8,28,0.8)');
      shade.addColorStop(1, 'rgba(8,8,28,0)');
      c.save();
      c.filter = 'blur(5px)';
      poly([[13, line - 1], [103, line - 1], [96, line + 12], [22, line + 12]], shade);
      c.restore();
      for (const [x] of lamps)
        for (let y = line + 1; y < h - 1; y += 1.5) {
          const a = noise(x * 0.7 + Math.cos((f / n) * 6.283) * 0.8 + 20, y * 0.7 + Math.sin((f / n) * 6.283) * 0.8 + 20);
          c.fillStyle = `rgba(255,196,110,${0.75 * smooth(0.35, 0.8, a) * smooth(h - 1, line, y)})`;
          c.fillRect(x - 1 + (a - 0.5) * 2, y, 3, 0.9);
        }
      const hull = c.createLinearGradient(0, 20, 0, line);
      hull.addColorStop(0, '#6d5f92');
      hull.addColorStop(0.3, '#2b2856');
      hull.addColorStop(1, '#0c0c26');
      poly([[6, 21], [106, 21], [103, line], [15, line]], hull);
      poly([[20, 15.5], [99, 15.5], [101, 21], [16, 21]], '#4a4078');
      poly([[30, 9.5], [89, 9.5], [91, 15.5], [27, 15.5]], '#5a4d88');
      poly([[34, 5], [48, 5], [50, 9.5], [32, 9.5]], '#6a5b98');
      poly([[68, 3], [76, 3], [77, 9.5], [67, 9.5]], '#7a3e54');
      c.fillStyle = 'rgba(214,190,240,0.75)';
      for (const [x, y, len] of [[6, 20.7, 100], [18, 15.2, 82], [29, 9.2, 61], [33, 4.8, 15.5]]) c.fillRect(x, y, len, 0.6);
      for (const [x, y] of lamps) {
        c.fillStyle = '#ffdf9e';
        c.fillRect(x - 1.5, y - 1.3, 3, 2.4);
      }
      c.fillStyle = '#bfe0ff';
      c.fillRect(34, 6.4, 13, 1.7);
      c.fillStyle = '#ff5a48';
      c.fillRect(8, 18.8, 1.8, 1.8);
      for (const [x, y, r, a] of [[60, 18, 44, 0.16], [60, 13, 30, 0.16]]) pool(c, x, y, r, r * 0.3, hex('#ffb45e'), a);
    }));
}

/** An airliner far away: a faint body, a steady light and a slow pulse on the wing. */
function planeFrames(canvas, n) {
  return Array.from({ length: n }, (_, f) =>
    small(canvas, 26, 15, (c) => {
      c.fillStyle = 'rgba(150,146,200,0.8)';
      c.beginPath();
      [[4, 6.4], [6, 5.7], [19, 6.6], [22, 3.6], [23.2, 3.6], [22, 7.6], [15, 8], [16.6, 10.6], [15.4, 10.6], [11.4, 8], [6, 7.6]].forEach(([x, y]) => c.lineTo(x, y));
      c.fill();
      const beat = Math.max(0, Math.sin((f / n) * 6.283)) ** 2;
      pool(c, 5, 6.6, 5, 5, hex('#fff1d0'), 0.95);
      pool(c, 15.6, 10, 4.6, 4.6, hex('#ff4a3a'), 0.2 + 0.8 * beat);
      pool(c, 22.4, 4, 3, 3, hex('#ffffff'), 0.25 + 0.5 * beat);
    }));
}

/** A moored sailing boat with furled sails, a lit cabin and an anchor light. */
function yachtFrame(canvas, k) {
  const w = Math.round(52 * k);
  const h = Math.round(84 * k);
  return small(canvas, w, h, (c) => {
    c.scale(k, k);
    const poly = (pts, fill) => {
      c.fillStyle = fill;
      c.beginPath();
      pts.forEach(([x, y]) => c.lineTo(x, y));
      c.fill();
    };
    const under = c.createLinearGradient(0, 62, 0, 82);
    under.addColorStop(0, 'rgba(7,7,26,0.85)');
    under.addColorStop(1, 'rgba(7,7,26,0)');
    c.save();
    c.filter = `blur(${5 * k}px)`;
    poly([[9, 62], [44, 62], [38, 80], [16, 80]], under);
    c.restore();
    for (let y = 64; y < 82; y += 2.2) {
      c.fillStyle = `rgba(255,190,104,${0.6 * smooth(83, 63, y)})`;
      c.fillRect(20 + 2.4 * Math.sin(y * 1.9), y, 9, 1);
      c.fillStyle = `rgba(200,190,240,${0.4 * smooth(83, 63, y)})`;
      c.fillRect(25.5 + 1.8 * Math.sin(y * 2.3), y + 1, 2, 0.8);
    }
    c.strokeStyle = 'rgba(190,176,226,0.55)';
    c.lineWidth = 0.4;
    for (const x of [5, 46.5]) {
      c.beginPath();
      c.moveTo(26, 6);
      c.lineTo(x, 54);
      c.stroke();
    }
    c.fillStyle = '#b4a4d6';
    c.fillRect(25.4, 5, 1.2, 50);
    c.fillStyle = '#8f80ba';
    c.fillRect(19, 24, 14, 0.7);
    poly([[26.6, 45.5], [44, 46.5], [44, 48.8], [26.6, 49]], '#cfc0e4');
    poly([[16, 50], [36, 50], [39, 55], [13, 55]], '#7a6aa4');
    const hull = c.createLinearGradient(0, 54, 0, 63);
    hull.addColorStop(0, '#d9c9ea');
    hull.addColorStop(0.25, '#74659e');
    hull.addColorStop(1, '#1c1a42');
    poly([[3, 54], [49, 54.5], [44, 63], [10, 63]], hull);
    for (const x of [18, 23, 28, 33]) {
      c.fillStyle = '#ffd68e';
      c.fillRect(x, 51.4, 3, 2);
    }
    pool(c, 26, 53, 20, 9, hex('#ffb45e'), 0.4);
    pool(c, 26, 5, 5, 5, hex('#fff2d6'), 1);
  });
}
