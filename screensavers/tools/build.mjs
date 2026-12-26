// Generates the built-in screensavers: scenes/<id>/scene.mjs -> built/<id>.onsaver
//
//   node screensavers/tools/build.mjs [id ...] [--frames DIR] [--out DIR]
//
// A scene is an ES module that runs in a browser page, because a canvas is the drawing tool:
//
//   export default async function ({ canvas, masks, random }) { return { id, name, ... } }
//
//   canvas(w, h)   a new 2D context; pass `ctx.getImageData(0, 0, w, h)` as a frame
//   masks          ../lib/masks.mjs
//   random(seed)   a repeatable random-number function, so a rebuild gives the same file
//
// The return value is what packSaver() in ../lib/pack.mjs takes, without `preview`. The
// preview is a frame drawn by the panel's own engine, so the picture in the admin console is
// what the glass shows. `--frames DIR` keeps a contact set of such frames for judging a design.
// `--out DIR` writes the file there and not into `built/`, which a running Receiver serves at once.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 2)[1] : null;
};
const framesDir = option('--frames');
const outDir = option('--out') ?? join(root, 'built');
const ids = args.length
  ? args
  : (await readdir(join(root, 'scenes'))).filter((d) => existsSync(join(root, 'scenes', d, 'scene.mjs')));

const types = { '.mjs': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>build</title>');
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const work = await mkdtemp(join(tmpdir(), 'onsaver-'));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log(`  [page] ${m.text()}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);

  const build = (id, previewPng) =>
    page.evaluate(
      async ({ id, previewPng }) => {
        const { packSaver } = await import('/lib/pack.mjs');
        const masks = await import('/lib/masks.mjs');
        const canvas = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
        const random = (seed) => () => {
          seed = (seed + 0x6d2b79f5) | 0;
          let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const saver = await (await import(`/scenes/${id}/scene.mjs`)).default({ canvas, masks, random });
        if (saver.id !== id) throw new Error(`scenes/${id} returned id "${saver.id}"`);
        if (previewPng) {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${previewPng}`)).blob());
          const small = new OffscreenCanvas(400, 240);
          const ctx = small.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(bitmap, 0, 0, 400, 240);
          const jpeg = await small.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
          saver.preview = new Uint8Array(await jpeg.arrayBuffer());
        }
        let binary = '';
        const bytes = packSaver(saver);
        for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return btoa(binary);
      },
      { id, previewPng },
    );

  for (const id of ids) {
    const draft = join(work, `${id}.onsaver`);
    await writeFile(draft, Buffer.from(await build(id, null), 'base64'));
    const out = framesDir ? join(framesDir, id) : join(work, id);
    await mkdir(out, { recursive: true });
    const times = framesDir ? ['1000', '6000', '6400', '15000', '40000'] : ['6000'];
    const report = execFileSync('bash', [join(root, 'tools', 'render.sh'), draft, out, ...times], { encoding: 'utf8' });
    process.stdout.write(report);
    const png = (await readFile(join(out, '6000.png'))).toString('base64');
    const file = Buffer.from(await build(id, png), 'base64');
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, `${id}.onsaver`), file);
    console.log(`${id}: ${(file.length / 1024).toFixed(0)} kB`);
  }
} finally {
  await browser.close();
  server.close();
  await rm(work, { recursive: true, force: true });
}
