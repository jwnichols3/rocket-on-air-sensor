import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/app.js';
import type { LightDriver } from '../src/driver.js';
import { readSaver, SaverFileError, type SaverEntry } from '../src/savers.js';
import { UNKNOWN_ID } from '../src/state.js';

// The real writer, so these tests also prove that the two ends of the format agree. Imported
// by URL because it is plain JavaScript outside this workspace.
const { packSaver } = (await import(new URL('../../screensavers/lib/pack.mjs', import.meta.url).href)) as {
  packSaver: (saver: Record<string, unknown>) => Uint8Array;
};

/** Defeats the loopback waiver, so a credential is actually checked. */
const REMOTE = { origin: 'http://10.42.14.189:9099' };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

class StubDriver implements LightDriver {
  async set(id: string): Promise<string> {
    return id;
  }
  async read(): Promise<string> {
    return UNKNOWN_ID;
  }
}

function make(id: string, over: Record<string, unknown> = {}): Buffer {
  return Buffer.from(packSaver({
    id, name: `The ${id}`, theme: 'Test', description: 'A gradient',
    background: { top: '#001122', bottom: '#112233' }, ...over,
  }));
}

/** A file with every kind of asset and layer. */
const full = (): Buffer => {
  const data = new Uint8Array(4 * 4 * 4).fill(200);
  return make('full', {
    background: { image: { width: 800, height: 480, data: new Uint8Array(800 * 480 * 4) } },
    assets: {
      flake: { kind: 'mask', frames: [{ width: 5, height: 5, data: new Uint8Array(25) }] },
      sled: { kind: 'sprite', frames: [{ width: 4, height: 4, data }, { width: 4, height: 4, data }] },
      spots: { kind: 'points', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
    },
    layers: [
      { type: 'particles', asset: 'flake', count: 10 },
      { type: 'lights', asset: 'flake', points: 'spots' },
      { type: 'sprite', asset: 'sled', from: [0, 0] },
    ],
    preview: JPEG,
  });
};

async function boot(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'onair-savers-'));
  const builtin = join(dir, 'built');
  const uploads = join(dir, 'home', 'savers');
  await mkdir(builtin);
  const lines: string[] = [];
  const app = await createApp({
    stateFile: join(dir, 'home', 'state.json'),
    configFile: join(dir, 'home', 'config.json'),
    builtinSaversDir: builtin,
    port: 0,
    bind: 'loopback',
    driver: new StubDriver(),
    log: (line) => lines.push(line),
  });
  t.after(async () => {
    await app.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.port}`;
  const list = async () => ((await (await fetch(`${base}/config/savers`)).json()) as { savers: SaverEntry[] }).savers;
  const put = (body: Buffer) => fetch(`${base}/admin/savers`, { method: 'PUT', body: new Uint8Array(body) });
  const del = (id: string) => fetch(`${base}/admin/savers/${id}`, { method: 'DELETE' });
  return { base, builtin, uploads, lines, list, put, del };
}

const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

test('with no folders at all the catalog is empty, not an error', async (t) => {
  const h = await boot(t);
  await rm(h.builtin, { recursive: true });
  assert.deepEqual(await h.list(), []);
});

test('an upload is stored privately and appears in the catalog with exactly the documented fields', async (t) => {
  const h = await boot(t);
  const file = make('snow');
  const res = await h.put(file);
  assert.equal(res.status, 200);
  const entry = (await res.json()) as SaverEntry;
  assert.deepEqual(entry, {
    id: 'snow', name: 'The snow', theme: 'Test', description: 'A gradient',
    etag: entry.etag, panelBytes: 96, builtin: false,
  });
  assert.match(entry.etag, /^[0-9a-f]{16}$/);
  assert.deepEqual(await h.list(), [entry]);
  assert.deepEqual(await readdir(h.uploads), ['snow.onsaver'], 'no temporary file is left behind');
  assert.equal((await stat(join(h.uploads, 'snow.onsaver'))).mode & 0o777, 0o600);
});

test('the catalog is sorted by theme, then name', async (t) => {
  const h = await boot(t);
  await h.put(make('a', { theme: 'Winter', name: 'Alpha' }));
  await h.put(make('b', { theme: 'Autumn', name: 'Zulu' }));
  await writeFile(join(h.builtin, 'c.onsaver'), make('c', { theme: 'Winter', name: 'Aardvark' }));
  assert.deepEqual((await h.list()).map((s) => s.id), ['b', 'c', 'a']);
});

test('the catalog answers 304 until a file changes', async (t) => {
  const h = await boot(t);
  await h.put(make('snow'));
  const etag = (await fetch(`${h.base}/config/savers`)).headers.get('etag')!;
  const again = await fetch(`${h.base}/config/savers`, { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
  await h.put(make('snow', { name: 'Renamed' }));
  const moved = await fetch(`${h.base}/config/savers`, { headers: { 'if-none-match': etag } });
  assert.equal(moved.status, 200);
});

test('the file route sends the whole file, or only the part the panel plays', async (t) => {
  const h = await boot(t);
  const file = full();
  const { etag, panelBytes } = (await (await h.put(file)).json()) as SaverEntry;
  assert.ok(panelBytes < file.length);

  const whole = await fetch(`${h.base}/config/savers/full/file`);
  assert.equal(whole.headers.get('content-type'), 'application/octet-stream');
  assert.equal(whole.headers.get('content-length'), String(file.length));
  assert.equal(whole.headers.get('etag'), `"${etag}"`);
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(file));

  const part = await fetch(`${h.base}/config/savers/full/file?part=panel`);
  assert.equal(part.headers.get('content-length'), String(panelBytes));
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(file.subarray(0, panelBytes)));

  const same = await fetch(`${h.base}/config/savers/full/file?part=panel`, { headers: { 'if-none-match': `"${etag}"` } });
  assert.equal(same.status, 304);
});

test('the preview is served with its own type, and 404s when the file has none', async (t) => {
  const h = await boot(t);
  await h.put(make('jpeg', { preview: JPEG }));
  await h.put(make('png', { preview: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]) }));
  await h.put(make('none'));
  const jpeg = await fetch(`${h.base}/config/savers/jpeg/preview`);
  assert.equal(jpeg.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await jpeg.arrayBuffer()), JPEG);
  assert.equal((await fetch(`${h.base}/config/savers/png/preview`)).headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${h.base}/config/savers/none/preview`)).status, 404);
  assert.equal((await fetch(`${h.base}/config/savers/missing/preview`)).status, 404);
  assert.equal((await fetch(`${h.base}/config/savers/missing/file`)).status, 404);
});

test('reading takes the passphrase and changing takes an admin session, never the other way round', async (t) => {
  const h = await boot(t);
  await h.put(make('snow'));
  const login = await fetch(`${h.base}/admin/session`, {
    method: 'POST', headers: REMOTE, body: JSON.stringify({ user: 'rocket', password: 'ESP32' }),
  });
  const { token } = (await login.json()) as { token: string };
  const as = (credential?: string) => ({ ...REMOTE, ...(credential && { authorization: `Bearer ${credential}` }) });

  for (const path of ['/config/savers', '/config/savers/snow/file', '/config/savers/snow/preview']) {
    assert.equal((await fetch(h.base + path, { headers: as() })).status, 401, path);
    assert.equal((await fetch(h.base + path, { headers: as(token) })).status, 401, path);
    assert.notEqual((await fetch(h.base + path, { headers: as('onair') })).status, 401, path);
  }
  const put = (credential?: string) =>
    fetch(`${h.base}/admin/savers`, { method: 'PUT', headers: as(credential), body: new Uint8Array(make('rain')) });
  assert.equal((await put()).status, 401);
  assert.equal((await put('onair')).status, 401);
  assert.equal((await put(token)).status, 200);
  const del = (credential?: string) =>
    fetch(`${h.base}/admin/savers/rain`, { method: 'DELETE', headers: as(credential) });
  assert.equal((await del()).status, 401);
  assert.equal((await del('onair')).status, 401);
  assert.equal((await del(token)).status, 200);
});

test('an upload replaces a built-in with its id, and deleting it brings the built-in back', async (t) => {
  const h = await boot(t);
  await writeFile(join(h.builtin, 'snow.onsaver'), make('snow', { name: 'Shipped' }));
  assert.equal((await h.del('snow')).status, 409);
  await h.put(make('snow', { name: 'Mine' }));
  assert.deepEqual((await h.list()).map((s) => [s.name, s.builtin]), [['Mine', false]]);
  assert.equal((await h.del('snow')).status, 200);
  assert.deepEqual((await h.list()).map((s) => [s.name, s.builtin]), [['Shipped', true]]);
  assert.equal((await h.del('nothing')).status, 404);
});

test('a file copied into the folder by hand appears, changes and goes without a restart', async (t) => {
  const h = await boot(t);
  assert.deepEqual(await h.list(), []);
  await mkdir(h.uploads, { recursive: true });
  const path = join(h.uploads, 'Any Name (1).onsaver');
  await writeFile(path, make('dropped', { name: 'One' }));
  assert.deepEqual((await h.list()).map((s) => s.name), ['One']);
  await writeFile(path, make('dropped', { name: 'Two' }));
  assert.deepEqual((await h.list()).map((s) => s.name), ['Two'], 'the same length must not hide the change');

  await h.put(make('dropped', { name: 'Uploaded' }));
  assert.deepEqual(await readdir(h.uploads), ['dropped.onsaver'], 'the upload replaces the oddly named copy');
  await copyFile(join(h.uploads, 'dropped.onsaver'), path);
  assert.equal((await h.del('dropped')).status, 200);
  assert.deepEqual(await h.list(), [], 'deleting removes every copy');
});

test('an upload does not overwrite a different screensaver that holds its file name', async (t) => {
  const h = await boot(t);
  await mkdir(h.uploads, { recursive: true });
  await writeFile(join(h.uploads, 'snow.onsaver'), make('rain'));
  assert.equal((await h.put(make('snow'))).status, 200);
  assert.deepEqual((await h.list()).map((s) => s.id).sort(), ['rain', 'snow']);
});

test('an unusable file in a folder is skipped and logged once', async (t) => {
  const h = await boot(t);
  await writeFile(join(h.builtin, 'good.onsaver'), make('good'));
  await writeFile(join(h.builtin, 'bad.onsaver'), 'not a screensaver');
  await writeFile(join(h.builtin, 'huge.onsaver'), Buffer.alloc(4 * 1024 * 1024 + 1));
  await writeFile(join(h.builtin, 'notes.txt'), 'ignored');
  await Promise.all([h.list(), h.list()]);
  assert.deepEqual((await h.list()).map((s) => s.id), ['good']);
  assert.deepEqual(h.lines.filter((l) => l.includes('skipped screensaver')).map((l) => /(\w+)\.onsaver/.exec(l)![1]).sort(), ['bad', 'huge']);
});

test('ids that could leave the folder are refused, in every encoding', async (t) => {
  const h = await boot(t);
  const raw = (method: string, path: string) => new Promise<number>((resolve, reject) => {
    // node:http sends the path as written, where fetch would tidy the dots away first.
    request(`${h.base}`, { method, path }, (res) => { res.resume(); resolve(res.statusCode!); }).on('error', reject).end();
  });
  for (const id of ['..%2fconfig', '%2e%2e%2fconfig', '..', '%2e%2e', '../config', '%', 'UPPER', '-dash', 'a.b', 'x'.repeat(32)]) {
    assert.equal(await raw('GET', `/config/savers/${id}/file`), 404, `GET ${id}`);
    assert.ok([404, 405].includes(await raw('DELETE', `/admin/savers/${id}`)), `DELETE ${id}`);
  }
  assert.equal((await stat(join(h.uploads, '..', 'config.json'))).isFile(), true);
});

test('a rejected upload says why and stores nothing', async (t) => {
  const h = await boot(t);
  const text = await h.put(Buffer.from('hello'));
  assert.equal(text.status, 400);
  assert.match(await errorOf(text), /not a screensaver/);
  assert.equal((await h.put(Buffer.alloc(0))).status, 400);
  const big = await h.put(Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.equal(big.status, 413);
  assert.match(await errorOf(big), /4 MB/);
  assert.deepEqual(await h.list(), []);
});

test('the routes answer only their own methods', async (t) => {
  const h = await boot(t);
  assert.equal((await fetch(`${h.base}/config/savers`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${h.base}/admin/savers`)).status, 405);
  assert.equal((await fetch(`${h.base}/admin/savers/snow`)).status, 405);
});

test('the reader accepts every kind of asset and layer, and rejects each kind of damage', () => {
  assert.equal(readSaver(full()).id, 'full');

  // `reseal` recomputes the checksum, so the check under test is the one that fires.
  const damaged = (change: (b: Buffer) => void, reseal = true): Buffer => {
    const b = full();
    change(b);
    if (reseal) b.writeUInt32LE(crc32(b.subarray(96, b.readUInt32LE(32))), 40);
    return b;
  };
  const asset = (i: number) => 96 + i * 16;
  const layer = (i: number) => 96 + 4 * 16 + i * 64;
  // The writer stops at the limit too, so the last particle is added behind its back.
  const oneTooMany = make('busy', {
    assets: { flake: { kind: 'mask', frames: [{ width: 5, height: 5, data: new Uint8Array(25) }] } },
    layers: [{ type: 'particles', asset: 'flake', count: 300 }, { type: 'particles', asset: 'flake', count: 212 }],
  });
  oneTooMany.writeUInt16LE(301, 96 + 16 + 40);
  oneTooMany.writeUInt32LE(crc32(oneTooMany.subarray(96, oneTooMany.readUInt32LE(32))), 40);
  const cases: Array<[string, Buffer, RegExp]> = [
    ['magic', damaged((b) => b.write('NOPE', 0)), /not a screensaver/],
    ['version', damaged((b) => b.writeUInt16LE(2, 4)), /format 2/],
    ['canvas', damaged((b) => b.writeUInt16LE(640, 8)), /800x480/],
    ['frame rate', damaged((b) => b.writeUInt8(60, 12)), /frame rate/],
    ['truncated', full().subarray(0, -1), /incomplete/],
    ['trailing bytes', Buffer.concat([full(), Buffer.alloc(1)]), /incomplete/],
    ['checksum', damaged((b) => b.writeUInt8(b[2000]! ^ 1, 2000), false), /checksum/],
    ['panel size', damaged((b) => b.writeUInt32LE(3 * 1024 * 1024 + 4, 32), false), /too large for the panel/],
    ['panel past the end', damaged((b) => b.writeUInt32LE(b.length + 4, 32), false), /header is damaged/],
    ['asset count', damaged((b) => b.writeUInt16LE(65, 14)), /64 assets/],
    ['layer count', damaged((b) => b.writeUInt16LE(33, 16)), /32 layers/],
    ['background index', damaged((b) => b.writeUInt16LE(9, 18)), /background/],
    ['background kind', damaged((b) => b.writeUInt16LE(0, 18)), /background/],
    ['asset kind', damaged((b) => b.writeUInt8(9, asset(0))), /unknown kind/],
    ['asset size', damaged((b) => b.writeUInt16LE(801, asset(0) + 2)), /out of range/],
    ['asset offset', damaged((b) => b.writeUInt32LE(0xfffffff0, asset(0) + 8)), /outside the file/],
    ['asset length', damaged((b) => b.writeUInt32LE(4, asset(0) + 12)), /outside the file/],
    ['layer type', damaged((b) => b.writeUInt8(4, layer(0))), /unknown type/],
    ['layer asset', damaged((b) => b.writeUInt8(200, layer(0) + 2)), /not in the file/],
    ['layer asset kind', damaged((b) => b.writeUInt8(2, layer(0) + 2)), /wrong kind/],
    ['more moving things than the panel can track', oneTooMany, /moves 513 things/],
    ['particle count', damaged((b) => b.writeUInt16LE(5000, layer(0) + 40)), /particles/],
    ['points index', damaged((b) => b.writeUInt8(0, layer(1) + 24)), /no points/],
    ['id', damaged((b) => b.write('../x', 64)), /id must be/],
    ['two ids', damaged((b) => b.write('fuel', 64)), /two different ids/],
    ['metadata offset', damaged((b) => b.writeUInt32LE(0xffffffff, 44)), /name and description/],
    ['metadata text', damaged((b) => b.writeUInt8(0, b.readUInt32LE(44))), /name and description/],
    ['preview offset', damaged((b) => b.writeUInt32LE(b.length, 52)), /preview/],
    ['preview type', damaged((b) => b.writeUInt8(0, b.readUInt32LE(52))), /JPEG or PNG/],
  ];
  for (const [what, bytes, message] of cases) {
    assert.throws(() => readSaver(bytes), (err: Error) => err instanceof SaverFileError && message.test(err.message), what);
  }
});
