// Draws frames of an `.onsaver` file with the panel's own engine and writes PNG files.
//
//   render FILE OUTDIR MS [MS ...]      writes OUTDIR/<MS>.png
//
// Plays 40 steps up to each requested time first, so a frame is built the way the panel
// builds it - from repainted tiles - and a missed tile shows up as a visible scar. Each
// result is compared with a full repaint of the same moment, and a difference is an error.
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <string>
#include <vector>

#include "onair_saver_engine.h"

using namespace onair_saver;

static uint16_t g_glass[W * H];
static void sink(void *, int x, int y, int w, int h, const uint16_t *px) {
  for (int r = 0; r < h; r++)
    memcpy(&g_glass[(y + r) * W + x], px + r * w, (size_t) w * 2);
}

static void be32(std::vector<uint8_t> &v, uint32_t n) {
  for (int s = 24; s >= 0; s -= 8)
    v.push_back((uint8_t) (n >> s));
}
static void chunk(FILE *f, const char *kind, const std::vector<uint8_t> &body) {
  std::vector<uint8_t> v;
  be32(v, (uint32_t) body.size());
  v.insert(v.end(), kind, kind + 4);
  v.insert(v.end(), body.begin(), body.end());
  be32(v, crc32(v.data() + 4, v.size() - 4));
  fwrite(v.data(), 1, v.size(), f);
}

/// An uncompressed PNG: stored deflate blocks need no zlib.
static bool write_png(const std::string &path) {
  std::vector<uint8_t> raw;
  raw.reserve((size_t) (W * 3 + 1) * H);
  for (int y = 0; y < H; y++) {
    raw.push_back(0);
    for (int x = 0; x < W; x++) {
      const uint16_t be = g_glass[y * W + x];
      const uint16_t c = (uint16_t) ((be >> 8) | (be << 8));
      raw.push_back((uint8_t) ((c >> 11) * 255 / 31));
      raw.push_back((uint8_t) (((c >> 5) & 63) * 255 / 63));
      raw.push_back((uint8_t) ((c & 31) * 255 / 31));
    }
  }
  std::vector<uint8_t> z = {0x78, 0x01};
  for (size_t at = 0; at < raw.size(); at += 65535) {
    const size_t n = raw.size() - at < 65535 ? raw.size() - at : 65535;
    z.push_back(at + n == raw.size() ? 1 : 0);
    z.push_back((uint8_t) n);
    z.push_back((uint8_t) (n >> 8));
    z.push_back((uint8_t) ~n);
    z.push_back((uint8_t) (~n >> 8));
    z.insert(z.end(), raw.begin() + (long) at, raw.begin() + (long) (at + n));
  }
  uint32_t a = 1, b = 0;
  for (uint8_t v : raw) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  be32(z, (b << 16) | a);

  FILE *f = fopen(path.c_str(), "wb");
  if (f == nullptr)
    return false;
  fwrite("\x89PNG\r\n\x1a\n", 1, 8, f);
  std::vector<uint8_t> head;
  be32(head, W);
  be32(head, H);
  head.insert(head.end(), {8, 2, 0, 0, 0});
  chunk(f, "IHDR", head);
  chunk(f, "IDAT", z);
  chunk(f, "IEND", {});
  return fclose(f) == 0;
}

int main(int argc, char **argv) {
  if (argc < 4) {
    fprintf(stderr, "usage: render FILE OUTDIR MS...\n");
    return 2;
  }
  FILE *f = fopen(argv[1], "rb");
  if (f == nullptr) {
    fprintf(stderr, "cannot open %s\n", argv[1]);
    return 1;
  }
  fseek(f, 0, SEEK_END);
  const long n = ftell(f);
  rewind(f);
  std::vector<uint32_t> bytes((size_t) n / 4 + 1);
  const bool read_ok = fread(bytes.data(), 1, (size_t) n, f) == (size_t) n;
  fclose(f);
  auto e = std::make_unique<Engine>();
  const char *wrong = read_ok ? e->load(reinterpret_cast<uint8_t *>(bytes.data()), (uint32_t) n) : "could not be read";
  if (wrong != nullptr) {
    fprintf(stderr, "%s: %s\n", argv[1], wrong);
    return 1;
  }
  const uint32_t step = 1000 / (uint32_t) e->fps();
  for (int i = 3; i < argc; i++) {
    const uint32_t t = (uint32_t) atoi(argv[i]);
    e->restart();
    long tiles = 0;
    int worst = 0;
    for (uint32_t k = 41; k-- > 0;) {
      const int d = e->frame(t > k * step ? t - k * step : 0, sink, nullptr, nullptr);
      if (k == 40)
        continue;
      tiles += d;
      worst = d > worst ? d : worst;
    }
    static uint16_t built[W * H];
    memcpy(built, g_glass, sizeof(built));
    e->restart();
    e->frame(t, sink, nullptr, nullptr);
    if (memcmp(built, g_glass, sizeof(built)) != 0) {
      fprintf(stderr, "at %u ms the repainted tiles do not match a full repaint\n", t);
      return 1;
    }
    if (!write_png(std::string(argv[2]) + "/" + argv[i] + ".png")) {
      fprintf(stderr, "cannot write into %s\n", argv[2]);
      return 1;
    }
    printf("  at %5u ms: %.0f%% of the screen changes per frame, worst %.0f%%\n", t,
           tiles / 40.0 * 100 / (TX * TY), worst * 100.0 / (TX * TY));
  }
  return 0;
}
