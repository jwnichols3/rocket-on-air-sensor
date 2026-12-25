// Writes and reads `.onsaver` files. The byte layout is ../FORMAT.md.
//
// Plain JavaScript with no imports, because it runs in two places: in Node when the built-in
// screensavers are generated, and inlined into the admin console when a picture is uploaded.

export const WIDTH = 800;
export const HEIGHT = 480;
export const HEADER_BYTES = 96;
export const ASSET_BYTES = 16;
export const LAYER_BYTES = 64;
export const MAX_ASSETS = 64;
export const MAX_LAYERS = 32;
/** The panel holds one file in PSRAM next to its framebuffer and program. */
export const MAX_PANEL_BYTES = 3 * 1024 * 1024;
/** Particles, lights and sprites in one screensaver, all layers together. */
export const MAX_MOVING = 512;
export const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,29}[a-z0-9])?$/;

const KIND = { image: 1, sprite: 2, mask: 3, points: 4 };
const TYPE = { particles: 1, lights: 2, sprite: 3 };
const BLEND = { normal: 0, add: 1 };
const ALIGN = { left: 0, center: 1, right: 2 };
const MODE = { steady: 0, twinkle: 1, chase: 2, alternate: 3, wave: 4, show: 5 };

const pick = (table, value, what) => {
  if (!(value in table)) throw new Error(`${what}: "${value}" is not one of ${Object.keys(table).join(', ')}`);
  return table[value];
};
const align4 = (n) => (n + 3) & ~3;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** `#rrggbb` to RGB565. */
export function rgb565(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`"${hex}" is not a #rrggbb colour`);
  const n = parseInt(m[1], 16);
  return to565((n >> 16) & 255, (n >> 8) & 255, n & 255);
}
const to565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);

export function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/**
 * RGBA to RGB565 with error diffusion. Night skies are long dark gradients, and 5 bits of
 * blue turns those into visible bands without it.
 */
function dither565(rgba, w, h) {
  const out = new Uint16Array(w * h);
  let cur = new Float32Array((w + 2) * 3);
  let next = new Float32Array((w + 2) * 3);
  for (let y = 0; y < h; y++) {
    next.fill(0);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const e = (x + 1) * 3;
      const q = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const max = c === 1 ? 63 : 31;
        const want = rgba[i + c] + cur[e + c];
        q[c] = clamp(Math.round((want * max) / 255), 0, max);
        const err = want - (q[c] * 255) / max;
        cur[e + 3 + c] += (err * 7) / 16;
        next[e - 3 + c] += (err * 3) / 16;
        next[e + c] += (err * 5) / 16;
        next[e + 3 + c] += err / 16;
      }
      out[y * w + x] = (q[0] << 11) | (q[1] << 5) | q[2];
    }
    [cur, next] = [next, cur];
  }
  return out;
}

function encodeAsset(name, asset) {
  const kind = pick(KIND, asset.kind, `asset ${name} kind`);
  if (kind === KIND.points) {
    const n = asset.points.length;
    if (n < 1 || n > 512) throw new Error(`asset ${name}: 1 to 512 points, not ${n}`);
    const body = new Uint8Array(n * 8);
    const v = new DataView(body.buffer);
    asset.points.forEach((p, i) => {
      v.setInt16(i * 8, Math.round(p.x), true);
      v.setInt16(i * 8 + 2, Math.round(p.y), true);
      v.setUint8(i * 8 + 4, p.color ?? 0);
      v.setUint8(i * 8 + 5, p.phase ?? (i * 37) & 255);
    });
    return { kind, frames: 1, w: n, h: 1, body };
  }
  const frames = asset.frames;
  if (!frames?.length || frames.length > 64) throw new Error(`asset ${name}: 1 to 64 frames`);
  const { width: w, height: h } = frames[0];
  if (w < 1 || h < 1 || w > WIDTH || h > HEIGHT) throw new Error(`asset ${name}: ${w}x${h} does not fit 800x480`);
  const px = w * h;
  const stride = align4(kind === KIND.image ? px * 2 : kind === KIND.sprite ? px * 3 : px);
  const body = new Uint8Array(stride * frames.length);
  frames.forEach((f, i) => {
    if (f.width !== w || f.height !== h) throw new Error(`asset ${name}: every frame must be ${w}x${h}`);
    const at = i * stride;
    if (kind === KIND.mask) {
      // Either raw alpha bytes, or a picture whose alpha channel is the mask.
      for (let p = 0; p < px; p++) body[at + p] = f.data.length === px ? f.data[p] : f.data[p * 4 + 3];
      return;
    }
    const colours = kind === KIND.image ? dither565(f.data, w, h) : null;
    const v = new DataView(body.buffer, at, stride);
    for (let p = 0; p < px; p++) {
      v.setUint16(p * 2, colours ? colours[p] : to565(f.data[p * 4], f.data[p * 4 + 1], f.data[p * 4 + 2]), true);
      if (kind === KIND.sprite) body[at + px * 2 + p] = f.data[p * 4 + 3];
    }
  });
  return { kind, frames: frames.length, w, h, body };
}

function encodeLayer(layer, index, names, encoded) {
  const body = new Uint8Array(LAYER_BYTES);
  const v = new DataView(body.buffer);
  const where = `layer ${index}`;
  const type = pick(TYPE, layer.type, `${where} type`);
  const list = [].concat(layer.asset);
  const first = names.indexOf(list[0]);
  list.forEach((n, i) => {
    if (names[first + i] !== n || first < 0) throw new Error(`${where}: assets must exist and be declared in a row: ${list.join(', ')}`);
  });
  const usable = type === TYPE.sprite ? [KIND.image, KIND.sprite, KIND.mask] : [KIND.sprite, KIND.mask];
  list.forEach((n) => {
    if (!usable.includes(encoded[names.indexOf(n)].kind)) throw new Error(`${where}: asset ${n} is the wrong kind`);
  });
  const colors = (layer.colors ?? ['#ffffff']).map(rgb565);
  if (colors.length < 1 || colors.length > 8) throw new Error(`${where}: 1 to 8 colours`);
  const alpha = layer.alpha ?? [255, 255];
  v.setUint8(0, type);
  v.setUint8(1, pick(BLEND, layer.blend ?? 'normal', `${where} blend`));
  v.setUint8(2, first);
  v.setUint8(3, list.length);
  v.setUint8(4, alpha[0]);
  v.setUint8(5, alpha[1]);
  v.setUint8(6, colors.length);
  v.setUint8(7, layer.flicker ? 1 : 0);
  colors.forEach((c, i) => v.setUint16(8 + i * 2, c, true));
  if (type === TYPE.particles) {
    const r = layer.region ?? [0, 0, WIDTH, HEIGHT];
    r.forEach((n, i) => v.setInt16(24 + i * 2, n, true));
    [layer.vx ?? [0, 0], layer.vy ?? [0, 0]].flat().forEach((n, i) => v.setInt16(32 + i * 2, Math.round(n * 8), true));
    if (!(layer.count >= 1 && layer.count <= 400)) throw new Error(`${where}: 1 to 400 particles`);
    v.setUint16(40, layer.count, true);
    v.setUint16(42, layer.swayPx ?? 0, true);
    v.setUint16(44, layer.swayMs ?? 4000, true);
    v.setUint16(46, layer.lifeMs ?? 0, true);
  } else if (type === TYPE.lights) {
    const p = names.indexOf(layer.points);
    if (p < 0 || encoded[p].kind !== KIND.points) throw new Error(`${where}: "${layer.points}" is not a points asset`);
    v.setUint8(24, p);
    v.setUint8(25, pick(MODE, layer.mode ?? 'twinkle', `${where} mode`));
    v.setUint16(26, layer.periodMs ?? 2000, true);
    v.setUint16(28, layer.showMs ?? 12000, true);
  } else {
    const to = layer.to ?? layer.from;
    [layer.from[0], layer.from[1], to[0], to[1]].forEach((n, i) => v.setInt16(24 + i * 2, n, true));
    v.setUint32(32, layer.travelMs ?? 0, true);
    v.setUint32(36, layer.pauseMs ?? 0, true);
    v.setUint32(40, layer.delayMs ?? 0, true);
    v.setInt16(44, layer.bobPx ?? 0, true);
    v.setUint16(46, layer.bobMs ?? 2000, true);
    v.setUint16(48, layer.frameMs ?? 100, true);
  }
  return body;
}

/**
 * Builds one file.
 *
 * saver = {
 *   id, name, theme, description, fps,
 *   background: { image: {width, height, data /* RGBA *\/} } | { top: '#..', bottom: '#..' },
 *   text: { x, y, align: 'left'|'center'|'right', color: '#..', shadow: 0-255 },
 *   assets: { name: { kind: 'image'|'sprite'|'mask', frames: [{width, height, data}] }
 *                 | { kind: 'points', points: [{x, y, color, phase}] } },
 *   layers: [{ type: 'particles'|'lights'|'sprite', asset, blend, alpha: [lo, hi], colors, ... }],
 *   preview: Uint8Array of a JPEG or PNG,
 * }
 */
export function packSaver(saver) {
  if (!ID_RE.test(saver.id ?? '')) throw new Error(`id "${saver.id}" must be lower-case letters, digits and dashes, up to 31`);
  if (!saver.name?.trim()) throw new Error('a screensaver needs a name');
  const assets = { ...(saver.assets ?? {}) };
  const bg = saver.background;
  if (bg.image) {
    if (bg.image.width !== WIDTH || bg.image.height !== HEIGHT) throw new Error('the background must be 800x480');
    assets.__background = { kind: 'image', frames: [bg.image] };
  }
  const names = Object.keys(assets);
  const layers = saver.layers ?? [];
  if (names.length > MAX_ASSETS) throw new Error(`at most ${MAX_ASSETS} assets`);
  if (layers.length > MAX_LAYERS) throw new Error(`at most ${MAX_LAYERS} layers`);
  const encoded = names.map((n) => encodeAsset(n, assets[n]));
  const moving = layers.reduce((n, l) => n + (l.type === 'particles' ? l.count : l.type === 'lights' ? assets[l.points]?.points?.length ?? 0 : 1), 0);
  if (moving > MAX_MOVING) throw new Error(`${moving} moving things are too many (${MAX_MOVING} is the limit)`);
  const layerBytes = layers.map((l, i) => encodeLayer(l, i, names, encoded));

  let at = HEADER_BYTES + names.length * ASSET_BYTES + layers.length * LAYER_BYTES;
  for (const a of encoded) {
    a.offset = align4(at);
    at = a.offset + a.body.length;
  }
  const panelBytes = align4(at);
  if (panelBytes > MAX_PANEL_BYTES) throw new Error(`${(panelBytes / 1048576).toFixed(1)} MB is too large for the panel (3 MB)`);
  const { id, name, theme = '', description = '' } = saver;
  const meta = new TextEncoder().encode(JSON.stringify({ id, name: name.trim(), theme, description }));
  const preview = saver.preview ?? new Uint8Array(0);
  const metaAt = panelBytes;
  const previewAt = align4(metaAt + meta.length);
  const totalBytes = previewAt + preview.length;

  const out = new Uint8Array(totalBytes);
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode('OASV'), 0);
  const text = { x: 400, y: 240, align: 'center', color: '#ffffff', shadow: 170, ...(saver.text ?? {}) };
  v.setUint16(4, 1, true);
  v.setUint16(6, HEADER_BYTES, true);
  v.setUint16(8, WIDTH, true);
  v.setUint16(10, HEIGHT, true);
  v.setUint8(12, clamp(saver.fps ?? 20, 5, 30));
  v.setUint8(13, pick(ALIGN, text.align, 'text align'));
  v.setUint16(14, names.length, true);
  v.setUint16(16, layers.length, true);
  v.setUint16(18, bg.image ? names.indexOf('__background') : 0xffff, true);
  v.setUint16(20, bg.image ? 0 : rgb565(bg.top), true);
  v.setUint16(22, bg.image ? 0 : rgb565(bg.bottom), true);
  v.setInt16(24, text.x, true);
  v.setInt16(26, text.y, true);
  v.setUint16(28, rgb565(text.color), true);
  v.setUint8(30, text.shadow);
  v.setUint32(32, panelBytes, true);
  v.setUint32(36, totalBytes, true);
  v.setUint32(44, metaAt, true);
  v.setUint32(48, meta.length, true);
  v.setUint32(52, preview.length ? previewAt : 0, true);
  v.setUint32(56, preview.length, true);
  out.set(new TextEncoder().encode(id), 64);
  encoded.forEach((a, i) => {
    const o = HEADER_BYTES + i * ASSET_BYTES;
    v.setUint8(o, a.kind);
    v.setUint8(o + 1, a.frames);
    v.setUint16(o + 2, a.w, true);
    v.setUint16(o + 4, a.h, true);
    v.setUint32(o + 8, a.offset, true);
    v.setUint32(o + 12, a.body.length, true);
    out.set(a.body, a.offset);
  });
  layerBytes.forEach((l, i) => out.set(l, HEADER_BYTES + names.length * ASSET_BYTES + i * LAYER_BYTES));
  out.set(meta, metaAt);
  out.set(preview, previewAt);
  v.setUint32(40, crc32(out.subarray(HEADER_BYTES, panelBytes)), true);
  return out;
}
