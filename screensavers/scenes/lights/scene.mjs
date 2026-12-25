// String lights: old-fashioned C9 glass bulbs on twisted green cord, wound through a frosted
// pine garland, with a blurred winter wood behind.
//
// Every bulb is painted unlit into the background. The panel then adds light on top: one mask
// for the glass and its bloom in the bulb's colour, and one for the white-hot filament.

const W = 800;
const H = 480;
const TAU = Math.PI * 2;

// Glass: the deep colour of an unlit bulb, its brighter transmitted colour, and lit colour.
const GLASS = [
  { deep: '#2c0306', mid: '#7a0d13', bright: '#d8433c', lit: '#ff2212' },
  { deep: '#3a1c02', mid: '#94580a', bright: '#f2b850', lit: '#ffa414' },
  { deep: '#021c10', mid: '#07542b', bright: '#36ad69', lit: '#10e052' },
  { deep: '#340e02', mid: '#8c3408', bright: '#f08040', lit: '#ff5a0a' },
  { deep: '#030a36', mid: '#10278a', bright: '#557df2', lit: '#2456ff' },
];
const LIT = GLASS.map((g) => g.lit);
// Strings run through the colours in this order. The panel's "alternate" mode lights odd and
// even colour numbers in turn, so counting straight up makes neighbours swap.
const ORDER = [0, 1, 2, 3, 4];

// Bulbs hang at slightly different angles. The lights layer picks its mask by point number,
// so bulb n always uses tilt n modulo this list, here and in the painted glass.
const TILT = [-0.2, 0.09, 0.26, -0.07, 0.17, -0.27, 0.03];

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgba = (hex, a) => `rgba(${hexRgb(hex).join(',')},${a})`;
const lerp = (a, b, t) => a + (b - a) * t;

export default async function ({ canvas, masks, random }) {
  const rnd = random(1225);
  const range = (lo, hi) => lo + rnd() * (hi - lo);

  const bg = canvas(W, H);

  /** Runs `paint` on its own layer and lays that over the picture, blurred by `px`. */
  const layer = (paint, { blur = 0, alpha = 1, blend = 'source-over' } = {}) => {
    const c = canvas(W + 160, H + 160);
    c.translate(80, 80);
    paint(c);
    bg.save();
    bg.globalAlpha = alpha;
    bg.globalCompositeOperation = blend;
    if (blur) bg.filter = `blur(${blur}px)`;
    bg.drawImage(c.canvas, -80, -80);
    bg.restore();
  };
  const radial = (c, x, y, r, stops) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach(([at, colour]) => g.addColorStop(at, colour));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  };

  // ---------------------------------------------------------------- the wood, out of focus

  const sky = bg.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#040914');
  sky.addColorStop(0.45, '#0a1a33');
  sky.addColorStop(0.78, '#17345a');
  sky.addColorStop(1, '#1c3c62');
  bg.fillStyle = sky;
  bg.fillRect(0, 0, W, H);
  bg.globalCompositeOperation = 'lighter';
  radial(bg, 400, 400, 430, [[0, 'rgba(46,88,140,.42)'], [0.5, 'rgba(30,62,110,.2)'], [1, 'rgba(0,0,0,0)']]);
  bg.globalCompositeOperation = 'source-over';

  const pine = (c, x, base, h, colour, snow) => {
    const tiers = 9;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const y = base - h + h * 0.94 * t;
      const half = lerp(h * 0.03, h * 0.24, t ** 0.9) * range(0.86, 1.12);
      const drop = h * 0.17;
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(x, y - drop * 0.8);
      c.quadraticCurveTo(x + half * 0.4, y + drop * 0.2, x + half, y + drop * 0.75);
      c.quadraticCurveTo(x, y + drop * 0.45, x - half, y + drop * 0.75);
      c.quadraticCurveTo(x - half * 0.4, y + drop * 0.2, x, y - drop * 0.8);
      c.fill();
      c.strokeStyle = snow;
      c.lineWidth = Math.max(1.5, h * 0.018);
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(x + side * half * 0.22, y + drop * 0.02);
        c.quadraticCurveTo(x + side * half * 0.5, y + drop * 0.3, x + side * half * 0.95, y + drop * 0.66);
        c.stroke();
      }
    }
  };

  layer((c) => {
    for (let x = -40; x < 860; x += range(34, 58)) pine(c, x, 424, range(90, 170), '#12294a', 'rgba(120,160,210,.14)');
  }, { blur: 4 });
  // Someone is home beyond the trees: one low warm glow against all the blue.
  bg.save();
  bg.globalCompositeOperation = 'lighter';
  bg.translate(400, 404);
  bg.scale(1, 0.3);
  radial(bg, 0, 0, 330, [[0, 'rgba(255,150,70,.42)'], [0.35, 'rgba(230,110,60,.2)'], [1, 'rgba(120,50,50,0)']]);
  bg.restore();
  layer((c) => {
    c.fillStyle = '#2a4b74';
    c.beginPath();
    c.moveTo(-80, 420);
    c.bezierCurveTo(150, 396, 300, 418, 430, 412);
    c.bezierCurveTo(580, 402, 700, 392, 900, 414);
    c.lineTo(900, 600);
    c.lineTo(-80, 600);
    c.fill();
  }, { blur: 8 });
  layer((c) => {
    for (const [x, h] of [[-8, 330], [74, 262], [150, 190], [664, 196], [736, 274], [812, 344]])
      pine(c, x, 452, h, '#071629', 'rgba(140,180,225,.13)');
  }, { blur: 3 });

  // Snow in the foreground of the wood, lit by the strings above it.
  layer((c) => {
    const g = c.createLinearGradient(0, 420, 0, 480);
    g.addColorStop(0, '#4a71a3');
    g.addColorStop(1, '#22406a');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(-80, 440);
    c.bezierCurveTo(120, 418, 240, 452, 420, 448);
    c.bezierCurveTo(600, 444, 660, 420, 900, 440);
    c.lineTo(900, 600);
    c.lineTo(-80, 600);
    c.fill();
  }, { blur: 6 });
  // The far strings colour the snow beneath them.
  bg.save();
  bg.globalCompositeOperation = 'lighter';
  bg.scale(1, 0.36);
  for (let i = 0; i < 15; i++)
    radial(bg, 20 + i * 55 + range(-14, 14), (456 + range(-4, 14)) / 0.36, range(44, 74), [[0, rgba(LIT[ORDER[i % 5]], 0.2)], [1, rgba(LIT[ORDER[i % 5]], 0)]]);
  bg.restore();
  for (let i = 0; i < 420; i++) {
    bg.fillStyle = `rgba(225,238,255,${range(0.05, 0.4) ** 1.4})`;
    bg.fillRect(range(0, W), range(441, 480), range(0.7, 1.7), range(0.7, 1.4));
  }

  // ---------------------------------------------------------------- far strings, as bokeh

  // Lens blur turns a point of light into a flat disc with a slightly brighter rim.
  const bokehMask = (r) => {
    const size = Math.ceil(r * 2) + 5;
    const data = new Uint8Array(size * size);
    const m = (size - 1) / 2;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - m, y - m);
        const edge = Math.min(1, Math.max(0, (r + 0.8 - d) / 1.8));
        data[y * size + x] = 255 * edge * (0.62 + 0.38 * Math.max(0, 1 - Math.abs(d - r + 1.6) / 2.4));
      }
    return { width: size, height: size, data };
  };
  const curve = (p0, p1, p2, p3, n) =>
    Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      const u = 1 - t;
      return [0, 1].map((k) => u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k]);
    });
  const treeLights = [];
  for (const [x, base, h] of [[40, 440, 230], [142, 438, 160], [668, 440, 170], [752, 440, 240]])
    for (let i = 0; i < h / 17; i++) {
      const t = Math.sqrt(range(0.06, 1));
      treeLights.push([x + range(-1, 1) * h * 0.22 * t, base - h + h * 0.9 * t]);
    }
  const bigBokeh = [...curve([140, 262], [236, 470], [560, 480], [668, 258], 21)];
  const toPoints = (list, step) =>
    list.map(([x, y], i) => ({ x, y, color: ORDER[(i * step) % 5], phase: Math.floor(rnd() * 256) }));
  const farPoints = toPoints(treeLights, 1);
  const bigPoints = toPoints(bigBokeh, 1);
  // A faint disc stays behind each one, so a light that is off still belongs to the string.
  for (const [points, r, a] of [[farPoints, 6, 0.16], [bigPoints, 8, 0.14]])
    for (const p of points) {
      bg.fillStyle = rgba(LIT[p.color], a);
      bg.beginPath();
      bg.arc(p.x, p.y, r, 0, TAU);
      bg.fill();
    }

  // ---------------------------------------------------------------- the garland and cords

  const swag = (x0, y0, x1, y1, sag) => (t) => [lerp(x0, x1, t), lerp(y0, y1, t) + sag * 4 * t * (1 - t)];
  const garland = [
    { at: swag(-30, -4, 262, 16, 58), len: 320 },
    { at: swag(262, 16, 538, 12, 52), len: 300 },
    { at: swag(538, 12, 832, -6, 60), len: 320 },
    { at: (t) => [6 + 9 * Math.sin(t * 5) - 8 * t, lerp(-20, 352, t)], len: 372, tail: true },
    { at: (t) => [794 - 9 * Math.sin(t * 4.4) + 8 * t, lerp(-20, 322, t)], len: 342, tail: true },
  ];
  const cords = [
    { at: swag(-34, 34, 262, 24, 86), n: 5, len: 340 },
    { at: swag(262, 24, 538, 22, 80), n: 4, len: 320 },
    { at: swag(538, 22, 836, 36, 90), n: 5, len: 340 },
  ];
  const sideCords = [
    { at: (t) => [20 + 14 * Math.sin(t * 7 + 0.6) - 8 * t, lerp(168, 366, t)], n: 4, len: 210 },
    { at: (t) => [780 - 14 * Math.sin(t * 7 + 0.2) + 8 * t, lerp(168, 336, t)], n: 3, len: 180 },
  ];

  const place = (list, size) => {
    const out = [];
    for (const cord of list)
      for (let i = 0; i < cord.n; i++) {
        const t = (i + 0.5) / cord.n;
        const [cx, cy] = cord.at(t);
        const n = out.length;
        const tilt = TILT[n % TILT.length];
        const reach = size.h / 2 + size.socket;
        out.push({
          x: Math.round(cx - Math.sin(tilt) * reach),
          y: Math.round(cy + Math.cos(tilt) * reach),
          cx, cy, tilt, color: ORDER[n % 5], phase: Math.floor(rnd() * 256),
        });
      }
    return out;
  };
  const NEAR = { w: 41, h: 67, socket: 15 };
  const SIDE = { w: 28, h: 45, socket: 11 };
  const near = place(cords, NEAR);
  const side = place(sideCords, SIDE);

  const sprig = (c, x, y, angle, len, shade, frost) => {
    const [r, g, b] = shade;
    c.strokeStyle = `rgb(${r * 0.7 + 14},${g * 0.55 + 8},${b * 0.5})`;
    c.lineWidth = 1.7;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(ex, ey);
    c.stroke();
    for (let d = 0; d <= len; d += 2.1) {
      const t = d / len;
      const nl = lerp(13, 7, t) * range(0.8, 1.2);
      const px = lerp(x, ex, t);
      const py = lerp(y, ey, t);
      for (const s of [-1, 1]) {
        const a = angle + s * lerp(0.95, 0.35, t) + range(-0.12, 0.12);
        const k = range(0.72, 1.28);
        c.strokeStyle = `rgb(${r * k},${g * k},${b * k})`;
        c.lineWidth = range(0.8, 1.35);
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(px + Math.cos(a) * nl, py + Math.sin(a) * nl);
        c.stroke();
        if (rnd() < frost) {
          c.strokeStyle = `rgba(206,228,250,${range(0.3, 0.85)})`;
          c.lineWidth = range(0.8, 1.5);
          c.beginPath();
          c.moveTo(px + Math.cos(a) * nl * 0.5, py + Math.sin(a) * nl * 0.5);
          c.lineTo(px + Math.cos(a) * nl, py + Math.sin(a) * nl);
          c.stroke();
        }
      }
    }
  };

  const green = canvas(W, H);
  for (const [spread, shade, frost, gap] of [
    [33, [4, 15, 15], 0, 2.6],
    [30, [8, 28, 24], 0.02, 3.4],
    [25, [15, 46, 33], 0.07, 5.5],
    [19, [27, 68, 44], 0.2, 9],
  ])
    for (const g of garland)
      for (let d = 0; d < g.len; d += gap) {
        const t = d / g.len;
        const [x, y] = g.at(t);
        const [x2, y2] = g.at(Math.min(1, t + 0.01));
        const along = g.tail ? Math.PI / 2 : Math.atan2(y2 - y, x2 - x);
        const taper = (g.tail ? lerp(0.95, 0.5, t) : 1) * (1 + 0.22 * Math.sin(d * 0.061 + x * 0.013));
        const s = rnd() < 0.5 ? -1 : 1;
        sprig(green, x + range(-6, 6), y + range(-6, 6), along + s * range(0.15, 1.35), spread * range(0.8, 1.3) * taper, shade, frost);
      }

  // The garland casts a soft shadow on the haze behind it.
  bg.save();
  bg.filter = 'blur(9px) brightness(0)';
  bg.globalAlpha = 0.55;
  bg.drawImage(green.canvas, 5, 12);
  bg.restore();
  bg.drawImage(green.canvas, 0, 0);

  // Coloured light falls on the needles: light times needle colour, kept inside the garland.
  const spill = canvas(W, H);
  spill.fillStyle = '#000';
  spill.fillRect(0, 0, W, H);
  spill.globalCompositeOperation = 'lighter';
  for (const [list, r, a] of [[near, 88, 0.8], [side, 60, 0.6]])
    for (const b of list) {
      radial(spill, b.x, b.y - 8, r, [[0, rgba(LIT[b.color], a)], [0.4, rgba(LIT[b.color], a * 0.4)], [1, rgba(LIT[b.color], 0)]]);
      radial(spill, b.x, b.y - 8, r, [[0, 'rgba(255,190,120,.16)'], [1, 'rgba(255,190,120,0)']]);
    }
  spill.globalCompositeOperation = 'multiply';
  const bright = canvas(W, H);
  // Frost and waxy needles reflect every colour, so the garland's own green is toned down here.
  bright.filter = 'saturate(.3) brightness(2.3)';
  bright.drawImage(green.canvas, 0, 0);
  spill.drawImage(bright.canvas, 0, 0);
  spill.globalCompositeOperation = 'destination-in';
  spill.drawImage(green.canvas, 0, 0);
  bg.globalCompositeOperation = 'lighter';
  bg.drawImage(spill.canvas, 0, 0);
  bg.globalCompositeOperation = 'source-over';

  // Pine cones and berries hide the hooks where the swags meet.
  const cone = (x, y, tilt, h) => {
    bg.save();
    bg.translate(x, y);
    bg.rotate(tilt);
    radial(bg, 3, h * 0.55, h * 0.72, [[0, 'rgba(0,4,6,.7)'], [1, 'rgba(0,4,6,0)']]);
    const rows = 9;
    for (let r = rows - 1; r >= 0; r--) {
      const t = r / (rows - 1);
      const half = h * 0.36 * Math.sin(lerp(0.55, 2.75, t)) + 1.5;
      const n = 5 - (r % 2);
      for (let k = 0; k < n; k++) {
        const u = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
        const sx = u * half;
        const sy = h * 0.06 + t * h * 0.88 - Math.abs(u) * h * 0.05;
        const sw = h * 0.15 * (1 - Math.abs(u) * 0.3);
        const lit = 0.55 + 0.45 * (0.5 - u * 0.5);
        const g = bg.createLinearGradient(0, sy - sw * 0.5, 0, sy + sw);
        g.addColorStop(0, '#1d0e06');
        g.addColorStop(0.7, `rgb(${128 * lit},${78 * lit},${42 * lit})`);
        g.addColorStop(1, `rgb(${196 * lit},${138 * lit},${84 * lit})`);
        bg.fillStyle = g;
        bg.beginPath();
        bg.moveTo(sx - sw * 0.8, sy - sw * 0.4);
        bg.quadraticCurveTo(sx - sw * 0.9, sy + sw * 0.6, sx, sy + sw);
        bg.quadraticCurveTo(sx + sw * 0.9, sy + sw * 0.6, sx + sw * 0.8, sy - sw * 0.4);
        bg.fill();
        bg.strokeStyle = `rgba(226,238,252,${0.75 * lit * range(0.4, 1)})`;
        bg.lineWidth = 1.2;
        bg.beginPath();
        bg.moveTo(sx - sw * 0.55, sy + sw * 0.62);
        bg.quadraticCurveTo(sx, sy + sw * 1.1, sx + sw * 0.55, sy + sw * 0.62);
        bg.stroke();
      }
    }
    bg.restore();
  };
  const berry = (x, y, r) => {
    radial(bg, x + 1.5, y + 2.5, r * 1.6, [[0, 'rgba(0,4,6,.7)'], [1, 'rgba(0,4,6,0)']]);
    const g = bg.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    g.addColorStop(0, '#ff8a78');
    g.addColorStop(0.35, '#d3202a');
    g.addColorStop(1, '#4c050c');
    bg.fillStyle = g;
    bg.beginPath();
    bg.arc(x, y, r, 0, TAU);
    bg.fill();
    bg.fillStyle = 'rgba(255,255,255,.85)';
    bg.beginPath();
    bg.arc(x - r * 0.35, y - r * 0.42, r * 0.2, 0, TAU);
    bg.fill();
  };
  const cluster = (x, y) => {
    for (const a of [2.7, 2.2, 0.45, 0.95, 3.3, -0.2]) sprig(bg, x, y, a, 36, [24, 66, 44], 0.3);
    cone(x - 11, y - 6, 0.42, 42);
    cone(x + 12, y - 8, -0.36, 46);
    for (const [dx, dy, r] of [[-3, -4, 6.5], [9, -9, 5.5], [-12, -11, 5.5], [2, -15, 6]]) berry(x + dx, y + dy, r);
  };

  const drawCord = (at, len, width) => {
    const wire = (phase, offset, colour, lw) => {
      bg.strokeStyle = colour;
      bg.lineWidth = lw;
      bg.beginPath();
      for (let d = 0; d <= len; d += 1) {
        const [x, y] = at(d / len);
        const w = Math.sin((d / len) * (len / 11) * TAU + phase) * width * 0.42;
        bg.lineTo(x + offset, y + w + offset);
      }
      bg.stroke();
    };
    wire(0, 2.5, 'rgba(0,4,8,.5)', width * 1.5);
    wire(0, 0, '#0b2a1c', width);
    wire(Math.PI, 0, '#12402a', width);
    wire(0, -0.5, 'rgba(90,150,112,.55)', width * 0.3);
    wire(Math.PI, -0.5, 'rgba(120,180,140,.5)', width * 0.3);
  };
  for (const c of cords) drawCord(c.at, c.len, 3.4);
  for (const c of sideCords) drawCord(c.at, c.len, 2.6);

  // ---------------------------------------------------------------- the glass

  const glassPath = (c, w, h) => {
    const x = w / 2;
    c.beginPath();
    c.moveTo(-x * 0.5, -h / 2);
    c.bezierCurveTo(-x * 0.86, -h * 0.4, -x * 1.02, -h * 0.24, -x, -h * 0.08);
    c.bezierCurveTo(-x * 0.94, h * 0.16, -x * 0.46, h * 0.4, -x * 0.13, h * 0.485);
    c.quadraticCurveTo(0, h * 0.515, x * 0.13, h * 0.485);
    c.bezierCurveTo(x * 0.46, h * 0.4, x * 0.94, h * 0.16, x, -h * 0.08);
    c.bezierCurveTo(x * 1.02, -h * 0.24, x * 0.86, -h * 0.4, x * 0.5, -h / 2);
    c.closePath();
  };

  const bulb = (c, b, { w, h, socket }) => {
    const g = GLASS[b.color];
    c.save();
    c.translate(b.x, b.y);
    c.rotate(b.tilt);

    const cap = c.createLinearGradient(-w * 0.32, 0, w * 0.32, 0);
    cap.addColorStop(0, '#04130c');
    cap.addColorStop(0.3, '#2c6a48');
    cap.addColorStop(0.45, '#1a4a31');
    cap.addColorStop(1, '#04120b');
    c.fillStyle = cap;
    c.beginPath();
    c.roundRect(-w * 0.27, -h / 2 - socket, w * 0.54, socket + 3, 3);
    c.fill();
    c.fillRect(-w * 0.33, -h / 2 - socket * 0.32, w * 0.66, socket * 0.42);
    c.fillStyle = 'rgba(0,0,0,.35)';
    for (let i = 0; i < 3; i++) c.fillRect(-w * 0.27, -h / 2 - socket + 2 + i * 3, w * 0.54, 1);

    glassPath(c, w, h);
    c.save();
    c.clip();
    const body = c.createLinearGradient(0, -h / 2, 0, h / 2);
    body.addColorStop(0, g.deep);
    body.addColorStop(0.45, g.mid);
    body.addColorStop(1, g.deep);
    c.fillStyle = body;
    c.fillRect(-w, -h, w * 2, h * 2);
    // Light passes through the far side of the glass and gathers low in the bulb.
    radial(c, w * 0.12, h * 0.1, h * 0.36, [[0, rgba(g.bright, 0.75)], [0.5, rgba(g.bright, 0.25)], [1, rgba(g.bright, 0)]]);
    const rim = c.createLinearGradient(-w / 2, 0, w / 2, 0);
    rim.addColorStop(0, 'rgba(0,0,0,.55)');
    rim.addColorStop(0.22, 'rgba(0,0,0,0)');
    rim.addColorStop(0.8, 'rgba(0,0,0,0)');
    rim.addColorStop(1, 'rgba(0,0,0,.6)');
    c.fillStyle = rim;
    c.fillRect(-w, -h, w * 2, h * 2);
    c.strokeStyle = rgba(g.bright, 0.55);
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(w * 0.42, -h * 0.2);
    c.bezierCurveTo(w * 0.46, h * 0.05, w * 0.32, h * 0.26, w * 0.12, h * 0.42);
    c.stroke();
    // Window-shaped highlight, bent by the shoulder of the glass.
    c.fillStyle = 'rgba(255,255,255,.82)';
    c.beginPath();
    c.moveTo(-w * 0.31, -h * 0.26);
    c.quadraticCurveTo(-w * 0.41, -h * 0.08, -w * 0.32, h * 0.08);
    c.quadraticCurveTo(-w * 0.24, h * 0.04, -w * 0.23, -h * 0.08);
    c.quadraticCurveTo(-w * 0.24, -h * 0.2, -w * 0.31, -h * 0.26);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,.5)';
    c.beginPath();
    c.ellipse(-w * 0.16, h * 0.24, w * 0.04, h * 0.045, 0.5, 0, TAU);
    c.fill();
    c.restore();
    c.restore();
  };

  // A resting bloom stays behind each bulb, so the garland never goes dead between flashes.
  bg.globalCompositeOperation = 'lighter';
  for (const [list, r, a] of [[near, 62, 0.2], [side, 46, 0.2]])
    for (const b of list) radial(bg, b.x, b.y, r, [[0, rgba(LIT[b.color], a)], [0.5, rgba(LIT[b.color], a * 0.3)], [1, rgba(LIT[b.color], 0)]]);
  bg.globalCompositeOperation = 'source-over';
  for (const b of side) bulb(bg, b, SIDE);
  for (const b of near) bulb(bg, b, NEAR);

  // A few needles cross in front of the sockets and seat the bulbs in the garland.
  for (const [list, len] of [[near, 15], [side, 12]])
    for (const b of list)
      for (let i = 0; i < 2; i++)
        sprig(bg, b.cx + range(-14, 14), b.cy - range(6, 14), Math.PI / 2 + range(-1.2, 1.2), len, [30, 80, 52], 0.25);

  cluster(262, 26);
  cluster(538, 24);

  // ---------------------------------------------------------------- light masks

  const litMask = ({ w, h }, tilt, pad) => {
    const mw = Math.round(w + pad * 2);
    const mh = Math.round(h + pad * 2);
    const c = canvas(mw, mh);
    const shape = (scale) => {
      c.save();
      c.translate(mw >> 1, mh >> 1);
      c.rotate(tilt);
      glassPath(c, w * scale, h * scale);
      c.fill();
      c.restore();
    };
    c.fillStyle = 'rgba(255,255,255,.42)';
    c.filter = `blur(${pad * 0.42}px)`;
    shape(1.12);
    c.fillStyle = 'rgba(255,255,255,.72)';
    c.filter = 'blur(1px)';
    shape(0.97);
    // Blur never quite reaches zero; the fade keeps the mask's box from showing.
    const im = c.getImageData(0, 0, mw, mh);
    for (let y = 0; y < mh; y++)
      for (let x = 0; x < mw; x++) {
        const i = (y * mw + x) * 4 + 3;
        const e = Math.min(x, y, mw - 1 - x, mh - 1 - y) / (pad * 0.6);
        im.data[i] *= Math.min(1, e);
      }
    return im;
  };
  const hotMask = ({ w, h }, tilt) => {
    const c = canvas(w | 1, h | 1);
    c.translate(w >> 1, h >> 1);
    c.rotate(tilt);
    c.scale(w * 0.36, h * 0.36);
    c.translate(0, -0.12);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,.62)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    return c.getImageData(0, 0, w | 1, h | 1);
  };

  const assets = {
    nearPoints: { kind: 'points', points: near },
    sidePoints: { kind: 'points', points: side },
    farPoints: { kind: 'points', points: farPoints },
    bigPoints: { kind: 'points', points: bigPoints },
    farDisc: { kind: 'mask', frames: [bokehMask(6)] },
    bigDisc: { kind: 'mask', frames: [bokehMask(8)] },
    snowFar: { kind: 'mask', frames: [masks.soft(2)] },
    snowMid: { kind: 'mask', frames: [masks.soft(3.2)] },
    snowNear: { kind: 'mask', frames: [masks.soft(5.5)] },
  };
  const family = (name, make) =>
    TILT.map((tilt, i) => {
      assets[`${name}${i}`] = { kind: 'mask', frames: [make(tilt)] };
      return `${name}${i}`;
    });
  const nearGlass = family('nearGlass', (t) => litMask(NEAR, t, 14));
  const nearHot = family('nearHot', (t) => hotMask(NEAR, t));
  const sideGlass = family('sideGlass', (t) => litMask(SIDE, t, 10));
  const sideHot = family('sideHot', (t) => hotMask(SIDE, t));

  // The side strands keep their own tempo, so they and the large bulbs rarely change brightness
  // in the same frame. That bounds how much the panel redraws at once.
  const show = { type: 'lights', mode: 'show', blend: 'add', periodMs: 5200, showMs: 20000 };
  const sideShow = { ...show, periodMs: 6100 };
  return {
    id: 'lights',
    name: 'String lights',
    theme: 'christmas',
    description: 'Old-fashioned glass bulbs twinkle, chase and wave along a frosted pine garland.',
    fps: 20,
    background: { image: bg.getImageData(0, 0, W, H) },
    text: { x: 400, y: 312, align: 'center', color: '#fff4e0', shadow: 150 },
    assets,
    layers: [
      { type: 'lights', mode: 'twinkle', blend: 'add', asset: 'farDisc', points: 'farPoints', colors: LIT, alpha: [40, 150], periodMs: 9000 },
      { type: 'lights', mode: 'twinkle', blend: 'add', asset: 'bigDisc', points: 'bigPoints', colors: LIT, alpha: [20, 120], periodMs: 11000 },
      { type: 'particles', asset: 'snowFar', count: 60, colors: ['#c8dcf4'], alpha: [90, 190], vx: [-6, 4], vy: [14, 26], swayPx: 8, swayMs: 5200 },
      { ...sideShow, asset: sideGlass, points: 'sidePoints', colors: LIT, alpha: [12, 235] },
      { ...sideShow, asset: sideHot, points: 'sidePoints', colors: ['#ffe2b0'], alpha: [0, 190] },
      { ...show, asset: nearGlass, points: 'nearPoints', colors: LIT, alpha: [12, 235] },
      { ...show, asset: nearHot, points: 'nearPoints', colors: ['#ffe2b0'], alpha: [0, 200] },
      { type: 'particles', asset: 'snowMid', count: 32, colors: ['#e6f0fc'], alpha: [120, 220], vx: [-9, 6], vy: [24, 40], swayPx: 12, swayMs: 4600 },
      { type: 'particles', asset: 'snowNear', count: 9, colors: ['#f4f8ff'], alpha: [90, 170], vx: [-12, 8], vy: [42, 60], swayPx: 16, swayMs: 4000 },
    ],
  };
}
