#pragma once
//
// WHEN a screensaver may cover the glass, the settings behind that, and the page that edits
// them (/onair/savers). Drawing is onair_saver_engine.h; the task, the download and the glass
// are onair_saver_player.h. This file has no hardware in it, so the host tests cover all of it.
//
// THE ONE RULE EVERYTHING ELSE HANGS OFF: a screensaver may cover the `available` row and
// nothing else, and only while the panel is actually hearing the Receiver. The light exists to
// say when a call is live, so any other state, and any doubt about the state, takes the glass.

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "onair_page.h"
#include "onair_table.h"

namespace onair_saver {

inline constexpr const char *AVAILABLE_KEY = "available";
/// How long `available` must hold before a screensaver covers it. A call that ends and starts
/// again within seconds then shows plain states and not a flash of snow in between.
inline constexpr uint32_t SETTLE_MS = 10000;
inline constexpr uint32_t PREVIEW_MS = 60000;
inline constexpr size_t MAX_HOLIDAYS = 8;
inline constexpr size_t ID_BYTES = 32;
inline constexpr size_t NAME_BYTES = 25;

/// The three reasons to play one, strongest first.
enum When : uint8_t { HOLIDAY = 0, AFTER_HOURS = 1, ANY_TIME = 2, WHEN_COUNT = 3 };

struct Rule {
  uint8_t on;
  uint8_t clock;   // date and time on top
  uint8_t status;  // the word AVAILABLE on top
  char saver[ID_BYTES];
};

enum class DayMode : uint8_t {
  WORK = 0,   // plays outside start..end
  OFF = 1,    // a day off: plays all day
  NEVER = 2,  // no after-hours screensaver on this day
};
struct Day {
  uint8_t mode;
  uint8_t pad;
  uint16_t start, end;  // minutes since midnight
};

struct Holiday {
  uint8_t on;
  uint8_t from_month, from_day, to_month, to_day;
  char name[NAME_BYTES];
  char saver[ID_BYTES];  // empty: the holiday rule's own choice
};

/// A POD, because that is what an ESPHome preference stores.
struct Config {
  uint16_t magic;
  uint16_t holidays_n;
  Rule rule[WHEN_COUNT];
  Day day[7];  // Monday first
  Holiday holiday[MAX_HOLIDAYS];
};
/// Changes with the record layout: a record written by another layout is refused, not decoded.
inline constexpr uint16_t CONFIG_MAGIC = 0x5A01;

inline void put(char *dst, size_t n, const char *src) {
  memset(dst, 0, n);
  strncpy(dst, src, n - 1);
}

inline Config default_config() {
  Config c;
  memset(&c, 0, sizeof(c));
  c.magic = CONFIG_MAGIC;
  c.rule[HOLIDAY] = {1, 1, 1, {}};
  c.rule[AFTER_HOURS] = {1, 1, 1, {}};
  c.rule[ANY_TIME] = {0, 1, 1, {}};
  for (auto &r : c.rule)
    put(r.saver, sizeof(r.saver), "village");
  for (int i = 0; i < 7; i++)
    c.day[i] = {(uint8_t) (i < 5 ? DayMode::WORK : DayMode::OFF), 0, 8 * 60, 17 * 60};
  c.holidays_n = 1;
  c.holiday[0] = {1, 12, 24, 1, 1, {}, {}};
  put(c.holiday[0].name, NAME_BYTES, "Christmas");
  return c;
}

// ---- the decision ------------------------------------------------------------------

struct Input {
  bool available{false};   // the glass would draw a refreshed `available` row
  bool settled{false};     // and has for SETTLE_MS
  bool busy{true};         // a call may be live, or the panel cannot tell
  bool screen_off{false};  // night schedule, Sleep, or the Beta control
  bool clock_valid{false};
  uint8_t month{0}, day{0};
  uint8_t weekday{0};  // 0 is Monday
  uint16_t minute{0};  // since midnight
  bool preview{false};
};

enum class Why : uint8_t {
  PREVIEW,
  HOLIDAY,
  AFTER_HOURS,
  ANY_TIME,
  NOT_AVAILABLE,
  SETTLING,
  SCREEN_OFF,
  WORK_HOURS,
  NO_CLOCK,
  ALL_OFF,
};

struct Decision {
  bool show{false};
  Why why{Why::ALL_OFF};
  std::string saver;
  bool clock{false};
  bool status{false};
};

inline const char *why_text(Why w) {
  switch (w) {
    case Why::PREVIEW: return "Previewing for a minute.";
    case Why::HOLIDAY: return "Playing: it is a holiday.";
    case Why::AFTER_HOURS: return "Playing: outside work hours.";
    case Why::ANY_TIME: return "Playing: set to play whenever you are available.";
    case Why::NOT_AVAILABLE: return "Not playing: the panel is not showing AVAILABLE.";
    case Why::SETTLING: return "Starting in a few seconds.";
    case Why::SCREEN_OFF: return "Not playing: the screen is off (night schedule or Sleep).";
    case Why::WORK_HOURS: return "Not playing: these are work hours.";
    case Why::NO_CLOCK: return "Not playing: the panel has no time from the network yet.";
    default: return "Not playing: every option below is off.";
  }
}

/// Dates compare as month*100+day. A range may run over New Year.
inline bool in_dates(const Holiday &h, uint8_t month, uint8_t day) {
  const int now = month * 100 + day, from = h.from_month * 100 + h.from_day, to = h.to_month * 100 + h.to_day;
  return from <= to ? (now >= from && now <= to) : (now >= from || now <= to);
}

inline bool outside_hours(const Day &d, uint16_t minute) {
  switch ((DayMode) d.mode) {
    case DayMode::OFF: return true;
    case DayMode::NEVER: return false;
    default: return minute < d.start || minute >= d.end;
  }
}

inline Decision decide(const Config &c, const Input &in, const Decision &preview) {
  Decision d;
  if (in.screen_off) {
    d.why = Why::SCREEN_OFF;
    return d;
  }
  // A preview may cover any calm row, but never a busy one.
  if (in.preview && !in.busy) {
    d = preview;
    d.show = true;
    d.why = Why::PREVIEW;
    return d;
  }
  if (!in.available) {
    d.why = Why::NOT_AVAILABLE;
    return d;
  }
  auto play = [&](When w, const char *saver, Why why) {
    d.show = in.settled;
    d.why = in.settled ? why : Why::SETTLING;
    d.saver = saver[0] ? saver : c.rule[w].saver;
    d.clock = c.rule[w].clock != 0;
    d.status = c.rule[w].status != 0;
  };
  if (in.clock_valid && c.rule[HOLIDAY].on) {
    for (size_t i = 0; i < c.holidays_n && i < MAX_HOLIDAYS; i++) {
      if (c.holiday[i].on && in_dates(c.holiday[i], in.month, in.day)) {
        play(HOLIDAY, c.holiday[i].saver, Why::HOLIDAY);
        return d;
      }
    }
  }
  if (in.clock_valid && c.rule[AFTER_HOURS].on && outside_hours(c.day[in.weekday % 7], in.minute)) {
    play(AFTER_HOURS, "", Why::AFTER_HOURS);
    return d;
  }
  if (c.rule[ANY_TIME].on) {
    play(ANY_TIME, "", Why::ANY_TIME);
    return d;
  }
  const bool needs_clock = c.rule[HOLIDAY].on || c.rule[AFTER_HOURS].on;
  d.why = !needs_clock ? Why::ALL_OFF : (in.clock_valid ? Why::WORK_HOURS : Why::NO_CLOCK);
  return d;
}

// ---- shared state ------------------------------------------------------------------

struct Item {
  std::string id, name, theme, etag;
};

/// What the page, the main loop and the player task share. Everything here is read and
/// written under `lock`, except where a comment says one task owns it.
struct State {
  esphome::Mutex lock;
  Config config{default_config()};
  std::vector<Item> catalog;
  bool catalog_known{false};
  std::string problem;  // why the last download failed, in words for the page

  Decision decision;
  bool playing{false};  // pixels of a screensaver are on the glass
  Input input;
  std::string clock, date, label;
  uint16_t night_sleep{0}, night_wake{0};
  bool night_on{false};
  std::string server;

  Decision preview;
  uint32_t preview_until{0};
  bool preview_on{false};

  // A change posted by the page, applied and saved by the main loop.
  Config staged;
  bool staged_armed{false}, staged_done{false}, staged_ok{false};
  bool refresh_catalog{true};
};

inline State &state() {
  static State s;
  return s;
}

inline esphome::ESPPreferenceObject &config_pref() {
  // First call and not static-init: global_preferences exists only after its component set up.
  static esphome::ESPPreferenceObject pref = esphome::global_preferences->make_preference<Config>(0x0A175A5A);
  return pref;
}

inline bool plausible(const Config &c) {
  if (c.magic != CONFIG_MAGIC || c.holidays_n > MAX_HOLIDAYS)
    return false;
  for (const auto &r : c.rule)
    if (r.saver[ID_BYTES - 1] != 0)
      return false;
  for (const auto &h : c.holiday)
    if (h.saver[ID_BYTES - 1] != 0 || h.name[NAME_BYTES - 1] != 0)
      return false;
  return true;
}

inline void load_config() {
  Config stored;
  memset(&stored, 0, sizeof(stored));
  if (config_pref().load(&stored) && plausible(stored)) {
    esphome::LockGuard guard(state().lock);
    state().config = stored;
  }
}

/// Main loop. Saves a staged change and proves it landed by reading it back: save() only
/// queues, and a flash write can fail with space apparently free.
inline void apply_staged() {
  Config next;
  {
    esphome::LockGuard guard(state().lock);
    if (!state().staged_armed || state().staged_done)
      return;
    next = state().staged;
  }
  bool ok = config_pref().save(&next);
  esphome::global_preferences->sync();
  Config got;
  memset(&got, 0, sizeof(got));
  ok = ok && config_pref().load(&got) && memcmp(&got, &next, sizeof(got)) == 0;
  esphome::LockGuard guard(state().lock);
  if (ok)
    state().config = next;
  state().staged_ok = ok;
  state().staged_done = true;
}

// ---- the page's data ---------------------------------------------------------------

inline std::string quoted(const std::string &in) {
  std::string out = "\"";
  for (char ch : in) {
    if (ch == '"' || ch == '\\') {
      out += '\\';
      out += ch;
    } else if ((unsigned char) ch < 0x20) {
      out += ' ';
    } else {
      out += ch;
    }
  }
  return out + "\"";
}
inline const char *yes(bool b) { return b ? "true" : "false"; }
inline std::string month_day(uint8_t m, uint8_t d) {
  char b[8];
  snprintf(b, sizeof(b), "%02u-%02u", (unsigned) (m % 100), (unsigned) (d % 100));
  return b;
}

inline std::string to_json() {
  State &s = state();
  esphome::LockGuard guard(s.lock);
  std::string h;
  h.reserve(2600 + s.catalog.size() * 110);
  h += "{\"playing\":";
  h += yes(s.playing);
  h += ",\"preview\":";
  h += yes(s.preview_on);
  h += ",\"why\":" + quoted(why_text(s.decision.why));
  h += ",\"saver\":" + quoted(s.decision.saver);
  h += ",\"problem\":" + quoted(s.problem);
  h += ",\"state\":" + quoted(s.label) + ",\"clock\":" + quoted(s.clock) + ",\"date\":" + quoted(s.date);
  h += ",\"server\":" + quoted(s.server);
  h += ",\"night\":";
  h += s.night_on ? "[" + quoted(onair::hhmm(s.night_sleep)) + "," + quoted(onair::hhmm(s.night_wake)) + "]" : "null";
  h += ",\"catalog\":";
  h += yes(s.catalog_known);
  h += ",\"savers\":[";
  for (size_t i = 0; i < s.catalog.size(); i++) {
    if (i)
      h += ",";
    h += "{\"id\":" + quoted(s.catalog[i].id) + ",\"name\":" + quoted(s.catalog[i].name) +
         ",\"theme\":" + quoted(s.catalog[i].theme) + "}";
  }
  h += "],\"rules\":[";
  for (int i = 0; i < WHEN_COUNT; i++) {
    const Rule &r = s.config.rule[i];
    if (i)
      h += ",";
    h += std::string("{\"on\":") + yes(r.on) + ",\"clock\":" + yes(r.clock) + ",\"status\":" + yes(r.status) +
         ",\"saver\":" + quoted(r.saver) + "}";
  }
  h += "],\"days\":[";
  for (int i = 0; i < 7; i++) {
    const Day &d = s.config.day[i];
    if (i)
      h += ",";
    h += "{\"mode\":" + std::to_string((int) d.mode) + ",\"start\":" + quoted(onair::hhmm(d.start)) +
         ",\"end\":" + quoted(onair::hhmm(d.end)) + "}";
  }
  h += "],\"holidays\":[";
  for (size_t i = 0; i < s.config.holidays_n && i < MAX_HOLIDAYS; i++) {
    const Holiday &d = s.config.holiday[i];
    if (i)
      h += ",";
    h += std::string("{\"on\":") + yes(d.on) + ",\"from\":" + quoted(month_day(d.from_month, d.from_day)) +
         ",\"to\":" + quoted(month_day(d.to_month, d.to_day)) + ",\"name\":" + quoted(d.name) +
         ",\"saver\":" + quoted(d.saver) + "}";
  }
  h += "]}";
  return h;
}

// ---- the page's changes ------------------------------------------------------------

inline bool good_id(const std::string &id) {
  if (id.empty() || id.size() >= ID_BYTES)
    return false;
  for (char c : id)
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-'))
      return false;
  return true;
}

inline std::vector<std::string> split(const std::string &in, char by) {
  std::vector<std::string> out;
  size_t at = 0;
  for (;;) {
    const size_t next = in.find(by, at);
    out.push_back(in.substr(at, next == std::string::npos ? std::string::npos : next - at));
    if (next == std::string::npos)
      return out;
    at = next + 1;
  }
}

inline bool parse_month_day(const std::string &t, uint8_t &month, uint8_t &day) {
  static const uint8_t DAYS[] = {31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  if (t.size() != 5 || t[2] != '-')
    return false;
  for (int i : {0, 1, 3, 4})
    if (t[i] < '0' || t[i] > '9')
      return false;
  const int m = (t[0] - '0') * 10 + (t[1] - '0'), d = (t[3] - '0') * 10 + (t[4] - '0');
  if (m < 1 || m > 12 || d < 1 || d > DAYS[m - 1])
    return false;
  month = (uint8_t) m;
  day = (uint8_t) d;
  return true;
}

/// `rules`: three of `on.clock.status.saver`, comma separated. Order: holiday, after hours, any time.
inline bool parse_rules(const std::string &text, Config &c, std::string &note) {
  const auto rows = split(text, ',');
  if (rows.size() != WHEN_COUNT) {
    note = "expected three rules";
    return false;
  }
  for (size_t i = 0; i < rows.size(); i++) {
    const auto f = split(rows[i], '.');
    if (f.size() != 4 || !good_id(f[3])) {
      note = "choose a screensaver for every option";
      return false;
    }
    for (int k = 0; k < 3; k++) {
      if (f[k] != "0" && f[k] != "1") {
        note = "an option must be on or off";
        return false;
      }
    }
    Rule &r = c.rule[i];
    r.on = f[0] == "1";
    r.clock = f[1] == "1";
    r.status = f[2] == "1";
    put(r.saver, sizeof(r.saver), f[3].c_str());
  }
  return true;
}

/// `days`: seven of `mode.HH:MM.HH:MM`, comma separated, Monday first.
inline bool parse_days(const std::string &text, Config &c, std::string &note) {
  const auto rows = split(text, ',');
  if (rows.size() != 7) {
    note = "expected seven days";
    return false;
  }
  for (size_t i = 0; i < rows.size(); i++) {
    const auto f = split(rows[i], '.');
    uint16_t a = 0, b = 0;
    if (f.size() != 3 || f[0].size() != 1 || f[0][0] < '0' || f[0][0] > '2' || !onair::parse_hhmm(f[1], a) ||
        !onair::parse_hhmm(f[2], b)) {
      note = "every day needs a start and an end time";
      return false;
    }
    if (f[0] == "0" && a >= b) {
      note = "work must end after it starts, on the same day";
      return false;
    }
    c.day[i] = {(uint8_t) (f[0][0] - '0'), 0, a, b};
  }
  return true;
}

/// `holidays`: up to eight of `on.MM-DD.MM-DD.saver.name`, comma separated. The saver may be empty.
inline bool parse_holidays(const std::string &text, Config &c, std::string &note) {
  memset(c.holiday, 0, sizeof(c.holiday));
  c.holidays_n = 0;
  if (text.empty())
    return true;
  const auto rows = split(text, ',');
  if (rows.size() > MAX_HOLIDAYS) {
    note = "there is room for eight holidays";
    return false;
  }
  for (const auto &row : rows) {
    const auto f = split(row, '.');
    Holiday &h = c.holiday[c.holidays_n];
    if (f.size() != 5 || (f[0] != "0" && f[0] != "1") || !parse_month_day(f[1], h.from_month, h.from_day) ||
        !parse_month_day(f[2], h.to_month, h.to_day) || (!f[3].empty() && !good_id(f[3]))) {
      note = "every holiday needs a first and last date";
      return false;
    }
    const std::string name = onair::trim(f[4]);
    if (name.empty() || name.size() >= NAME_BYTES) {
      note = "every holiday needs a name of up to 24 characters";
      return false;
    }
    h.on = f[0] == "1";
    put(h.name, sizeof(h.name), name.c_str());
    put(h.saver, sizeof(h.saver), f[3].c_str());
    c.holidays_n++;
  }
  return true;
}

inline bool save_from_page(const Config &next, std::string &note) {
  {
    esphome::LockGuard guard(state().lock);
    if (state().staged_armed) {
      note = "another change is still being saved - try again";
      return false;
    }
    state().staged = next;
    state().staged_done = false;
    state().staged_armed = true;
  }
  // 6 s: the main loop can sit in one HTTP request for up to 5.
  for (int i = 0; i < 600; i++) {
    vTaskDelay(pdMS_TO_TICKS(10));
    esphome::LockGuard guard(state().lock);
    if (state().staged_done) {
      state().staged_armed = false;
      note = state().staged_ok ? "Saved." : "The panel could not store that.";
      return state().staged_ok;
    }
  }
  esphome::LockGuard guard(state().lock);
  state().staged_armed = false;
  note = "The panel is busy. Nothing was changed. Try again.";
  return false;
}

inline bool handle_post(AsyncWebServerRequest *request, std::string &note) {
  if (!onair::origin_is_ours(request)) {
    note = "refused: this request came from another site";
    return false;
  }
  const std::string action = onair::param(request, "action");
  if (action == "stop") {
    esphome::LockGuard guard(state().lock);
    state().preview_on = false;
    note = "Preview stopped.";
    return true;
  }
  if (action == "refresh") {
    esphome::LockGuard guard(state().lock);
    state().refresh_catalog = true;
    note = "Asked the Receiver for the list.";
    return true;
  }
  if (action == "preview") {
    const std::string id = onair::param(request, "saver");
    if (!good_id(id)) {
      note = "that is not a screensaver";
      return false;
    }
    esphome::LockGuard guard(state().lock);
    state().preview.saver = id;
    state().preview.clock = onair::param(request, "clock") == "1";
    state().preview.status = onair::param(request, "status") == "1";
    state().preview_until = esphome::millis() + PREVIEW_MS;
    state().preview_on = true;
    note = "Playing on the panel for a minute.";
    return true;
  }
  if (action != "save") {
    note = "unknown action";
    return false;
  }
  Config next;
  {
    esphome::LockGuard guard(state().lock);
    next = state().config;
  }
  // Each part is optional and saved on its own: the panel accepts at most 1 kB in one post.
  bool any = false;
  if (request->hasParam("rules")) {
    any = true;
    if (!parse_rules(onair::param(request, "rules"), next, note))
      return false;
  }
  if (request->hasParam("days")) {
    any = true;
    if (!parse_days(onair::param(request, "days"), next, note))
      return false;
  }
  if (request->hasParam("holidays")) {
    any = true;
    if (!parse_holidays(onair::param(request, "holidays"), next, note))
      return false;
  }
  if (!any) {
    note = "nothing to save";
    return false;
  }
  return save_from_page(next, note);
}

/// GET and POST /onair/savers.json, behind the device login.
class Api : public AsyncWebHandler {
 public:
  bool canHandle(AsyncWebServerRequest *request) const override {
    char buf[AsyncWebServerRequest::URL_BUF_SIZE];
    return request->url_to(buf) == "/onair/savers.json";
  }
  void handleRequest(AsyncWebServerRequest *request) override {
    if (request->method() != HTTP_POST) {
      const std::string body = to_json();
      request->send(200, "application/json", body.c_str());
      return;
    }
    std::string note;
    const bool ok = handle_post(request, note);
    const std::string body = std::string("{\"ok\":") + yes(ok) + ",\"note\":" + quoted(note) + "}";
    request->send(ok ? 200 : 400, "application/json", body.c_str());
  }
};

/// The page itself, a gzipped file in flash. Not cached: a reflash can change it.
class PageFile : public AsyncWebHandler {
 public:
  bool canHandle(AsyncWebServerRequest *request) const override {
    char buf[AsyncWebServerRequest::URL_BUF_SIZE];
    return request->url_to(buf) == "/onair/savers";
  }
  void handleRequest(AsyncWebServerRequest *request) override {
    AsyncWebServerResponse *response =
        request->beginResponse(200, onair::HTML_TYPE, onair::ONAIR_SAVERS_GZ, sizeof(onair::ONAIR_SAVERS_GZ));
    response->addHeader("Content-Encoding", "gzip");
    response->addHeader("Cache-Control", "no-cache");
    request->send(response);
  }
};

inline void install_pages() {
  static Api api;
  static PageFile page;
  auto *base = esphome::web_server_base::global_web_server_base;
  if (base == nullptr)
    return;
  base->add_handler(&page);
  base->add_handler(&api);
  onair::board_links() = "<a href=\"/onair/savers\"><strong>Screensavers</strong></a> &middot; ";
}

// ---- the main loop's tick ----------------------------------------------------------

struct Clock {
  bool valid{false};
  uint8_t month{0}, day{0}, weekday{0}, hour{0}, minute{0};
};

/// "Friday, December 25"
inline std::string format_date(const Clock &c) {
  static const char *const DAYS[] = {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"};
  static const char *const MONTHS[] = {"January", "February", "March",     "April",   "May",      "June",
                                       "July",    "August",   "September", "October", "November", "December"};
  if (!c.valid || c.month < 1 || c.month > 12)
    return "";
  return std::string(DAYS[c.weekday % 7]) + ", " + MONTHS[c.month - 1] + " " + std::to_string((int) c.day);
}

/// Decides, and publishes the answer for the page and the player.
inline Decision tick(const onair::View &view, const Clock &clock, bool screen_off, uint32_t now_ms) {
  static bool was_available = false;
  static uint32_t since = 0;
  const bool calm = view.shape == onair::Shape::CALM_HEAVY || view.shape == onair::Shape::CALM_LIGHT;
  const bool available = calm && !view.unrefreshed && view.key == AVAILABLE_KEY;
  if (available && !was_available)
    since = now_ms;
  was_available = available;

  State &s = state();
  esphome::LockGuard guard(s.lock);
  if (s.preview_on && (int32_t) (now_ms - s.preview_until) >= 0)
    s.preview_on = false;
  Input in;
  in.available = available;
  in.settled = available && now_ms - since >= SETTLE_MS;
  in.busy = !calm;
  in.screen_off = screen_off;
  in.clock_valid = clock.valid;
  in.month = clock.month;
  in.day = clock.day;
  in.weekday = clock.weekday;
  in.minute = (uint16_t) (clock.hour * 60 + clock.minute);
  in.preview = s.preview_on;
  s.input = in;
  s.decision = decide(s.config, in, s.preview);
  s.label = view.eff.known ? view.eff.row.label : view.key;
  s.clock = onair::format_clock(clock.valid, clock.hour, clock.minute);
  s.date = format_date(clock);
  s.night_on = onair::held().night_in.enabled;
  s.night_sleep = onair::held().night_in.sleep_min;
  s.night_wake = onair::held().night_in.wake_min;
  return s.decision;
}

}  // namespace onair_saver
