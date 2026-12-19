// Measures the production build without a frame rate limit. Run it with nothing else going on.
// Usage: npm run build && npm run perf
import { chromium, devices } from 'playwright-core';
import { preview } from 'vite';

const METRES = 8;
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'],
});

const desktop = { viewport: { width: 1920, height: 1080 } };
const cases = [
  ['desktop high', desktop, 'high', 1],
  ['desktop medium', desktop, 'medium', 1],
  ['desktop low', desktop, 'low', 1],
  ['phone medium, CPU 4x slower', devices['iPhone 13'], 'medium', 4],
  ['phone low, CPU 4x slower', devices['iPhone 13'], 'low', 4],
];

try {
  const rows = [];
  for (const [name, options, quality, slower] of cases) {
    const { defaultBrowserType, ...device } = options;
    const page = await browser.newPage(device);
    const started = performance.now();
    await page.goto(`${url}?debug=1&quality=${quality}`);
    await page.waitForFunction(() => window.game?.state && !game.state.busy, null, { timeout: 90_000 });
    const loadMs = performance.now() - started;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slower });
    // Walk across the junction, so that the camera, shadows and fading all have work to do.
    await page.evaluate(() => game.place(-36, 14, 1));
    await page.keyboard.down('KeyD');
    const result = await page.evaluate((metres) => new Promise((done) => {
      const times = [];
      let last = performance.now(), calls = 0, triangles = 0;
      const from = { ...game.state };
      const gl = document.querySelector('canvas').getContext('webgl2');
      const pixel = new Uint8Array(4);
      requestAnimationFrame(function tick() {
        // Reading a pixel waits for the GPU, so the interval covers drawing and not just issuing commands.
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const now = performance.now();
        times.push(now - last);
        last = now;
        const s = game.state;
        calls = Math.max(calls, s.calls);
        triangles = Math.max(triangles, s.triangles);
        const walked = Math.hypot(s.x - from.x, s.z - from.z);
        if (walked < metres) return requestAnimationFrame(tick);
        const sorted = times.slice(30).sort((a, b) => a - b);
        const at = (p) => Number(sorted[Math.floor(sorted.length * p)].toFixed(2));
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        done({ medianMs: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99), calls, triangles, textures: s.textures,
          frames: times.length, gpu: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) });
      });
    }), METRES);
    await page.keyboard.up('KeyD');
    await page.close();
    const { gpu, ...figures } = result;
    if (!rows.length) console.log(gpu);
    rows.push({ name, loadMs: Math.round(loadMs), ...figures });
  }
  console.table(rows);
} finally {
  await browser.close();
  await server.close();
}
