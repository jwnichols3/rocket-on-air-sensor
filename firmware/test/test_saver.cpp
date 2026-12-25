// Tests for the screensavers: when one may play, the settings the page posts, and the engine's
// refusal of files that would make it read outside its buffer.
//
//   onair-saver-tests                   the rules, the settings and the page's data
//   onair-saver-tests FILE.onsaver...   the engine, playing and refusing these files
//
// NOT covered here: the player task, the download and the text drawn with the board's fonts
// (onair_saver_player.h). Those need the panel.
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include "onair_saver.h"
#include "onair_saver_engine.h"

namespace esphome {
uint32_t g_millis = 1000;
PrefStore g_prefs;
static ESPPreferences s_prefs;
ESPPreferences *global_preferences = &s_prefs;
namespace web_server_base {
static WebServerBase s_base;
WebServerBase *global_web_server_base = &s_base;
}  // namespace web_server_base
}  // namespace esphome
void (*g_task_yield_hook)() = nullptr;

using namespace onair_saver;

static int g_checks = 0, g_failures = 0;
#define CHECK(cond)                                         \
  do {                                                      \
    g_checks++;                                             \
    if (!(cond)) {                                          \
      g_failures++;                                         \
      printf("  FAIL  %s:%d  %s\n", __FILE__, __LINE__, #cond); \
    }                                                       \
  } while (0)
static void begin(const char *name) { printf("- %s\n", name); }

/// Friday, December 11 at 10:00, available for a while: a plain work morning.
static Input work_morning() {
  Input in;
  in.available = in.settled = in.clock_valid = true;
  in.busy = false;
  in.month = 12;
  in.day = 11;
  in.weekday = 4;
  in.minute = 10 * 60;
  return in;
}
static Decision at(const Input &in, const Config &c = default_config(), const Decision &p = {}) {
  return decide(c, in, p);
}

static void test_work_hours() {
  begin("work hours: off from 8:00 to 17:00, on from 17:00, weekends all day");
  Input in = work_morning();
  CHECK(!at(in).show && at(in).why == Why::WORK_HOURS);
  in.minute = 7 * 60 + 59;
  CHECK(at(in).show && at(in).why == Why::AFTER_HOURS);
  in.minute = 8 * 60;
  CHECK(!at(in).show);
  in.minute = 16 * 60 + 59;
  CHECK(!at(in).show);
  in.minute = 17 * 60;
  CHECK(at(in).show);
  in.weekday = 5;
  in.minute = 12 * 60;
  CHECK(at(in).show);
  in.weekday = 6;
  CHECK(at(in).show);

  begin("each day has hours of its own");
  Config c = default_config();
  c.day[4] = {(uint8_t) DayMode::WORK, 0, 7 * 60, 19 * 60};
  in = work_morning();
  in.minute = 18 * 60;
  CHECK(!at(in, c).show);
  in.weekday = 3;
  CHECK(at(in, c).show);
  c.day[5].mode = (uint8_t) DayMode::NEVER;
  in.weekday = 5;
  CHECK(!at(in, c).show);
}

static void test_priority() {
  begin("a holiday plays in work hours, and beats the after-hours choice");
  Config c = default_config();
  put(c.rule[HOLIDAY].saver, ID_BYTES, "sleigh");
  put(c.rule[AFTER_HOURS].saver, ID_BYTES, "hearth");
  c.rule[HOLIDAY].clock = 0;
  Input in = work_morning();
  in.day = 25;
  CHECK(at(in, c).show && at(in, c).why == Why::HOLIDAY && at(in, c).saver == "sleigh" && !at(in, c).clock);
  in.minute = 20 * 60;
  CHECK(at(in, c).saver == "sleigh");
  put(c.holiday[0].saver, ID_BYTES, "lights");
  CHECK(at(in, c).saver == "lights");

  begin("the options are independent");
  c.rule[HOLIDAY].on = 0;
  CHECK(at(in, c).why == Why::AFTER_HOURS && at(in, c).saver == "hearth" && at(in, c).clock);
  c.rule[AFTER_HOURS].on = 0;
  CHECK(!at(in, c).show && at(in, c).why == Why::ALL_OFF);
  c.rule[ANY_TIME].on = 1;
  CHECK(at(in, c).show && at(in, c).why == Why::ANY_TIME);

  begin("a holiday range runs over New Year");
  const Holiday h = default_config().holiday[0];
  CHECK(!in_dates(h, 12, 23) && in_dates(h, 12, 24) && in_dates(h, 12, 31) && in_dates(h, 1, 1) && !in_dates(h, 1, 2));
}

static void test_never_covers_a_call() {
  begin("nothing plays unless the panel shows AVAILABLE - not even a preview over a call");
  Decision preview;
  preview.saver = "village";
  for (int when = 0; when < 3; when++) {
    Input in = work_morning();
    in.day = when == 0 ? 25 : 11;
    in.weekday = when == 1 ? 5 : 4;
    Config c = default_config();
    c.rule[ANY_TIME].on = 1;
    CHECK(at(in, c).show);
    in.available = in.settled = false;
    CHECK(!at(in, c).show);
    in.busy = true;
    in.preview = true;
    CHECK(!at(in, c, preview).show);
    in.busy = false;  // a calm row that is not `available`: only an asked-for preview may cover it
    CHECK(at(in, c, preview).show);
    in.preview = false;
    CHECK(!at(in, c).show);
  }

  begin("a dark screen stays dark");
  Input in = work_morning();
  in.day = 25;
  in.screen_off = in.preview = true;
  CHECK(!at(in, default_config(), preview).show);

  begin("no clock: the dated options wait, the any-time option does not");
  in = work_morning();
  in.clock_valid = false;
  CHECK(!at(in).show && at(in).why == Why::NO_CLOCK);
  Config c = default_config();
  c.rule[ANY_TIME].on = 1;
  CHECK(at(in, c).show);
}

static void test_tick() {
  begin("the tick: settles for ten seconds, and lets go at once for a call or lost contact");
  onair::held().table = {{"available", "AVAILABLE", false, 0xffffff, 0x0b6e2e},
                         {"away", "AWAY", false, 0xffffff, 0x333333},
                         {"on-air", "ON AIR", true, 0xffffff, 0xc1121f}};
  onair::held().have = true;
  state().config = default_config();
  Clock clock;
  clock.valid = true;
  clock.month = 12;
  clock.day = 25;
  clock.weekday = 4;
  clock.hour = 9;
  auto run = [&](const char *key, uint32_t now, uint32_t contact, bool off = false) {
    esphome::g_millis = now;
    return tick(onair::compute_view(key, contact), clock, off, now);
  };
  CHECK(!run("on-air", 1000, 1000).show);
  CHECK(!run("available", 2000, 2000).show);
  CHECK(!run("available", 11900, 11900).show);
  CHECK(run("available", 12000, 12000).show);
  CHECK(!run("on-air", 12050, 12050).show);
  CHECK(!run("available", 12100, 12100).show);
  CHECK(run("available", 22100, 22100).show);
  CHECK(!run("available", 22150, 22150, true).show);
  CHECK(!run("away", 40000, 40000).show);
  run("available", 50000, 50000);
  CHECK(run("available", 70000, 70000).show);
  CHECK(!run("available", 70000 + onair::CONNECTION_LOST_MS + 1000, 70000).show);
  CHECK(state().date == "Friday, December 25");
}

static AsyncWebServerRequest post(const std::vector<std::pair<std::string, std::string>> &fields,
                                  const char *origin = nullptr) {
  AsyncWebServerRequest req(HTTP_POST, "/onair/savers.json");
  for (const auto &f : fields)
    req.set_param(f.first, f.second);
  if (origin != nullptr) {
    req.set_header("Origin", origin);
    req.set_header("Host", "10.42.14.239");
  }
  Api api;
  api.handleRequest(&req);
  return req;
}
static bool says(const AsyncWebServerRequest &r, const char *text) { return r.body.find(text) != std::string::npos; }

static void test_api() {
  esphome::g_prefs.reset();
  state().config = default_config();
  g_task_yield_hook = apply_staged;
  const std::string week = "0.08:00.17:00,0.07:00.19:00,0.08:00.17:00,0.07:00.19:00,0.08:00.12:00,1.08:00.17:00,2.09:00.10:00";

  begin("saved settings are used and survive a restart");
  auto r = post({{"action", "save"},
                 {"days", week},
                 {"rules", "1.0.0.lights,1.1.0.hearth,0.1.1.village"},
                 {"holidays", "1.12-24.01-01.sleigh.Christmas,0.07-04.07-04..Fourth of July"}});
  CHECK(r.status == 200 && says(r, "\"ok\":true"));
  state().config = default_config();
  load_config();
  const Config &c = state().config;
  CHECK(c.day[1].start == 7 * 60 && c.day[1].end == 19 * 60 && c.day[4].end == 12 * 60 && c.day[6].mode == 2);
  CHECK(std::string(c.rule[0].saver) == "lights" && c.rule[0].clock == 0 && c.rule[1].clock == 1 && c.rule[2].on == 0);
  CHECK(c.holidays_n == 2 && std::string(c.holiday[1].name) == "Fourth of July" && c.holiday[1].on == 0);

  begin("one part can be saved without the others");
  CHECK(post({{"action", "save"}, {"holidays", ""}}).status == 200);
  CHECK(state().config.holidays_n == 0 && state().config.day[1].start == 7 * 60);

  begin("a bad value changes nothing");
  const Config before = state().config;
  const char *bad_days[] = {"", "0.08:00.17:00", "0.17:00.08:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00",
                            "3.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00",
                            "0.8am.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00,1.08:00.17:00"};
  for (const char *d : bad_days)
    CHECK(post({{"action", "save"}, {"days", d}}).status == 400);
  for (const char *d : {"1.1.1.village", "1.1.1.../x,1.1.1.a,1.1.1.a", "2.1.1.a,1.1.1.a,1.1.1.a", "1.1.1.,1.1.1.a,1.1.1.a"})
    CHECK(post({{"action", "save"}, {"rules", d}}).status == 400);
  for (const char *d : {"1.13-01.01-01..x", "1.02-30.03-01..x", "1.12-24.01-01..", "1.12-24.01-01.Bad.x",
                        "1.12-24.01-01..a name that is far too long to fit"})
    CHECK(post({{"action", "save"}, {"holidays", d}}).status == 400);
  CHECK(post({{"action", "save"}}).status == 400);
  CHECK(post({{"action", "reboot"}}).status == 400);
  CHECK(memcmp(&before, &state().config, sizeof(before)) == 0);

  begin("a request from another site is refused");
  CHECK(post({{"action", "save"}, {"holidays", "1.12-24.01-01..x"}}, "http://evil.example").status == 400);
  CHECK(post({{"action", "stop"}}, "http://10.42.14.239").status == 200);

  begin("a write that does not land is reported and not used");
  esphome::g_prefs.fail_sync = true;
  CHECK(post({{"action", "save"}, {"holidays", "1.12-24.01-01..x"}}).status == 400);
  CHECK(state().config.holidays_n == 0);
  esphome::g_prefs.fail_sync = false;

  begin("a busy main loop gives an answer and leaves nothing behind");
  g_task_yield_hook = nullptr;
  CHECK(says(post({{"action", "save"}, {"holidays", "1.12-24.01-01..x"}}), "Nothing was changed"));
  g_task_yield_hook = apply_staged;
  apply_staged();
  CHECK(state().config.holidays_n == 0);

  begin("the fullest settings fit the panel's 1 kB post, one part at a time");
  std::string holidays;
  for (int i = 0; i < (int) MAX_HOLIDAYS; i++)
    holidays += std::string(i ? "," : "") + "1.12-24.01-01.a-very-long-screensaver-name-1.A name of twenty-four ch";
  CHECK(post({{"action", "save"}, {"holidays", holidays}}).status == 200);
  CHECK(holidays.size() < 850);

  begin("names from the Receiver cannot break the page's data");
  state().catalog = {{"a", "Say \"hi\" \\ there\n", "x", "1"}};
  CHECK(to_json().find("Say \\\"hi\\\" \\\\ there ") != std::string::npos);

  begin("the settings pages sit behind the device login");
  install_pages();
  auto *base = esphome::web_server_base::global_web_server_base;
  CHECK(base->with_auth.size() == 2 && base->without_auth.empty());
  CHECK(onair::config_page("", onair::Submitted::APPLIED, "").find("/onair/savers") != std::string::npos);
}

// ---- the engine --------------------------------------------------------------------

static void sink(void *, int x, int y, int w, int h, const uint16_t *) {
  CHECK(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= W && y + h <= H);
}
static void seal(std::vector<uint8_t> &f) {
  const uint32_t c = crc32(f.data() + HEADER_BYTES, rd32(f.data() + 32) - HEADER_BYTES);
  for (int i = 0; i < 4; i++)
    f[40 + i] = (uint8_t) (c >> (8 * i));
}

static void test_file(const char *path) {
  FILE *f = fopen(path, "rb");
  CHECK(f != nullptr);
  if (f == nullptr)
    return;
  std::vector<uint8_t> all;
  uint8_t buf[65536];
  for (size_t n; (n = fread(buf, 1, sizeof(buf), f)) > 0;)
    all.insert(all.end(), buf, buf + n);
  fclose(f);
  const uint32_t panel = rd32(all.data() + 32);
  all.resize(panel);  // what the Receiver sends the panel; a read past it is caught

  printf("- %s: plays, and refuses damage\n", strrchr(path, '/') + 1);
  auto e = std::make_unique<Engine>();
  const char *wrong = e->load(all.data(), panel);
  CHECK(wrong == nullptr);
  if (wrong != nullptr) {
    printf("        %s\n", wrong);
    return;
  }
  // Both ends of the clock: the panel runs for weeks and its millisecond counter wraps.
  for (uint32_t t : {0u, 40u, 5000u, 86400000u, 0x7FFFFFFFu, 0xFFFFFFF0u})
    CHECK(e->frame(t, sink, nullptr, nullptr) >= 0);
  CHECK(e->frame(50, sink, [](void *) { return true; }, nullptr) == -1);
  CHECK(e->frame(50, sink, nullptr, nullptr) == TX * TY);

  auto bad = all;
  bad[panel - 1] ^= 1;
  CHECK(e->load(bad.data(), panel) != nullptr && !e->ready());
  CHECK(e->load(all.data(), panel - 1) != nullptr);
  CHECK(e->load(all.data(), 20) != nullptr);

  // Any bytes at all in the header and tables, with a checksum that agrees: refused or played,
  // never read out of bounds.
  const uint32_t table = HEADER_BYTES + rd16(all.data() + 14) * 16u + rd16(all.data() + 16) * 64u;
  int played = 0;
  for (uint32_t i = 0; i < 400; i++) {
    bad = all;
    for (uint32_t k = 0; k <= i % 3; k++) {
      const uint32_t h = mix(i + 1, k + 1);
      uint32_t at = 12 + h % (table - 12);
      if (at >= 32 && at < 44)
        at = 14;
      static const uint8_t EDGE[] = {0, 1, 0x7F, 0x80, 0xFF};
      bad[at] = (h >> 20) % 2 ? EDGE[(h >> 24) % 5] : (uint8_t) (h >> 24);
    }
    seal(bad);
    if (e->load(bad.data(), panel) != nullptr)
      continue;
    played++;
    for (uint32_t t : {0u, 777u, 0xFFFFFF00u})
      e->frame(t, sink, nullptr, nullptr);
  }
  printf("        %d of 400 altered files were playable\n", played);
}

int main(int argc, char **argv) {
  printf("\nscreensaver tests\n\n");
  if (argc == 1) {
    test_work_hours();
    test_priority();
    test_never_covers_a_call();
    test_tick();
    test_api();
  }
  for (int i = 1; i < argc; i++)
    test_file(argv[i]);
  printf("\n%d checks, %d failed\n", g_checks, g_failures);
  return g_failures == 0 ? 0 : 1;
}
