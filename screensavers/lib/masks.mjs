// Small alpha shapes that most screensavers need. Each returns {width, height, data} with one
// alpha byte per pixel, ready to be a frame of a `mask` asset.

function shape(size, alphaAt) {
  const data = new Uint8Array(size * size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      data[y * size + x] = Math.round(255 * Math.min(1, Math.max(0, alphaAt(Math.hypot(x - c, y - c), x - c, y - c))));
  return { width: size, height: size, data };
}

/** A solid dot with a one-pixel soft edge. */
export const dot = (r) => shape(Math.ceil(r * 2) + 2, (d) => r + 0.5 - d);

/** A soft ball, brightest in the middle: distant snow, embers. */
export const soft = (r) => shape(Math.ceil(r * 2) + 1, (d) => (1 - d / r) ** 1.4);

/** A bright core inside a wide halo: a lit bulb, a star, a window. */
export const glow = (r, core = 0.22) =>
  shape(Math.ceil(r * 2) + 1, (d) => {
    const t = d / r;
    return t < core ? 1 : 0.75 * (1 - (t - core) / (1 - core)) ** 2.4;
  });

/** A six-armed snowflake with side branches, for the few flakes near the viewer. */
export const flake = (r) =>
  shape(Math.ceil(r * 2) + 3, (d, x, y) => {
    if (d > r + 1) return 0;
    const arm = Math.PI / 3;
    let a = Math.atan2(y, x) % arm;
    if (a < 0) a += arm;
    if (a > arm / 2) a -= arm;
    const along = d * Math.cos(a);
    const off = Math.abs(d * Math.sin(a));
    const line = 1.15 - off;
    let branch = 0;
    for (const at of [0.45, 0.72]) {
      const start = r * at;
      const reach = along - start;
      if (reach > 0 && reach < r * 0.26) branch = Math.max(branch, 1 - Math.abs(off - reach * 1.1) * 1.1);
    }
    return Math.max(along <= r ? line : 0, branch);
  });
