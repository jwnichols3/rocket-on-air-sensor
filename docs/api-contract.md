# On-air API contract (v2)

The HTTP API on the receiver. The system's source of truth for presence state, and the
only coupling between this project and any client of it.

**This document is written to be implemented against by someone who is not reading our
source.** VCREC - the external detector (D-30) - is exactly that reader: this repo never
imports it, never names it in code, and never depends on its shape. Anything a client
needs to know has to be here.

Decisions: D-31..D-44 and D-126 in `GLOSSARY.md`. Design: `docs/superpowers/specs/2026-08-23-onair-v2-design.md`.

> **What changed from v1.** `level` and the three-rung ladder are gone, replaced by a
> user-editable **state table**. `onAir`, `POST /on`, `POST /off` and the five hardcoded
> rung routes are gone or redefined. `ONAIR_TOKEN` is now the **passphrase**. `source` has a
> required shape. **Presentation left the state payload** - `label`, `color` and `bgcolor`
> come from `GET /config/states`, not from a state change. Nothing in v1 is production
> (map #19), so this is a replacement, not a migration.

> **Removed 2026-08-29 (D-126).** The **pin** is gone, and four published things go with it:
> the `hold` field in the state object, the `hold` body field and the `?hold=` query
> parameters on the write routes, the `403` that a write route could return, and the `409`
> that carried a status body. There is no URL versioning here and no deprecation mechanism
> (§5), so a removal is written down rather than staged - this line is the whole of the
> notice. What replaces the rule is in §3; what happens to a client that still sends `hold`
> is in §5 under `PUT /state`.

---

## 1. The state table

Everything the light can say is a row in a user-editable table. A row:

| Field | Type | Rules |
|---|---|---|
| `id` | string | **Immutable.** `^[a-z0-9][a-z0-9-]{0,31}$`, unique. The only addressable handle - the one thing you ever name on the wire. |
| `label` | string | 1..64 chars. The human phrase every renderer draws. **Freely edited by the owner at any time.** Never a key. |
| `color` | string | `#rrggbb`, lowercase. Foreground/text colour. |
| `bgcolor` | string | `#rrggbb`, lowercase. Background colour. |
| `description` | string | 0..200 chars. A comment for humans. **Never load-bearing** - no client may key behaviour off it. |
| `busy` | boolean | Does this state mean the camera may be live. See §3 - this field carries the whole safety model. |
| `order` | integer | 0..999. Display sort hint. **Never on the wire as an address, never an index you can address by.** |

**Rules a client can rely on:**

- `id` never changes. If you store one, it stays valid until the row is deleted.
- `label`, `color`, `bgcolor`, `description`, `busy` and `order` may change under you at
  any time. They reach you **only** through `GET /config/states`, never on a state change.
  Cache them, and re-pull whenever `tableVersion` moves.
- Index/position is **not** an address. There is no "set option 3". Reordering rows is a
  cosmetic change and must never change what any client resolves to.
- **`unknown` always exists.** It cannot be deleted and its `busy` is always `true`.

### Seed table

Shipped defaults, and the owner's to change:

| `order` | `id` | `label` | `busy` | `bgcolor` | `color` |
|---|---|---|---|---|---|
| 0 | `available` | AVAILABLE | false | `#0b6e2e` | `#ffffff` |
| 1 | `on-air` | ON AIR | true | `#c1121f` | `#ffffff` |
| 2 | `interruptible` | INTERRUPTIBLE | false | `#e8a317` | `#1a1a1a` |
| 3 | `recording` | RECORDING | true | `#6a0dad` | `#ffffff` |
| 99 | `unknown` | NO DATA | true | `#1a1a1a` | `#ff00ff` |

There is **no `dnd`** and no ladder. `available < interruptible < dnd` does not exist.

---

## 2. The state object

One object, persisted atomically, restored on restart.

| Field | Type | Meaning |
|---|---|---|
| `state` | string | The row `id` currently asserted. **A reference to a row, not a copy of one.** |
| `busy` | boolean | `table[state].busy`. Carried because it is **semantics, not presentation** - see the rule below. |
| `intended` | `"on"` \| `"off"` | **Derived, read-only.** `busy ? "on" : "off"`. Writing it has no effect. Exists so a client that has never heard of a row invented tomorrow still does something correct. |
| `confirmed` | string \| `"unknown"` | The row `id` the light acknowledged, read back from the device itself. `unknown` when the light is unreachable, when the panel is not repainting, **or when the panel's glass is deliberately dark**. **Never guessed.** |
| `confirmedReason` | `"asleep"` \| `"not-repainting"` \| `"unreachable"` \| absent | **Why** `confirmed` is `unknown`, when the server knows. Absent whenever it does not - including when `confirmed` is a real row. See the rule below: **absent is not reassurance.** |
| `source` | string | Who wrote it. `kind:label` - see §4. |
| `updatedAt` | ISO 8601 | **Provenance.** Time of the last state write, refreshed by idempotent repeats. |
| `ageSeconds` | integer | **Provenance.** How long ago that write happened, computed at read time. |
| `tableVersion` | integer | The table version in force. Bumped on every config save. |
| `receiverInstanceId` | string | Opaque Receiver-lifetime identifier. Changes on restart; shared by every listener and status transport. Not persisted. |
| `statusSequence` | positive safe integer | Orders status observations within one Receiver instance. Advances when state, confirmation/reason, message, or table changes. Not persisted. |
| `stateResolvedFrom` | string \| absent | Present only when the live row was deleted and the state fell back to `unknown`. Names the dead `id`. |
| `message` | string \| `null` | Optional display message. Independent of state writes - a state write never touches it. |
| `calls` | array | Open **call claims**, `[]` when none (D-152). Each is `{ sensorId, source, since, lastReportAt }`. `since` and `lastReportAt` are facts; the server never branches on them. See §5c. |

### Ordering observations across transports

`receiverInstanceId` and `statusSequence` form one ordering token. The token is attached to
`GET /status`, state-write responses, SSE and WebSocket status snapshots, and the public
rendering view. Different listeners and transports reading the same state carry the same
token. Reads, heartbeats, and the passage of time do not advance it; `ageSeconds` may increase
while the sequence stays unchanged. Several mutations can happen before a client sees a
snapshot, so sequence numbers need not be consecutive.

Within the same instance, a lower sequence is an older observation and must not replace a
newer one. An equal sequence is a duplicate underlying observation, but a valid current
heartbeat can still refresh the client's contact clock. Confirmation can change without a
state write, so `updatedAt` alone is insufficient for ordering. The sequence is independent
of wall-clock corrections.

A restart creates a new opaque instance ID and starts a new counter. Never compare sequence
numbers across IDs, and never sort the IDs themselves. Clients must retain connection/request
generation fences while adopting a new instance: a delayed HTTP response from a retired
instance must not switch them back. Factory reset and configuration rebinding keep the
running instance ID and advance its sequence as observations change.

These fields are additive. Older renderers can ignore them; newer clients talking to an
older Receiver must retain their conservative unsequenced-response handling. They are not
written to the state file and do not change the last-write-wins rule.

> **A DARK PANEL IS NOT A FAULT, AND `confirmed` SAYS SO (#82/#83, 2026-08-30).**
>
> The panel can be scheduled to go black overnight. While it is dark, `confirmed` reads
> `unknown` and `confirmedReason` reads `asleep`.
>
> `unknown` is correct there and is not a hedge. `confirmed` means *the light acknowledged
> this, read back from the device*, and a panel showing nothing has acknowledged nothing.
> The old definition - unreachable **or** not repainting - was insufficient, because **a dark
> panel is still repainting**: the firmware's display loop keeps running with the backlight
> off, so the frame counter the server infers repainting from keeps advancing. Without this,
> the server reported a confirmation of pixels nobody could see.
>
> **What a client must do with it:**
>
> - **Do not escalate on `asleep`.** It is a healthy panel doing what it was told. A client
>   that alarms on it alarms for eight hours every night, and an alarm that fires nightly is
>   one the operator learns to ignore - which is worse than not having it.
> - **Do escalate on `not-repainting` and `unreachable`**, exactly as before.
> - **Treat an ABSENT `confirmedReason` as unexplained, never as fine.** The field is omitted
>   whenever the server cannot name a reason, including in the gap between a write and the
>   supervisor's next poll. Reading absence as reassurance is a false OK, which is the same
>   family of failure as a false OFF.
> - **Do not branch on `confirmed`'s value to detect this.** `unknown` is also a real row a
>   light can legitimately be displaying. `confirmedReason` is the only field that
>   distinguishes them, and it is the reason it exists.
>
> **The SETTING is not on the wire; the CONSEQUENCE is.** The night schedule itself - the
> times, the enable switch, the brightness - is device-local and configured on the panel's own
> page, following the precedent set for the other panel-local settings. Nothing about it
> appears in this API. But `confirmed` is already contract, so what sleeping DOES to
> `confirmed` is contract too. That distinction is the whole design: a client never learns
> when the panel sleeps, only that it currently is.
>
> **The `Frames` coupling, stated because it is load-bearing and was undocumented.** The
> server decides "is the panel repainting" by polling a counter the firmware increments on
> every display pass. That is an inference, not a report, and it has two consequences a future
> change can break silently: firmware that stops incrementing that counter makes every healthy
> panel read as frozen, and firmware that increments it while showing nothing makes a blank
> panel read as confirmed - which is exactly the bug this section was written for.

> **PRESENTATION TRAVELS WITH THE PROFILE, NOT WITH THE STATE.**
>
> `label`, `color` and `bgcolor` are **not** in this payload. A state change says only *which
> row* is now current; how that row looks is in the table, which a renderer fetches from
> `GET /config/states` on its own slow schedule. A state write happens many times an hour; the
> table changes a few times a year. Sending the second with the first would put configuration
> data on every state write and weld presentation into the state protocol permanently.
>
> `busy`, `intended` and `confirmed` **do** travel with the state, and the line is deliberate:
> they are **semantics**. `intended` is RFC 3863's carry-along - the basic status that lets a
> consumer which has never heard of a row still do something correct. Colour is not that; it is
> a look.
>
> The two `/public/*` endpoints are the one exception, and they are a **view**, not the state
> contract - see §5.

> **`updatedAt` AND `ageSeconds` ARE FACTS, NOT JUDGEMENTS.**
>
> There was a `stale` field here. It is **gone**, not renamed and not deprecated - a field
> still called `stale` beside the real thing is a decoy the next renderer keys on. Nothing on
> the wire tells you what an age *means*, because the server no longer decides: it reports
> when the state was written and leaves the conclusion to you. See the client contract in §3.

---

## 3. The safety model

The system exists to say whether a camera is live. One invariant governs everything:

> **False OFF is worse than false ON.** The light saying "not in a call" while Rocket is on
> camera is the failure to avoid.

With an unordered table there is no rank to encode that in, so it is stated directly, over
the `busy` flag.

### THE BUSY RULE

> **Absence of information never renders calm.**

That is the whole of it, and it is now a **rule about renderers**. It used to have a server
half - the server refused to assert a `busy: false` state once `ageSeconds > 90`, and let the
panel's own watchdog trip. That half is **gone**; what replaced it is below.

**The server latches. It does not decay.**

- While the service runs, **the state is the state**. `state`, `source`, `updatedAt` and
  `message` change only on an **explicit write**. No TTL, no decay, no auto-anything.
- **The server never asserts anything about time.** It reports `updatedAt` and `ageSeconds`
  as provenance and branches on neither. There is no server code path that reads a clock to
  decide what the state IS.
- The reason it can afford this: **the writer is responsible for making a write stick.** A
  detector writes, reads back to validate, and retries until confirmed or out of time. A lost
  write is therefore detected by the writer, not inferred by the server from silence - so
  silence means what a state machine says it means: nothing has changed.
- There is **no ~60 s heartbeat convention.** A client that writes state is *not* expected to
  re-send it on a timer. Re-send until the write is CONFIRMED, then stop.

### THE CLIENT CONTRACT

Every renderer **polls**, and decides for itself when it has lost the server. Three
conditions, not two:

1. **Reachable** - draw the current state, plainly.
2. **Unreachable, inside the grace window** - **keep drawing the last known state**, with a
   visible connection-lost mark: a band, a line of text, an icon. The renderer says what it
   last knew *and* that it is no longer being refreshed. It does not go blank and it does not
   go calm.
3. **Unreachable beyond the timeout and/or retry count** - **NO DATA**.

Both thresholds are measured from the **last successful contact with the server**, and are
**not chained off each other**: two independent numbers, one clock.

| Setting | Default | Meaning |
|---|---|---|
| poll interval | **1000 ms** (range 250..60000) | how often a renderer asks the server |
| connection lost after | **1 minute** | mark the display as no longer refreshing; state unchanged |
| no data after | **30 minutes** | give up on the state entirely -> NO DATA |
| dim after (panel backlight only) | **60 minutes** | drop the backlight to a readable dim (default 10%, never black); full again on the next answer (D-153) |

All three are **configuration, not constants**. The two thresholds are deliberately far
apart: a meeting runs about thirty minutes, so the state must survive a server outage for at
least that long or the panel goes dark mid-call - while the honesty about not being refreshed
costs nothing and should arrive immediately. There is no per-row branch: every state is
marked unrefreshed after a minute and every state persists for thirty.

**Fail CLOSED when you derive this.** Absent, malformed or unparseable input means *withhold
calm*, never *assume calm*. This is a measured incident, not a precaution: trusting a server
flag once drew a calm menu bar on 27-hour-old evidence.

**What this covers, and what it does not.** It covers server death, network partition and
renderer isolation - all three now produce a visible, escalating loss of confidence at the
renderer. It does **not** cover a dead **writer**: if the detector stops while the state reads
`available`, the server is healthy, every client polls happily, and every panel paints
confident green. That exposure is named rather than hidden, and the fix when it is wanted is
additive - the server reports one more *fact*, when the writer was last seen, and the client
decides what to do with it.

**Push is an optimisation, never a delivery guarantee.** On a state change the server emits
to connected clients and does not error if one misses it; a client that misses a push gets
the change on its **next poll**. Do not build correctness on the stream.

### LAST WRITE WINS

There was a **pin** here until 2026-08-29: a hold a `human:` source set on a state, which
refused automated writes until a human released it. It is gone (D-126). What stands in its
place is a positive rule rather than an absence, because an absence is not a contract - a
document that merely stops mentioning precedence is a document the next implementer puts
precedence back into.

> **Every write with a valid body is applied. No `source` outranks another, and no earlier
> write can block a later one.** A manual override is an ordinary state write; the detector's
> next write replaces it. There is no pin, no hold, no precedence, and no server-side memory
> of who wrote last beyond the `source` string itself.

That is the owner's working pattern turned into a guarantee: the detector drives the light, a
human overrides it mid-meeting, and when the meeting ends the detector's write wins and puts
the light back on its own.

**Do not read the removal as dropping a false-ON guard.** The escalation carve-out and the
"settles back" behaviour that used to be documented here were mitigations *of* the pin, not
protections the pin provided. A refusal drove the light back to the held row, so a detector
re-sending an escalation - which the client contract above requires it to do - was pushed off
it again, mid-call, with the camera live. Deleting the refusal path deletes that failure mode
rather than inheriting it.

**What is genuinely lost, named rather than hidden.** Pinned at a `busy: true` row, an
`auto:` write naming a calm row was refused and the light stayed ON. That was a real
false-OFF protection. It is narrow - it applied only while a human had explicitly pinned, and
only against a detector that was already wrong - and it is removed deliberately, not by
oversight. Since the detector is now the sole authority by design, a wrong detector is a
detector problem.

---

## 4. `source` is contract

Because the detector is external and we do not read its source, `source` is the only trace
it leaves here - so its shape is part of this contract, not an implementation detail.

```
source := kind ":" label
kind   := "auto" | "human"
label  := free text, 1..32 chars, for display only
```

- `auto:vcrec`, `auto:calendar-sync` - an automated writer.
- `human:menubar`, `human:ui`, `human:shortcut` - a person.

**`auto:` and `human:` no longer differ in authority. Nothing a `human:` source may do is
denied to an `auto:` source. The prefix is provenance** - it says who put the light where it
is, and no code path in the service branches on it.

**The rule is still split by route, so neither audience pays for the other's convenience:**

| Route | `source` | Missing or unprefixed |
|---|---|---|
| `PUT /state` - the canonical write, what an automated client uses | **required, prefixed** | `400` |
| `POST /state/{id}`, `/on`, `/off` - the curl and Shortcuts surface | optional | defaults to `human:anonymous` |

The split used to be justified as an authority boundary: an automated writer that forgot the
prefix would silently get human authority and break the owner's holds. That justification
died with the pin (§3), and the shape is kept for a plainer reason. `source` is the only
trace the external detector leaves here (D-30), it is what every renderer displays, and
relaxing the shape of a required field would be a breaking change to a client this repo
cannot edit, for nothing in return. Splitting by route still costs nothing: the route a robot
reaches for demands the prefix, the route a human reaches for does not. **If you are writing
an automated client, use `PUT /state` and send `auto:<yourname>`.**

The one legacy value mapped for continuity is the bare string `detector`, read as
`auto:detector` - **and that mapping lives only on the lenient routes.** It is part of
`coerceSource`, which is what `POST /state/{id}`, `/on` and `/off` call; `PUT /state` parses
strictly and never sees it. So `PUT /state` with `"source":"detector"` is a `400`, exactly
like any other unprefixed value. That is not an oversight: the mapping exists so a v1 client
still *heartbeating* `?source=detector` at the convenience surface keeps reading as a machine,
and an automated client writing the canonical route should be sending `auto:detector` itself.

---

## 5. Endpoints

No URL versioning. All responses are JSON except `/display` and the admin bundle.

### `GET /status`

The full state object from §2.

```json
{
  "state": "on-air",
  "busy": true,
  "intended": "on",
  "confirmed": "on-air",
  "source": "auto:vcrec",
  "updatedAt": "2026-08-23T21:04:00Z",
  "ageSeconds": 12,
  "tableVersion": 7,
  "message": null
}
```

### `PUT /state`

The canonical write. Idempotent - repeating the same body just refreshes `updatedAt`.

```json
{ "state": "on-air", "source": "auto:vcrec" }
```

| Field | Required | Notes |
|---|---|---|
| `state` | yes | A row `id` that exists in the current table. |
| `source` | **yes** | Must carry a valid `auto:` or `human:` prefix. `400` otherwise - see §4. |

**A `hold` key in the body is accepted and ignored**, whatever its value, and so are the
`?hold=1` / `?hold=0` query parameters on the convenience routes. They were the pin's
controls and the pin is gone (§3, D-126). They are ignored rather than rejected on purpose: a
rejected body means the state write is **discarded**, so refusing a request because it
mentions a retired field would leave the light asserting the old state - a false OFF
manufactured by a field name, on a client we cannot edit in lockstep. **A retired rider must
never veto a state assertion.** Any other unrecognised top-level key is ignored the same way;
this route reads `state` and `source` and nothing else. That is not accept-and-fall-back: the
`state` value itself is still validated loudly, below.

Errors:

- unknown `state` -> `400 {"error":"unknown state 'x'","validStates":["available","on-air",...]}`.
  **Never accept-and-fall-back** - a typo must not render calm.
- missing `state` -> `400`.
- missing or unprefixed `source` -> `400 {"error":"source must be prefixed auto: or human:"}`.
- a body that is not JSON, or over 16 KB -> `400 {"error":"malformed JSON body: ..."}`. The
  size limit fails the read inside the same `try`, so it is a `400` and not a `413`.

**Those four, plus the `401` every gated route can answer, are the 4xx errors this route can
produce.** It cannot answer `403` and it cannot answer `409`: no write is refused any more.

It can still answer `500`. The write persists the new state to the state file before the
light is touched, and a persist that throws - a read-only directory, a full disk, a
`state.json` whose parent has gone away - propagates to the catch-all and becomes
`500 {"error":"internal error: ..."}`. That is not a refused write and it is not the light
failing (§7); it is the server failing to record a write it has *already applied in memory*.
Retry once with backoff, and read `GET /status` before assuming the state did not move.

Response: `200` with the same body as `GET /status`, after the write and the light attempt.

### `POST /state/{id}`

No-body convenience for `curl`, phone Shortcuts and Companion. Sets that row.
`?source=<kind:label>` as a query parameter. `?hold=1` and `?hold=0` are still accepted and
ignored, for the reason given under `PUT /state`. Response identical to `PUT /state`.

**On this route `source` is optional and defaults to `human:anonymous`**, unlike `PUT /state`.
That asymmetry is deliberate - see §4.

### `POST /on` / `POST /off`

Retained, but they no longer name a state - **they resolve through configuration.**
`shortcuts.on` and `shortcuts.off` in the config store each name a row `id` (seeded
`on-air` and `available`). If either is unset, that route returns
`409 {"error":"no shortcut row is configured for /on"}`.

They are explicit rather than derived on purpose. "Fall back to the first row" is a bad
rule when the first row is ON AIR.

> `onAir`, `POST /available`, `POST /interruptible` and `POST /dnd` are **gone.** Use
> `POST /state/{id}`.

### `POST /cycle`

**One deck key for the whole table.** Advances the current state one stop around a ring of
rows and wraps at the end, so a Stream Deck can carry one key that is pressed repeatedly
until the wanted row comes up, instead of one key per row.

```
POST /cycle?ring=available,on-air,interruptible,recording&source=companion
```

`?ring=` is a comma-separated list of row ids **in the order to walk them**. Omitted, it is
every row the table has except `unknown`, in `order`. `?source=` is optional and lenient,
exactly as on `POST /state/{id}`. The response is the full `GET /status` body, identical to
every other state write.

**The successor is computed by the server, inside the write queue, and this is the point of
the route rather than an implementation detail.** A client that reads `state` and writes its
own successor is correct for one press and wrong for two: the second press starts before the
first one's answer arrives, reads the same `state`, and writes the same row. Three fast jabs
would advance one stop. There is no way for a client to fix this on its own, which is why the
ring travels and the arithmetic does not.

Two boundaries, both deliberate:

- **A current state the ring does not name goes to the first entry.** `unknown` at boot is the
  ordinary case. An error here would leave the button dead exactly when it is most wanted.
- **Ring entries this server does not have are dropped, not refused.** This softens §6's
  never-accept-an-unknown-id rule, and only here: on a state write an id names the row to
  assert, so a typo that resolved would be a false state; on this route it names a stop on a
  route. A placed Companion button freezes its ring the day it is dragged onto the deck, so a
  deleted row would otherwise brick every button naming it, forever. A ring with a missing
  stop still cycles. **Only a ring with no valid entry at all is refused**, with
  `400 {"error":"ring names no row this server has","validStates":[...]}`.

### `GET /config/states`

The state table, for renderers and for Companion preset generation. **Passphrase-gated.**
Self-describing so a client can ask what states exist rather than being compiled with them.

```json
{
  "version": 7,
  "updatedAt": "2026-08-23T20:11:04Z",
  "states": [
    { "id":"available", "label":"AVAILABLE", "color":"#ffffff", "bgcolor":"#0b6e2e",
      "busy":false, "order":0, "description":"Free to interrupt. Knock and come in." }
  ]
}
```

Send `If-None-Match: "<version>"` to get a `304` when nothing has changed. The ESP32 polls
this every 300 s, on boot, immediately after being handed an `id` it does not know, and
immediately when it notices `tableVersion` has moved (see below). It also retries every 15 s
until its **first** successful pull and then stops - a board that boots while the server is
down would otherwise sit on `NO CONFIG` for up to five minutes after the server returns.

**The version nudge.** Polling alone would leave a colour edit up to 5 minutes from the panel,
which feels broken when you just made it in the admin UI. So the server also writes the current
`tableVersion` to a small entity on the device. A device seeing a version it does not hold
re-pulls at once. This is a *trigger* for a pull, not a push of the table - the server still
sends no configuration on the state path, and still keeps no device registry beyond the one
host it already writes to.

The nudge fires when the table is saved, and again on the supervisor's poll if that first
attempt did not land. **It does NOT ride along with a state write** (changed 2026-08-30,
D-130): against an unreachable device it was two seconds of every write's latency, for
something advisory that the device re-pulls on its own interval anyway. The consequence is
that a table edit made while the panel is unreachable reaches it at worst one supervisor poll
later than it used to, instead of waiting for the next state write. Nothing on this API's
surface changes.

### `GET /config/savers`

The screensavers a panel can play. **Passphrase-gated.** One screensaver is one `.onsaver`
file; the byte format is `screensavers/FORMAT.md`.

```json
{
  "savers": [
    { "id":"village", "name":"Snowy village", "theme":"Christmas",
      "description":"Snow over lit windows.", "etag":"9f2c4b7a10d3e865",
      "panelBytes":1204480, "builtin":true }
  ]
}
```

Sorted by `theme`, then `name`. `etag` identifies the file's content: a panel holding the same
`id` with another `etag` holds an old copy. `panelBytes` is how much of the file the panel
downloads. The response has its own `ETag`; send it as `If-None-Match` to get a `304` while
nothing has changed.

The list merges two folders: the built-ins in the repo (`screensavers/built/`) and the uploads
in `savers/` beside the config file. **An upload with a built-in's id replaces it** and reports
`builtin: false`. Both folders are read on each request, so a file copied in by hand appears
without a restart. A file that fails validation is left out and logged once.

**Which screensaver shows, and when, is not here.** That is set on the panel's own page, like
the night schedule.

### `GET /config/savers/{id}/file` and `GET /config/savers/{id}/preview`

**Passphrase-gated.** `404` for an unknown id.

- `/file` is the raw file as `application/octet-stream`, with `Content-Length` and
  `ETag: "<etag>"` from the catalog. `If-None-Match` gives a `304`. `?part=panel` sends only the
  first `panelBytes` bytes, which leaves out the name, description and preview. The `ETag` still
  identifies the whole file.
- `/preview` is the embedded picture, `image/jpeg` or `image/png`. `404` when the file has none.

## 5c. Call claims - `PUT /calls/{sensorId}`, `DELETE /calls/{sensorId}`

Added 2026-11-01 (issue 103, D-152). **This is how a call detector should write.** Several
detectors - one per Mac - can report the same call, and the light stays ON AIR until the last
one has left. No single detector can enforce that, because none of them can see the others, so
the Receiver holds the set.

```
PUT /calls/studio-mac
{ "inCall": true, "source": "auto:call-detector-studio" }
```

| Field | Required | Notes |
|---|---|---|
| `sensorId` (path) | yes | `^[a-z0-9][a-z0-9-]{0,31}$`. Generated once per install, never changed. |
| `inCall` | yes | Boolean. The detector's **whole truth**, not a delta. A repeat is idempotent. |
| `source` | yes | Prefixed, exactly as on `PUT /state` (§4). |

Passphrase-gated. Response: `200` with the `GET /status` body, whose `calls` array lets the
detector confirm its own claim from the same answer (D-90).

**What a report does to the state.** Computed inside the write queue, so two reports arriving
together are applied in order and exactly one of them sees the empty set:

| Claims before | Report | State write |
|---|---|---|
| none | `inCall: true` | `shortcuts.on` (seeded `on-air`), **unless the current state is already `busy`** |
| one or more | `inCall: true` | none |
| two or more | `inCall: false` | none - **the multi-Mac rule** |
| one | `inCall: false` | `shortcuts.off` (seeded `available`), **only if the call mechanism wrote the current state** |
| any | `inCall: false` from a sensor with no claim | none |

"The call mechanism wrote the current state" is true from the first claim's write until any
other state write, through any route, from any source. So a row a person sets during a call
(`interruptible`, `recording`) survives the end of the call, and so does a busy row that was
already showing when the call began. The rows are the same configuration `/on` and `/off`
resolve through. If the row named is unset or no longer in the table, the claim is still
recorded and the state is left alone - never guessed at (§6).

**`PUT /state` is unchanged and still last-write-wins (§3).** Claims add no precedence and veto
nothing. But a detector that writes `available` through `PUT /state` when its call ends
bypasses the claim set and turns the light calm while another Mac is still in the call. **A
call detector must use this route, not `PUT /state`.**

**Stale claims are cleared by their owner, never by age** (D-152, D-91). The server keeps no
lease and no timer. A detector reports its whole truth at launch, at wake, when its network
returns and when it goes to sleep. A Mac that vanishes mid-call leaves its claim, and the light,
ON - a false ON, the lesser failure - until it reports again or a person clears it with:

```
DELETE /calls/{sensorId}?source=human:admin
```

`DELETE` follows the same table as `inCall: false`. Claims persist across a restart, and
`GET /admin/health` lists them. Factory reset clears them.

Errors: `400` for a bad `sensorId`, a non-boolean `inCall`, a missing or unprefixed `source`, or
a body that is not JSON. Plus the `401` every gated route can answer.

## 5b. Darkening the panel - `POST /panel/sleep`, `POST /panel/wake`, `POST /panel/toggle`

Added 2026-08-30 (#91, D-133); the toggle 2026-08-30 (#92, D-134). Gated by the passphrase,
like every other write to the light.

```
POST /panel/sleep   ->  200 {"ok":true,"delivered":true,"asked":"sleep","wasDark":null}
POST /panel/wake    ->  200 {"ok":true,"delivered":true,"asked":"wake","wasDark":null}
POST /panel/toggle  ->  200 {"ok":true,"delivered":true,"asked":"wake","wasDark":true}
```

**`asked` is the answer to what the toggle decided**, and it is why the field exists on all
three. A caller that presses the toggle does not know in advance which command it will send;
`asked` tells it, after the fact, which one it sent.

**`wasDark` is the reading the toggle took, and it is `null` on the other two** - they never
ask the glass anything, and reporting `false` there would be a measurement nobody made.

**The SCHEDULE is not on this API; the OVERRIDE is.** The panel darkens itself on a nightly
schedule, and the times, the enable switch and the brightness are device-local settings on the
panel's own page - they appear nowhere here, and that is D-111's rule, unchanged. What these
two routes carry is the manual override, and the reason it earned wire surface where the
schedule did not is simply that the thing pressing it is a button in another room.

**`delivered` is not "the glass went dark".** It says only that the command reached the
device. It is the same shape as `confirmed`, for the same reason: an unreachable panel is
answered `200` with `delivered:false` rather than a `5xx`, because a `5xx` tells a caller to
retry a command that may well have landed.

**To learn what actually happened, read `confirmedReason`** on the next `GET /status`. A panel
that is dark - by the schedule or by this route, they are the same darkness - reports
`confirmed: "unknown"` with `confirmedReason: "asleep"`. See section 2.

### The three ways a manual sleep ends

A client that presses sleep should not assume the panel is now asleep, and should not assume
it stays that way:

1. **`POST /panel/wake`.**
2. **The scheduled wake time.** A manual sleep is cleared when the panel's clock reaches its
   configured wake minute, so it can never survive into a working day because nobody pressed
   wake. A panel that has never had a clock cannot do this, and keeps the sleep until woken.
3. **A human state CHANGE, if the panel is asleep when it arrives** (#93, D-137). A person
   who darkened the glass and then pressed AVAILABLE means to see AVAILABLE. Three gates, and
   all three are load-bearing: the write must be `human:` (an `auto:` heartbeat from the
   detector must not end a manual sleep), it must CHANGE the row (a re-assert of the row
   already held is not a decision), and the server must already believe the glass is dark
   (waking unconditionally would put a second device write on every human press). The wake is
   sent *after* the state write lands, so the panel comes back showing the new row rather than
   flashing the old one.

**A busy row is NOT one of the ways.** The panel refuses to *darken* while the current row is
busy, however it was asked - a dark panel during a live call is a false OFF, the failure this
whole system exists to prevent (D-6, D-63) - but the switch stays on. The sleep is *pending*,
and it takes effect the moment the row stops being busy. So `delivered:true` with the panel
still lit is a correct and expected outcome, not an error; and pressing sleep during a call
darkens the panel later, when the call ends. The panel says so itself: its `Night` sensor
reads `lit (sleep pending - busy or no data)`. Ending the call with a human state change is
what clears it, by (3).

### The toggle asks the glass; it does not remember (#92, D-134)

`POST /panel/toggle` reads the panel's glass and sends the opposite: dark becomes wake, lit
becomes sleep. It keeps no state between presses, and that is the whole design.

A toggle that tracked its own presses would desynchronise on the first refusal in (3) above -
press during a call, the panel stays lit, and the button now believes it is asleep, so the
next press sends wake at a panel nobody ever darkened. Reading the glass makes a refused sleep
a no-op that leaves the next press still meaning sleep.

It also gets the *schedule* right without knowing anything about it. At 23:30 the glass is
dark with the manual switch off; the toggle sends **wake**, which is what a human pointing at
a dark panel means. A toggle that flipped the manual switch instead would send sleep, and
nothing visible would happen.

**When the glass cannot be read, the toggle assumes LIT and sends sleep.** That is the
recoverable direction: the busy rule in (3) still lights the panel for a call, and one more
press wakes it. Assuming dark would send wake at a panel already lit, which presents as a
dead button. The fallback is the server's last published `confirmedReason` first, and only
then this default.

**Sleeping is not a state write.** `state`, `source` and `updatedAt` are untouched by these
routes. The light still holds whatever row it was asserting; it is simply not showing it.

### Driving the ESP32 (measured, 2026-08-24)

Not part of this API - this is the *server's* client relationship with the device - but
recorded here because it is the one place a reader will look.

- `POST http://<device>/text/PresenceKey/set?value=<id>` writes; `GET .../text/PresenceKey`
  reads back.
- **A POST with no `Content-Length` gets `411`.** `esp_http_server` requires the header even
  for an empty body. Node's `fetch` sends `Content-Length: 0` automatically; `curl -X POST`
  does not, so use `curl -d ''`. This is not new and not specific to `text` - the older
  `select` endpoint behaves identically. It looks like a broken endpoint and is not one.
- **An invalid value returns `200` and is silently dropped**, leaving the previous state in
  place. Measured for both over-length and empty writes. **Read-back after a write is
  mandatory**; the write's status code tells you nothing.
- **`mode: password` does NOT keep a value out of the device's API.** It masks the `state`
  field and writes the raw string to `value`, on every `GET` and every SSE event:
  `{"id":"text/X","value":"<the real secret>","state":"********"}`. Unconditional -
  `web_server.cpp:1421` picks the masked `state`, then `set_json_value` assigns `value`
  regardless. **D-38 asserted the opposite and was wrong** (corrected in D-55). A credential
  on the device must not live in a `text` entity's value at all; the panel keeps the server
  passphrase in a preference blob and its `ServerPassphrase` entity is write-only, reading
  back a constant. Measured 2026-08-25.
- **A misspelt entity gets a `404`; a missing *component* gets no reply at all.**
  `GET /text/Nope` is a clean `404`, because the `text` handler exists and rejects the name.
  `GET /select/Presence` on current firmware yields an *empty reply* (curl exit 52) - the
  `select` component is no longer compiled in, so nothing is registered for that URI prefix.
  A dropped connection here is a stale client, not a broken device. Measured 2026-08-24.

### `GET /public/status` and `GET /public/events`

**Unauthenticated**, deliberately thin, and **the one place the current row is served
already resolved for rendering.**

```json
{ "state":"on-air", "label":"ON AIR", "color":"#ffffff", "bgcolor":"#c1121f",
  "busy":true, "message":null, "ageSeconds":12, "tableVersion":7 }
```

`message` is here for the reason D-9 forces it to be: a message may never replace or obscure
the state word, but `/display` is served unauthenticated and so cannot read the gated stream,
which leaves this as the only way the text reaches the page. It discloses nothing the panel on
the wall is not already showing. Those eight keys are the whole payload.

`GET /public/events` is the same payload as an unauthenticated SSE stream, with the same
connect/change/15s-keep-alive behaviour as `GET /events`. It exists because `/display` and the
landing page are served unauthenticated and therefore cannot read the gated stream.

**Why these carry colour when `GET /status` does not.** They serve two browser pages that hold
no state table and should not fetch one - the whole point of `/display` is that it is a dumb
page you can point a kiosk at. So the server resolves the row for them. That is a **rendering
view of the state**, not the state contract, and no machine client should read it: it has no
`source`, no `confirmed`, and it is free to change shape to suit the two pages.

**A renderer that holds a table must not use these.** The ESP32, Companion and any other
client take the state key from the gated endpoints and the look from `GET /config/states`.

No passphrase, no config, no `source`, no device information. This does disclose
presence to anyone on the LAN; that is accepted (D-27, D-35).

### `PUT /message` / `DELETE /message`

Set or clear the message shown by `/display`. `PUT` body `{"text":"BE QUIET"}` - non-empty,
max 200 chars. `DELETE` is idempotent. Both return the `GET /status` body. The message
persists across restarts, and state writes never modify it.

**A message may never replace the state word or the state colour on any renderer.** It is
always subordinate.

### `GET /events`

Server-sent events. A `status` event with the full status JSON on connect, another on every
successful write, and a keep-alive `status` event every 15 s per connection - a real event,
so a client can detect a dead stream. `ageSeconds` is computed at send time.

A `tableVersion` change also emits a `status` event, so a live client learns the table moved.

### `GET /events/ws`

WebSocket status stream, server-push-only. Hand-rolled, minimal - not a general-purpose
WebSocket server. Same payload, heartbeat and auth semantics as `GET /events`. Accepts
`?passphrase=` on the upgrade.

Inbound frames are ignored except `ping` (answered with `pong`) and `close` (answered with
`close`). Other frames are parsed but discarded, so the frame stream never desyncs.

Intended for Bitfocus Companion's `generic-websocket` module - see `docs/companion-setup.md`.
**A JSON-path feedback on `intended == "on"` keeps working under an arbitrary state table**;
anything keyed to ladder rungs does not.

### `GET /display`

A self-contained HTML tally page for kiosk use. Renders the current row's `label` on its
`bgcolor` in its `color`, live via `/public/events`. It implements the §3 client contract:
a connection-lost mark once contact lapses, the last known state held behind it, and NO DATA
once the second threshold passes. A client-side watchdog fires on silence even with no socket
error. Unauthenticated.

### `GET /admin/*`

The admin surface. Session-token gated, never passphrase-gated. Specified in the design doc
(§ Auth and § Config store), not here - it is the owner's console, not a client contract.

`GET /admin/health` distinguishes a responding service from a ready primary panel. HTTP
200 means the service answered. The additive `primary` object has `id` (or `null`), `ready`,
and `status`: `not-configured`, `unreachable`, `asleep`, `unconfirmed`, or `ready`.
`ready` is true for `ready` and `asleep`, because intentional darkness is healthy.
An unavailable secondary does not make the primary unready.

The additive `build` object identifies the running build with `version`, `commit`, `dirty`,
and `builtAt`. These values are stamped at build time and loaded once at process startup.
Missing provenance is `null`; the service never substitutes the checkout's current revision
for an unknown running build.

Configuration saves and factory reset serialize with state writes. A save's version
comparison occurs inside that operation, so two editors sharing a base cannot both win.
A failed listener rebind restores the previous configuration without applying the proposed
device targets, state table, or session invalidation.

One field of `GET /admin/config` is worth stating here, because it is about the wire and not
about the console:

```json
{
  "config": { "...": "the document" },
  "env": {
    "overrides": [{ "key": "light.host", "variable": "ONAIR_LIGHT_HOST" }],
    "effective": { "host": "10.42.12.77", "entity": "PresenceKey" }
  }
}
```

`env.overrides` names the config keys the **environment overlay is currently outranking**, and
the variable doing it. **Names only, never values** - `ONAIR_LIGHT_PASS` is a device credential
and a list of names serves every caller while a list of values serves none (D-79).

When the data passphrase is overridden, this list also includes `auth.passphrase` and the
winning variable, `ONAIR_PASSPHRASE` or `ONAIR_TOKEN`. The effective credential is not
returned. `config.auth.passphrase` remains the persisted document value, which is inactive
while the override is set.

`env.effective` carries the device settings **actually in force** - the overlay over the
document, the same resolution `makeDriver` uses. A consumer that wants to reach the panel must
use `env.effective.host` and not `config.light.host`, which may not be the box the service is
driving.

`effective` carries **`host` and `entity` only**. `username` and `password` are a device
credential and are never reported as effective values; an overridden credential is named in
`overrides` and nothing more, which is enough to say where it is set.

**`config.light` is a read-only PROJECTION of the primary device (D-147).** The document's
truth is `config.devices`, a list of rows; `light` is recomputed from whichever row is
`primary` on every save. Two consequences worth stating on the wire:

- `env.overrides` and `env.effective` describe **the primary row only**. `ONAIR_LIGHT_HOST`
  is D-14's escape hatch for pointing a box at a different light over SSH, and "the light"
  there has always meant the one that matters. Secondary devices are document-only.
- A `PUT /admin/config` whose `light` **contradicts** its own non-empty `devices` is refused
  with a `400` naming the offending fields. It is not resolved either way. Since this route
  now returns `devices`, a client that fetched the document, edited `light` and put it back
  would otherwise get a `200` and no change - and a save that reports success and changes
  nothing is the failure this project keeps being bitten by. Edit `devices`, or omit `light`
  and let it be recomputed.

### `PUT /admin/savers` and `DELETE /admin/savers/{id}`

`PUT /admin/savers` takes one `.onsaver` file as the raw body. The id comes from the file, so an
upload replaces an earlier upload with the same id. `200` with the catalog entry; `400` with the
reason when the file is not usable; `413` when it is larger than 4 MB. Nothing is stored unless
the answer is `200`.

`DELETE /admin/savers/{id}` removes an upload: `200 {"ok":true}`. If the upload had replaced a
built-in, the built-in is back in the catalog. `404` for an unknown id, `409` for a built-in.

### `GET /admin/health` and the device list

`GET /admin/health` carries a `devices` array, because reachability is exposed nowhere else:

```json
{
  "uptime": 1234.5, "pid": 501, "port": 8484, "stateFileWritable": true,
  "devices": [
    { "id": "crow", "label": "CrowPanel", "host": "10.42.14.239", "primary": true,
      "enabled": true, "reachable": true, "lastOkAt": "2026-09-03T16:35:29Z", "lastError": null },
    { "id": "elegoo", "label": "Elegoo", "host": "10.42.12.77", "primary": false,
      "enabled": true, "reachable": false, "lastOkAt": null,
      "lastError": "asked for \"on-air\", device reported \"unknown\"" }
  ]
}
```

**`confirmed` still describes the PRIMARY panel and only the primary** (D-87). That is the
whole reason this array exists: without it no surface could learn that a secondary had gone
away, and a console listing two panels with no way to say which one is dead is a console that
lies (#59).

**`reachable: null` means nobody asked**, and is not a hedge. A device that is `enabled: false`
or has no address is still **listed** - the operator put it there - and makes no claim. As
everywhere else in this API, an absence of evidence is reported as an absence of evidence.

**A dead secondary is not a failed write.** It never changes a `2xx`, never changes
`confirmed`, and is not a fault: an absent bench board is a normal condition (D-87).

---

## 6. Lifecycle: what happens when the table changes under you

The owner can, at any moment, change the vocabulary three other parts are speaking. Where
that is caught:

| Event | What a client sees |
|---|---|
| A row is renamed (`label` changed) | Nothing breaks. The `id` you hold is still valid. The new label reaches you on your next `GET /config/states`, **never on a state change** - `label` is not in the status payload at all (§2). |
| Rows are reordered | Nothing. `order` is cosmetic and is not an address. |
| A row you are not using is deleted | Nothing. |
| **The live row is deleted** | State resolves to `unknown` - **conspicuous, never calm** - and `GET /status` gains `stateResolvedFrom: "<dead-id>"`. |
| **You write an `id` that no longer exists** | `400`, listing the valid ids. Loud, never silent. |
| **A renderer is handed an `id` it does not know** | It must draw the `unknown` appearance. **It must never silently drop it** - a state that degrades to nothing looks exactly like a calm one. |

`tableVersion` in `GET /status` tells you which table was in force. Old versions are not
retained; there is no history store in this system yet.

---

## 7. Light failures are not write failures

A write always succeeds if the body is valid **and the state file can be written**. The state
is updated and persisted even when the light is unreachable; the failure surfaces as
`confirmed: "unknown"`. Clients that care check `confirmed`, not the status code.

The one exception is worth stating plainly, because it is the only way a valid body does not
get a `200`: the in-memory write happens *before* the persist, so a persist that throws
answers `500` with the new state already live and un-persisted (§5, `PUT /state`). The light
is not the failure mode there - the disk is.

---

## 8. Auth

Two credentials, two audiences, and **neither is accepted on the other's routes.**

**The passphrase** is the machine credential. It gates `GET /status`, `PUT /state`,
`POST /state/{id}`, `/on`, `/off`, `/message`, `/events`, `/events/ws`,
`/config/states` and `/config/savers` with the two routes under it.

- `Authorization: Bearer <passphrase>` on anything that can send a header.
- `?passphrase=<passphrase>` where one cannot: `EventSource`, the WebSocket upgrade, a
  remote kiosk navigation. `?token=` is accepted as a deprecated alias.
- After a rotation, **the previous passphrase keeps working for 60 minutes**, so a client
  that has not been updated yet degrades on a schedule rather than instantly.
- A configured `ONAIR_PASSPHRASE` overrides the document; legacy `ONAIR_TOKEN` is used when
  the newer variable is absent. This override survives config saves and factory reset,
  is never copied into the document, and does not accept the document's current or previous
  credential. Without an override, the document's rotation grace period applies normally.
- An empty configured passphrase is a startup error, never bypassable auth.

**Admin credentials** (user + password) gate only `/admin/*`, via a session bearer token
from `POST /admin/session`. No cookie is issued - a header cannot be forged cross-origin
without a preflight, so CSRF on admin routes is structurally impossible while the write
routes above stay deliberately CORS-simple.

**The local waiver (D-24).** The passphrase and the admin login are both waived when, and
only when, the connection is from loopback **and** `Host` names a loopback name on our port
**and** `Origin` is absent or exactly one of ours - **and never** when `Sec-Fetch-Site` is
present and is anything other than `same-origin` or `none`. `remoteAddress` alone is not
enough: a page served from another address can perform a CORS-simple `POST` against a
loopback port and the server sees `remote: 127.0.0.1`. Measured, both attacks, both now
regression tests.

`POST /admin/factory-reset` always requires the admin password, from any origin, including
loopback.

**Unauthenticated:** `GET /public/status`, `GET /public/events`, `GET /display`, and the admin UI's static bundle
(byte-identical for every caller, and it renders no data of its own).

**Device auth is separate and always has been.** The service authenticates *to* the ESP32
with HTTP basic auth (D-17). That credential is never the passphrase.

---

## 9. Errors

Shape: `{"error": "<human-readable message>"}`, plus context fields where they help
(`validStates` on an unknown state).

| Status | When |
|---|---|
| `400` | Malformed JSON; missing `state`; unknown `state` id; invalid `source` shape; a screensaver file that is not usable |
| `401` | Passphrase or admin session absent/wrong |
| `403` | `POST /admin/restart`, which in the shipped service is **unconditional** (the route requires `ServerDeps.token`, which `app.ts` never supplies; configuring the passphrase does not satisfy it); `POST /admin/factory-reset` without the admin password |
| `404` | Unknown path; unknown screensaver id |
| `405` | Known path, wrong method |
| `409` | A config save whose `version` is stale; a config save that failed to write for a reason other than disk-full; a rebind that failed and was rolled back; `POST /on` or `/off` with no shortcut row configured; deleting a built-in screensaver |
| `413` | A screensaver upload larger than 4 MB |
| `500` | Anything that throws out of a route and reaches the catch-all - in practice a state or message write whose persist to the state file failed. The in-memory state has already moved (§7). |
| `507` | A config save that could not be written to disk. The running config is untouched. |

**`403` is admin-only.** No state-write route can produce one; both causes are on the admin
surface. It is never retryable - the next identical request fails identically.

**No error response carries a status object.** The extra fields an error body can carry are
exactly three, and none is state: `validStates` on an unknown state id, `problems` on a config
document that failed validation (`400 {"error":"invalid config","problems":[...]}`), and the
live `config` document on a config save that was refused or failed. Until 2026-08-29 the pin's
refusal merged the whole state object into a `409` and into a `403`, and a `409` from a write
route meant *the system working, read it and carry on*. That response is gone with the pin
(D-126). A `409` now always means a person has to change something - an unset shortcut row,
a config document someone else moved underneath you, or a built-in screensaver that cannot be
deleted - so **surface it and do not retry
it**. A client that reads `.state` off a `409` gets `undefined`, always.

---

## 10. Network

- Default port `8484`. Configurable in the admin UI and by `ONAIR_PORT` in the real
  environment.
- **Loopback is always bound**, and is not a user choice. The bind setting chooses what
  *else* is bound: `all` (default), `loopback`, or `iface:<name>`.
- The interface **name** is stored and re-resolved at every startup. A stored address goes
  stale, and a stale address is a hard startup failure under a `KeepAlive` supervisor.
- A port or bind change **rebinds in place** - no process exit, no supervisor involvement -
  and **rolls back to the previous binding** if the new one fails.
- LAN-only exposure plus the passphrase is the security model. Nothing here is designed to
  face the internet.
