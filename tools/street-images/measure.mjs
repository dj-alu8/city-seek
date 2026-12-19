// Pixel measurements for quality.py. Usage: node measure.mjs <folder> < ["a.jpg", ...]  ->  {"a.jpg": {hash, sharpness, brightness}}
// Downloaded files are only ever decoded inside the sandboxed browser, which has no network access here.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { chromium } from 'playwright-core';

const folder = process.argv[2];
const names = JSON.parse(readFileSync(0, 'utf8'));
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome' });
try {
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  const out = {};
  for (const name of names) {
    const data = readFileSync(join(folder, basename(name))).toString('base64');
    out[name] = await page.evaluate(async (base64) => {
      let bitmap;
      try {
        bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
      } catch {
        return { error: 'decode' };
      }
      const gray = (w, h) => {
        const canvas = new OffscreenCanvas(w, h);
        const g = canvas.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high';
        g.drawImage(bitmap, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data;
        return Float32Array.from({ length: w * h }, (_, i) => 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]);
      };
      // Difference hash: is each cell of a 9 x 8 miniature brighter than its right neighbour?
      const small = gray(9, 8);
      let bits = 0n;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (small[y * 9 + x] > small[y * 9 + x + 1] ? 1n : 0n);
      // Variance of the Laplacian at a fixed size, so that resolutions compare.
      const k = 640 / Math.max(bitmap.width, bitmap.height);
      const w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k);
      const p = gray(w, h);
      let sum = 0, squares = 0, light = 0;
      const n = (w - 2) * (h - 2);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const v = 4 * p[i] - p[i - 1] - p[i + 1] - p[i - w] - p[i + w];
        sum += v; squares += v * v; light += p[i];
      }
      return { hash: bits.toString(16).padStart(16, '0'), sharpness: Math.round(squares / n - (sum / n) ** 2), brightness: Math.round(light / n) };
    }, data);
  }
  process.stdout.write(JSON.stringify(out));
} finally {
  await browser.close();
}
