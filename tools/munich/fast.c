// The few loops that NumPy is slow at. fast.py compiles them on first use and says what they do.
#include <math.h>
#include <stdint.h>

// Which squares of `size` metres the places lie on: up to `most` of them as pairs, and how many there are, or -1 if there are more.
int64_t squares(const double *centre, const double *across, int64_t rows, const double *steps, int64_t columns, double size, int64_t *cells, int64_t most) {
  int64_t count = 0, last = -1;
  for (int64_t r = 0; r < rows; r++) {
    for (int64_t c = 0; c < columns; c++) {
      const int64_t x = (int64_t)floor((centre[2 * r] + across[2 * r] * steps[c]) / size), y = (int64_t)floor((centre[2 * r + 1] + across[2 * r + 1] * steps[c]) / size);
      if (last >= 0 && cells[2 * last] == x && cells[2 * last + 1] == y) continue;
      for (last = 0; last < count && (cells[2 * last] != x || cells[2 * last + 1] != y); last++) {}
      if (last == count) {
        if (count == most) return -1;
        cells[2 * count] = x;
        cells[2 * count++ + 1] = y;
      }
    }
  }
  return count;
}

// What pictures of these squares show at the places, blended between the four nearest pixels. `pictures` has `kinds` of them for every square, or none; places without a picture keep their value.
void blend(const double *centre, const double *across, int64_t rows, const double *steps, int64_t columns, double size, const int64_t *cells, int64_t count,
           const float *const *pictures, int64_t kinds, int64_t width, double around, double fine, float *const *result) {
  int64_t last = 0;
  for (int64_t r = 0; r < rows; r++) {
    for (int64_t c = 0; c < columns; c++) {
      const double px = centre[2 * r] + across[2 * r] * steps[c], py = centre[2 * r + 1] + across[2 * r + 1] * steps[c];
      const int64_t cx = (int64_t)floor(px / size), cy = (int64_t)floor(py / size);
      if (cells[2 * last] != cx || cells[2 * last + 1] != cy) {
        for (last = 0; last < count - 1 && (cells[2 * last] != cx || cells[2 * last + 1] != cy); last++) {}
      }
      if (!pictures[last * kinds]) continue;
      const double ax = (px - (double)cx * size + around) * fine - 0.5, ay = (py - (double)cy * size + around) * fine - 0.5;
      const int64_t x = (int64_t)ax, y = (int64_t)ay;
      const float fx = (float)(ax - (double)x), fy = (float)(ay - (double)y);
      for (int64_t k = 0; k < kinds; k++) {
        const float *at = pictures[last * kinds + k] + y * width + x;
        result[k][r * columns + c] = (at[0] * (1 - fx) + at[1] * fx) * (1 - fy) + (at[width] * (1 - fx) + at[width + 1] * fx) * fy;
      }
    }
  }
}

// The light of a photo and how yellow it is, rows turned round. Returns how many of every fifth pixel in every fifth row are white.
int64_t light(const uint8_t *photo, int64_t height, int64_t width, float *light, float *yellow) {
  int64_t white = 0;
  for (int64_t y = 0; y < height; y++) {
    const uint8_t *from = photo + 3 * width * (height - 1 - y);
    float *l = light + y * width, *w = yellow + y * width;
    for (int64_t x = 0; x < width; x++) {
      const float r = from[3 * x], g = from[3 * x + 1], b = from[3 * x + 2];
      l[x] = r * 0.299f + g * 0.587f + b * 0.114f;
      w[x] = (r + g) / 2 - b;
    }
    if (y % 5 == 0) for (int64_t x = 0; x < width; x += 5) white += from[3 * x] >= 253 && from[3 * x + 1] >= 253 && from[3 * x + 2] >= 253;
  }
  return white;
}
