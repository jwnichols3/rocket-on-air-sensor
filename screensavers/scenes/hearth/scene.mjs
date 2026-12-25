// Tree by the fire: a dark living room lit by a hearth, a tree and a snowy window.
//
// The room is painted in plain daylight colours first and then multiplied by a light map, so
// firelight, tree light and moonlight fall across everything the same way. Edges that face
// the fire get a warm rim. The panel adds the fire, embers, twinkling lights and snow on top.

const W = 800;
const H = 480;
const TAU = Math.PI * 2;

const FLOOR = 418;
const TREE = { x: 140, top: 46, base: 414, half: 132 };
const BREAST = { x: 362, w: 346 };
const MANTEL = { x: 344, y: 254, w: 382, h: 20 };
const BOX = { x: 455, w: 160, top: 304, spring: 340, base: 430 };
const FIRE = { x: 535, y: 404 };
const PANE = { x: 728, y: 62, w: 90, h: 200 };

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

export default async function ({ canvas, masks, random }) {
  const rnd = random(2412);
  const range = (lo, hi) => lo + rnd() * (hi - lo);
  const pickOne = (list) => list[Math.floor(rnd() * list.length)];

  const bg = canvas(W, H);

  const radial = (c, x, y, r, stops, squash = 1) => {
    c.save();
    c.translate(x, y);
    c.scale(1, squash);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    stops.forEach(([at, colour]) => g.addColorStop(at, colour));
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
  };
  const linear = (c, x0, y0, x1, y1, stops) => {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([at, colour]) => g.addColorStop(at, colour));
    return g;
  };
  /** Runs `paint` with light adding to what is already there. */
  const glowing = (paint) => {
    bg.save();
    bg.globalCompositeOperation = 'lighter';
    paint();
    bg.restore();
  };

  // Repeating value noise: `px` and `py` are whole numbers of cells before it tiles.
  const noiseField = (seed, px, py) => {
    const r = random(seed);
    const cells = Float32Array.from({ length: px * py }, () => r());
    const smooth = (t) => t * t * (3 - 2 * t);
    return (x, y) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const u = smooth(x - xi);
      const v = smooth(y - yi);
      const at = (i, j) => cells[(((j % py) + py) % py) * px + (((i % px) + px) % px)];
      return lerp(lerp(at(xi, yi), at(xi + 1, yi), u), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), u), v);
    };
  };
  const coarse = noiseField(5, 64, 64);

  /** Uneven brightness and fine grain over everything already painted on `c`. */
  const texture = (c, amount) => {
    const im = c.getImageData(0, 0, W, H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (!im.data[i + 3]) continue;
        const n = coarse(x * 0.11, y * 0.11) * 0.6 + coarse(x * 0.34 + 9, y * 0.34) * 0.4;
        const k = 1 + (n - 0.5) * amount + (rnd() - 0.5) * amount * 0.35;
        for (let ch = 0; ch < 3; ch++) im.data[i + ch] *= k;
      }
    c.putImageData(im, 0, 0);
  };

  // ---------------------------------------------------------------- light

  // At the ends of the mantel, clear of the date between them.
  const candles = [{ x: 354, h: 36 }, { x: 371, h: 21 }, { x: 706, h: 21 }, { x: 723, h: 38 }];
  const light = canvas(W, H);
  light.fillStyle = '#2c2738';
  light.fillRect(0, 0, W, H);
  light.globalCompositeOperation = 'lighter';
  // The fire throws its light forward and low. The mantel keeps it off the wall above.
  radial(light, FIRE.x, 436, 420, [[0, 'rgba(255,146,62,.95)'], [0.3, 'rgba(230,112,44,.55)'], [0.65, 'rgba(150,62,26,.22)'], [1, 'rgba(90,34,14,0)']], 0.62);
  radial(light, TREE.x, 250, 270, [[0, 'rgba(255,190,120,.5)'], [0.5, 'rgba(200,130,80,.24)'], [1, 'rgba(110,60,40,0)']], 1.1);
  radial(light, PANE.x + 30, 170, 210, [[0, 'rgba(90,130,215,.55)'], [1, 'rgba(40,60,120,0)']], 1.1);
  for (const c of candles) radial(light, c.x, MANTEL.y - c.h - 8, 120, [[0, 'rgba(255,176,90,.42)'], [0.4, 'rgba(210,120,56,.16)'], [1, 'rgba(120,60,24,0)']]);

  /**
   * Paints on a clear layer, lights it, and lays it over the room.
   * `rim` is how strongly edges facing the fire catch its light; `shadow` darkens behind it.
   */
  const lit = (paint, { rim = 0, shadow = 0, grain = 0, boost = 1, rimPx = 2 } = {}) => {
    const c = canvas(W, H);
    paint(c);
    if (grain) texture(c, grain);
    const shaded = canvas(W, H);
    shaded.drawImage(c.canvas, 0, 0);
    shaded.globalCompositeOperation = 'multiply';
    if (boost !== 1) shaded.filter = `brightness(${boost})`;
    shaded.drawImage(light.canvas, 0, 0);
    shaded.filter = 'none';
    shaded.globalCompositeOperation = 'destination-in';
    shaded.drawImage(c.canvas, 0, 0);
    if (shadow) {
      bg.save();
      bg.filter = 'brightness(0) blur(7px)';
      bg.globalAlpha = shadow;
      bg.drawImage(c.canvas, 0, 5);
      bg.restore();
    }
    bg.drawImage(shaded.canvas, 0, 0);
    if (!rim) return;
    const edge = canvas(W, H);
    // Left of the fire the right-hand edges face it, and the other way round.
    for (const side of [-1, 1]) {
      const half = canvas(W, H);
      half.drawImage(c.canvas, 0, 0);
      half.globalCompositeOperation = 'destination-out';
      half.drawImage(c.canvas, side * rimPx, rimPx * 0.4);
      half.clearRect(side < 0 ? FIRE.x : 0, 0, side < 0 ? W : FIRE.x, H);
      edge.drawImage(half.canvas, 0, 0);
    }
    edge.globalCompositeOperation = 'source-in';
    const warm = edge.createRadialGradient(FIRE.x, 420, 0, FIRE.x, 420, 480);
    warm.addColorStop(0, 'rgba(255,176,92,1)');
    warm.addColorStop(0.4, 'rgba(255,132,54,.7)');
    warm.addColorStop(1, 'rgba(220,80,30,0)');
    edge.fillStyle = warm;
    edge.fillRect(0, 0, W, H);
    glowing(() => {
      bg.globalAlpha = rim;
      bg.filter = 'blur(.6px)';
      bg.drawImage(edge.canvas, 0, 0);
    });
  };

  // ---------------------------------------------------------------- wall and window

  lit((c) => {
    c.fillStyle = '#59627c';
    c.fillRect(0, 0, W, FLOOR);
    c.fillStyle = 'rgba(255,255,255,.035)';
    for (let x = 6; x < W; x += 28) c.fillRect(x, 0, 14, 300);
    c.fillStyle = '#4a5470';
    c.fillRect(0, 300, W, FLOOR - 300);
    for (let x = -30; x < W; x += 92) {
      c.fillStyle = '#5b6684';
      c.fillRect(x, 318, 76, 78);
      c.strokeStyle = 'rgba(10,12,24,.5)';
      c.lineWidth = 2;
      c.strokeRect(x, 318, 76, 78);
      c.strokeStyle = 'rgba(220,228,255,.22)';
      c.lineWidth = 1;
      c.strokeRect(x + 2.5, 320.5, 72, 74);
    }
    c.fillStyle = linear(c, 0, 294, 0, 306, [[0, '#8f9cc0'], [0.4, '#66718f'], [1, '#2b3146']]);
    c.fillRect(0, 294, W, 12);
    c.fillStyle = linear(c, 0, 402, 0, FLOOR, [[0, '#7f8bac'], [0.2, '#59637e'], [1, '#3a4158']]);
    c.fillRect(0, 402, W, FLOOR - 402);
  }, { grain: 0.16 });

  bg.save();
  bg.beginPath();
  bg.rect(PANE.x, PANE.y, PANE.w, PANE.h);
  bg.clip();
  bg.fillStyle = linear(bg, 0, PANE.y, 0, PANE.y + PANE.h, [[0, '#0b1838'], [0.6, '#1c3a6b'], [1, '#34588f']]);
  bg.fillRect(PANE.x, PANE.y, PANE.w, PANE.h);
  radial(bg, 786, 98, 60, [[0, 'rgba(190,214,255,.5)'], [1, 'rgba(90,130,210,0)']]);
  radial(bg, 786, 98, 9, [[0, '#f4f8ff'], [0.8, '#dbe8ff'], [1, 'rgba(219,232,255,0)']]);
  bg.filter = 'blur(1.4px)';
  for (const [x, h, shade] of [[742, 74, '#14294e'], [768, 58, '#18305a'], [796, 86, '#12264a']]) {
    bg.fillStyle = shade;
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const y = 244 - h + h * 0.8 * t;
      const half = lerp(5, h * 0.27, t);
      bg.beginPath();
      bg.moveTo(x, y - 9);
      bg.lineTo(x + half, y + h * 0.22);
      bg.lineTo(x - half, y + h * 0.22);
      bg.fill();
    }
  }
  bg.fillStyle = '#7fa0cf';
  bg.beginPath();
  bg.ellipse(770, 268, 90, 28, 0, 0, TAU);
  bg.fill();
  bg.restore();

  lit((c) => {
    const bar = (x, y, w, h) => {
      const wide = w > h;
      c.fillStyle = linear(c, x, y, x + (wide ? 0 : w), y + (wide ? h : 0), [[0, '#e8e2d8'], [0.5, '#bdb6ac'], [1, '#7d7770']]);
      c.fillRect(x, y, w, h);
    };
    bar(PANE.x - 9, PANE.y - 10, PANE.w, 10);
    bar(PANE.x - 9, PANE.y - 10, 9, PANE.h + 20);
    bar(PANE.x, PANE.y + 98, PANE.w, 6);
    bar(768, PANE.y, 5, PANE.h);
    bar(PANE.x - 16, PANE.y + PANE.h, PANE.w + 20, 10);
  }, { boost: 1.5, shadow: 0.5 });
  // Snow lies along the glazing bar and the sill outside.
  bg.fillStyle = 'rgba(214,230,255,.85)';
  for (const y of [PANE.y + 98, PANE.y + PANE.h]) {
    bg.beginPath();
    bg.moveTo(PANE.x, y);
    for (let x = PANE.x; x <= W; x += 4) bg.lineTo(x, y - 2 - 4 * coarse(x * 0.11, y));
    bg.lineTo(W, y);
    bg.fill();
  }

  lit((c) => {
    for (let i = 0; i < 6; i++) {
      const x = 700 + i * 6;
      c.fillStyle = linear(c, x, 0, x + 7, 0, [[0, '#5c1420'], [0.4, '#c03a48'], [1, '#4a0f1a']]);
      c.beginPath();
      c.moveTo(x, 42);
      c.bezierCurveTo(x + 2, 120, x - 4 + i, 200, x - 2, 306);
      c.lineTo(x + 6, 306);
      c.bezierCurveTo(x + 4 + i, 200, x + 9, 120, x + 7, 42);
      c.fill();
    }
    c.fillStyle = linear(c, 0, 36, 0, 44, [[0, '#d8b26a'], [0.5, '#8d6428'], [1, '#3c280e']]);
    c.fillRect(690, 36, 120, 6);
    c.beginPath();
    c.arc(690, 39, 6, 0, TAU);
    c.fill();
  }, { shadow: 0.55, boost: 1.15 });

  // ---------------------------------------------------------------- floor

  lit((c) => {
    c.fillStyle = '#5a3820';
    c.fillRect(0, FLOOR, W, H - FLOOR);
    let y = FLOOR;
    for (const h of [8, 11, 15, 20, 26]) {
      for (let x = -range(0, 160); x < W; ) {
        const w = range(150, 280);
        const k = range(0.8, 1.15);
        c.fillStyle = `rgb(${134 * k},${84 * k},${48 * k})`;
        c.fillRect(x, y, w - 1.5, h - 1);
        c.fillStyle = 'rgba(255,220,170,.12)';
        c.fillRect(x, y, w - 1.5, 1);
        x += w;
      }
      y += h;
    }
  }, { grain: 0.3 });

  // ---------------------------------------------------------------- chimney breast

  const boxPath = (c, grow = 0) => {
    const { x, w, top, spring, base } = BOX;
    c.beginPath();
    c.moveTo(x - grow, base);
    c.lineTo(x - grow, spring);
    c.ellipse(x + w / 2, spring, w / 2 + grow, spring - top + grow, 0, Math.PI, TAU);
    c.lineTo(x + w + grow, base);
    c.closePath();
  };
  const STONE = [[150, 138, 128], [128, 120, 116], [166, 148, 130], [112, 106, 108], [142, 126, 112], [156, 146, 142]];
  const stone = (c, pts, tone = pickOne(STONE)) => {
    const k = range(0.82, 1.12);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const n = pts.length;
    c.save();
    c.beginPath();
    // Each corner is cut back a little way along both its edges and rounded.
    pts.forEach((p, i) => {
      const toward = (q) => {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const f = Math.min(5, d / 2) / d;
        return [lerp(p[0], q[0], f), lerp(p[1], q[1], f)];
      };
      c.lineTo(...toward(pts[(i + n - 1) % n]));
      c.quadraticCurveTo(p[0], p[1], ...toward(pts[(i + 1) % n]));
    });
    c.closePath();
    const rgb = (f) => `rgb(${tone.map((v) => v * k * f).join(',')})`;
    c.fillStyle = linear(c, 0, y0, 0, y1, [[0, rgb(1.2)], [0.3, rgb(1)], [1, rgb(0.6)]]);
    c.fill();
    c.clip();
    for (let i = 0; i < 9; i++) {
      c.fillStyle = `rgba(${rnd() < 0.5 ? '255,244,226' : '20,14,12'},${range(0.04, 0.13)})`;
      c.beginPath();
      c.ellipse(range(x0, x1), range(y0, y1), range(3, 14), range(1.5, 5), range(-0.5, 0.5), 0, TAU);
      c.fill();
    }
    c.restore();
  };
  lit((c) => {
    c.fillStyle = '#3b332f';
    c.fillRect(BREAST.x, 0, BREAST.w, FLOOR + 12);
    const right = BREAST.x + BREAST.w;
    const j = () => range(-2.4, 2.4);
    for (let y = -8; y < FLOOR + 10; ) {
      const h = range(24, 36);
      for (let x = BREAST.x + 1; x < right - 4; ) {
        let w = range(34, 78);
        if (right - x - w < 26) w = right - x - 1;
        const rows = w < 50 && rnd() < 0.3 ? [[y, h / 2], [y + h / 2, h / 2]] : [[y, h]];
        for (const [sy, sh] of rows)
          stone(c, [[x + 1.5, sy + 1.5 + j()], [x + w / 2, sy + 1 + j() / 2], [x + w - 1.5, sy + 1.5 + j()], [x + w - 1.5, sy + sh - 1.5], [x + w / 2, sy + sh - 1 + j() / 2], [x + 1.5, sy + sh - 1.5]]);
        x += w;
      }
      y += h;
    }
    c.fillStyle = '#332b28';
    boxPath(c, 27);
    c.fill();
    for (const [gx, side] of [[BOX.x, -1], [BOX.x + BOX.w, 1]])
      for (let k = 0; k < 3; k++) {
        const y0 = BOX.spring + 2 + k * 30;
        const near = gx + side;
        const far = gx + side * 26;
        stone(c, [[near, y0], [far, y0], [far, y0 + 28], [near, y0 + 28]], [158, 140, 124]);
      }
    const wedges = 9;
    for (let i = 0; i < wedges; i++) {
      const a0 = Math.PI + (i / wedges) * Math.PI + 0.012;
      const a1 = Math.PI + ((i + 1) / wedges) * Math.PI - 0.012;
      const key = i === (wedges - 1) / 2 ? 5 : 0;
      const p = (a, g) => [BOX.x + BOX.w / 2 + Math.cos(a) * (BOX.w / 2 + g), BOX.spring + Math.sin(a) * (BOX.spring - BOX.top + g)];
      stone(c, [p(a0, 1), p(a0, 26 + key), p((a0 + a1) / 2, 27 + key), p(a1, 26 + key), p(a1, 1), p((a0 + a1) / 2, 1)], [166, 148, 132]);
    }
  }, { grain: 0.34, shadow: 0.7 });
  // The mantel shades the stone just beneath it.
  bg.fillStyle = linear(bg, 0, MANTEL.y + MANTEL.h, 0, MANTEL.y + MANTEL.h + 34, [[0, 'rgba(4,2,6,.75)'], [1, 'rgba(4,2,6,0)']]);
  bg.fillRect(BREAST.x, MANTEL.y + MANTEL.h, BREAST.w, 34);

  // ---------------------------------------------------------------- inside the firebox

  bg.save();
  boxPath(bg);
  bg.clip();
  bg.fillStyle = '#140805';
  bg.fillRect(BOX.x, BOX.top, BOX.w, BOX.base - BOX.top);
  for (let r = 0; r < 14; r++)
    for (let k = -1; k < 9; k++) {
      const t = range(0.7, 1.2);
      bg.fillStyle = `rgb(${66 * t},${30 * t},${19 * t})`;
      bg.fillRect(BOX.x + k * 21 + (r % 2) * 10, BOX.top + r * 10, 19.5, 8.6);
    }
  bg.globalCompositeOperation = 'multiply';
  radial(bg, FIRE.x, 412, 128, [[0, '#ffd9a0'], [0.45, '#c8713a'], [1, '#2a1210']]);
  bg.globalCompositeOperation = 'lighter';
  radial(bg, FIRE.x, 416, 104, [[0, 'rgba(255,128,36,.6)'], [0.5, 'rgba(200,66,14,.28)'], [1, 'rgba(120,30,6,0)']], 0.95);
  bg.globalCompositeOperation = 'source-over';
  bg.fillStyle = linear(bg, BOX.x, 0, BOX.x + BOX.w, 0, [[0, 'rgba(0,0,0,.75)'], [0.16, 'rgba(0,0,0,0)'], [0.84, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.75)']]);
  bg.fillRect(BOX.x, BOX.top, BOX.w, 130);

  // A bed of coals, then logs whose undersides glow.
  for (let i = 0; i < 230; i++) {
    const u = (rnd() + rnd() + rnd()) / 1.5 - 1;
    const hot = rnd();
    bg.fillStyle = hot > 0.72 ? '#ffc35a' : hot > 0.42 ? '#f4701c' : hot > 0.2 ? '#a02a0a' : '#2a0d08';
    bg.beginPath();
    bg.ellipse(FIRE.x + u * 66, 427 - rnd() * 11 * (1 - u * u), range(1.6, 4.6), range(1.2, 2.8), range(0, 3), 0, TAU);
    bg.fill();
  }
  const log = (x0, y0, x1, y1, r) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    bg.save();
    bg.translate(x0, y0);
    bg.rotate(Math.atan2(y1 - y0, x1 - x0));
    bg.fillStyle = linear(bg, 0, -r, 0, r, [[0, '#7a4524'], [0.3, '#3a1c0f'], [0.7, '#1a0a06'], [1, '#c4480f']]);
    bg.beginPath();
    bg.roundRect(0, -r, len, r * 2, r * 0.5);
    bg.fill();
    for (let i = 0; i < len / 3; i++) {
      const lx = range(2, len - 12);
      const ly = range(-r * 0.85, r * 0.8);
      bg.strokeStyle = rnd() < 0.3 ? `rgba(255,${Math.round(range(90, 170))},40,${range(0.4, 0.95)})` : 'rgba(8,3,2,.6)';
      bg.lineWidth = range(0.6, 1.5);
      bg.beginPath();
      bg.moveTo(lx, ly);
      bg.lineTo(lx + range(4, 14), ly + range(-1, 1));
      bg.stroke();
    }
    bg.fillStyle = '#b06a34';
    bg.beginPath();
    bg.ellipse(0, 0, r * 0.45, r, 0, 0, TAU);
    bg.fill();
    bg.strokeStyle = 'rgba(60,24,8,.7)';
    bg.lineWidth = 0.9;
    for (const k of [0.75, 0.5, 0.25]) {
      bg.beginPath();
      bg.ellipse(0, 0, r * 0.45 * k, r * k, 0, 0, TAU);
      bg.stroke();
    }
    bg.restore();
  };
  log(488, 416, 590, 411, 9);
  log(482, 402, 574, 414, 8);
  log(592, 400, 504, 404, 7.5);
  bg.restore();
  // Fire irons.
  bg.fillStyle = '#0b0708';
  for (const x of [482, 588]) {
    bg.fillRect(x - 2.5, 396, 5, 36);
    bg.beginPath();
    bg.arc(x, 393, 5, 0, TAU);
    bg.fill();
    bg.fillRect(x - 8, 429, 16, 4);
  }
  bg.fillRect(478, 422, 114, 2.6);

  lit((c) => {
    for (let x = 398; x < 672; ) {
      const w = Math.min(range(58, 84), 674 - x);
      stone(c, [[x, 430], [x + w - 1.5, 430], [x + w - 1.5, 446], [x, 446]], [164, 146, 130]);
      x += w;
    }
  }, { grain: 0.3, shadow: 0.8, boost: 1.1 });
  glowing(() => {
    radial(bg, FIRE.x, 434, 130, [[0, 'rgba(255,146,54,.55)'], [0.5, 'rgba(230,92,26,.2)'], [1, 'rgba(160,50,10,0)']], 0.24);
    // The varnished boards mirror the fire, in long soft streaks.
    radial(bg, FIRE.x, 462, 260, [[0, 'rgba(255,132,48,.42)'], [0.4, 'rgba(226,92,28,.2)'], [1, 'rgba(150,50,14,0)']], 0.16);
    for (let i = 0; i < 26; i++) radial(bg, FIRE.x + range(-90, 90), range(452, 478), range(14, 44), [[0, 'rgba(255,170,90,.16)'], [1, 'rgba(255,120,40,0)']], 0.07);
  });

  // ---------------------------------------------------------------- mantel and stockings

  lit((c) => {
    c.fillStyle = linear(c, 0, MANTEL.y, 0, MANTEL.y + MANTEL.h, [[0, '#d99a5c'], [0.14, '#a5683a'], [0.7, '#7c4a27'], [1, '#4a2812']]);
    c.beginPath();
    c.roundRect(MANTEL.x, MANTEL.y, MANTEL.w, MANTEL.h, 3);
    c.fill();
    for (let i = 0; i < 46; i++) {
      const x = range(MANTEL.x, MANTEL.x + MANTEL.w - 90);
      const y = range(MANTEL.y + 4, MANTEL.y + MANTEL.h - 2);
      c.strokeStyle = `rgba(48,22,8,${range(0.12, 0.4)})`;
      c.lineWidth = range(0.6, 1.4);
      c.beginPath();
      c.moveTo(x, y);
      c.bezierCurveTo(x + 20, y + range(-1.5, 1.5), x + 40, y + range(-1.5, 1.5), x + range(50, 90), y);
      c.stroke();
    }
  }, { shadow: 0.85, boost: 1.25, rim: 0.3 });

  const stocking = (c, x, y, k, dir, body, cuff, trim) => {
    c.save();
    c.translate(x, y);
    c.scale(k * dir, k);
    c.beginPath();
    c.moveTo(-13, 0);
    c.lineTo(13, 0);
    c.bezierCurveTo(13, 22, 12, 34, 14, 42);
    c.bezierCurveTo(17, 50, 30, 50, 32, 60);
    c.bezierCurveTo(33, 71, 20, 73, 10, 71);
    c.bezierCurveTo(-4, 69, -15, 66, -15, 52);
    c.bezierCurveTo(-15, 38, -12, 24, -13, 0);
    c.closePath();
    c.fillStyle = body;
    c.fill();
    c.save();
    c.clip();
    // Knitted ribs.
    c.strokeStyle = 'rgba(0,0,0,.16)';
    c.lineWidth = 1;
    for (let i = -20; i < 38; i += 3.4) {
      c.beginPath();
      for (let sy = 12; sy < 76; sy += 3) c.lineTo(i + (Math.round(sy / 3) % 2 ? 1.3 : -1.3), sy);
      c.stroke();
    }
    c.fillStyle = trim;
    for (const [ex, ey, rx, ry] of [[-13, 62, 12, 13], [31, 62, 10, 14]]) {
      c.beginPath();
      c.ellipse(ex, ey, rx, ry, 0.2, 0, TAU);
      c.fill();
    }
    for (const sy of [22, 27]) c.fillRect(-20, sy, 40, 2.2);
    c.fillStyle = linear(c, -15, 0, 20, 0, [[0, 'rgba(0,0,0,.45)'], [0.35, 'rgba(255,255,255,.12)'], [1, 'rgba(0,0,0,.35)']]);
    c.fillRect(-20, 0, 60, 80);
    c.restore();
    c.fillStyle = cuff;
    c.beginPath();
    c.roundRect(-16, -4, 32, 15, 6);
    c.fill();
    for (let i = 0; i < 70; i++) {
      c.fillStyle = `rgba(${rnd() < 0.6 ? '255,255,255' : '150,136,124'},${range(0.08, 0.26)})`;
      c.beginPath();
      c.arc(range(-15.5, 15.5), range(-3.5, 10.5), range(0.8, 2), 0, TAU);
      c.fill();
    }
    c.restore();
  };
  lit((c) => {
    stocking(c, 380, 280, 1, 1, '#c22a30', '#f4ece0', '#f0e2cc');
    stocking(c, 419, 281, 0.94, 1, '#2f7a4c', '#f4ece0', '#d9b25a');
    stocking(c, 651, 281, 0.94, -1, '#e2d4bc', '#c22a30', '#c22a30');
    stocking(c, 690, 280, 1, -1, '#b8242c', '#f4ece0', '#2f7a4c');
  }, { rim: 0.55, shadow: 0.7, boost: 1.45, grain: 0.12 });

  // ---------------------------------------------------------------- evergreens

  const sprig = (c, x, y, angle, len, [r, g, b], needle = 9, step = 2) => {
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    c.strokeStyle = `rgb(${r * 0.8 + 16},${g * 0.55 + 6},${b * 0.5})`;
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(ex, ey);
    c.stroke();
    for (let d = 0; d <= len; d += step) {
      const t = d / len;
      const nl = lerp(needle, needle * 0.55, t) * range(0.8, 1.2);
      const px = lerp(x, ex, t);
      const py = lerp(y, ey, t);
      for (const s of [-1, 1]) {
        const a = angle + s * lerp(0.95, 0.35, t) + range(-0.12, 0.12);
        const k = range(0.72, 1.3) * lerp(0.8, 1.2, t);
        c.strokeStyle = `rgb(${r * k},${g * k},${b * k})`;
        c.lineWidth = range(0.8, 1.3);
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(px + Math.cos(a) * nl, py + Math.sin(a) * nl);
        c.stroke();
      }
    }
  };

  const drape = (x) => MANTEL.y + 1 + 5 * Math.sin((x - 352) * 0.0427) ** 2;
  lit((c) => {
    for (const [len, shade] of [[17, [22, 52, 34]], [14, [46, 98, 60]], [11, [82, 146, 86]]])
      for (let x = 352; x < 720; x += 3.6) {
        const a = range(-0.5, 1.1);
        sprig(c, x, drape(x) + range(-3, 4), rnd() < 0.5 ? a : Math.PI - a, len * range(0.8, 1.2), shade, 7);
      }
  }, { shadow: 0.5, boost: 1.5, rim: 0.12 });
  const mantelLights = Array.from({ length: 17 }, (_, i) => {
    const x = 362 + i * 21.8 + range(-4, 4);
    return { x, y: drape(x) + range(-1, 7) };
  });

  lit((c) => {
    for (const k of candles) {
      c.fillStyle = linear(c, k.x - 6, 0, k.x + 6, 0, [[0, '#a89470'], [0.4, '#fff2d8'], [1, '#9c8460']]);
      c.beginPath();
      c.roundRect(k.x - 6, MANTEL.y - k.h, 12, k.h - 2, 2);
      c.fill();
    }
  }, { boost: 1.9 });
  for (const k of candles) {
    const top = MANTEL.y - k.h;
    glowing(() => {
      // Wax lets the flame's light through near the top.
      radial(bg, k.x, top + 3, 13, [[0, 'rgba(255,170,80,.75)'], [1, 'rgba(255,110,30,0)']], 1.4);
      radial(bg, k.x, top - 8, 34, [[0, 'rgba(255,170,80,.42)'], [0.4, 'rgba(255,130,50,.13)'], [1, 'rgba(255,110,30,0)']]);
    });
    bg.fillStyle = linear(bg, 0, top - 16, 0, top - 1, [[0, '#ffdc8c'], [0.6, '#fff3cf'], [1, '#ff9a3c']]);
    bg.beginPath();
    bg.moveTo(k.x, top - 17);
    bg.bezierCurveTo(k.x + 4.5, top - 8, k.x + 3.6, top - 1, k.x, top - 1);
    bg.bezierCurveTo(k.x - 3.6, top - 1, k.x - 4.5, top - 8, k.x, top - 17);
    bg.fill();
  }

  // ---------------------------------------------------------------- the tree

  // Boughs step outwards in tiers instead of making a smooth cone.
  const tierOf = (v) => (v * 7.5) % 1;
  const treeHalf = (v) => TREE.half * v ** 0.92 * (0.84 + 0.2 * tierOf(v)) + 5;
  const inTree = (u, v) => [TREE.x + u * treeHalf(v), lerp(TREE.top, TREE.base, v) + (1 - u * u) * 9 * v];

  bg.save();
  bg.filter = 'blur(14px)';
  bg.fillStyle = 'rgba(2,2,8,.62)';
  bg.beginPath();
  bg.moveTo(TREE.x - 10, TREE.top + 20);
  bg.lineTo(TREE.x + TREE.half - 8, TREE.base + 8);
  bg.lineTo(TREE.x - TREE.half - 26, TREE.base + 8);
  bg.fill();
  bg.restore();

  const TREE_COLOURS = ['#ffb040', '#ff3018', '#ffd090', '#ffb040', '#3f78ff', '#ffd090', '#ff6a1c'];
  const strings = [];
  for (let k = 0; k < 8; k++) {
    // Each turn of the string dips across the front of the tree.
    const v0 = 0.1 + k * 0.112;
    const n = Math.round(3 + v0 * 10);
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n) * 1.8 - 0.9 + range(-0.05, 0.05);
      const v = Math.min(0.98, v0 + 0.05 * (1 - u * u) + (k % 2 ? 0.03 : -0.03) * u + range(-0.008, 0.008));
      const [x, y] = inTree(u, v);
      // Presents hide the lowest boughs.
      if (y < 372) strings.push({ x: Math.round(x), y: Math.round(y), color: strings.length % TREE_COLOURS.length, phase: Math.floor(rnd() * 256) });
    }
  }

  const tree = canvas(W, H);
  for (const [count, len, needle, shade, reach] of [
    [900, 26, 12, [8, 22, 18], 1],
    [900, 24, 11, [20, 50, 34], 0.98],
    [700, 20, 10, [38, 82, 50], 0.94],
    [420, 16, 8, [64, 118, 68], 0.9],
  ]) {
    const spots = Array.from({ length: count }, () => [range(-reach, reach), Math.sqrt(range(0.0004, 1))]);
    // Upper boughs lie over lower ones.
    spots.sort((a, b) => b[1] - a[1]);
    for (const [u, v] of spots) {
      const [x, y] = inTree(u * 0.9, v);
      const k = 0.55 + 0.75 * tierOf(v);
      sprig(tree, x, y, Math.PI / 2 - u * 1.12 + range(-0.3, 0.3), len * lerp(0.5, 1, v) * range(0.7, 1.2), shade.map((s) => s * k), needle * lerp(0.6, 1, v), 2.3);
    }
  }
  sprig(tree, TREE.x, TREE.top + 26, -Math.PI / 2, 24, [40, 84, 52], 8);
  lit((c) => c.drawImage(tree.canvas, 0, 0), { boost: 1.2, rim: 0.16, rimPx: 1.4 });

  // Each bulb lights the needles around it: light times needle colour, kept inside the tree.
  const spill = canvas(W, H);
  spill.fillStyle = '#000';
  spill.fillRect(0, 0, W, H);
  spill.globalCompositeOperation = 'lighter';
  for (const p of strings) {
    const rgb = hexRgb(TREE_COLOURS[p.color]);
    radial(spill, p.x, p.y, 27, [[0, `rgba(${rgb},.62)`], [0.35, `rgba(${rgb},.24)`], [1, `rgba(${rgb},0)`]]);
  }
  spill.globalCompositeOperation = 'multiply';
  spill.filter = 'saturate(.6) brightness(1.9)';
  spill.drawImage(tree.canvas, 0, 0);
  spill.filter = 'none';
  spill.globalCompositeOperation = 'destination-in';
  spill.drawImage(tree.canvas, 0, 0);
  glowing(() => bg.drawImage(spill.canvas, 0, 0));

  // Baubles: glass balls with the room reflected on one side and the fire on the other.
  const BAUBLES = [['#ff9a8c', '#c0141e', '#30040a'], ['#ffeab0', '#d0922a', '#3c2206'], ['#d8f0ff', '#5f86ae', '#101c30'], ['#f6b8c4', '#8c1c40', '#22040f'], ['#c8ffe0', '#1f8a62', '#04241a']];
  const hung = [];
  for (let tries = 0; tries < 900 && hung.length < 27; tries++) {
    const v = Math.sqrt(range(0.03, 0.76));
    const [x, y] = inTree(range(-0.86, 0.86), v);
    const r = lerp(5.5, 10.5, v) * range(0.85, 1.1);
    if (hung.every((b) => Math.hypot(b.x - x, b.y - y) > 32) && strings.every((p) => Math.hypot(p.x - x, p.y - y) > r + 4)) hung.push({ x, y, r });
  }
  hung.forEach(({ x, y, r }, i) => {
    const [hi, mid, lo] = BAUBLES[i % BAUBLES.length];
    radial(bg, x + 1, y + 3, r * 1.7, [[0, 'rgba(0,0,0,.6)'], [1, 'rgba(0,0,0,0)']]);
    bg.fillStyle = '#c79a4a';
    bg.fillRect(x - 2, y - r - 3, 4, 4);
    const g = bg.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r);
    g.addColorStop(0, hi);
    g.addColorStop(0.3, mid);
    g.addColorStop(1, lo);
    bg.fillStyle = g;
    bg.beginPath();
    bg.arc(x, y, r, 0, TAU);
    bg.fill();
    bg.strokeStyle = 'rgba(255,158,74,.8)';
    bg.lineWidth = r * 0.17;
    bg.beginPath();
    bg.arc(x, y, r * 0.8, -0.25, 1.15);
    bg.stroke();
    bg.fillStyle = 'rgba(255,255,255,.9)';
    bg.beginPath();
    bg.ellipse(x - r * 0.36, y - r * 0.42, r * 0.2, r * 0.13, -0.7, 0, TAU);
    bg.fill();
  });

  const spark = (x, y, r, rgb, a) =>
    radial(bg, x, y, r, [[0, `rgba(255,250,235,${a})`], [0.2, `rgba(${rgb},${a * 0.8})`], [0.45, `rgba(${rgb},${a * 0.22})`], [1, `rgba(${rgb},0)`]]);
  glowing(() => {
    for (const p of strings) spark(p.x, p.y, 8, hexRgb(TREE_COLOURS[p.color]), 0.9);
    for (const p of mantelLights) spark(p.x, p.y, 8, '255,184,96', 0.85);
  });

  // The star: ten facets, alternately bright and shaded, like folded brass.
  const star = { x: TREE.x, y: 34, r: 25 };
  glowing(() => radial(bg, star.x, star.y, 92, [[0, 'rgba(255,206,120,.6)'], [0.3, 'rgba(255,170,80,.22)'], [1, 'rgba(255,140,50,0)']]));
  const starTip = (k) => {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const r = k % 2 ? star.r * 0.42 : star.r;
    return [star.x + Math.cos(a) * r, star.y + Math.sin(a) * r];
  };
  for (let i = 0; i < 10; i++) {
    bg.fillStyle = i % 2 ? '#fff0b8' : '#e8a53a';
    bg.beginPath();
    bg.moveTo(star.x, star.y);
    bg.lineTo(...starTip(i));
    bg.lineTo(...starTip(i + 1));
    bg.closePath();
    bg.fill();
  }
  glowing(() => radial(bg, star.x, star.y, 17, [[0, 'rgba(255,250,225,.95)'], [1, 'rgba(255,220,140,0)']]));

  // ---------------------------------------------------------------- presents

  const present = (x, base, w, h, paper, ribbon, pattern) =>
    lit((c) => {
      const y = base - h;
      const lid = Math.max(9, h * 0.2);
      const face = () => {
        c.fillStyle = paper;
        c.fill();
        if (!pattern) return;
        c.save();
        c.clip();
        c.fillStyle = pattern.colour;
        c.strokeStyle = pattern.colour;
        c.lineWidth = 3;
        if (pattern.kind === 'dots')
          for (let j = 0; j < h / 9 + 2; j++)
            for (let i = 0; i < w / 10 + 2; i++) {
              c.beginPath();
              c.arc(x + i * 10 + (j % 2) * 5, y + j * 9, 1.8, 0, TAU);
              c.fill();
            }
        else
          for (let i = 0; i < w + h; i += 11) {
            c.beginPath();
            c.moveTo(x + i, y - 4);
            c.lineTo(x + i - h, y + h);
            c.stroke();
          }
        c.restore();
      };
      c.beginPath();
      c.rect(x, y + lid, w, h - lid);
      face();
      c.fillStyle = 'rgba(0,0,0,.34)';
      c.fillRect(x, y + lid, w, 5);
      c.beginPath();
      c.roundRect(x - 3, y, w + 6, lid, 1.5);
      face();
      c.fillStyle = 'rgba(255,255,255,.2)';
      c.fillRect(x - 3, y, w + 6, 2);
      const rw = Math.max(7, w * 0.13);
      const bx = x + w / 2;
      c.fillStyle = ribbon;
      c.fillRect(bx - rw / 2, y, rw, h);
      c.fillStyle = linear(c, bx - rw / 2, 0, bx + rw / 2, 0, [[0, 'rgba(0,0,0,.35)'], [0.4, 'rgba(255,255,255,.35)'], [1, 'rgba(0,0,0,.25)']]);
      c.fillRect(bx - rw / 2, y, rw, h);
      // The side away from the fire falls into shade.
      const away = bx < FIRE.x ? [x, x + w] : [x + w, x];
      c.fillStyle = linear(c, away[0], 0, away[1], 0, [[0, 'rgba(0,0,0,.5)'], [0.7, 'rgba(0,0,0,0)']]);
      c.fillRect(x - 3, y, w + 6, h);
      const s = Math.min(1.25, w / 62);
      for (const d of [-1, 1]) {
        c.fillStyle = ribbon;
        c.beginPath();
        c.moveTo(bx, y);
        c.bezierCurveTo(bx + d * 6 * s, y - 17 * s, bx + d * 24 * s, y - 18 * s, bx + d * 22 * s, y - 6 * s);
        c.bezierCurveTo(bx + d * 20 * s, y + 2 * s, bx + d * 8 * s, y + s, bx, y);
        c.moveTo(bx, y - 2);
        c.quadraticCurveTo(bx + d * 10 * s, y + 5 * s, bx + d * 15 * s, y + 13 * s);
        c.lineTo(bx + d * 8 * s, y + 12 * s);
        c.quadraticCurveTo(bx + d * 5 * s, y + 5 * s, bx, y + 1);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,.4)';
        c.beginPath();
        c.ellipse(bx + d * 13 * s, y - 6.5 * s, 6 * s, 3.2 * s, d * -0.35, 0, TAU);
        c.fill();
      }
      c.fillStyle = ribbon;
      c.beginPath();
      c.ellipse(bx, y - 2.5 * s, 4.6 * s, 4 * s, 0, 0, TAU);
      c.fill();
    }, { rim: 0.8, shadow: 0.75, boost: 1.7, grain: 0.08 });
  present(26, 440, 74, 58, '#2c5f86', '#e8dcc4', { kind: 'dots', colour: 'rgba(220,234,255,.5)' });
  present(178, 440, 82, 48, '#8c2032', '#e2b04a', null);
  present(96, 452, 88, 66, '#c9b48c', '#b8242c', { kind: 'stripes', colour: 'rgba(150,40,44,.42)' });
  present(-22, 462, 66, 44, '#2f7048', '#e2b04a', null);
  present(238, 456, 62, 36, '#33654a', '#d8d0c4', { kind: 'dots', colour: 'rgba(250,240,210,.4)' });
  present(722, 446, 66, 60, '#7c2030', '#e2b04a', { kind: 'dots', colour: 'rgba(255,214,150,.42)' });
  present(692, 458, 48, 32, '#345f8c', '#e8dcc4', null);

  // ---------------------------------------------------------------- a cat, asleep on the warm boards

  lit((c) => {
    c.translate(338, 450);
    c.scale(1.12, 1.12);
    const FUR = '#c88a4e';
    const MARK = 'rgba(112,58,24,.75)';
    const shape = (colour, paint) => {
      c.fillStyle = colour;
      c.beginPath();
      paint();
      c.fill();
    };
    // Back and haunch.
    shape(linear(c, 0, -34, 0, 8, [[0, '#d89a5a'], [0.6, '#b0743e'], [1, '#5e3a20']]), () => {
      c.moveTo(-44, 6);
      c.bezierCurveTo(-56, -14, -42, -34, -16, -35);
      c.bezierCurveTo(8, -36, 30, -26, 38, -8);
      c.lineTo(36, 8);
      c.lineTo(-38, 8);
      c.closePath();
    });
    c.lineCap = 'round';
    c.strokeStyle = MARK;
    c.lineWidth = 3.2;
    for (const [x, y] of [[-34, -25], [-24, -31], [-13, -33], [-2, -32], [8, -29]]) {
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x - 3, y + 8, x + 1, y + 15);
      c.stroke();
    }
    c.strokeStyle = 'rgba(60,30,14,.5)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(-22, -4, 15, -2.4, 0.3);
    c.stroke();
    // The tail curls round the front to the chin.
    c.strokeStyle = 'rgba(40,18,8,.55)';
    c.lineWidth = 12;
    const tail = () => {
      c.beginPath();
      c.moveTo(-42, 0);
      c.bezierCurveTo(-40, 9, -14, 9, 8, 4);
    };
    tail();
    c.stroke();
    c.strokeStyle = FUR;
    c.lineWidth = 9;
    tail();
    c.stroke();
    c.strokeStyle = MARK;
    c.lineWidth = 3;
    for (const x of [-32, -22, -12]) {
      c.beginPath();
      c.moveTo(x, 1);
      c.lineTo(x + 1, 9);
      c.stroke();
    }
    c.fillStyle = '#f4e6d2';
    c.beginPath();
    c.ellipse(9, 3.5, 6, 4.4, -0.2, 0, TAU);
    c.fill();
    // Head, resting on the paws, with a dark gap where it lies against the body.
    shape('rgba(30,12,6,.6)', () => c.ellipse(25, -9, 19, 16, 0, 0, TAU));
    for (const [x, tilt] of [[15, -0.38], [36, 0.38]]) {
      c.save();
      c.translate(x, -17);
      c.rotate(tilt);
      shape(FUR, () => {
        c.moveTo(-7.5, 5);
        c.quadraticCurveTo(-4, -7, 0, -13);
        c.quadraticCurveTo(5, -6, 7.5, 5);
      });
      shape('#8a4634', () => {
        c.moveTo(-3.6, 3);
        c.lineTo(0, -7.5);
        c.lineTo(3.8, 3);
      });
      c.restore();
    }
    shape(linear(c, 0, -22, 0, 6, [[0, '#dda064'], [1, '#b47840']]), () => c.ellipse(25.5, -8, 16.5, 13.5, 0, 0, TAU));
    c.strokeStyle = MARK;
    c.lineWidth = 2.2;
    for (const [x, lean] of [[20.5, -1], [25.5, 0], [30.5, 1]]) {
      c.beginPath();
      c.moveTo(x + lean, -20);
      c.lineTo(x, -15.5);
      c.stroke();
    }
    shape('#f6ead8', () => {
      c.ellipse(22, -2.5, 5.4, 4.4, 0, 0, TAU);
      c.ellipse(29, -2.5, 5.4, 4.4, 0, 0, TAU);
    });
    shape('#c4605a', () => {
      c.moveTo(23.4, -6);
      c.lineTo(27.6, -6);
      c.lineTo(25.5, -3.4);
    });
    c.strokeStyle = 'rgba(44,20,10,.95)';
    c.lineWidth = 1.6;
    for (const x of [18, 33]) {
      c.beginPath();
      c.arc(x, -10.5, 3.4, 0.2, Math.PI - 0.2);
      c.stroke();
    }
    shape('#f4e6d2', () => c.ellipse(34, 5.5, 8, 3.8, 0, 0, TAU));
  }, { rim: 0.6, shadow: 0.8, boost: 1.35, grain: 0.14, rimPx: 1.6 });

  // The corners fall into darkness and hold the eye on the fire and the tree.
  radial(bg, 400, 260, 640, [[0, 'rgba(4,2,8,0)'], [0.62, 'rgba(4,2,8,0)'], [1, 'rgba(4,2,8,.6)']], 0.72);

  // ---------------------------------------------------------------- fire

  // Noise that tiles vertically scrolls up by whole tiles over the loop, so frame 0 follows
  // the last frame without a jump.
  const FW = 156;
  const FH = 124;
  const FRAMES = 16;
  const big = noiseField(31, 8, 4);
  const small = noiseField(32, 16, 8);
  const fine = noiseField(33, 32, 8);
  const RAMP = [[0, 120, 14, 2], [0.3, 226, 58, 8], [0.55, 255, 126, 22], [0.78, 255, 196, 72], [1, 255, 240, 178]];
  const ramp = (t) => {
    const i = Math.max(1, RAMP.findIndex((s) => s[0] >= t));
    const [a, b] = [RAMP[i - 1], RAMP[i]];
    const k = clamp01((t - a[0]) / (b[0] - a[0]));
    return [1, 2, 3].map((c) => lerp(a[c], b[c], k));
  };
  const flames = Array.from({ length: FRAMES }, (_, f) => {
    const T = f / FRAMES;
    const im = canvas(FW, FH).createImageData(FW, FH);
    const breathe = (k) => 1 + 0.16 * Math.sin(TAU * (T + k)) + 0.08 * Math.sin(TAU * (2 * T + k * 3));
    // Three tongues over a low bed of flame: where, how wide, how tall.
    const tongues = [[-0.06, 0.3, 0.98 * breathe(0)], [-0.46, 0.2, 0.62 * breathe(0.37)], [0.4, 0.23, 0.74 * breathe(0.7)], [-0.02, 0.5, 0.36]];
    for (let y = 0; y < FH; y++)
      for (let x = 0; x < FW; x++) {
        const v = 1 - y / (FH - 1);
        const u0 = (x / (FW - 1)) * 2 - 1;
        const sway = (big(u0 * 1.6 + 3, v * 1.7 - T * 4) - 0.5) * 0.75 * v;
        const u = u0 + sway + (small(u0 * 3 + 5, v * 3.6 - T * 8) - 0.5) * 0.24 * (0.3 + v);
        const height = Math.max(...tongues.map(([at, wide, tall]) => tall * Math.exp(-(((u - at) / wide) ** 2))));
        const curl = small(u * 3.5 + 1, v * 4 - T * 8) * 0.6 + fine(u * 7, v * 8 - T * 16) * 0.4;
        let heat = ((height - v) / Math.max(0.2, height)) * 1.25 + (curl - 0.56) * (0.5 + v * 0.9);
        // Fades to nothing at the sprite's edges.
        heat *= clamp01((1 - Math.abs(u0)) * 7) * clamp01(v * 14) * clamp01((1 - v) * 9);
        heat = clamp01(heat);
        const i = (y * FW + x) * 4;
        // Redder at the base: light added to the logs would otherwise wash them to grey.
        im.data.set(ramp(heat * lerp(0.42, 1, clamp01(v * 3.2 - 0.15))), i);
        // Thin at the base, so the logs show through.
        im.data[i + 3] = 255 * clamp01(heat * 2.6) ** 1.3 * lerp(0.4, 1, clamp01(v * 4));
      }
    return im;
  });

  // Light that jumps on the hearthstone and the boards in front of it.
  const hearthGlow = () => {
    const c = canvas(240, 56);
    radial(c, 120, 24, 119, [[0, 'rgba(255,255,255,.95)'], [0.45, 'rgba(255,255,255,.38)'], [1, 'rgba(255,255,255,0)']], 0.2);
    return c.getImageData(0, 0, 240, 56);
  };

  // Half the string twinkles. The rest is painted, which keeps the redrawn area small.
  const twinkling = strings.filter((_, i) => i % 2 === 0);

  return {
    id: 'hearth',
    name: 'Tree by the fire',
    theme: 'christmas',
    description: 'A decorated tree, stockings on the mantel and a crackling fire, with snow at the window.',
    fps: 20,
    background: { image: bg.getImageData(0, 0, W, H) },
    text: { x: 536, y: 110, align: 'center', color: '#ffeccb', shadow: 170 },
    assets: {
      fire: { kind: 'sprite', frames: flames },
      ember: { kind: 'mask', frames: [masks.soft(2)] },
      treePoints: { kind: 'points', points: twinkling },
      treeGlow: { kind: 'mask', frames: [masks.glow(9, 0.2)] },
      candlePoints: { kind: 'points', points: candles.map((c, i) => ({ x: c.x, y: MANTEL.y - c.h - 9, color: 0, phase: i * 71 })) },
      candleGlow: { kind: 'mask', frames: [masks.glow(12, 0.12)] },
      starPoints: { kind: 'points', points: [{ x: star.x, y: star.y, color: 0, phase: 0 }] },
      starGlow: { kind: 'mask', frames: [masks.glow(32, 0.06)] },
      hearthGlow: { kind: 'mask', frames: [hearthGlow()] },
      snow: { kind: 'mask', frames: [masks.soft(2)] },
    },
    layers: [
      { type: 'particles', asset: 'snow', region: [PANE.x, PANE.y, W - PANE.x, PANE.h - 6], count: 34, colors: ['#dfeaff'], alpha: [110, 230], vx: [-5, 2], vy: [12, 24], swayPx: 3, swayMs: 4200 },
      { type: 'sprite', asset: 'fire', blend: 'add', from: [FIRE.x - FW / 2, 420 - FH], frameMs: 90 },
      { type: 'sprite', asset: 'hearthGlow', blend: 'add', from: [FIRE.x - 120, 424], colors: ['#ff8a34'], alpha: [24, 84], flicker: true, frameMs: 170 },
      { type: 'particles', asset: 'ember', blend: 'add', region: [494, 350, 82, 50], count: 12, colors: ['#ff9a3a', '#ffc870', '#ff6a1c'], alpha: [150, 255], vx: [-7, 7], vy: [-30, -14], swayPx: 5, swayMs: 1300, lifeMs: 1700 },
      { type: 'lights', mode: 'twinkle', blend: 'add', asset: 'treeGlow', points: 'treePoints', colors: TREE_COLOURS, alpha: [0, 230], periodMs: 3600 },
      { type: 'lights', mode: 'twinkle', blend: 'add', asset: 'candleGlow', points: 'candlePoints', colors: ['#ffb45a'], alpha: [40, 130], periodMs: 1900 },
      { type: 'lights', mode: 'twinkle', blend: 'add', asset: 'starGlow', points: 'starPoints', colors: ['#ffd68a'], alpha: [30, 150], periodMs: 5000 },
    ],
  };
}
