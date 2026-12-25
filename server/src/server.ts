import { createHash } from 'node:crypto';
import { accessSync, constants as fsConstants, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Duplex } from 'node:stream';
import {
  changeMeNags,
  defaultAuth,
  passphraseAccepted,
  presentedCredential,
  SessionStore,
  timingSafeStringEqual,
  waiverApplies,
} from './auth.js';
import { envOverrides, effectiveLight } from './config.js';
import { validateConfig, type OnAirConfig } from './config-store.js';
import type { LightDriver } from './driver.js';
import { FanOutDriver } from './fanout-driver.js';
import { BUILD_INFO } from './build-info.js';
import { DISPLAY_HTML } from './display.js';
import { DOCS_HTML } from './docs-page.js';
import { escapeHtml, repairHtml } from './repair.js';
import { MAX_SAVER_BYTES, SAVER_ID, SaverFileError, type SaverCatalog } from './savers.js';
import { createSseHub, type SseHub } from './sse.js';
import {
  coerceSource,
  ID_PATTERN,
  parseSource,
  SEED_SHORTCUTS,
  UNKNOWN_ID,
  type Shortcuts,
  type Source,
  type StateStore,
  type StatusBody,
} from './state.js';
import { createWsBridge, type WsBridge } from './ws.js';

export interface ServerDeps {
  store: StateStore;
  driver: LightDriver;
  persist: (state: import('./state.js').PersistedState) => Promise<void>;
  /** Shared write queue. When absent the server makes its own; app.ts passes the same
   *  one to the supervisor so supervisor writes serialise with HTTP writes. */
  enqueueWrite?: EnqueueWrite;
  token?: string;
  /** Environment-only data credential; never copied into the persisted document. */
  passphraseOverride?: string;
  passphraseVariable?: 'ONAIR_PASSPHRASE' | 'ONAIR_TOKEN';
  hub?: SseHub;
  ws?: WsBridge;
  log?: (line: string) => void;
  /** State file path, used only for the /admin/health writability check. */
  stateFile?: string;
  /** Called (once) to actually exit the process for POST /admin/restart. Defaults to process.exit(0). */
  exitFn?: () => void;
  /** Which rows `/on` and `/off` resolve to. Falls back to the seed when no config is loaded. */
  shortcuts?: Shortcuts;
  /** The live config document, and the one way to replace it. Supplied by app.ts. */
  config?: () => OnAirConfig;
  /**
   * Apply a validated config carrying the editor's base version. The app serializes its
   * version check, persistence, and runtime application with every other mutation.
   */
  applyConfig?: (next: OnAirConfig) => Promise<{ ok: true } | { ok: false; status: 409 | 507; error: string }>;
  /** Set when the config file on disk could not be used, so the repair view is served. */
  configProblem?: () => { errors: string[]; raw: string } | undefined;
  /** Admin sessions. Shared across every listener, so which address you arrived on is invisible. */
  sessions?: SessionStore;
  /** Wipe everything back to shipped defaults. Supplied by app.ts. */
  factoryReset?: () => Promise<{ ok: true } | { ok: false; status: 409 | 507; error: string }>;
  /** The screensaver files. Absent when there is no folder to keep uploads in. */
  savers?: SaverCatalog;
}

// `POST /state/{id}` is matched separately - it is the one route with a variable segment.
// `onAir`, `POST /available`, `POST /interruptible` and `POST /dnd` are GONE (contract §5).
const ROUTES: Record<string, string[]> = {
  '/status': ['GET'],
  '/state': ['PUT'],
  '/on': ['POST'],
  '/off': ['POST'],
  '/cycle': ['POST'],
  '/panel/sleep': ['POST'],
  '/panel/wake': ['POST'],
  '/panel/toggle': ['POST'],
  '/message': ['PUT', 'DELETE'],
  '/events': ['GET'],
  '/display': ['GET'],
  '/docs': ['GET'],
  '/admin/health': ['GET'],
  '/admin/restart': ['POST'],
  '/config/states': ['GET'],
  '/config/savers': ['GET'],
  '/admin/savers': ['PUT'],
  '/admin/config': ['GET', 'PUT'],
  '/admin/repair': ['GET'],
  '/admin/session': ['POST', 'DELETE'],
  '/admin/factory-reset': ['POST'],
  '/public/status': ['GET'],
  '/public/events': ['GET'],
  '/': ['GET'],
  '/admin': ['GET'],
};

/**
 * The admin console's bundle, built by `npm run build -w admin-ui`.
 *
 * Read from disk on every request rather than cached at startup, deliberately: `onair
 * update` rebuilds it in place, and a cached copy would leave the running service serving
 * the previous console until someone restarted it - with no symptom except that a fix did
 * not appear. It is one file and a handful of requests a day.
 */
const ADMIN_BUNDLE = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'admin', 'index.html');

/**
 * Per-device reachability, for the admin console's device list.
 *
 * WHY THIS EXISTS AT ALL: `confirmed` and `confirmedReason` describe the PRIMARY panel and
 * only the primary (D-87), so before this route there was no way for any surface to learn
 * that a secondary had gone away. A console that lists two panels and cannot say which one
 * is dead is a console that lies - and #59 is the ticket about exactly that blindness.
 *
 * It joins two sources on purpose. The driver knows reachability but nothing about labels or
 * disabled rows; the config knows the rows but nothing about whether they answer. A device
 * that is DISABLED, or has no address, therefore appears here with `reachable: null` - it is
 * listed, because the operator put it there, and it makes no claim, because nobody asked it
 * anything.
 */
function deviceHealth(deps: ServerDeps): unknown[] {
  const rows = deps.config?.().devices ?? [];
  const driven = new Map(
    (deps.driver instanceof FanOutDriver ? deps.driver.health() : []).map((h) => [h.id, h]),
  );
  return rows
    .slice()
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map((row) => {
      const h = driven.get(row.id);
      return {
        id: row.id,
        label: row.label,
        // The driver's host, when there is one, because that is the address actually being
        // driven - the env overlay outranks the document for the primary (D-79) and a
        // console that reported the document's value would be back to lying about it.
        host: h?.host ?? row.host,
        primary: row.primary,
        enabled: row.enabled,
        reachable: h?.reachable ?? null,
        lastOkAt: h?.lastOkAt ?? null,
        lastError: h?.lastError ?? null,
      };
    });
}

function serveAdminBundle(res: ServerResponse): void {
  let html: string;
  try {
    html = readFileSync(ADMIN_BUNDLE, 'utf8');
  } catch {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('the admin console has not been built - run: npm run build -w admin-ui\n');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(html);
}

/**
 * Which credential a route wants. **Neither is ever accepted on the other's routes**
 * (D-35): the passphrase says "you may read and write state", the admin session says "you
 * may reconfigure the system, including rotating the passphrase". Two different questions.
 */
function audienceFor(path: string): 'data' | 'admin' | 'public' {
  if (path === '/public/status' || path === '/public/events' || path === '/display') return 'public';
  // The client guide. Unauthenticated because it carries no credential and no configuration -
  // it is the repo's own markdown, and a 401 on the page that explains how to authenticate is
  // a door locked with the key inside.
  if (path === '/docs') return 'public';
  // The console's SHELL is unauthenticated and byte-identical for everyone; every value it
  // renders comes from a gated route (D-35). `/admin` exactly - not `/admin/` - so it does
  // not fall into the gated prefix below.
  if (path === '/' || path === '/admin') return 'public';
  // `/admin/session` is where you GO to get an admin credential, so it cannot demand one.
  if (path === '/admin/session') return 'public';
  if (path.startsWith('/admin/')) return 'admin';
  return 'data';
}
const STATE_ID_PATH = /^\/state\/([^/]+)$/;
/** `PUT|DELETE /calls/{sensorId}` - call claims (D-152). */
const CALL_PATH = /^\/calls\/([^/]+)$/;
const SAVER_PATH = /^\/config\/savers\/([^/]+)\/(file|preview)$/;
const ADMIN_SAVER_PATH = /^\/admin\/savers\/([^/]+)$/;

const MAX_BODY_BYTES = 16 * 1024;
const MAX_MESSAGE_CHARS = 200;

class UnknownStateError extends Error {
  constructor(id: string, readonly validStates: string[]) { super(`unknown state '${id}'`); }
}

export function createApiServer(deps: ServerDeps): Server {
  if (deps.token !== undefined && deps.token.trim() === '') {
    throw new Error('token must be non-empty when provided');
  }

  const hub = deps.hub ?? createSseHub();
  const ws = deps.ws ?? createWsBridge();
  const log = deps.log ?? console.log;

  let writeChain: Promise<void> = Promise.resolve();
  const enqueueWrite: EnqueueWrite =
    deps.enqueueWrite ??
    ((run) => {
      const next = writeChain.then(run);
      writeChain = next.catch(() => {});
      return next;
    });

  // Declared before assignment so the request handler below can close over the
  // eventual Server instance (needed for /admin/health's bound-port lookup);
  // it's only ever read once a request has arrived, by which point listen()
  // has already assigned it.
  let server: Server;
  server = createServer((req, res) => {
    handle(req, res, deps, enqueueWrite, hub, ws, log, server).catch((err) => {
      if (!res.headersSent) {
        if (err instanceof UnknownStateError) {
          sendJson(res, 400, { error: err.message, validStates: err.validStates });
        } else {
          sendJson(res, 500, { error: `internal error: ${errorMessage(err)}` });
        }
      } else {
        // Can't send a JSON error once headers are out; destroy so the client sees a clear
        // connection failure instead of a silently hung or truncated response.
        res.destroy();
        log(`[onair] response failed after headers sent: ${errorMessage(err)}`);
      }
    });
  });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    // Standard hardening: attached before anything else can fail, so a socket-level
    // error while we're still deciding 404/401/handoff doesn't crash the process. Once
    // handleUpgrade takes over below it attaches its own (real) error handler.
    socket.on('error', () => {});

    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/events/ws') {
      // end()'s callback forces the socket closed once the reply is flushed, rather than
      // waiting on the peer's own FIN (which a half-open or dead peer may never send).
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n', () => socket.destroy());
      return;
    }

    // The WS upgrade cannot carry an Authorization header from a browser, which is why
    // `?passphrase=` exists at all - see presentedCredential.
    if (authorize(req, url, deps, boundPort(server), 'data')) {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n', () => socket.destroy());
      return;
    }

    ws.handleUpgrade(req, socket, () => statusBody(deps), head);
  });

  return server;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * The auth block in force. Falls back to the shipped defaults when no config store is
 * wired up, which is what the older unit tests construct.
 */
function authOf(deps: ServerDeps) {
  return deps.config?.().auth ?? defaultAuth();
}

/**
 * May this request proceed? Returns null when it may, or the error to send.
 *
 * The order matters: the WAIVER is checked first, because at home it is what makes both
 * credentials invisible, and it is a strictly narrower condition than either of them.
 */
function authorize(
  req: IncomingMessage,
  url: URL,
  deps: ServerDeps,
  ourPort: number,
  audience: 'data' | 'admin' | 'public',
): { status: 401; error: string } | null {
  if (audience === 'public') return null;

  // The deployment seam: a service started with an explicit token gates on that alone.
  // This is what keeps the older tests, and any host still driven by ONAIR_TOKEN, working.
  if (deps.config === undefined) {
    if (deps.token === undefined) return null;
    const presented = presentedCredential(req, url);
    if (presented !== null && timingSafeStringEqual(presented, deps.token)) return null;
    return { status: 401, error: 'missing or invalid bearer token' };
  }

  if (waiverApplies(req, ourPort)) return null;

  const presented = presentedCredential(req, url);
  if (audience === 'data') {
    if (presented !== null && (deps.passphraseOverride !== undefined
      ? timingSafeStringEqual(presented, deps.passphraseOverride)
      : passphraseAccepted(authOf(deps), presented))) return null;
    return { status: 401, error: 'missing or invalid passphrase' };
  }
  // Admin. ONLY a session token - the passphrase is not accepted here, and vice versa.
  if (presented !== null && deps.sessions?.validate(presented)) return null;
  return { status: 401, error: 'missing or invalid admin session' };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(`${JSON.stringify(body)}\n`);
}

/** Is this a browser asking for a page, rather than a client asking for data? */
function wantsHtml(req: IncomingMessage): boolean {
  const accept = req.headers.accept;
  return typeof accept === 'string' && accept.includes('text/html');
}

/**
 * The 401 a person sees, as opposed to the one a program sees.
 *
 * SAYS NOTHING THE JSON DOES NOT. It does not name which credential was missing, does not
 * echo what was presented, and reads identically whether the caller got the audience wrong
 * or had no credential at all - D-35's two audiences stay indistinguishable to an
 * unauthenticated caller, and this page is not the place to start leaking that.
 *
 * What it adds is the thing the JSON cannot: where to go. The D-24 waiver makes this
 * invisible from the machine itself, which is exactly why it went unnoticed for so long -
 * the only person who ever sees a 401 in a browser is someone on another machine, i.e. the
 * one with the least context.
 */
function unauthorizedPage(error: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>On-Air - 401</title>
<style>body{margin:0;padding:2rem;background:#0f1113;color:#e8eaed;
font:16px/1.6 system-ui,-apple-system,Segoe UI,sans-serif}main{max-width:34rem;margin:0 auto}
h1{font-size:1.4rem;margin:0 0 .3rem}p{color:#aab4bd}code{font-family:ui-monospace,Menlo,monospace}
a{color:#8fd6a3}</style></head><body><main>
<h1>401 &mdash; ${escapeHtml(error)}</h1>
<p>This route needs a credential. Nothing here says which one you are missing, on purpose.</p>
<p>The admin console is at <a href="/">/</a> and signs you in with the admin password.
The public display at <a href="/display">/display</a> needs nothing.</p>
<p>Machine clients send the passphrase as <code>Authorization: Bearer &lt;passphrase&gt;</code>.
Requests from the machine running the service are waived and need neither.</p>
</main></body></html>
`;
}

// Every derived field - `busy`, `intended`, `ageSeconds`, `tableVersion` - is
// computed at serialisation, so none of them can drift from `state`. Presentation
// (`label`, `color`, `bgcolor`) is deliberately NOT here: it travels with the profile
// (D-42), and putting it on a payload written many times an hour would weld configuration
// into the state protocol permanently.
function statusBody(deps: ServerDeps): StatusBody {
  return deps.store.status();
}

/**
 * The unauthenticated view: the current row already RESOLVED for rendering. It is not the
 * state contract and no machine client should read it - it has no `source`, no `confirmed`,
 * and it is free to change shape to suit the two pages it serves.
 */
function publicBody(deps: ServerDeps): Record<string, unknown> {
  const s = deps.store.status();
  const table = deps.store.getTable();
  // A state with no row resolves to the RESERVED row's look, not to a hardcoded colour:
  // `unknown` cannot be deleted (D-34) and the owner may have restyled it, so borrowing it
  // is both always possible and always what they chose to mean "something is wrong".
  const row = table.row(s.state) ?? table.row(UNKNOWN_ID)!;
  return {
    receiverInstanceId: s.receiverInstanceId,
    statusSequence: s.statusSequence,
    state: s.state,
    label: row.label,
    color: row.color,
    bgcolor: row.bgcolor,
    busy: s.busy,
    // D-9: a message may never replace or obscure the state word, but /display is served
    // unauthenticated and therefore cannot read the gated stream - so it has to arrive
    // here. It discloses nothing the panel on the wall does not already show.
    message: s.message,
    ageSeconds: s.ageSeconds,
    tableVersion: s.tableVersion,
  };
}

function persistCurrent(deps: ServerDeps): Promise<void> {
  return deps.persist(deps.store.persisted());
}

function broadcastAndSend(res: ServerResponse, deps: ServerDeps, hub: SseHub, ws: WsBridge): void {
  const body = statusBody(deps);
  // The hub renders per connection now (#88) - it must not be handed the gated body, or
  // the unauthenticated stream gets it. The WS bridge is gated end to end, so it still is.
  hub.broadcast();
  ws.broadcast(body);
  sendJson(res, 200, body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * A binary body, or null when it is longer than `max`. The excess is read and dropped rather
 * than cutting the connection, because a client still sending would see a network error
 * instead of the answer.
 */
async function readBytes(req: IncomingMessage, max: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= max) chunks.push(chunk);
    else chunks.length = 0;
  }
  return size <= max ? Buffer.concat(chunks) : null;
}

async function doWrite(
  deps: ServerDeps,
  stateId: string,
  source: Source,
  log: (line: string) => void,
): Promise<void> {
  // A config save ahead of this queued write may have removed the requested row since
  // the HTTP handler validated it. Never persist a reference outside the active table.
  const table = deps.store.getTable();
  if (!table.has(stateId)) throw new UnknownStateError(stateId, table.ids());
  const was = deps.store.get();
  const applied = deps.store.write(stateId, source, new Date()).state;
  await persistCurrent(deps);
  // A write always succeeds if the body is valid (contract §7). An unreachable light is
  // not a failed write - it surfaces as `confirmed: "unknown"`.
  let confirmed: string;
  try {
    confirmed = await deps.driver.set(applied);
  } catch (err) {
    log(`[onair] driver.set(${applied}) failed: ${errorMessage(err)}`);
    confirmed = UNKNOWN_ID;
  }
  // The device can hold any string. Only a row this server knows is evidence of anything.
  deps.store.setConfirmed(deps.store.getTable().has(confirmed) ? confirmed : UNKNOWN_ID);
  await wakeForHuman(deps, was, applied, source, log);
  // D-42's VERSION NUDGE IS NOT ON THIS PATH ANY MORE (#68). It used to sit here, and
  // against an unreachable host it was 2 seconds of the measured 6.4 a write paid - a third
  // of the cost, for something its own docstring calls advisory. It still reaches the device
  // on the two paths that own it: `applyConfig` nudges the moment the table changes, and the
  // supervisor re-nudges on its tick if that one did not land. A table edit is not lost by
  // this, only delayed - at worst by one supervisor poll.
}

/**
 * One call report, run INSIDE the write queue (D-152). The claim bookkeeping and the state
 * write it may call for happen in the same queued job, so two Macs leaving together are
 * applied one after the other and exactly one of them sees the empty set.
 *
 * The rows come from `shortcuts.on` / `shortcuts.off`, the same configuration `/on` and `/off`
 * resolve through: "the row for in a call" and "the row for not" are one setting, not two.
 */
async function doCallReport(
  deps: ServerDeps,
  sensorId: string,
  inCall: boolean,
  source: Source,
  log: (line: string) => void,
): Promise<void> {
  const shortcuts = deps.config?.().shortcuts ?? deps.shortcuts ?? SEED_SHORTCUTS;
  const before = deps.store.get().calls?.length ?? 0;
  const result = deps.store.reportCall(sensorId, inCall, source, shortcuts);
  const after = deps.store.get().calls?.length ?? 0;
  if (before !== after) {
    log(`[onair] call claim ${inCall ? 'opened' : 'closed'} by ${sensorId} (${source.raw}); ${after} open`);
  }
  if (result.skipped) log(`[onair] call claim did not change the state: ${result.skipped}`);
  if (result.write === null) {
    await persistCurrent(deps);
    return;
  }
  await doWrite(deps, result.write, source, log);
  // doWrite cleared the flag, as every state write does; this write is the call mechanism's.
  if (inCall) {
    deps.store.markStateFromCalls();
    await persistCurrent(deps);
  }
}

/**
 * A PERSON CHANGING THE ROW LIGHTS A PANEL THEY DARKENED BY HAND (#93).
 *
 * Rocket's case: darken the glass, then press AVAILABLE, and expect to see AVAILABLE. The
 * panel does not do this on its own. Its `woken` latch clears the SCHEDULE on a state change
 * and deliberately does NOT clear a manual sleep - "a person who asked for the screen off has
 * not changed their mind because the row moved". That reasoning is right about the row moving
 * BY ITSELF and wrong about a hand on a button, so the split is drawn here, on the only side
 * of the wire that knows which it was.
 *
 * Three gates, and each one is load-bearing:
 *
 * `human:` only. The detector re-asserts on a heartbeat (D-6) and drops to AVAILABLE when a
 * call ends; waking on those would make a manual sleep last until the next Zoom meeting.
 *
 * A CHANGE, not a write. The same heartbeat re-asserts the row it already holds, several
 * times a minute in a busy hour. This is the firmware's own reason for latching on a key
 * change rather than on `presence_key`'s trigger, arrived at independently and for the same
 * hazard.
 *
 * Only when we believe the glass is dark. The alternative - wake unconditionally - is one
 * extra device write on every human press, and #68 measured a write at 6.4s against a panel
 * that is not answering. Doubling the latency of the ONE path that matters, to fix a case
 * that arises after somebody presses Sleep, is the wrong trade. The cost is a race exactly
 * one supervisor tick wide: sleep, then press a state within that tick, and the glass stays
 * dark until the next press.
 *
 * Failure is swallowed. The state write has already landed and been confirmed; a panel that
 * will not take a wake must not turn a good write into a 5xx.
 */
async function wakeForHuman(
  deps: ServerDeps,
  was: { state: string; confirmedReason?: string | null },
  applied: string,
  source: Source,
  log: (line: string) => void,
): Promise<void> {
  if (source.kind !== 'human') return;
  if (was.state === applied) return;
  if (was.confirmedReason !== 'asleep') return;
  if (deps.driver.setPanelSleep === undefined) return;
  try {
    await deps.driver.setPanelSleep(false);
    log(`[onair] ${source.raw} set ${applied} at a dark panel, so the glass was woken`);
  } catch (err) {
    log(`[onair] wake after a human state change failed: ${errorMessage(err)}`);
  }
}

type EnqueueWrite = (run: () => Promise<void>) => Promise<void>;

function isStateFileWritable(stateFile: string | undefined): boolean {
  if (stateFile === undefined) return false;
  try {
    accessSync(stateFile, fsConstants.W_OK);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    // State file doesn't exist yet - what matters is whether it *could* be created.
    try {
      accessSync(dirname(stateFile), fsConstants.W_OK);
      return true;
    } catch {
      return false;
    }
  }
}

function boundPort(server: Server): number {
  const address = server.address();
  // Falls back to 0 if called before listen() resolves; routes only run once the
  // server is listening and handling a real connection, so this is unreachable in practice.
  return typeof address === 'object' && address !== null ? address.port : 0;
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  deps: ServerDeps,
  enqueueWrite: EnqueueWrite,
  hub: SseHub,
  ws: WsBridge,
  log: (line: string) => void,
  server: Server,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const method = req.method ?? 'GET';

  const denied = authorize(req, url, deps, boundPort(server), audienceFor(path));
  if (denied) {
    // Same status, same information, different medium. A client that did not ask for HTML
    // - which is every existing one, and every test - gets the JSON body byte for byte.
    if (wantsHtml(req)) {
      res.writeHead(denied.status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(unauthorizedPage(denied.error));
      return;
    }
    sendJson(res, denied.status, { error: denied.error });
    return;
  }

  // `/state/{id}` is the one route with a variable segment, so it is matched rather than
  // looked up. It still goes through the same 404/405 gate: an id that is not a row is a
  // 400 further down (with the valid ids), NOT a 404 - the path is real, the name is wrong.
  const allowed = STATE_ID_PATH.test(path) ? ['POST']
    : CALL_PATH.test(path) ? ['PUT', 'DELETE']
    : SAVER_PATH.test(path) ? ['GET']
    : ADMIN_SAVER_PATH.test(path) ? ['DELETE']
    : ROUTES[path];
  if (!allowed) {
    sendJson(res, 404, { error: `unknown path: ${path}` });
    return;
  }
  if (!allowed.includes(method)) {
    sendJson(res, 405, { error: `${method} not allowed on ${path}` });
    return;
  }

  // Drain the body for every route below that doesn't call readBody() itself, so an
  // unread body doesn't stall the socket and break keep-alive for the next request.
  // This condition must list exactly the routes/methods that call readBody() below —
  // adding a body-reading route without updating it will cause req.resume() to eat the body first.
  const willReadBody =
    ((path === '/state' || path === '/message') && method === 'PUT') ||
    ((path === '/admin/config' || path === '/admin/savers') && method === 'PUT') ||
    (CALL_PATH.test(path) && method === 'PUT') ||
    (path === '/admin/session' && method === 'POST') ||
    path === '/admin/factory-reset';
  if (!willReadBody) req.resume();

  if (path === '/status') {
    sendJson(res, 200, statusBody(deps));
    return;
  }

  if (path === '/admin/health') {
    const primary = deps.config?.().devices.find((d) => d.primary);
    const health = deps.driver instanceof FanOutDriver ? deps.driver.health().find((d) => d.id === primary?.id) : undefined;
    const current = deps.store.get();
    const primaryStatus = !primary || !primary.enabled || !(health?.host ?? primary.host) ? 'not-configured'
      : current.confirmedReason === 'unreachable' || health?.reachable === false ? 'unreachable'
      : deps.driver instanceof FanOutDriver && health?.reachable !== true ? 'unconfirmed'
      : current.confirmedReason === 'asleep' ? 'asleep'
      : current.confirmed !== UNKNOWN_ID && current.confirmed === current.state ? 'ready' : 'unconfirmed';
    sendJson(res, 200, {
      uptime: process.uptime(),
      build: BUILD_INFO,
      primary: { id: primary?.id ?? null, ready: primaryStatus === 'ready' || primaryStatus === 'asleep', status: primaryStatus },
      pid: process.pid,
      nodeVersion: process.version,
      port: boundPort(server),
      stateFileWritable: isStateFileWritable(deps.stateFile),
      devices: deviceHealth(deps),
      // Open call claims (D-152). A claim from a Mac that vanished mid-call is held until
      // that Mac reports again or a person clears it, so this is where it is seen.
      calls: deps.store.get().calls ?? [],
    });
    return;
  }

  if (path === '/admin/restart') {
    if (deps.token === undefined) {
      sendJson(res, 403, { error: 'restart requires ONAIR_TOKEN to be configured' });
      return;
    }
    sendJson(res, 202, { restarting: true });
    const exitFn = deps.exitFn ?? (() => process.exit(0));
    let exited = false;
    const doExit = (): void => {
      if (exited) return;
      exited = true;
      exitFn();
    };
    res.on('finish', doExit);
    res.on('close', doExit);
    setTimeout(doExit, 250).unref();
    return;
  }

  // The state table, for renderers and for Companion preset generation. Self-describing,
  // so a client asks what states exist rather than being compiled with them.
  if (path === '/config/states') {
    const table = deps.store.getTable();
    const etag = `"${table.version}"`;
    // The ESP32 polls this every 300s. `If-None-Match` makes the steady state a 304, which
    // is the difference between a poll that costs a header and one that costs a table.
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { etag }).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', etag, 'cache-control': 'no-cache' });
    res.end(`${JSON.stringify({ version: table.version, updatedAt: deps.store.get().updatedAt, states: table.rows() })}\n`);
    return;
  }

  const saverFile = SAVER_PATH.exec(path);
  const adminSaver = ADMIN_SAVER_PATH.exec(path);
  if (path === '/config/savers' || path === '/admin/savers' || saverFile || adminSaver) {
    if (deps.savers === undefined) {
      sendJson(res, 501, { error: 'no screensaver store is wired up' });
      return;
    }
    // The raw path segment, not a decoded one: no valid id needs escaping, so an escaped
    // slash or dot stays escaped and fails the pattern.
    const id = (saverFile ?? adminSaver)?.[1];
    if (id !== undefined && !SAVER_ID.test(id)) {
      sendJson(res, 404, { error: 'unknown screensaver' });
      return;
    }
    if (saverFile) await sendSaver(req, res, url, deps.savers, id!, saverFile[2] === 'preview');
    else if (adminSaver) await deleteSaver(res, deps.savers, id!);
    else if (method === 'PUT') await putSaver(req, res, deps.savers);
    else {
      const body = `${JSON.stringify({ savers: await deps.savers.list() })}\n`;
      const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { etag }).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', etag, 'cache-control': 'no-cache' });
      res.end(body);
    }
    return;
  }

  // ---- the two unauthenticated endpoints (D-35, §5) -------------------------------
  //
  // Deliberately THIN, and a rendering VIEW of the state rather than the state contract:
  // no passphrase, no config, no source, no device detail. They exist because
  // /display and the landing page are served unauthenticated and therefore cannot read the
  // gated stream - and because colour lives in the table now, so the server has to resolve
  // the row for a page that holds none. A renderer that DOES hold a table must not use
  // these; it takes the key from the gated routes and the look from GET /config/states.
  if (path === '/public/status') {
    sendJson(res, 200, publicBody(deps));
    return;
  }
  if (path === '/public/events') {
    hub.attach(res, () => publicBody(deps));
    return;
  }

  if (path === '/admin/session') {
    if (method === 'DELETE') {
      const presented = presentedCredential(req, url);
      if (presented) deps.sessions?.destroy(presented);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (deps.sessions === undefined) {
      sendJson(res, 501, { error: 'no session store is wired up' });
      return;
    }
    // Either nothing (the waiver applies) or {user, password}. At home the SPA
    // re-establishes silently on every page load, which is what pays for having no cookie.
    let user: unknown;
    let password: unknown;
    const raw = await readBody(req);
    if (raw.trim() !== '') {
      try {
        ({ user, password } = JSON.parse(raw) as { user?: unknown; password?: unknown });
      } catch (err) {
        sendJson(res, 400, { error: `malformed JSON body: ${errorMessage(err)}` });
        return;
      }
    }
    const auth = authOf(deps);
    const byWaiver = raw.trim() === '' && waiverApplies(req, boundPort(server));
    const byPassword =
      typeof user === 'string' &&
      typeof password === 'string' &&
      timingSafeStringEqual(user, auth.adminUser) &&
      timingSafeStringEqual(password, auth.adminPassword);
    if (!byWaiver && !byPassword) {
      sendJson(res, 401, { error: 'admin login failed' });
      return;
    }
    const session = deps.sessions.create();
    sendJson(res, 200, { ...session, via: byWaiver ? 'waiver' : 'password', nags: changeMeNags(auth) });
    return;
  }

  if (path === '/admin/factory-reset') {
    if (deps.factoryReset === undefined) {
      sendJson(res, 501, { error: 'no config store is wired up' });
      return;
    }
    // THE ONE CARVE-OUT (D-35): the admin password is always required here, from any
    // origin, INCLUDING loopback. Everything else an admin session can do is recoverable;
    // a factory reset on a box across the house is the lockout path, and one password
    // prompt in its lifetime is a fair price. Revealing the passphrase is deliberately NOT
    // carved out - Rocket has to read it to type it into the ESP32 and Companion.
    let password: unknown;
    try {
      ({ password } = JSON.parse(await readBody(req)) as { password?: unknown });
    } catch (err) {
      sendJson(res, 400, { error: `malformed JSON body: ${errorMessage(err)}` });
      return;
    }
    if (typeof password !== 'string' || !timingSafeStringEqual(password, authOf(deps).adminPassword)) {
      sendJson(res, 403, { error: 'factory reset requires the admin password, from any origin' });
      return;
    }
    const reset = await deps.factoryReset();
    if (!reset.ok) {
      sendJson(res, reset.status, { error: reset.error, config: deps.config?.() });
      return;
    }
    deps.sessions?.destroyAll();
    sendJson(res, 200, { ok: true, config: deps.config?.() });
    return;
  }

  // Served ONLY while the config on disk is unusable. A 404 the rest of the time is the
  // honest answer: there is nothing to repair.
  if (path === '/admin/repair') {
    const p = deps.configProblem?.();
    if (p === undefined) {
      sendJson(res, 404, { error: 'nothing to repair: the config loaded cleanly' });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(repairHtml(p));
    return;
  }

  if (path === '/admin/config') {
    if (deps.config === undefined || deps.applyConfig === undefined) {
      sendJson(res, 501, { error: 'no config store is wired up' });
      return;
    }
    if (method === 'GET') {
      // `env` tells the console which fields it must NOT present as authoritative, and what
      // the service is actually driving. Names of the overriding variables, never their
      // values (D-79). `lightHost` is the resolved address and is not a secret - it is a LAN
      // address, and the document beside it in this same response already carries one.
      const cfg = deps.config();
      const eff = effectiveLight(cfg.light);
      sendJson(res, 200, {
        config: cfg,
        problem: deps.configProblem?.(),
        env: {
          overrides: [ ...envOverrides(), ...(deps.passphraseOverride === undefined ? []
            : [{ key: 'auth.passphrase', variable: deps.passphraseVariable ?? 'ONAIR_TOKEN' }]) ],
          // The EFFECTIVE non-credential values, so an overridden field shows what is
          // actually in force rather than an empty box that reads as "not configured".
          // `username` and `password` are deliberately absent: they are a device credential,
          // and a field that says "Set by ONAIR_LIGHT_PASS" already tells you where to look.
          effective: { host: eff.host, entity: eff.entity },
        },
      });
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch (err) {
      sendJson(res, 400, { error: `malformed JSON body: ${errorMessage(err)}` });
      return;
    }
    const validated = validateConfig(body);
    if (!validated.ok) {
      sendJson(res, 400, { error: 'invalid config', problems: validated.errors });
      return;
    }
    // The submitted version is checked inside the app's serialized config operation.
    // Checking here, before its first await, lets concurrent requests share a base.
    const applied = await deps.applyConfig(validated.config);
    if (!applied.ok) {
      sendJson(res, applied.status, { error: applied.error, config: deps.config() });
      return;
    }
    sendJson(res, 200, { config: deps.config() });
    return;
  }

  if (path === '/events') {
    hub.attach(res, () => statusBody(deps));
    return;
  }

  if (path === '/' || path === '/admin') {
    serveAdminBundle(res);
    return;
  }

  if (path === '/display') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(DISPLAY_HTML);
    return;
  }

  // GENERATED from docs/client-api-guide.md - see server/tools/gen-docs.mjs. Static, so it
  // costs a string write and discloses nothing a caller could not read in the repo.
  if (path === '/docs') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(DOCS_HTML);
    return;
  }

  if (path === '/message') {
    if (method === 'DELETE') {
      await enqueueWrite(async () => {
        deps.store.clearMessage();
        await persistCurrent(deps);
      });
      broadcastAndSend(res, deps, hub, ws);
      return;
    }
    let text: unknown;
    try {
      const body: unknown = JSON.parse(await readBody(req));
      ({ text } = body as { text?: unknown });
    } catch (err) {
      sendJson(res, 400, { error: `malformed JSON body: ${errorMessage(err)}` });
      return;
    }
    if (typeof text !== 'string' || text.trim() === '') {
      sendJson(res, 400, { error: 'text must be a non-empty string' });
      return;
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      sendJson(res, 400, { error: `text must be at most ${MAX_MESSAGE_CHARS} characters` });
      return;
    }
    const messageText: string = text;
    await enqueueWrite(async () => {
      deps.store.setMessage(messageText);
      await persistCurrent(deps);
    });
    broadcastAndSend(res, deps, hub, ws);
    return;
  }

  if (path === '/state') {
    let state: unknown;
    let source: unknown;
    try {
      const body: unknown = JSON.parse(await readBody(req));
      ({ state, source } = body as { state?: unknown; source?: unknown });
    } catch (err) {
      sendJson(res, 400, { error: `malformed JSON body: ${errorMessage(err)}` });
      return;
    }
    if (state === undefined) {
      sendJson(res, 400, { error: 'body must contain state' });
      return;
    }
    if (typeof state !== 'string') {
      sendJson(res, 400, { error: 'state must be a string' });
      return;
    }
    // `hold` used to be read here and a non-boolean was a `400`. Retired (D-126), and
    // deliberately NOT replaced by a "hold is retired" rejection: VCREC is external (D-30)
    // and cannot be edited in lockstep, and a rejected body means the state write is
    // DISCARDED - a false OFF manufactured by a field name. A retired rider must never veto
    // a state assertion, so `hold` now joins every other unknown key and is ignored.

    // STRICT on this route, and only this route. It is what an automated client uses, so a
    // forgotten prefix must be a 400 rather than a silent relabelling as `human:anonymous`.
    // There is no authority to grant any more (D-126) - the reason is provenance: `source` is
    // the detector's only trace (D-30) and a writer nobody can tell from a human is a writer
    // nobody can debug. The convenience routes below are lenient on purpose (D-41, §4).
    const parsed = parseSource(source);
    if (!parsed) {
      sendJson(res, 400, { error: 'source must be prefixed auto: or human:' });
      return;
    }
    if (!checkState(res, deps, state)) return;
    await enqueueWrite(() => doWrite(deps, state, parsed, log));
    broadcastAndSend(res, deps, hub, ws);
    return;
  }

  // PUT /calls/{sensorId} and DELETE /calls/{sensorId} - call claims (D-152).
  const call = CALL_PATH.exec(path);
  if (call) {
    const sensorId = decodeURIComponent(call[1]!);
    if (!ID_PATTERN.test(sensorId)) {
      sendJson(res, 400, { error: 'sensorId must match ^[a-z0-9][a-z0-9-]{0,31}$' });
      return;
    }
    let inCall = false;
    let source: Source;
    if (method === 'PUT') {
      let body: { inCall?: unknown; source?: unknown };
      try {
        body = JSON.parse(await readBody(req)) as { inCall?: unknown; source?: unknown };
      } catch (err) {
        sendJson(res, 400, { error: `malformed JSON body: ${errorMessage(err)}` });
        return;
      }
      if (typeof body !== 'object' || body === null || typeof body.inCall !== 'boolean') {
        sendJson(res, 400, { error: 'body must contain inCall as a boolean' });
        return;
      }
      // Strict, as on PUT /state: this route is only ever called by a machine.
      const parsed = parseSource(body.source);
      if (!parsed) {
        sendJson(res, 400, { error: 'source must be prefixed auto: or human:' });
        return;
      }
      inCall = body.inCall;
      source = parsed;
    } else {
      // A person clearing a claim from a Mac that will not come back (D-152 option A).
      source = coerceSource(url.searchParams.get('source'));
    }
    await enqueueWrite(() => doCallReport(deps, sensorId, inCall, source, log));
    broadcastAndSend(res, deps, hub, ws);
    return;
  }

  // POST /state/{id} - the curl and Shortcuts surface. `source` is optional here.
  const byId = STATE_ID_PATH.exec(path);
  if (byId) {
    const id = decodeURIComponent(byId[1]!);
    if (!checkState(res, deps, id)) return;
    const source = coerceSource(url.searchParams.get('source'));
    // `?hold=` is read by nothing now (D-126). Ignored rather than rejected, for the reason
    // spelled out on `PUT /state` above - and doubly so here, because this is the surface a
    // phone Shortcut reaches, where a refusal would leave the light asserting ON AIR after
    // the human already said they were done.
    await enqueueWrite(() => doWrite(deps, id, source, log));
    broadcastAndSend(res, deps, hub, ws);
    return;
  }

  // POST /panel/sleep | /panel/wake (#91) - the ONE piece of the night feature on the wire.
  //
  // The SCHEDULE stays device-local (D-111): its times and its enable switch live on the
  // panel's own page and appear nowhere in this API. What is here is the manual OVERRIDE,
  // because the thing asking for it is a Stream Deck button in another room, and a setting
  // nobody can reach is not a setting.
  //
  // Through the write queue, like every other device write, so a sleep cannot overtake a
  // state write that is already in flight.
  if (path === '/panel/sleep' || path === '/panel/wake' || path === '/panel/toggle') {
    if (deps.driver.setPanelSleep === undefined) {
      sendJson(res, 501, { error: 'this light driver cannot darken a panel' });
      return;
    }

    // THE TOGGLE ASKS THE GLASS, IT DOES NOT REMEMBER (#92).
    //
    // #91 shipped two buttons and no toggle, on the grounds that "asked to sleep" and "is
    // asleep" come apart - the panel refuses a sleep while the row is busy. That reasoning
    // was about a toggle that tracks its own PRESSES, and it still holds. This one does not:
    // it reads the panel every time and flips whatever it finds, so a refused sleep leaves
    // the next press still meaning "sleep" rather than desynchronising the button forever.
    //
    // It also gets the NIGHT SCHEDULE right for free. At 23:30 the glass is dark with the
    // manual switch off; pressing this sends WAKE, which is what a human pointing at a dark
    // panel means. A toggle that flipped the manual SWITCH instead would send sleep, and
    // nothing visible would happen.
    let wasDark: boolean | null = null;
    if (path === '/panel/toggle') {
      wasDark = deps.driver.glassDark ? await deps.driver.glassDark() : null;
      // `glassDark()` returns null when it cannot tell - unreachable, or inside the skip
      // window a dead panel arms (D-132). Fall back to the supervisor's last published
      // verdict, which already holds the last real reading through a blip, and to "lit" if
      // even that says nothing. Guessing lit means the press sends SLEEP, which is the
      // recoverable direction: the busy rule still lights the panel for a call, and the next
      // press wakes it.
      if (wasDark === null) wasDark = deps.store.get().confirmedReason === 'asleep';
    }
    const sleep = path === '/panel/toggle' ? !wasDark : path === '/panel/sleep';

    let delivered = false;
    await enqueueWrite(async () => {
      try {
        delivered = await deps.driver.setPanelSleep!(sleep);
      } catch (err) {
        log(`[onair] panel ${sleep ? 'sleep' : 'wake'} failed: ${errorMessage(err)}`);
      }
    });
    // 200 EITHER WAY, and `delivered` carries the truth - the same shape as `confirmed` and
    // for the same reason (contract section 7). A 5xx here would tell the caller to retry a
    // command that may well have landed, and a Companion button that reports failure on a
    // command the panel took is worse than one that says "asked, ask the status".
    //
    // `delivered` is NOT "the glass went dark". The panel refuses a sleep while the row is
    // busy, and that answer arrives through `confirmedReason` on the next supervisor tick.
    sendJson(res, 200, { ok: true, delivered, asked: sleep ? 'sleep' : 'wake', wasDark });
    return;
  }

  // POST /cycle - one button that walks a RING of rows, wrapping (#93).
  //
  // Here rather than in the module, and for a sharper reason than D-134's. The module knows
  // `state` from a stream that is usually fresh, so "read it and advance" looks safe there -
  // but the whole point of this button is that a human jabs it three times to get from ON AIR
  // to RECORDING, and three presses land inside one round trip. All three would read the same
  // `state` and write the same successor. Computed INSIDE the write queue, each press sees the
  // one before it, which is the only place that is true.
  //
  // The ring is supplied by the caller, not derived from a flag on the row, because "which
  // rows do I cycle" is a property of the BUTTON: a deck can hold a two-row ring for a quick
  // toggle and a four-row ring beside it.
  if (path === '/cycle') {
    const ring = parseRing(url.searchParams.get('ring'), deps);
    if (ring.length === 0) {
      sendJson(res, 400, {
        error: 'ring names no row this server has',
        validStates: deps.store.getTable().ids(),
      });
      return;
    }
    const source = coerceSource(url.searchParams.get('source'));
    await enqueueWrite(() => {
      // The read is HERE, inside the queued job. Hoisting it out is the bug this route was
      // written to avoid, and it would look correct in every test that presses once.
      const from = deps.store.get().state;
      const at = ring.indexOf(from);
      // Not in the ring - `unknown` at boot, or a row somebody cycled past by other means.
      // The first entry is the answer rather than an error: a button that does nothing when
      // the state is NO DATA is a button that is dead exactly when it is wanted.
      const next = at === -1 ? ring[0]! : ring[(at + 1) % ring.length]!;
      return doWrite(deps, next, source, log);
    });
    broadcastAndSend(res, deps, hub, ws);
    return;
  }

  // POST /on | /off - they no longer NAME a state, they resolve through configuration.
  // "Fall back to the first row" is a bad rule when the first row is ON AIR, so an unset
  // shortcut is a 409 rather than a guess.
  const shortcuts = deps.config?.().shortcuts ?? deps.shortcuts ?? SEED_SHORTCUTS;
  const target = path === '/on' ? shortcuts.on : shortcuts.off;
  if (target === null || target === undefined) {
    sendJson(res, 409, { error: `no shortcut row is configured for ${path}` });
    return;
  }
  if (!checkState(res, deps, target)) return;
  const source = coerceSource(url.searchParams.get('source'));
  await enqueueWrite(() => doWrite(deps, target, source, log));
  broadcastAndSend(res, deps, hub, ws);
}

/**
 * THE PIN RULE stood at the door here, as `PIN_SOURCE` and `refuseWrite` - the settle-back
 * that drove the light to the held row and answered `403`/`409` with the status body merged
 * into the error. Retired with the rule itself (D-126). LAST WRITE WINS: a state route can
 * no longer refuse a write, so there is nothing to settle back to and no `human:hold` source
 * to write it under.
 *
 * Two consequences worth stating rather than leaving to be rediscovered. No state route
 * answers `403` any more - `403` is admin-only: factory reset without the admin password, and
 * restart, which gates on a `ServerDeps.token` that `app.ts` never supplies and is therefore
 * unconditional in the shipped service. And no 4xx body anywhere in this server carries state
 * fields now: this was the only place that merged one in, so every error body is `{error}`
 * plus at most one of three context fields - `validStates` on an unknown state id, `problems`
 * on a config document that failed validation, or the live `config` on a refused save.
 */

async function sendSaver(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  savers: SaverCatalog,
  id: string,
  preview: boolean,
): Promise<void> {
  // A panel asking about the file it already holds is answered without reading the file.
  const presented = req.headers['if-none-match'];
  if (!preview && presented !== undefined) {
    const held = await savers.find(id);
    if (held && presented === `"${held.etag}"`) {
      res.writeHead(304, { etag: presented }).end();
      return;
    }
  }
  const saver = await savers.open(id);
  if (saver === null || (preview && saver.preview === null)) {
    sendJson(res, 404, { error: saver === null ? `unknown screensaver '${id}'` : `'${id}' has no preview picture` });
    return;
  }
  const { bytes, entry } = saver;
  const body = preview ? saver.preview!.bytes
    : url.searchParams.get('part') === 'panel' ? bytes.subarray(0, entry.panelBytes)
    : bytes;
  res.writeHead(200, {
    'content-type': preview ? saver.preview!.type : 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
    ...(preview ? {} : { etag: `"${entry.etag}"` }),
  });
  res.end(body);
}

async function putSaver(req: IncomingMessage, res: ServerResponse, savers: SaverCatalog): Promise<void> {
  const bytes = await readBytes(req, MAX_SAVER_BYTES);
  if (bytes === null) {
    sendJson(res, 413, { error: 'the file is larger than 4 MB' });
    return;
  }
  try {
    sendJson(res, 200, await savers.put(bytes));
  } catch (err) {
    if (!(err instanceof SaverFileError)) throw err;
    sendJson(res, 400, { error: err.message });
  }
}

async function deleteSaver(res: ServerResponse, savers: SaverCatalog, id: string): Promise<void> {
  const result = await savers.remove(id);
  if (result === 'removed') sendJson(res, 200, { ok: true });
  else if (result === 'builtin') sendJson(res, 409, { error: `'${id}' is built in and cannot be deleted` });
  else sendJson(res, 404, { error: `unknown screensaver '${id}'` });
}

/**
 * The ring for `POST /cycle`: a comma-separated list of row ids, in the order to walk them.
 * Omitted means every row the table has except `unknown`, in `order`.
 *
 * IDS THIS SERVER DOES NOT HAVE ARE DROPPED, NOT REFUSED, and that is a deliberate softening
 * of D-34's accept-nothing rule for unknown ids. The difference is what the id is FOR: on a
 * state write it names the row to assert, so a typo that resolved would be a false state. Here
 * it names a stop on a route, and the caller is a Companion button whose options were frozen
 * the day somebody dragged it onto the deck. Delete a row from the table and every placed
 * cycle button would 400 forever - dead in exactly the way a physical button must not be. A
 * ring with a missing stop still cycles; only an EMPTY one is refused.
 *
 * Duplicates are kept. `a,b,a,c` is a legal route with two visits to `a`, and nothing about
 * advancing one step cares - though `indexOf` means a press at `a` always leaves from the
 * first of them.
 */
function parseRing(raw: string | null, deps: ServerDeps): string[] {
  const table = deps.store.getTable();
  if (raw === null || raw.trim() === '') return table.ids().filter((id) => id !== UNKNOWN_ID);
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '' && table.has(s));
}

/**
 * An unknown id is a `400` that LISTS the valid ids - never accept-and-fall-back. A typo
 * that resolved to something would eventually resolve to something calm, and that is the
 * invariant violation this system exists to prevent (D-34).
 */
function checkState(res: ServerResponse, deps: ServerDeps, id: string): boolean {
  const table = deps.store.getTable();
  if (table.has(id)) return true;
  sendJson(res, 400, { error: `unknown state '${id}'`, validStates: table.ids() });
  return false;
}

