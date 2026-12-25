import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

// The Receiver's half of screensavers: which `.onsaver` files exist, and whether each one is
// sound. The byte layout is screensavers/FORMAT.md. Pixels are never decoded here.

/** Also the only thing allowed to become a file name, so it is checked before any path is built. */
export const SAVER_ID = /^[a-z0-9](?:[a-z0-9-]{0,29}[a-z0-9])?$/;
export const MAX_SAVER_BYTES = 4 * 1024 * 1024;
const MAX_PANEL_BYTES = 3 * 1024 * 1024;
/** What the panel can track in one frame: every particle, every light and every moving sprite. */
const MAX_MOVING = 512;
/** The catalog is parsed on the panel, so one file must not be able to bloat it. */
const MAX_META_BYTES = 4096;

const EXTENSION = '.onsaver';
const HEADER_BYTES = 96;
const ASSET_BYTES = 16;
const LAYER_BYTES = 64;
const KIND = { image: 1, sprite: 2, mask: 3, points: 4 };
const TYPE = { particles: 1, lights: 2, sprite: 3 };

/** The screensavers that ship in the repo. The path is the same depth from `src/` and `dist/`. */
export const BUILTIN_SAVERS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'screensavers', 'built');

/** One catalog entry, exactly as `GET /config/savers` returns it. */
export interface SaverEntry {
  id: string;
  name: string;
  theme: string;
  description: string;
  etag: string;
  panelBytes: number;
  builtin: boolean;
}

export interface SaverPreview {
  type: 'image/jpeg' | 'image/png';
  bytes: Buffer;
}

type ParsedSaver = Omit<SaverEntry, 'builtin'> & { preview: SaverPreview | null };

/** A file that is not a usable screensaver. The message is written for the person who chose it. */
export class SaverFileError extends Error {}

function need(ok: boolean, message: string): asserts ok {
  if (!ok) throw new SaverFileError(message);
}

/** Checks everything the panel relies on, and returns what the catalog needs. */
export function readSaver(b: Buffer): ParsedSaver {
  need(b.length >= HEADER_BYTES && b.toString('latin1', 0, 4) === 'OASV', 'this is not a screensaver (.onsaver) file');
  const version = b.readUInt16LE(4);
  need(version === 1, `this file uses screensaver format ${version}, and only format 1 is supported`);
  need(b.length <= MAX_SAVER_BYTES, 'the file is larger than 4 MB');
  need(b.readUInt16LE(6) === HEADER_BYTES, 'the file header is damaged');
  need(b.readUInt16LE(8) === 800 && b.readUInt16LE(10) === 480, 'the screensaver is not 800x480');
  need(b[12]! >= 5 && b[12]! <= 30, 'the frame rate is not between 5 and 30');
  need(b[13]! <= 2, 'the text alignment is not valid');

  const assetCount = b.readUInt16LE(14);
  const layerCount = b.readUInt16LE(16);
  const background = b.readUInt16LE(18);
  const panelBytes = b.readUInt32LE(32);
  need(b.readUInt32LE(36) === b.length, 'the file is incomplete, or has extra data at the end');
  need(panelBytes <= MAX_PANEL_BYTES, 'the screensaver is too large for the panel (3 MB)');
  need(assetCount <= 64, 'the file has more than 64 assets');
  need(layerCount <= 32, 'the file has more than 32 layers');
  const layersAt = HEADER_BYTES + assetCount * ASSET_BYTES;
  const dataAt = layersAt + layerCount * LAYER_BYTES;
  need(dataAt <= panelBytes && panelBytes <= b.length, 'the file header is damaged');
  need(crc32(b.subarray(HEADER_BYTES, panelBytes)) === b.readUInt32LE(40), 'the file is damaged (its checksum does not match)');

  const kinds: number[] = [];
  const widths: number[] = [];
  for (let i = 0; i < assetCount; i++) {
    const at = HEADER_BYTES + i * ASSET_BYTES;
    const kind = b[at]!;
    const frames = b[at + 1]!;
    const w = b.readUInt16LE(at + 2);
    const h = b.readUInt16LE(at + 4);
    const offset = b.readUInt32LE(at + 8);
    const bytes = b.readUInt32LE(at + 12);
    need(kind >= KIND.image && kind <= KIND.points, `asset ${i} has an unknown kind`);
    const sized = kind === KIND.points
      ? frames === 1 && w >= 1 && w <= 512 && h === 1
      : frames >= 1 && frames <= 64 && w >= 1 && w <= 800 && h >= 1 && h <= 480;
    need(sized, `asset ${i} has a size that is out of range`);
    const pixel = kind === KIND.points ? 8 : kind === KIND.image ? 2 : kind === KIND.sprite ? 3 : 1;
    const stride = (w * h * pixel + 3) & ~3;
    need(bytes === stride * frames && offset % 4 === 0 && offset >= dataAt && offset + bytes <= panelBytes,
      `asset ${i} points outside the file`);
    kinds.push(kind);
    widths.push(w);
    if (i === background) need(kind === KIND.image && w === 800 && h === 480, 'the background is not an 800x480 picture');
  }
  need(background === 0xffff || background < assetCount, 'the background picture is missing');

  let moving = 0;
  for (let i = 0; i < layerCount; i++) {
    const at = layersAt + i * LAYER_BYTES;
    const type = b[at]!;
    const first = b[at + 2]!;
    const count = b[at + 3]!;
    need(type >= TYPE.particles && type <= TYPE.sprite, `layer ${i} has an unknown type`);
    need(b[at + 1]! <= 1 && b[at + 6]! <= 8, `layer ${i} has a setting that is out of range`);
    need(count >= 1 && first + count <= assetCount, `layer ${i} uses an asset that is not in the file`);
    const drawable = kinds.slice(first, first + count)
      .every((k) => k === KIND.sprite || k === KIND.mask || (k === KIND.image && type === TYPE.sprite));
    need(drawable, `layer ${i} uses an asset of the wrong kind`);
    if (type === TYPE.particles) {
      const particles = b.readUInt16LE(at + 40);
      need(particles >= 1 && particles <= 400, `layer ${i} does not have 1 to 400 particles`);
      moving += particles;
    }
    if (type === TYPE.lights) {
      need(kinds[b[at + 24]!] === KIND.points, `layer ${i} has no points to put its lights on`);
      need(b[at + 25]! <= 5, `layer ${i} has an unknown light mode`);
      moving += widths[b[at + 24]!]!;
    }
    if (type === TYPE.sprite) moving += 1;
  }
  need(moving <= MAX_MOVING, `the screensaver moves ${moving} things at once, and the panel can move ${MAX_MOVING}`);

  const id = b.toString('latin1', 64, 96).replace(/\0+$/, '');
  need(SAVER_ID.test(id), 'the id must be lower-case letters, digits and dashes, up to 31');
  const metaAt = b.readUInt32LE(44);
  const metaBytes = b.readUInt32LE(48);
  need(metaAt >= panelBytes && metaBytes <= MAX_META_BYTES && metaAt + metaBytes <= b.length, 'the name and description are damaged');
  let meta: Record<string, unknown> | null;
  try {
    meta = JSON.parse(b.toString('utf8', metaAt, metaAt + metaBytes)) as Record<string, unknown> | null;
  } catch {
    meta = null;
  }
  need(typeof meta === 'object' && meta !== null, 'the name and description are damaged');
  const { name, theme = '', description = '' } = meta;
  need(meta.id === id, 'the file gives two different ids');
  need(typeof name === 'string' && name.trim() !== '', 'the screensaver has no name');
  need(typeof theme === 'string' && typeof description === 'string', 'the theme and description must be text');

  return {
    id, name, theme, description, panelBytes,
    etag: createHash('sha256').update(b).digest('hex').slice(0, 16),
    preview: readPreview(b, panelBytes),
  };
}

function readPreview(b: Buffer, panelBytes: number): SaverPreview | null {
  const at = b.readUInt32LE(52);
  const size = b.readUInt32LE(56);
  if (size === 0) return null;
  need(at >= panelBytes && at + size <= b.length, 'the preview picture is damaged');
  const bytes = b.subarray(at, at + size);
  const magic = bytes.toString('hex', 0, 8);
  if (magic.startsWith('ffd8ff')) return { type: 'image/jpeg', bytes };
  need(magic === '89504e470d0a1a0a', 'the preview picture is not a JPEG or PNG');
  return { type: 'image/png', bytes };
}

interface Found {
  path: string;
  changedAt: number;
  entry: SaverEntry;
}

/**
 * The built-in screensavers and the uploaded ones as one list. The folders are the only
 * record: a file copied in by hand is in the next answer, with no restart.
 */
export class SaverCatalog {
  /**
   * What each file held when last read, so an unchanged file costs one `stat`. Keyed on the
   * inode change time, not the modification time: Finder and `cp -p` keep the old modification
   * time when they copy a file over another one.
   */
  private readonly cache = new Map<string, { changedAt: number; size: number; entry: Promise<SaverEntry | null> }>();

  constructor(
    private readonly builtinDir: string,
    private readonly uploadDir: string,
    private readonly log: (line: string) => void = () => {},
  ) {}

  async list(): Promise<SaverEntry[]> {
    return [...(await this.found()).values()]
      .map((f) => f.entry)
      .sort((a, b) => a.theme.localeCompare(b.theme) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  /**
   * One file's bytes with the entry that describes those bytes. Parsed again rather than
   * taken from the cache, so a file replaced between the two reads cannot be sent under the
   * previous file's etag.
   */
  async open(id: string): Promise<{ bytes: Buffer; entry: SaverEntry; preview: SaverPreview | null } | null> {
    const found = (await this.found()).get(id);
    if (!found) return null;
    try {
      const bytes = await readFile(found.path);
      const { preview, ...rest } = readSaver(bytes);
      return { bytes, preview, entry: { ...rest, builtin: found.entry.builtin } };
    } catch {
      return null; // deleted or overwritten since the scan
    }
  }

  async find(id: string): Promise<SaverEntry | null> {
    return (await this.found()).get(id)?.entry ?? null;
  }

  /** Stores an upload, replacing any earlier upload with its id. Throws SaverFileError. */
  async put(bytes: Buffer): Promise<SaverEntry> {
    const { preview: _, ...rest } = readSaver(bytes);
    const before = await this.scan(this.uploadDir, false);
    await mkdir(this.uploadDir, { recursive: true });
    let path = join(this.uploadDir, `${rest.id}${EXTENSION}`);
    // A file copied in by hand can have any name, including the name of another screensaver's id.
    if (before.some((f) => f.path === path && f.entry.id !== rest.id)) {
      path = join(this.uploadDir, `${rest.id}-${rest.etag}${EXTENSION}`);
    }
    const tmp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, bytes, { mode: 0o600, flag: 'wx', flush: true });
      await rename(tmp, path);
    } finally {
      await rm(tmp, { force: true });
    }
    for (const f of before) if (f.entry.id === rest.id && f.path !== path) await rm(f.path, { force: true });
    return { ...rest, builtin: false };
  }

  async remove(id: string): Promise<'removed' | 'builtin' | 'unknown'> {
    const mine = (await this.scan(this.uploadDir, false)).filter((f) => f.entry.id === id);
    for (const f of mine) await rm(f.path, { force: true });
    if (mine.length > 0) return 'removed';
    return (await this.find(id)) ? 'builtin' : 'unknown';
  }

  /** Every usable screensaver by id. An upload replaces a built-in with the same id. */
  private async found(): Promise<Map<string, Found>> {
    const [builtin, uploads] = await Promise.all([this.scan(this.builtinDir, true), this.scan(this.uploadDir, false)]);
    return new Map([...builtin, ...uploads].map((f) => [f.entry.id, f]));
  }

  /** The usable files in one folder, oldest first, so the newest of two with one id wins. */
  private async scan(dir: string, builtin: boolean): Promise<Found[]> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') this.log(`[onair] cannot read screensavers in ${dir}: ${String(err)}`);
      return [];
    }
    const files = await Promise.all(names
      .filter((n) => n.endsWith(EXTENSION) && !n.startsWith('.'))
      .map((n) => this.look(join(dir, n), builtin)));
    return files.filter((f) => f !== null).sort((a, b) => a.changedAt - b.changedAt || a.path.localeCompare(b.path));
  }

  private async look(path: string, builtin: boolean): Promise<Found | null> {
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) return null;
    const changedAt = info.ctimeMs;
    let cached = this.cache.get(path);
    if (cached === undefined || cached.changedAt !== changedAt || cached.size !== info.size) {
      cached = { changedAt, size: info.size, entry: this.load(path, info.size, builtin) };
      this.cache.set(path, cached);
    }
    const entry = await cached.entry;
    return entry && { path, changedAt, entry };
  }

  /** Runs once per version of a file, which is also what makes a bad file log once. */
  private async load(path: string, size: number, builtin: boolean): Promise<SaverEntry | null> {
    try {
      need(size <= MAX_SAVER_BYTES, 'the file is larger than 4 MB');
      const { preview: _, ...rest } = readSaver(await readFile(path));
      return { ...rest, builtin };
    } catch (err) {
      this.log(`[onair] skipped screensaver ${path}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}
