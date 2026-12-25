#pragma once
//
// Plays an `.onsaver` file: a still background with snow, lights and moving sprites on top.
// The byte layout is screensavers/FORMAT.md.
//
// Plain C++ with no ESPHome and no ESP-IDF, so the same code draws the glass and the preview
// pictures (screensavers/tools/render.cpp).
//
// HOW A FRAME IS MADE. The panel cannot repaint 800x480 at an animation rate: a full paint
// costs ~150 ms. So every moving thing is a `Prim`, computed from the clock alone, and a frame
// repaints only the 16x16 tiles where a prim changed since the last one. Each run of dirty
// tiles is composed in a small internal-RAM buffer and copied out once, so the glass never
// shows an erased tile and nothing flickers.

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>

// The firmware is built for size. This is the one part that runs for every pixel of every frame.
#ifdef ESP_PLATFORM
#pragma GCC push_options
#pragma GCC optimize("O3")
#endif

namespace onair_saver {

inline constexpr int W = 800;
inline constexpr int H = 480;
inline constexpr int TILE = 16;
inline constexpr int TX = W / TILE;
inline constexpr int TY = H / TILE;
/// Widest run composed at once. 160x16 keeps both scratch buffers under 16 kB together.
inline constexpr int RUN = 160;
inline constexpr int MAX_PRIMS = 512;
inline constexpr int MAX_ASSETS = 64;
inline constexpr int MAX_LAYERS = 32;
inline constexpr uint32_t MAX_PANEL_BYTES = 3 * 1024 * 1024;
inline constexpr uint32_t HEADER_BYTES = 96;

enum Kind : uint8_t { IMAGE = 1, SPRITE = 2, MASK = 3, POINTS = 4 };
enum Type : uint8_t { PARTICLES = 1, LIGHTS = 2, MOVER = 3 };
enum Mode : uint8_t { STEADY = 0, TWINKLE, CHASE, ALTERNATE, WAVE, SHOW };

struct Asset {
  uint8_t kind, frames;
  uint16_t w, h;
  uint32_t stride;
  const uint8_t *data;
};

struct Layer {
  uint8_t type, blend, first, count, alpha_lo, alpha_hi, colors, flags;
  uint16_t color[8];
  const uint8_t *p;  // the 40 parameter bytes
};

/// One thing drawn in one frame. Compared bytewise against the previous frame, so it has no
/// padding and every field that changes the picture is in it.
struct Prim {
  int16_t x, y;
  uint16_t color;
  uint8_t asset, frame, alpha, layer;
};
static_assert(sizeof(Prim) == 10, "Prim is compared with memcmp and must have no padding");

/// Text drawn over everything. `text` and `shade` are one alpha byte per pixel of the rect.
struct Overlay {
  int x{0}, y{0}, w{0}, h{0};
  const uint8_t *text{nullptr};
  const uint8_t *shade{nullptr};
  uint16_t color{0xFFFF};
  /// Rows above `box_bottom` hold the state's name in its own colours: `shade` is the box.
  int box_bottom{0};
  uint16_t box_color{0}, box_ink{0xFFFF};
};

/// Where a screensaver wants the overlay text, and how it should look.
struct TextSpot {
  int x{400}, y{240};
  uint8_t align{1};
  uint16_t color{0xFFFF};
  uint8_t shadow{170};
};

inline uint16_t rd16(const uint8_t *p) { return (uint16_t) (p[0] | (p[1] << 8)); }
inline int16_t rds16(const uint8_t *p) { return (int16_t) rd16(p); }
inline uint32_t rd32(const uint8_t *p) {
  return (uint32_t) p[0] | ((uint32_t) p[1] << 8) | ((uint32_t) p[2] << 16) | ((uint32_t) p[3] << 24);
}

inline uint32_t crc32(const uint8_t *p, size_t n) {
  static const uint32_t T[16] = {0x00000000, 0x1db71064, 0x3b6e20c8, 0x26d930ac, 0x76dc4190, 0x6b6b51f4,
                                 0x4db26158, 0x5005713c, 0xedb88320, 0xf00f9344, 0xd6d6a3e8, 0xcb61b38c,
                                 0x9b64c2b0, 0x86d3d2d4, 0xa00ae278, 0xbdbdf21c};
  uint32_t c = ~0u;
  for (size_t i = 0; i < n; i++) {
    c = T[(c ^ p[i]) & 15] ^ (c >> 4);
    c = T[(c ^ (p[i] >> 4)) & 15] ^ (c >> 4);
  }
  return ~c;
}

inline uint32_t mix(uint32_t a, uint32_t b, uint32_t c = 0) {
  uint32_t h = a * 0x9E3779B1u ^ b * 0x85EBCA77u ^ c * 0xC2B2AE3Du;
  h ^= h >> 15;
  h *= 0x2C1B3C6Du;
  h ^= h >> 12;
  h *= 0x297A2D39u;
  return h ^ (h >> 15);
}
/// 0..1 from a hash.
inline float unit(uint32_t h) { return (float) (h >> 8) * (1.0f / 16777216.0f); }
inline float wave(uint32_t t, uint32_t period, float phase) {
  if (period == 0)
    return 0.0f;
  return sinf(6.2831853f * ((float) (t % period) / (float) period + phase));
}

// Scratch pixels are 0x00RRGGBB with a 565 value sitting in the TOP bits of each channel and
// zeros below. An untouched background pixel therefore comes back out unchanged, while blended
// ones carry fraction bits that the output dither spends - a wide glow stays smooth in 565.
inline uint32_t widen(uint16_t c) {
  return ((uint32_t) (c & 0xF800) << 8) | ((uint32_t) (c & 0x07E0) << 5) | ((uint32_t) (c & 0x001F) << 3);
}

class Engine {
 public:
  /// Draws a rectangle of big-endian RGB565, the panel's own byte order.
  using Sink = void (*)(void *ctx, int x, int y, int w, int h, const uint16_t *px);
  /// Asked between strips: true abandons the frame, so a busy state never waits for snow.
  using Stop = bool (*)(void *ctx);

  /// Checks everything the drawing code later trusts. Returns nullptr, or what is wrong.
  /// `bytes` must stay valid while the engine plays it, and must be 4-byte aligned.
  const char *load(const uint8_t *bytes, uint32_t n) {
    this->ready_ = false;
    if (n < HEADER_BYTES || memcmp(bytes, "OASV", 4) != 0)
      return "not a screensaver file";
    if (rd16(bytes + 4) != 1 || rd16(bytes + 6) != HEADER_BYTES)
      return "made for a different format version";
    if (rd16(bytes + 8) != W || rd16(bytes + 10) != H)
      return "wrong picture size";
    const uint32_t panel = rd32(bytes + 32);
    if (panel < HEADER_BYTES || panel > n || panel > MAX_PANEL_BYTES)
      return "file is cut short or too large";
    if (crc32(bytes + HEADER_BYTES, panel - HEADER_BYTES) != rd32(bytes + 40))
      return "file is damaged";
    this->fps_ = bytes[12] < 5 ? 5 : (bytes[12] > 30 ? 30 : bytes[12]);
    this->assets_n_ = rd16(bytes + 14);
    this->layers_n_ = rd16(bytes + 16);
    if (this->assets_n_ > MAX_ASSETS || this->layers_n_ > MAX_LAYERS ||
        HEADER_BYTES + this->assets_n_ * 16u + this->layers_n_ * 64u > panel)
      return "too many parts";
    for (int i = 0; i < this->assets_n_; i++) {
      const uint8_t *e = bytes + HEADER_BYTES + i * 16;
      Asset &a = this->assets_[i];
      a.kind = e[0];
      a.frames = e[1];
      a.w = rd16(e + 2);
      a.h = rd16(e + 4);
      const uint32_t off = rd32(e + 8), len = rd32(e + 12);
      const uint32_t px = (uint32_t) a.w * a.h;
      uint32_t need;
      switch (a.kind) {
        case IMAGE: need = px * 2; break;
        case SPRITE: need = px * 3; break;
        case MASK: need = px; break;
        case POINTS: need = (uint32_t) a.w * 8; break;
        default: return "unknown kind of picture";
      }
      a.stride = (need + 3) & ~3u;
      const bool size_ok = a.kind == POINTS ? (a.w <= 512 && a.h == 1 && a.frames == 1) : (a.w <= W && a.h <= H);
      if (!size_ok || a.w == 0 || a.h == 0 || a.frames == 0 || (off & 3) || off > panel || len > panel - off ||
          (uint64_t) a.stride * a.frames > len)
        return "a picture inside does not fit";
      a.data = bytes + off;
    }
    const uint16_t bg = rd16(bytes + 18);
    this->bg_ = nullptr;
    if (bg != 0xFFFF) {
      if (bg >= this->assets_n_ || this->assets_[bg].kind != IMAGE || this->assets_[bg].w != W ||
          this->assets_[bg].h != H)
        return "the background is not a full picture";
      this->bg_ = reinterpret_cast<const uint16_t *>(this->assets_[bg].data);
    }
    this->top_ = widen(rd16(bytes + 20));
    this->bottom_ = widen(rd16(bytes + 22));
    this->spot.x = rds16(bytes + 24);
    this->spot.y = rds16(bytes + 26);
    this->spot.align = bytes[13];
    this->spot.color = rd16(bytes + 28);
    this->spot.shadow = bytes[30];

    uint32_t prims = 0;
    for (int i = 0; i < this->layers_n_; i++) {
      const uint8_t *e = bytes + HEADER_BYTES + this->assets_n_ * 16 + i * 64;
      Layer &l = this->layers_[i];
      l.type = e[0];
      l.blend = e[1];
      l.first = e[2];
      l.count = e[3];
      l.alpha_lo = e[4];
      l.alpha_hi = e[5];
      l.colors = e[6];
      l.flags = e[7];
      if (l.colors < 1 || l.colors > 8 || l.count < 1 || l.first + l.count > this->assets_n_)
        return "a layer names a picture that is not there";
      for (int c = 0; c < 8; c++)
        l.color[c] = rd16(e + 8 + c * 2);
      l.p = e + 24;
      for (int a = l.first; a < l.first + l.count; a++)
        if (this->assets_[a].kind == POINTS)
          return "a layer draws something that is not a picture";
      if (l.type == PARTICLES) {
        if (rds16(l.p + 4) < 1 || rds16(l.p + 6) < 1)
          return "a snow region is empty";
        prims += rd16(l.p + 16);
      } else if (l.type == LIGHTS) {
        if (l.p[0] >= this->assets_n_ || this->assets_[l.p[0]].kind != POINTS)
          return "a string of lights has no lights";
        prims += this->assets_[l.p[0]].w;
      } else if (l.type == MOVER) {
        prims += 1;
      } else {
        return "unknown kind of layer";
      }
    }
    if (prims > MAX_PRIMS)
      return "too many moving things";
    this->restart();
    this->ready_ = true;
    return nullptr;
  }

  bool ready() const { return this->ready_; }
  int fps() const { return this->fps_; }

  /// The next frame repaints everything. Needed whenever something else drew on the glass.
  void restart() {
    this->full_ = true;
    memset(this->prev_, 0, sizeof(this->prev_));
  }

  void set_overlay(const Overlay &o) {
    mark_rect_(this->overlay_.x, this->overlay_.y, this->overlay_.w, this->overlay_.h, this->pending_);
    this->overlay_ = o;
    mark_rect_(o.x, o.y, o.w, o.h, this->pending_);
  }

  /// Draws the picture for time `t`. Returns the number of tiles repainted, or -1 if stopped.
  int frame(uint32_t t, Sink sink, Stop stop, void *ctx) {
    if (!this->ready_)
      return 0;
    Prim *cur = this->now_;
    int n = 0;
    for (int i = 0; i < this->layers_n_; i++)
      n = this->layout_(i, t, cur, n);

    memcpy(this->dirty_, this->pending_, sizeof(this->dirty_));
    memset(this->pending_, 0, sizeof(this->pending_));
    if (this->full_) {
      memset(this->dirty_, 1, sizeof(this->dirty_));
    } else {
      for (int i = 0; i < n; i++) {
        if (memcmp(&cur[i], &this->prev_[i], sizeof(Prim)) == 0)
          continue;
        this->mark_(this->prev_[i]);
        this->mark_(cur[i]);
      }
    }

    int tiles = 0;
    for (int ty = 0; ty < TY; ty++) {
      if (stop != nullptr && stop(ctx)) {
        // Part of this frame is on the glass. Only a full repaint is known to be right now.
        this->restart();
        return -1;
      }
      const uint8_t *row = this->dirty_[ty];
      if (memchr(row, 1, TX) == nullptr)
        continue;
      // Everything that touches this strip, still in drawing order.
      int hits = 0;
      const int y0 = ty * TILE;
      for (int i = 0; i < n; i++) {
        const Prim &p = cur[i];
        if (p.alpha != 0 && p.y < y0 + TILE && p.y + this->assets_[p.asset].h > y0)
          this->strip_[hits++] = (uint16_t) i;
      }
      for (int tx = 0; tx < TX;) {
        if (!row[tx]) {
          tx++;
          continue;
        }
        int end = tx;
        while (end < TX && row[end] && (end - tx) < RUN / TILE)
          end++;
        this->compose_(tx * TILE, y0, (end - tx) * TILE, cur, hits);
        sink(ctx, tx * TILE, y0, (end - tx) * TILE, TILE, this->out_);
        tiles += end - tx;
        tx = end;
      }
    }
    memcpy(this->prev_, cur, sizeof(Prim) * (size_t) n);
    this->full_ = false;
    return tiles;
  }

  TextSpot spot;

 protected:
  // ---- where everything is at time t -------------------------------------------------

  int layout_(int li, uint32_t t, Prim *out, int n) {
    const Layer &l = this->layers_[li];
    if (l.type == PARTICLES)
      return this->particles_(l, li, t, out, n);
    if (l.type == LIGHTS)
      return this->lights_(l, li, t, out, n);
    return this->mover_(l, li, t, out, n);
  }

  static int put_(Prim *out, int n, float x, float y, uint16_t color, int asset, int frame, int alpha, int li) {
    Prim p;
    memset(&p, 0, sizeof(p));
    if (alpha > 0) {
      p.x = (int16_t) lroundf(x);
      p.y = (int16_t) lroundf(y);
      p.color = color;
      p.asset = (uint8_t) asset;
      p.frame = (uint8_t) frame;
      p.alpha = (uint8_t) (alpha > 255 ? 255 : alpha);
      p.layer = (uint8_t) li;
    }
    out[n] = p;
    return n + 1;
  }

  int particles_(const Layer &l, int li, uint32_t t, Prim *out, int n) {
    const float rx = rds16(l.p), ry = rds16(l.p + 2), rw = rds16(l.p + 4), rh = rds16(l.p + 6);
    const float vx0 = rds16(l.p + 8) / 8000.0f, vx1 = rds16(l.p + 10) / 8000.0f;  // px per ms
    const float vy0 = rds16(l.p + 12) / 8000.0f, vy1 = rds16(l.p + 14) / 8000.0f;
    const int count = rd16(l.p + 16);
    const float sway = rd16(l.p + 18);
    const uint32_t sway_ms = rd16(l.p + 20);
    const uint32_t life = rd16(l.p + 22);
    for (int i = 0; i < count; i++) {
      const uint32_t h = mix((uint32_t) li + 1, (uint32_t) i + 1);
      const int asset = l.first + (int) ((h >> 3) % l.count);
      const Asset &a = this->assets_[asset];
      const float vx = vx0 + (vx1 - vx0) * unit(mix(h, 1));
      const float vy = vy0 + (vy1 - vy0) * unit(mix(h, 2));
      float alpha = l.alpha_lo + (l.alpha_hi - l.alpha_lo) * unit(mix(h, 3));
      const uint16_t color = l.color[mix(h, 4) % l.colors];
      const uint32_t own_sway = sway_ms ? sway_ms + h % (sway_ms / 2 + 1) : 0;
      const float drift = sway * wave(t, own_sway, unit(mix(h, 5)));
      float x, y;
      if (life != 0) {
        const uint32_t period = life * 7 / 10 + h % (life * 6 / 10 + 1) + 1;
        const uint32_t at = t + mix(h, 6) % period;
        const uint32_t born = at / period, age = at % period;
        x = rx + unit(mix(h, 7, born)) * rw + vx * age + drift - a.w * 0.5f;
        y = ry + unit(mix(h, 8, born)) * rh + vy * age - a.h * 0.5f;
        const float f = (float) age / period;
        alpha *= f < 0.15f ? f / 0.15f : (f > 0.6f ? (1.0f - f) / 0.4f : 1.0f);
      } else {
        // Wraps along the faster axis. The other coordinate is drawn again on every pass, so
        // a flake never falls down the same column twice.
        const bool down = fabsf(vy) >= fabsf(vx);
        const float v = down ? vy : vx, speed = fabsf(v);
        const float span = down ? rh + a.h : rw + a.w;
        float along = unit(mix(h, 7)) * span;
        uint32_t pass = 0;
        float since = 0;
        if (speed > 0.0001f) {
          const uint32_t lap = (uint32_t) (span / speed) + 1;
          const uint32_t at = t + (uint32_t) (along / speed);
          pass = at / lap;
          since = (float) (at % lap);
          along = since * speed;
        }
        if (v < 0)
          along = span - along;
        const float cross_span = down ? rw + a.w : rh + a.h;
        float cross = unit(mix(h, 8, pass)) * cross_span + (down ? vx : vy) * since + (down ? drift : 0);
        cross = fmodf(cross, cross_span);
        if (cross < 0)
          cross += cross_span;
        x = rx - a.w + (down ? cross : along);
        y = ry - a.h + (down ? along : cross + drift);
      }
      n = put_(out, n, x, y, color, asset, 0, (int) alpha, li);
    }
    return n;
  }

  int lights_(const Layer &l, int li, uint32_t t, Prim *out, int n) {
    const Asset &pts = this->assets_[l.p[0]];
    int mode = l.p[1];
    const uint32_t period = rd16(l.p + 2) ? rd16(l.p + 2) : 1000;
    const uint32_t show = rd16(l.p + 4) ? rd16(l.p + 4) : 10000;
    if (mode == SHOW)
      mode = TWINKLE + (int) ((t / show) % 4);
    for (int i = 0; i < pts.w; i++) {
      const uint8_t *e = pts.data + i * 8;
      const uint8_t phase = e[5];
      float v = 1.0f;
      switch (mode) {
        case TWINKLE: {
          const uint32_t own = period * 6 / 10 + mix((uint32_t) i, phase) % (period * 8 / 10 + 1);
          v = 0.5f + 0.5f * wave(t, own, phase / 256.0f);
          break;
        }
        case CHASE: {
          const float w = 0.5f + 0.5f * wave(t, period, -(float) (i % 4) / 4.0f);
          v = w * w;
          break;
        }
        case ALTERNATE: {
          const float w = 0.5f + 1.4f * wave(t, period * 2, (e[4] & 1) ? 0.5f : 0.0f);
          v = w < 0 ? 0 : (w > 1 ? 1 : w);
          break;
        }
        case WAVE:
          v = 0.5f + 0.5f * wave(t, period * 2, -(float) rds16(e) / (float) W);
          break;
        default:
          break;
      }
      // Eight steps of brightness: a slow fade then repaints a bulb only when it looks different.
      v = lroundf(v * 8) / 8.0f;
      const int asset = l.first + i % l.count;
      const Asset &a = this->assets_[asset];
      n = put_(out, n, rds16(e) - a.w / 2, rds16(e + 2) - a.h / 2, l.color[e[4] % l.colors], asset, 0,
               (int) (l.alpha_lo + (l.alpha_hi - l.alpha_lo) * v), li);
    }
    return n;
  }

  int mover_(const Layer &l, int li, uint32_t t, Prim *out, int n) {
    const float x0 = rds16(l.p), y0 = rds16(l.p + 2), x1 = rds16(l.p + 4), y1 = rds16(l.p + 6);
    const uint32_t travel = rd32(l.p + 8), pause = rd32(l.p + 12), delay = rd32(l.p + 16);
    const float bob = rds16(l.p + 20);
    const uint32_t bob_ms = rd16(l.p + 22);
    const uint32_t frame_ms = rd16(l.p + 24) ? rd16(l.p + 24) : 100;
    const Asset &a = this->assets_[l.first];
    float x = x0, y = y0;
    int alpha = l.alpha_hi;
    if (travel != 0) {
      if (t < delay)
        return put_(out, n, 0, 0, 0, 0, 0, 0, li);
      const uint32_t at = (uint32_t) ((t - delay) % ((uint64_t) travel + pause));
      if (at >= travel)
        return put_(out, n, 0, 0, 0, 0, 0, 0, li);
      const float f = (float) at / (float) travel;
      x += (x1 - x0) * f;
      y += (y1 - y0) * f;
    }
    if (bob != 0)
      y += bob * wave(t, bob_ms, 0);
    const uint32_t step = t / frame_ms;
    if (l.flags & 1)
      alpha = l.alpha_lo + (int) ((l.alpha_hi - l.alpha_lo) * unit(mix((uint32_t) li + 77, step)));
    return put_(out, n, x, y, l.color[0], l.first, (int) (step % a.frames), alpha, li);
  }

  // ---- which tiles changed -----------------------------------------------------------

  void mark_(const Prim &p) {
    if (p.alpha != 0)
      mark_rect_(p.x, p.y, this->assets_[p.asset].w, this->assets_[p.asset].h, this->dirty_);
  }

  static void mark_rect_(int x, int y, int w, int h, uint8_t map[TY][TX]) {
    int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
    int x1 = x + w > W ? W : x + w, y1 = y + h > H ? H : y + h;
    if (x0 >= x1 || y0 >= y1)
      return;
    x0 /= TILE;
    x1 = (x1 - 1) / TILE;
    for (int ty = y0 / TILE; ty <= (y1 - 1) / TILE; ty++)
      memset(&map[ty][x0], 1, (size_t) (x1 - x0 + 1));
  }

  // ---- drawing one run of tiles ------------------------------------------------------

  static uint32_t lerp_(uint32_t d, uint32_t s, uint32_t a) {
    a += a >> 7;  // 255 becomes 256, so full alpha is exact
    const uint32_t rb = d & 0xFF00FF, g = d & 0x00FF00;
    return ((rb + ((((s & 0xFF00FF) - rb) * a) >> 8)) & 0xFF00FF) |
           ((g + ((((s & 0x00FF00) - g) * a) >> 8)) & 0x00FF00);
  }
  static uint32_t add_(uint32_t d, uint32_t s, uint32_t a) {
    a += a >> 7;
    uint32_t rb = (d & 0xFF00FF) + ((((s & 0xFF00FF) * a) >> 8) & 0xFF00FF);
    uint32_t g = (d & 0x00FF00) + ((((s & 0x00FF00) * a) >> 8) & 0x00FF00);
    const uint32_t over = rb & 0x01000100;
    rb = (rb | (over - (over >> 8))) & 0xFF00FF;
    if (g & 0x010000)
      g = 0x00FF00;
    return rb | (g & 0x00FF00);
  }

  void compose_(int x0, int y0, int w, const Prim *prims, int hits) {
    for (int y = 0; y < TILE; y++) {
      uint32_t *d = this->px_ + y * w;
      if (this->bg_ != nullptr) {
        const uint16_t *s = this->bg_ + (y0 + y) * W + x0;
        for (int x = 0; x < w; x++)
          d[x] = widen(s[x]);
      } else {
        const uint32_t c = lerp_(this->top_, this->bottom_, (uint32_t) ((y0 + y) * 255 / (H - 1)));
        for (int x = 0; x < w; x++)
          d[x] = c;
      }
    }
    for (int i = 0; i < hits; i++)
      this->blit_(prims[this->strip_[i]], x0, y0, w);
    this->text_(x0, y0, w);

    static const uint8_t BAYER[4][4] = {{0, 4, 1, 5}, {6, 2, 7, 3}, {1, 5, 0, 4}, {7, 3, 6, 2}};
    for (int y = 0; y < TILE; y++) {
      const uint32_t *s = this->px_ + y * w;
      uint16_t *d = this->out_ + y * w;
      const uint8_t *b = BAYER[y & 3];
      for (int x = 0; x < w; x++) {
        const uint32_t p = s[x], k = b[x & 3];
        uint32_t r = ((p >> 16) & 0xFF) + k, g = ((p >> 8) & 0xFF) + (k >> 1), bl = (p & 0xFF) + k;
        r = r > 255 ? 31 : r >> 3;
        g = g > 255 ? 63 : g >> 2;
        bl = bl > 255 ? 31 : bl >> 3;
        const uint32_t c = (r << 11) | (g << 5) | bl;
        d[x] = (uint16_t) ((c >> 8) | (c << 8));
      }
    }
  }

  void blit_(const Prim &p, int x0, int y0, int w) {
    const Asset &a = this->assets_[p.asset];
    const Layer &l = this->layers_[p.layer];
    int cx0 = x0, cx1 = x0 + w, cy0 = y0, cy1 = y0 + TILE;
    if (l.type == PARTICLES && rd16(l.p + 22) == 0) {
      // Wrapping snow is clipped to its region, so snow behind a window stays behind it.
      const int rx = rds16(l.p), ry = rds16(l.p + 2), rw = rds16(l.p + 4), rh = rds16(l.p + 6);
      cx0 = rx > cx0 ? rx : cx0;
      cy0 = ry > cy0 ? ry : cy0;
      cx1 = rx + rw < cx1 ? rx + rw : cx1;
      cy1 = ry + rh < cy1 ? ry + rh : cy1;
    }
    cx0 = p.x > cx0 ? p.x : cx0;
    cy0 = p.y > cy0 ? p.y : cy0;
    cx1 = p.x + a.w < cx1 ? p.x + a.w : cx1;
    cy1 = p.y + a.h < cy1 ? p.y + a.h : cy1;
    if (cx0 >= cx1 || cy0 >= cy1)
      return;
    const uint8_t *base = a.data + a.stride * p.frame;
    const uint32_t tint = widen(p.color);
    const uint32_t k = p.alpha + (p.alpha >> 7);
    const bool add = l.blend == 1;
    const int len = cx1 - cx0;
    for (int y = cy0; y < cy1; y++) {
      const int at = (y - p.y) * a.w + (cx0 - p.x);
      uint32_t *d = this->px_ + (y - y0) * w + (cx0 - x0);
      if (a.kind == MASK) {
        const uint8_t *m = base + at;
        for (int x = 0; x < len; x++) {
          const uint32_t al = (m[x] * k) >> 8;
          if (al != 0)
            d[x] = add ? add_(d[x], tint, al) : lerp_(d[x], tint, al);
        }
        continue;
      }
      const uint16_t *c = reinterpret_cast<const uint16_t *>(base) + at;
      const uint8_t *m = a.kind == SPRITE ? base + (uint32_t) a.w * a.h * 2 + at : nullptr;
      for (int x = 0; x < len; x++) {
        const uint32_t al = ((m != nullptr ? m[x] : 255u) * k) >> 8;
        if (al != 0)
          d[x] = add ? add_(d[x], widen(c[x]), al) : lerp_(d[x], widen(c[x]), al);
      }
    }
  }

  void text_(int x0, int y0, int w) {
    const Overlay &o = this->overlay_;
    if (o.text == nullptr)
      return;
    const int cx0 = o.x > x0 ? o.x : x0, cx1 = o.x + o.w < x0 + w ? o.x + o.w : x0 + w;
    const int cy0 = o.y > y0 ? o.y : y0, cy1 = o.y + o.h < y0 + TILE ? o.y + o.h : y0 + TILE;
    for (int y = cy0; y < cy1; y++) {
      const bool box = y < o.box_bottom;
      const uint32_t ink = widen(box ? o.box_ink : o.color), under = box ? widen(o.box_color) : 0;
      for (int x = cx0; x < cx1; x++) {
        const int at = (y - o.y) * o.w + (x - o.x);
        uint32_t &d = this->px_[(y - y0) * w + (x - x0)];
        if (o.shade[at] != 0)
          d = lerp_(d, under, o.shade[at]);
        if (o.text[at] != 0)
          d = lerp_(d, ink, o.text[at]);
      }
    }
  }

  bool ready_{false};
  bool full_{true};
  int fps_{20};
  int assets_n_{0}, layers_n_{0};
  Asset assets_[MAX_ASSETS];
  Layer layers_[MAX_LAYERS];
  const uint16_t *bg_{nullptr};
  uint32_t top_{0}, bottom_{0};
  Overlay overlay_;
  Prim now_[MAX_PRIMS];
  Prim prev_[MAX_PRIMS];
  uint16_t strip_[MAX_PRIMS];
  uint8_t dirty_[TY][TX]{};
  uint8_t pending_[TY][TX]{};
  uint32_t px_[RUN * TILE];
  uint16_t out_[RUN * TILE];
};

}  // namespace onair_saver

#ifdef ESP_PLATFORM
#pragma GCC pop_options
#endif
