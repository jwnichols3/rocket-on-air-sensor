#pragma once
//
// The screensaver on the hardware: a task that downloads files from the Receiver into PSRAM
// and plays them, the text on top, and the hand-over of the glass.
//
// WHY A TASK. ESPHome's main loop stops for every HTTP request it makes, and this panel makes
// one a second. Snow drawn from that loop would hitch once a second. The task runs on core 0;
// the main loop is on core 1.
//
// WHO OWNS THE GLASS. `glass` is held for every frame and for every paint of the state
// screen. The main loop decides; the task draws only while `want_show` is set and checks it
// again between strips, so a call that starts mid-frame waits a few milliseconds.

#include <atomic>

#include <esp_heap_caps.h>
#include <esp_http_client.h>
#include <esp_lcd_panel_rgb.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>

#include "esphome/components/display/display.h"
#include "esphome/components/font/font.h"
#include "esphome/components/json/json_util.h"
#include "esphome/components/mipi_rgb/mipi_rgb.h"
#include "onair_saver.h"
#include "onair_saver_engine.h"

namespace onair_saver {

static constexpr const char *TAG = "saver";
static constexpr uint32_t CATALOG_EVERY_MS = 60000;
static constexpr uint32_t RETRY_MS = 15000;

/// The four faces of the text on top. The board owns its fonts and hands them over.
struct Fonts {
  esphome::font::Font *clock, *ampm, *status, *date;
};

struct Player {
  Engine *engine{nullptr};
  esphome::mipi_rgb::MipiRgb *display{nullptr};
  Fonts fonts{};
  SemaphoreHandle_t glass{nullptr};
  TaskHandle_t task{nullptr};
  std::atomic<bool> want_show{false};
  std::atomic<bool> restart{false};
  std::atomic<uint32_t> frames{0};
  std::atomic<uint32_t> frame_us{0};

  // Task only.
  uint8_t *file{nullptr};
  std::string file_id, file_etag;
  uint32_t started_ms{0};
  uint32_t catalog_at{0}, retry_at{0};

  // Under `glass`.
  std::string text_key;
  uint8_t *text{nullptr};
  uint8_t *shade{nullptr};
  bool loaded{false};
  uint32_t files{0};  // counts files let go, so work begun for one is never used for the next
};

inline Player &player() {
  static Player p;
  return p;
}

inline bool stop_now(void *) { return !player().want_show.load(); }
inline void to_glass(void *, int x, int y, int w, int h, const uint16_t *px) {
  player().display->draw_pixels_at(x, y, w, h, reinterpret_cast<const uint8_t *>(px), esphome::display::COLOR_ORDER_RGB,
                                   esphome::display::COLOR_BITNESS_565, true, 0, 0, 0);
}

// ---- talking to the Receiver -------------------------------------------------------

struct Download {
  uint8_t *body{nullptr};
  size_t size{0};
  int status{0};
};

/// GETs `path` into a PSRAM buffer of at most `limit` bytes. The caller frees `body`.
inline Download get(const std::string &path, size_t limit) {
  Download d;
  std::string server, auth;
  {
    esphome::LockGuard guard(state().lock);
    server = state().server;
  }
  {
    esphome::LockGuard guard(onair::held().lock);
    auth = onair::held().auth_header;
  }
  if (server.empty())
    return d;
  const std::string url = "http://" + server + path;
  esp_http_client_config_t cfg{};
  cfg.url = url.c_str();
  cfg.timeout_ms = 8000;
  cfg.buffer_size = 4096;
  esp_http_client_handle_t client = esp_http_client_init(&cfg);
  if (client == nullptr)
    return d;
  if (!auth.empty())
    esp_http_client_set_header(client, "Authorization", auth.c_str());
  if (esp_http_client_open(client, 0) == ESP_OK) {
    const int64_t length = esp_http_client_fetch_headers(client);
    d.status = esp_http_client_get_status_code(client);
    const size_t want = length > 0 ? (size_t) length : limit;
    if (d.status == 200 && want <= limit) {
      d.body = (uint8_t *) heap_caps_aligned_alloc(4, want + 1, MALLOC_CAP_SPIRAM);
      while (d.body != nullptr && d.size < want) {
        const int n = esp_http_client_read(client, (char *) d.body + d.size, (int) std::min<size_t>(want - d.size, 16384));
        if (n <= 0)
          break;
        d.size += (size_t) n;
      }
      if (d.body != nullptr && length > 0 && d.size != want) {
        heap_caps_free(d.body);
        d.body = nullptr;
      }
      if (d.body != nullptr)
        d.body[d.size] = 0;
    }
  }
  esp_http_client_close(client);
  esp_http_client_cleanup(client);
  return d;
}

inline void set_problem(const std::string &text) {
  esphome::LockGuard guard(state().lock);
  if (state().problem != text && !text.empty())
    ESP_LOGW(TAG, "%s", text.c_str());
  state().problem = text;
}

inline bool fetch_catalog() {
  Download d = get("/config/savers", 64 * 1024);
  if (d.body == nullptr) {
    set_problem(d.status == 0     ? "The Receiver did not answer."
                : d.status == 404 ? "The Receiver is too old to serve screensavers."
                                  : "The Receiver refused the list of screensavers.");
    return false;
  }
  std::vector<Item> next;
  const bool ok = esphome::json::parse_json(std::string((const char *) d.body, d.size), [&](JsonObject root) -> bool {
    JsonArray list = root["savers"].as<JsonArray>();
    for (JsonObject o : list) {
      Item i{o["id"] | "", o["name"] | "", o["theme"] | "", o["etag"] | ""};
      if (good_id(i.id))
        next.push_back(std::move(i));
    }
    return true;
  });
  heap_caps_free(d.body);
  if (!ok) {
    set_problem("The Receiver's list of screensavers made no sense.");
    return false;
  }
  esphome::LockGuard guard(state().lock);
  state().catalog = std::move(next);
  state().catalog_known = true;
  state().problem.clear();
  return true;
}

inline void unload(Player &p) {
  xSemaphoreTake(p.glass, portMAX_DELAY);
  p.loaded = false;
  p.files++;
  p.text_key.clear();
  xSemaphoreGive(p.glass);
  if (p.file != nullptr)
    heap_caps_free(p.file);
  p.file = nullptr;
  p.file_id.clear();
}

inline bool fetch_file(Player &p, const Item &item) {
  // The old file goes first: two of the largest do not fit in PSRAM together.
  unload(p);
  const uint32_t t0 = esphome::millis();
  Download d = get("/config/savers/" + item.id + "/file?part=panel", MAX_PANEL_BYTES);
  if (d.body == nullptr) {
    set_problem("Could not download \"" + item.name + "\".");
    return false;
  }
  xSemaphoreTake(p.glass, portMAX_DELAY);
  const char *wrong = p.engine->load(d.body, (uint32_t) d.size);
  p.loaded = wrong == nullptr;
  xSemaphoreGive(p.glass);
  if (wrong != nullptr) {
    heap_caps_free(d.body);
    set_problem("\"" + item.name + "\" cannot be played: " + wrong + ".");
    return false;
  }
  p.file = d.body;
  p.file_id = item.id;
  p.file_etag = item.etag;
  p.started_ms = esphome::millis();
  ESP_LOGI(TAG, "loaded %s, %u bytes in %u ms", item.id.c_str(), (unsigned) d.size, (unsigned) (p.started_ms - t0));
  set_problem("");
  return true;
}

// ---- the task ----------------------------------------------------------------------

inline void set_playing(bool on) {
  esphome::LockGuard guard(state().lock);
  state().playing = on;
}

inline void run(void *) {
  Player &p = player();
  bool drawing = false;
  for (;;) {
    std::string want;
    bool refresh;
    {
      esphome::LockGuard guard(state().lock);
      if (state().decision.show)
        want = state().decision.saver;
      refresh = state().refresh_catalog;
      state().refresh_catalog = false;
    }
    uint32_t now = esphome::millis();
    if (refresh || now - p.catalog_at >= CATALOG_EVERY_MS) {
      p.catalog_at = now;
      if (!fetch_catalog())
        p.catalog_at = now - CATALOG_EVERY_MS + RETRY_MS;
    }
    if (!p.want_show.load() || want.empty()) {
      if (drawing) {
        drawing = false;
        set_playing(false);
      }
      p.retry_at = 0;
      vTaskDelay(pdMS_TO_TICKS(50));
      continue;
    }

    Item item;
    {
      esphome::LockGuard guard(state().lock);
      for (const auto &i : state().catalog)
        if (i.id == want)
          item = i;
    }
    if (item.id.empty() && p.file_id != want) {
      bool known;
      {
        esphome::LockGuard guard(state().lock);
        known = state().catalog_known;
      }
      if (known)
        set_problem("\"" + want + "\" is not on the Receiver any more. Choose another.");
      if (drawing) {
        drawing = false;
        unload(p);
        set_playing(false);
      }
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }
    if (!item.id.empty() && (p.file == nullptr || p.file_id != item.id || p.file_etag != item.etag)) {
      if (p.retry_at != 0 && (int32_t) (esphome::millis() - p.retry_at) < 0) {
        vTaskDelay(pdMS_TO_TICKS(200));
        continue;
      }
      // The state screen returns while the next file downloads.
      drawing = false;
      set_playing(false);
      const bool ok = fetch_file(p, item);
      p.retry_at = ok ? 0 : esphome::millis() + RETRY_MS;
      if (!ok)
        continue;
    }

    const uint32_t t0 = esphome::micros();
    xSemaphoreTake(p.glass, portMAX_DELAY);
    int tiles = -1;
    if (p.want_show.load()) {
      const bool painted_over = p.restart.exchange(false);
      if (!drawing || painted_over)
        p.engine->restart();
      tiles = p.engine->frame(esphome::millis() - p.started_ms, to_glass, stop_now, nullptr);
    }
    xSemaphoreGive(p.glass);
    if (tiles >= 0) {
      p.frames++;
      if (!drawing) {
        drawing = true;
        set_playing(true);
      }
    }
    const uint32_t used = esphome::micros() - t0;
    p.frame_us = (p.frame_us.load() * 7 + used) / 8;
    const uint32_t period = 1000000u / (uint32_t) p.engine->fps();
    // At least one tick of rest: this core also runs the network.
    vTaskDelay(std::max<TickType_t>(1, pdMS_TO_TICKS(used < period ? (period - used) / 1000 : 0)));
  }
}

// ---- the text on top ---------------------------------------------------------------

/// Catches what an ESPHome font draws and keeps it as alpha: white on black, so the red
/// channel IS the coverage, smooth edges included.
class TextCanvas : public esphome::display::Display {
 public:
  TextCanvas(uint8_t *px, int x, int y, int w, int h) : px_(px), x_(x), y_(y), w_(w), h_(h) {}
  void draw_pixel_at(int x, int y, esphome::Color c) override {
    x -= this->x_;
    y -= this->y_;
    if (x >= 0 && y >= 0 && x < this->w_ && y < this->h_)
      this->px_[y * this->w_ + x] = c.r;
  }
  void update() override {}
  esphome::display::DisplayType get_display_type() override { return esphome::display::DISPLAY_TYPE_COLOR; }

 protected:
  int get_width_internal() override { return W; }
  int get_height_internal() override { return H; }
  uint8_t *px_;
  int x_, y_, w_, h_;
};

/// One pass of a running-average blur along a line of `n` samples, `step` apart.
inline void blur_line(uint8_t *p, int n, int step, int r, uint8_t *tmp) {
  int sum = 0;
  for (int i = -r; i <= r; i++)
    sum += (i >= 0 && i < n) ? p[i * step] : 0;
  for (int i = 0; i < n; i++) {
    tmp[i] = (uint8_t) (sum / (2 * r + 1));
    sum += (i + r + 1 < n ? p[(i + r + 1) * step] : 0) - (i - r >= 0 ? p[(i - r) * step] : 0);
  }
  for (int i = 0; i < n; i++)
    p[i * step] = tmp[i];
}

inline int text_width(esphome::font::Font *f, const std::string &s) {
  int w = 0, x_offset, baseline, h;
  if (!s.empty())
    f->measure(s.c_str(), &w, &x_offset, &baseline, &h);
  return w;
}

/// Main loop. Draws status, clock and date into the overlay when any of them changed.
inline void update_text(const Decision &d, const onair::View &view) {
  Player &p = player();
  std::string clock, date;
  {
    esphome::LockGuard guard(state().lock);
    clock = d.clock ? state().clock : "";
    date = d.clock ? state().date : "";
  }
  const std::string status = d.status && view.eff.known ? view.eff.row.label : "";
  const std::string key = status + "\n" + clock + "\n" + date + "\n" + d.saver + "\n" +
                          std::to_string((unsigned) view.eff.row.bgcolor);
  if (xSemaphoreTake(p.glass, 0) != pdTRUE)
    return;  // a frame is being drawn; the next tick is 50 ms away
  if (!p.loaded || p.text_key == key) {
    xSemaphoreGive(p.glass);
    return;
  }
  const TextSpot spot = p.engine->spot;
  const uint32_t file = p.files;
  xSemaphoreGive(p.glass);

  // Heights of capitals and digits in these fonts, which is what the eye centres on.
  static constexpr int STATUS_CAP = 30, CLOCK_CAP = 100, AMPM_CAP = 36, DATE_CAP = 25;
  static constexpr int PILL_X = 22, PILL_Y = 12, GAP = 21, EDGE = 16;
  const size_t sp = clock.find(' ');
  const std::string digits = clock.substr(0, sp), ampm = sp == std::string::npos ? "" : clock.substr(sp + 1);
  const int status_w = text_width(p.fonts.status, status), digits_w = text_width(p.fonts.clock, digits);
  const int ampm_w = text_width(p.fonts.ampm, ampm), date_w = text_width(p.fonts.date, date);
  const int clock_w = digits_w + (ampm.empty() ? 0 : 12 + ampm_w);
  const int pill_w = status.empty() ? 0 : status_w + 2 * PILL_X, pill_h = STATUS_CAP + 2 * PILL_Y;

  int h = 0;
  auto stack = [&](bool there, int height) {
    if (!there)
      return 0;
    const int at = h ? h + GAP : 0;
    h = at + height;
    return at;
  };
  const int status_at = stack(!status.empty(), pill_h);
  const int clock_at = stack(!clock.empty(), CLOCK_CAP);
  const int date_at = stack(!date.empty(), DATE_CAP);
  const int w = std::max(pill_w, std::max(clock_w, date_w));

  Overlay o;
  uint8_t *text = nullptr, *shade = nullptr;
  if (h > 0) {
    auto left = [&](int width) {
      const int x = spot.align == 0 ? spot.x : (spot.align == 2 ? spot.x - width : spot.x - width / 2);
      return std::max(EDGE, std::min(x, W - EDGE - width));
    };
    const int top = std::max(EDGE, std::min(spot.y - h / 2, H - EDGE - h));
    // One rectangle around every line, with room for the shadow. The date's tails need a little more.
    o.x = std::max(0, std::min(left(w), std::min(left(clock_w), left(date_w))) - EDGE);
    o.y = top - EDGE;
    o.w = std::min(W - o.x, w + 2 * EDGE);
    o.h = std::min(H - o.y, h + 2 * EDGE);
    o.color = spot.color;
    const size_t n = (size_t) o.w * o.h;
    text = (uint8_t *) heap_caps_calloc(1, n, MALLOC_CAP_SPIRAM);
    shade = (uint8_t *) heap_caps_calloc(1, n, MALLOC_CAP_SPIRAM);
    if (text == nullptr || shade == nullptr) {
      heap_caps_free(text);
      heap_caps_free(shade);
      return;
    }
    const esphome::Color white(255, 255, 255), black(0, 0, 0);
    const auto base = esphome::display::TextAlign::BASELINE_LEFT;
    TextCanvas canvas(text, o.x, o.y, o.w, o.h);
    if (!clock.empty()) {
      const int x = left(clock_w), y = top + clock_at;
      canvas.print(x, y + CLOCK_CAP, p.fonts.clock, white, base, digits.c_str(), black);
      if (!ampm.empty())
        canvas.print(x + digits_w + 12, y + AMPM_CAP, p.fonts.ampm, white, base, ampm.c_str(), black);
    }
    if (!date.empty())
      canvas.print(left(date_w), top + date_at + DATE_CAP, p.fonts.date, white, base, date.c_str(), black);

    // The shadow: the letters, spread and softened, so white text reads on snow as well as sky.
    uint8_t tmp[W];
    memcpy(shade, text, n);
    for (int pass = 0; pass < 2; pass++) {
      for (int y = 0; y < o.h; y++)
        blur_line(shade + y * o.w, o.w, 1, 7, tmp);
      for (int x = 0; x < o.w; x++)
        blur_line(shade + x, o.h, o.w, 7, tmp);
    }
    for (size_t i = 0; i < n; i++)
      shade[i] = (uint8_t) (std::min(255, shade[i] * 3) * spot.shadow / 255);

    if (!status.empty()) {
      // The status sits in a rounded box of the row's own colour, like the full-size screen.
      const int x0 = left(pill_w) - o.x, y0 = top + status_at - o.y, r = pill_h / 2;
      for (int y = 0; y < pill_h; y++) {
        const float dy = y + 0.5f - r;
        const int in = r - (int) lroundf(sqrtf(std::max(0.0f, (float) r * r - dy * dy)));
        memset(shade + (y0 + y) * o.w + x0 + in, 235, (size_t) (pill_w - 2 * in));
      }
      canvas.print(left(pill_w) + PILL_X, top + status_at + PILL_Y + STATUS_CAP, p.fonts.status, white, base,
                   status.c_str(), black);
      const uint32_t c = view.eff.row.bgcolor;
      o.box_bottom = o.y + y0 + pill_h;
      o.box_color = (uint16_t) (((c >> 8) & 0xF800) | ((c >> 5) & 0x07E0) | ((c >> 3) & 0x001F));
      const uint32_t f = view.eff.row.color;
      o.box_ink = (uint16_t) (((f >> 8) & 0xF800) | ((f >> 5) & 0x07E0) | ((f >> 3) & 0x001F));
    }
    o.text = text;
    o.shade = shade;
  }

  xSemaphoreTake(p.glass, portMAX_DELAY);
  // Laid out for the spot of a file that has since gone: dropped, and drawn again on a later tick.
  if (p.files == file) {
    p.engine->set_overlay(o);
    std::swap(text, p.text);
    std::swap(shade, p.shade);
    p.text_key = key;
  }
  xSemaphoreGive(p.glass);
  heap_caps_free(text);
  heap_caps_free(shade);
}

// ---- what the board calls ----------------------------------------------------------

/// Main loop, once, after the display is up.
inline void begin(esphome::mipi_rgb::MipiRgb *display, const Fonts &fonts) {
  Player &p = player();
  p.display = display;
  p.fonts = fonts;
  p.glass = xSemaphoreCreateMutex();
  // Internal RAM: the scratch buffers inside are touched for every pixel drawn.
  void *room = heap_caps_malloc(sizeof(Engine), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (room == nullptr || p.glass == nullptr) {
    ESP_LOGE(TAG, "no memory for screensavers");
    return;
  }
  p.engine = new (room) Engine();
  load_config();
  install_pages();
  xTaskCreatePinnedToCore(run, "saver", 8192, nullptr, 1, &p.task, 0);
}

/// Main loop, every 50 ms. Returns true when the state screen must be painted now, because a
/// screensaver has just let go of the glass.
inline bool update(const onair::View &view, const Clock &clock, const std::string &server) {
  Player &p = player();
  if (p.task == nullptr)
    return false;
  {
    esphome::LockGuard guard(state().lock);
    if (state().server != server) {
      state().server = server;
      state().refresh_catalog = true;
    }
  }
  const Decision d = tick(view, clock, onair::effective_backlight() == 0, esphome::millis());
  const bool was = p.want_show.load();
  p.want_show = d.show;
  if (d.show)
    update_text(d, view);
  apply_staged();
  bool playing;
  {
    esphome::LockGuard guard(state().lock);
    playing = state().playing;
  }
  static bool was_playing = false;
  const bool let_go = (was && !d.show) || (was_playing && !playing);
  was_playing = playing;
  return let_go;
}

/// True while the picture on the glass is the player's. The state screen must not paint then.
inline bool owns_glass() {
  esphome::LockGuard guard(state().lock);
  return state().playing && player().want_show.load();
}

/// Runs a paint of the state screen with the player kept off the glass.
template<typename F> inline void paint_state(F paint) {
  Player &p = player();
  if (p.glass != nullptr)
    xSemaphoreTake(p.glass, portMAX_DELAY);
  paint();
  p.restart = true;  // the next frame, if there is one, must cover all of this
  if (p.glass != nullptr)
    xSemaphoreGive(p.glass);
}

/// One line for the `Saver` sensor: what is playing and how hard the panel works for it.
inline std::string report() {
  Player &p = player();
  char buf[96];
  esphome::LockGuard guard(state().lock);
  if (state().playing)
    snprintf(buf, sizeof(buf), "%s: %u ms a frame, %u frames", state().decision.saver.c_str(),
             (unsigned) (p.frame_us.load() / 1000), (unsigned) p.frames.load());
  else
    snprintf(buf, sizeof(buf), "%s", state().problem.empty() ? why_text(state().decision.why) : state().problem.c_str());
  return buf;
}

// ---- a picture of the glass --------------------------------------------------------

/// Reads the handle MipiRgb keeps to itself. A derived class may name a protected member.
struct GlassAccess : public esphome::mipi_rgb::MipiRgb {
  static esp_lcd_panel_handle_t handle(esphome::mipi_rgb::MipiRgb *d) { return d->*(&GlassAccess::handle_); }
};

/// GET /onair/glass.bmp, behind the device login: the framebuffer the LCD is showing, as a
/// 16-bit bitmap. It is how anyone checks the glass without standing in front of it.
class Glass : public AsyncWebHandler {
 public:
  bool canHandle(AsyncWebServerRequest *request) const override {
    char buf[AsyncWebServerRequest::URL_BUF_SIZE];
    return request->url_to(buf) == "/onair/glass.bmp";
  }
  void handleRequest(AsyncWebServerRequest *request) override {
    void *fb = nullptr;
    if (player().glass == nullptr ||
        esp_lcd_rgb_panel_get_frame_buffer(GlassAccess::handle(player().display), 1, &fb) != ESP_OK || fb == nullptr) {
      request->send(404, "text/plain", "no framebuffer");
      return;
    }
    // Sending takes over a second. A copy made between two frames shows one moment; without
    // room for a copy, the live framebuffer still shows the picture, with moving parts smeared.
    Player &p = player();
    void *copy = heap_caps_malloc(W * H * 2, MALLOC_CAP_SPIRAM);
    if (copy != nullptr) {
      xSemaphoreTake(p.glass, portMAX_DELAY);
      memcpy(copy, fb, W * H * 2);
      xSemaphoreGive(p.glass);
      fb = copy;
    }
    httpd_req_t *r = *request;
    httpd_resp_set_type(r, "image/bmp");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    uint8_t head[66] = {'B', 'M'};
    auto put32 = [&](int at, uint32_t v) {
      for (int i = 0; i < 4; i++)
        head[at + i] = (uint8_t) (v >> (8 * i));
    };
    put32(2, sizeof(head) + W * H * 2);
    put32(10, sizeof(head));
    put32(14, 40);
    put32(18, W);
    put32(22, (uint32_t) -H);  // negative: the first row is the top one
    head[26] = 1;
    head[28] = 16;
    head[30] = 3;  // colour masks follow
    put32(34, W * H * 2);
    put32(54, 0xF800);
    put32(58, 0x07E0);
    put32(62, 0x001F);
    httpd_resp_send_chunk(r, (const char *) head, sizeof(head));
    static uint16_t rows[W * 4];  // one httpd task, so one user
    const uint16_t *px = (const uint16_t *) fb;
    for (int y = 0; y < H; y += 4) {
      for (int i = 0; i < W * 4; i++)
        rows[i] = __builtin_bswap16(px[y * W + i]);
      if (httpd_resp_send_chunk(r, (const char *) rows, sizeof(rows)) != ESP_OK)
        break;
    }
    httpd_resp_send_chunk(r, nullptr, 0);
    heap_caps_free(copy);
  }
};

inline void install_glass() {
  static Glass glass;
  esphome::web_server_base::global_web_server_base->add_handler(&glass);
}

}  // namespace onair_saver
