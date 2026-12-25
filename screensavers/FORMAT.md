# The screensaver file (`.onsaver`), version 1

One file is one screensaver. It holds what the panel draws, a preview picture and a name.
The Receiver stores the file and serves it; the panel downloads it into PSRAM and plays it.
Adding a screensaver never needs a reflash.

`lib/pack.mjs` is the only writer. Readers: `firmware/configs/onair_saver_engine.h` (the
panel) and `server/src/savers.ts` (the Receiver, header and metadata only).

All numbers are little-endian. Colours are RGB565. The canvas is always 800x480.

## Header, 96 bytes

| Offset | Type | Field |
|---|---|---|
| 0 | 4 bytes | `OASV` |
| 4 | u16 | format version, 1 |
| 6 | u16 | header bytes, 96 |
| 8, 10 | u16, u16 | width 800, height 480 |
| 12 | u8 | frames per second, 5-30 |
| 13 | u8 | overlay text align: 0 left, 1 centre, 2 right |
| 14 | u16 | asset count, up to 64 |
| 16 | u16 | layer count, up to 32 |
| 18 | u16 | background asset index, or 0xFFFF for a gradient |
| 20, 22 | u16, u16 | gradient top and bottom colour |
| 24, 26 | i16, i16 | overlay text anchor: x at the alignment edge, y at the block's middle |
| 28 | u16 | overlay text colour |
| 30 | u8 | overlay shadow strength, 0-255 |
| 32 | u32 | `panelBytes`: everything the panel needs. It stops downloading here |
| 36 | u32 | `totalBytes`: the whole file |
| 40 | u32 | CRC-32 of bytes 96 to `panelBytes` |
| 44, 48 | u32, u32 | metadata offset and size (UTF-8 JSON) |
| 52, 56 | u32, u32 | preview offset and size (JPEG or PNG, 0 when absent) |
| 64 | char[32] | id, NUL padded: `[a-z0-9-]`, up to 31 characters |

Metadata JSON: `{ "id", "name", "theme", "description" }`.

## Assets, 16 bytes each, directly after the header

`u8 kind, u8 frames, u16 w, u16 h, u16 0, u32 offset, u32 bytes`. Offsets are from the start
of the file and are 4-byte aligned. A frame is padded to 4 bytes.

| Kind | Frame contents |
|---|---|
| 1 `image` | `w*h` RGB565 |
| 2 `sprite` | `w*h` RGB565, then `w*h` alpha bytes |
| 3 `mask` | `w*h` alpha bytes, tinted with a layer colour when drawn |
| 4 `points` | `w` points of 8 bytes: `i16 x, i16 y, u8 colour index, u8 phase, u16 0` |

## Layers, 64 bytes each, after the assets. Drawn in order

All layers together may move at most 512 things (particles, lights and sprites).

| Offset | Type | Field |
|---|---|---|
| 0 | u8 | type: 1 particles, 2 lights, 3 sprite |
| 1 | u8 | blend: 0 normal, 1 additive |
| 2, 3 | u8, u8 | first asset, number of assets to choose from |
| 4, 5 | u8, u8 | lowest and highest alpha |
| 6 | u8 | colour count, 0-8 |
| 7 | u8 | flags: bit 0 flicker |
| 8 | u16[8] | colours |
| 24 | | parameters, by type |

**Particles** (snow, embers): `i16 x, y, w, h` region at 24; `i16 vxMin, vxMax, vyMin, vyMax`
in 1/8 pixel per second at 32; `u16 count` at 40; `u16 swayPx` at 42; `u16 swayMs` at 44;
`u16 lifeMs` at 46. With `lifeMs` 0 a particle wraps around the region. Otherwise it is born
at a random place in the region, fades in and out over its life, and is born again elsewhere.

**Lights** (strings, stars, windows): `u8 points asset` at 24; `u8 mode` at 25: 0 steady,
1 twinkle, 2 chase, 3 alternate, 4 wave, 5 show (runs 1 to 4 in turn); `u16 periodMs` at 26;
`u16 showMs` per mode at 28. A light is the mask, centred on its point, in its colour, with
alpha moving between lowest and highest.

**Sprite** (sleigh, fire, a glow): `i16 x0, y0, x1, y1` top-left positions at 24; `u32
travelMs` at 32; `u32 pauseMs` at 36; `u32 delayMs` at 40; `i16 bobPx` at 44; `u16 bobMs` at
46; `u16 frameMs` at 48. With `travelMs` 0 it stays at `x0,y0`. Otherwise it crosses, waits
`pauseMs` out of sight, and crosses again. `frameMs` steps through the asset's frames. With
the flicker flag, alpha jumps between lowest and highest every `frameMs`.
