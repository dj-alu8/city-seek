// Plays the production build in Chrome, served under a sub-path as GitHub Pages does.
// Usage: npm run build && npm run test:e2e
import assert from 'node:assert/strict';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { chromium, devices } from 'playwright-core';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const SHOTS = join(ROOT, 'test-results');
const BASE = '/some/where/virtual-map/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.png': 'image/png' };

assert(existsSync(join(DIST, 'index.html')), 'dist/ is missing: run "npm run build" first');
mkdirSync(SHOTS, { recursive: true });

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = resolve(DIST, './' + (path.slice(BASE.length) || 'index.html'));
  if (!path.startsWith(BASE) || !file.startsWith(DIST + sep) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const problems = [];
let failed = 0;

async function open(options, query = '') {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(10_000);
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  page.on('request', (r) => /^https?:/.test(r.url()) && !r.url().startsWith(ORIGIN + BASE) && problems.push(`outside request: ${r.url()}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`));
  await page.goto(`${ORIGIN}${BASE}?debug=1&${query}`);
  await ready(page);
  return page;
}
/** The world is running and the loading cover has faded out completely. */
const ready = (page, map) => page.waitForFunction((map) => {
  const cover = document.querySelector('.cover');
  return window.game && !game.state?.busy && (!map || game.state.map === map) && (!cover || Number(getComputedStyle(cover).opacity) === 0 || getComputedStyle(cover).visibility === 'hidden');
}, map, { timeout: 90_000 });
const state = (page) => page.evaluate(() => ({ ...game.state, frameMs: undefined }));
const place = (page, ...at) => page.evaluate((at) => game.place(...at), at);

async function check(name, run) {
  const before = problems.length;
  try {
    await run();
    assert.deepEqual(problems.slice(before), []);
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(error.message).replaceAll('\n', '\n      ')}`);
  }
}

/** Holds keys until the player has moved `metres`, then returns the unit direction. */
async function walk(page, keys, metres = 1.5) {
  const from = await state(page);
  for (const k of keys) await page.keyboard.down(k);
  try {
    await page.waitForFunction(([x, z, d]) => Math.hypot(game.state.x - x, game.state.z - z) > d, [from.x, from.z, metres], { timeout: 8000 });
  } finally {
    for (const k of keys) await page.keyboard.up(k);
  }
  const to = await state(page);
  const len = Math.hypot(to.x - from.x, to.z - from.z);
  return [(to.x - from.x) / len, (to.z - from.z) / len];
}

/** Waits until the player no longer moves between two checks 250 ms apart. */
const settled = (page) => page.waitForFunction(() => {
  const { x, z } = game.state;
  const now = performance.now();
  const last = (window.__last ??= { x: NaN, z: NaN, t: now });
  if (Math.hypot(last.x - x, last.z - z) > 0.01) window.__last = { x, z, t: now };
  return now - window.__last.t > 250;
}, null, { timeout: 15_000 });

const desktop = await open({ viewport: { width: 1280, height: 800 } }, 'quality=medium');
const home = await state(desktop);

await check('loads the default map under a sub-path', async () => {
  assert.equal(home.map, 'taipei-demo');
  assert(home.vehicles > 0);
  assert.match(await desktop.locator('.credit').innerText(), /OpenStreetMap/);
  assert.equal(await desktop.locator('.badge').isVisible(), false);
  await desktop.screenshot({ path: join(SHOTS, 'desktop.png') });
});

await check('keys move the player the way the camera looks, in all four views and eight directions', async () => {
  const keys = { ArrowUp: [0, 1], KeyD: [1, 0], KeyS: [0, -1], ArrowLeft: [-1, 0], 'KeyW+KeyD': [1, 1], 'KeyS+KeyD': [1, -1], 'KeyS+KeyA': [-1, -1], 'KeyW+KeyA': [-1, 1] };
  for (let quarter = 0; quarter < 4; quarter++) {
    // The middle of the junction: no walls within reach.
    for (const [combo, [right, up]] of Object.entries(keys)) {
      await place(desktop, -36, 14, quarter);
      const { yaw } = await state(desktop);
      const [x, z] = await walk(desktop, combo.split('+'));
      const len = Math.hypot(right, up);
      const want = [(right * Math.cos(yaw) - up * Math.sin(yaw)) / len, (-right * Math.sin(yaw) - up * Math.cos(yaw)) / len];
      assert(x * want[0] + z * want[1] > 0.97, `view ${quarter}, ${combo}: went ${x.toFixed(2)},${z.toFixed(2)} instead of ${want.map((v) => v.toFixed(2))}`);
    }
  }
});

await check('Q and E turn the view by 90 degrees', async () => {
  const turned = () => desktop.waitForFunction(() => !game.state.turning);
  const before = (await state(desktop)).yaw;
  await desktop.keyboard.press('KeyE');
  await turned();
  const after = (await state(desktop)).yaw;
  assert(Math.abs(Math.abs(Math.atan2(Math.sin(after - before), Math.cos(after - before))) - Math.PI / 2) < 0.02);
  await desktop.keyboard.press('KeyQ');
  await turned();
  assert(Math.abs((await state(desktop)).yaw - before) < 0.02);
});

await check('the wheel zooms', async () => {
  const before = (await state(desktop)).view;
  await desktop.mouse.move(600, 400);
  await desktop.mouse.wheel(0, 400);
  await desktop.waitForFunction((v) => game.state.view > v + 0.5, before);
});

await check('walls stop the player', async () => {
  // From every side of the map, walk for a while and make sure the place reached is free.
  for (const [x, z, quarter] of [[-9, 1.5, 0], [20, 42, 1], [-60, 50, 2], [45, -45, 3]])
    for (const key of ['KeyW', 'KeyD', 'KeyS', 'KeyA']) {
      await place(desktop, x, z, quarter);
      await desktop.evaluate(() => {
        window.__inside = 0;
        window.__steps = 0;
        window.__watch = true;
        const look = () => {
          const { x, z } = game.state;
          window.__steps++;
          if (game.stage.world.collision.inside(x, z)) window.__inside++;
          if (window.__watch) requestAnimationFrame(look);
        };
        look();
      });
      await desktop.keyboard.down(key);
      await desktop.waitForFunction(() => window.__steps > 120);
      await desktop.keyboard.up(key);
      assert.equal(await desktop.evaluate(() => ((window.__watch = false), window.__inside)), 0, `${x},${z} ${key}`);
    }
  // The school wall north of the station entrance really blocks.
  await place(desktop, -9, 1.5, 3);
  const wall = await desktop.evaluate(() => {
    const { collision } = game.stage.world;
    for (let a = 0; a < 64; a++) {
      const [dx, dz] = [Math.cos((a / 32) * Math.PI), Math.sin((a / 32) * Math.PI)];
      const [x, z] = collision.move(-9, 1.5, dx * 12, dz * 12, 0.34);
      if (Math.hypot(x + 9, z - 1.5) < 11) return true;
    }
    return false;
  });
  assert(wall);
});

await check('buildings in front of the player fade and come back', async () => {
  const spot = await desktop.evaluate(() => {
    for (let x = -60; x <= 60; x += 4)
      for (let z = -60; z <= 60; z += 4) {
        game.place(x, z, 0);
        game.stage.world.reveal(game.state.x, game.state.z, game.state.yaw, (37 * Math.PI) / 180);
        if (game.state.faded) return [x, z];
      }
    return null;
  });
  assert(spot, 'nothing ever hides the player');
  await place(desktop, ...spot, 0);
  await desktop.waitForFunction(() => game.state.faded > 0);
  await desktop.screenshot({ path: join(SHOTS, 'occlusion.png') });
  // Seen from this side nothing stands between the camera and the junction.
  await place(desktop, -36, 14, 1);
  await desktop.waitForFunction(() => game.state.faded === 0);
});

await check('the canvas is opaque, so the page never shines through the world', async () => {
  await place(desktop, -14, -3, 3, 14);
  // Reading must happen in the same task as drawing, before the browser clears the buffer.
  const lowest = await desktop.evaluate(() => new Promise((done) => {
    const gl = document.querySelector('canvas.stage').getContext('webgl2');
    let frames = 0;
    const read = () => {
      if (++frames < 5) return requestAnimationFrame(read);
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      let min = 255;
      for (let i = 3; i < data.length; i += 4) min = Math.min(min, data[i]);
      done({ min, drawn: data.some((v, i) => i % 4 !== 3 && v > 0) });
    };
    requestAnimationFrame(read);
  }));
  assert(lowest.drawn, 'the buffer was empty when read');
  assert(lowest.min >= 254, `alpha ${lowest.min}`);
});

await check('people talk, and the player stands still meanwhile', async () => {
  await place(desktop, -6, 0.5, 3, 24);
  await desktop.waitForFunction(() => game.state.target === '小禾');
  await desktop.keyboard.press('KeyF');
  await desktop.waitForFunction(() => game.state.dialogue);
  assert.equal(await desktop.locator('.dialogue h2').innerText(), '小禾');
  const before = await state(desktop);
  await desktop.keyboard.down('KeyS');
  await desktop.waitForFunction(() => document.querySelector('.dialogue p').textContent.length > 10);
  await desktop.keyboard.up('KeyS');
  const after = await state(desktop);
  assert(Math.hypot(after.x - before.x, after.z - before.z) < 0.2);
  await desktop.screenshot({ path: join(SHOTS, 'dialogue.png') });
  for (let i = 0; i < 12 && (await state(desktop)).dialogue; i++) await desktop.keyboard.press('KeyF');
  assert.equal((await state(desktop)).dialogue, false);
});

/** Walks through a choice dialogue and clicks the option. */
async function choose(page, label) {
  await page.locator('.prompt').click();
  const option = page.locator('.options button', { hasText: label });
  for (let i = 0; i < 12 && !(await option.count()); i++) await page.locator('.dialogue p').click();
  await option.click();
}

await check('the station exit leads to the labelled test map and back', async () => {
  const before = (await state(desktop)).textures;
  await place(desktop, -4, 3, 3);
  await desktop.waitForFunction(() => game.state.target === '四號出口');
  await choose(desktop, '搭去測試街區');
  await ready(desktop, 'test-block');
  assert.equal(await desktop.locator('.badge').isVisible(), true);
  await desktop.screenshot({ path: join(SHOTS, 'test-block.png') });
  const back = await desktop.evaluate(() => {
    for (const t of game.stage.map.interactables)
      for (const o of t.action.options ?? []) if (o.travel) return { x: t.x, z: t.z, target: t.label, option: o.label, map: o.travel.map };
  });
  assert(back, 'the test map has no way back');
  await place(desktop, back.x, back.z + 0.5);
  await desktop.waitForFunction((t) => game.state.target === t, back.target);
  await choose(desktop, back.option);
  await ready(desktop, 'taipei-demo');
  assert.equal(await desktop.locator('.badge').isVisible(), false);
  // Nothing from the two maps that were left may pile up.
  assert((await state(desktop)).textures <= before + 3);
});

await check('quality and time can be changed while playing', async () => {
  await place(desktop, -9, 1.5, 3);
  const before = await state(desktop);
  await desktop.getByRole('button', { name: '設定' }).click();
  await desktop.getByRole('button', { name: '流暢' }).click();
  await desktop.waitForFunction(() => game.state && !game.state.busy && game.state.quality === 'low', null, { timeout: 90_000 });
  await ready(desktop);
  const after = await state(desktop);
  assert(Math.hypot(after.x - before.x, after.z - before.z) < 0.1);
  await desktop.locator('#hour').fill('20');
  assert.equal((await state(desktop)).hour, 20);
  await desktop.screenshot({ path: join(SHOTS, 'settings-night.png') });
  await desktop.getByRole('button', { name: '設定' }).click();
  await walk(desktop, ['KeyD'], 1);
});

await check('an unknown map gives a readable message', async () => {
  const page = await browser.newPage();
  await page.goto(`${ORIGIN}${BASE}?map=../secret`);
  await page.getByText('地圖代號不正確').waitFor();
  await page.close();
});
await desktop.close();

/** Starts a quest from the notebook the way a player does, and reads what it says. */
async function startQuest(page, id) {
  const title = await page.evaluate((id) => game.inspect.hunt.log.book.quests.find((q) => q.id === id).title, id);
  if (!(await page.locator('.book').isVisible())) await page.locator('.quest').click();
  await page.locator('.book .row', { has: page.getByText(title, { exact: true }) }).getByRole('button').click();
  await readOn(page);
}
/** Presses the action key until the conversation is over. */
async function readOn(page) {
  await page.waitForFunction(() => game.state.dialogue);
  for (let i = 0; i < 20 && (await state(page)).dialogue; i++) await page.keyboard.press('KeyF');
  assert.equal((await state(page)).dialogue, false);
}
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Stands where the current stage can be solved and presses the action key. */
async function solveStage(page) {
  const stage = await page.evaluate(() => {
    const { log, query } = game.inspect.hunt;
    const s = log.stage;
    if (s.photo) return { photo: s.photo, spots: query.reach.spots(s.photo.x, s.photo.z, 1.5).slice(0, 1) };
    const e = query.world.get(s.target);
    return { target: s.target, spots: query.approach(e, 2).filter((_, i) => i % 3 === 0) };
  });
  for (const [x, z] of stage.spots) {
    await place(page, x, z, stage.photo?.quarter ?? 0);
    await frames(page);
    if (stage.photo || (await page.evaluate(() => game.target?.spot?.entity.id)) === stage.target) return page.keyboard.press('KeyF');
  }
  throw new Error(`nowhere to search ${stage.target}`);
}
const takeTreasure = async (page) => {
  await page.locator('.treasure').waitFor();
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => !game.state.finding);
};

const hunter = await open({ viewport: { width: 1280, height: 800 } }, 'quality=medium');
await check('the notebook opens with N, offers the open quests and locks the rest', async () => {
  await hunter.keyboard.press('KeyN');
  assert.equal(await hunter.locator('.book').isVisible(), true);
  assert.equal(await hunter.locator('.book .row button').count(), 2);
  const { x, z } = await state(hunter);
  await hunter.keyboard.down('KeyW');
  await frames(hunter);
  await hunter.keyboard.up('KeyW');
  const now = await state(hunter);
  assert(Math.hypot(now.x - x, now.z - z) < 0.05, 'the player walked behind the notebook');
  await hunter.screenshot({ path: join(SHOTS, 'notebook.png') });
  await hunter.keyboard.press('Escape');
  assert.equal(await hunter.locator('.book').isVisible(), false);
});

await check('a riddle can be started, missed, hinted at and solved', async () => {
  await startQuest(hunter, 'third-tree');
  assert.match(await hunter.locator('.quest').innerText(), /第三棵樹/);
  // The first tree is a fair guess, and wrong.
  const first = await hunter.evaluate(() => {
    const { query, log } = game.inspect.hunt;
    const t = query.world.get(log.stage.target);
    const other = query.world.ofType('tree').filter((e) => e !== t).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0];
    return query.approach(other, 1.2)[0];
  });
  await place(hunter, ...first, 0);
  await hunter.waitForFunction(() => game.state.target?.startsWith('搜尋'));
  await hunter.keyboard.press('KeyF');
  await hunter.locator('.toast', { hasText: '什麼都沒有' }).waitFor();
  await hunter.screenshot({ path: join(SHOTS, 'hunt-miss.png') });
  await hunter.keyboard.press('KeyN');
  await hunter.getByRole('button', { name: /看提示/ }).click();
  assert.equal(await hunter.locator('.hints li').count(), 1);
  await hunter.keyboard.press('Escape');
  await solveStage(hunter);
  await readOn(hunter);
  await hunter.waitForFunction(() => game.inspect.stage.discovery.running);
  await hunter.locator('.treasure').waitFor();
  await hunter.screenshot({ path: join(SHOTS, 'treasure.png') });
  await hunter.keyboard.press('KeyF');
  await hunter.waitForFunction(() => !game.state.finding);
  assert.deepEqual(await hunter.evaluate(() => game.inspect.hunt.save.souvenirs), ['leaf']);
});

await check('a photo has to match both the place and the direction', async () => {
  await hunter.keyboard.press('KeyN');
  await startQuest(hunter, 'cold-drink');
  const shot = await hunter.evaluate(() => game.inspect.hunt.log.stage.photo);
  await hunter.keyboard.press('KeyN');
  // The picture shows the scene, not an empty canvas.
  const shades = await hunter.locator('.photo').evaluate((c) => new Set(c.getContext('2d').getImageData(0, 0, c.width, c.height).data).size);
  assert(shades > 60, `only ${shades} shades`);
  await hunter.screenshot({ path: join(SHOTS, 'photo.png') });
  await hunter.keyboard.press('Escape');
  await place(hunter, shot.x, shot.z, (shot.quarter + 1) % 4);
  await hunter.waitForFunction(() => game.state.target === '在這裡比對照片');
  await hunter.keyboard.press('KeyF');
  await hunter.locator('.toast', { hasText: '方向' }).waitFor();
  await solveStage(hunter);
  await readOn(hunter);
  await takeTreasure(hunter);
});

await check('taking a photo leaves the running game as it was', async () => {
  const same = await hunter.evaluate(() => {
    const { stage, hunt } = game.inspect;
    const look = () => JSON.stringify([game.state.hour, game.state.x, game.state.z, game.state.yaw, stage.player.figure.mesh.visible, stage.traffic.group.visible]);
    const before = look();
    for (const q of hunt.log.book.quests) for (const s of q.stages) if (s.photo) game.photo({ ...s.photo, span: s.photo.span + 0.5 });
    return before === look();
  });
  assert(same);
});

await check('a chain continues after reloading the page', async () => {
  await startQuest(hunter, 'mail');
  await solveStage(hunter);
  await readOn(hunter);
  await takeTreasure(hunter);
  await startQuest(hunter, 'guidebook');
  await solveStage(hunter);
  await readOn(hunter);
  assert.equal((await state(hunter)).step, 1);
  const before = await state(hunter);
  await hunter.reload();
  await ready(hunter);
  const after = await state(hunter);
  assert.equal(after.quest, before.quest);
  assert.equal(after.step, 1);
  assert(Math.hypot(after.x - before.x, after.z - before.z) < 0.1, 'the player is somewhere else');
  while ((await state(hunter)).quest) {
    await solveStage(hunter);
    await readOn(hunter);
    if (await hunter.evaluate(() => game.state.finding)) await takeTreasure(hunter);
  }
  assert.equal(await hunter.evaluate(() => game.inspect.hunt.save.souvenirs.length), 4);
});

await check('every other quest can be finished, generated ones included', async () => {
  for (;;) {
    const id = await hunter.evaluate(() => {
      const { log } = game.inspect.hunt;
      return log.book.quests.find((q) => !log.state(q).done && log.unlocked(q))?.id;
    });
    if (!id) break;
    await startQuest(hunter, id);
    while ((await state(hunter)).quest) {
      await solveStage(hunter);
      await readOn(hunter);
      if (await hunter.evaluate(() => game.state.finding)) await takeTreasure(hunter);
    }
  }
  const [done, all] = await hunter.evaluate(() => [game.inspect.hunt.log.stat('treasures'), game.inspect.hunt.log.book.quests.length]);
  assert.equal(done, all);
  await hunter.keyboard.press('KeyN');
  await hunter.getByRole('tab', { name: '收藏' }).click();
  await hunter.screenshot({ path: join(SHOTS, 'collection.png') });
  await hunter.getByRole('tab', { name: '城市' }).click();
  await hunter.screenshot({ path: join(SHOTS, 'city.png') });
  await hunter.keyboard.press('Escape');
});

await check('the debug tools draw, make new quests and reset the progress', async () => {
  await hunter.locator('.debug summary').click();
  for (const box of await hunter.locator('.debug input').all()) await box.check();
  await frames(hunter);
  const drawn = await hunter.locator('.debug-view').evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v));
  assert(drawn);
  await hunter.screenshot({ path: join(SHOTS, 'debug.png') });
  const ids = () => hunter.evaluate(() => game.inspect.hunt.log.book.quests.map((q) => q.id).join());
  const before = await ids();
  await hunter.getByRole('button', { name: '重新生成尋寶任務' }).click();
  assert.notEqual(await ids(), before);
  await hunter.getByRole('button', { name: '重置遊戲進度' }).click();
  assert.equal(await hunter.evaluate(() => game.inspect.hunt.save.souvenirs.length), 0);
});
await hunter.close();

const phone = await open(devices['iPhone 13'], 'quality=low');
const cdp = await phone.context().newCDPSession(phone);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

await check('the joystick moves the player and stops on release', async () => {
  await place(phone, -36, 14, 0);
  const before = await state(phone);
  await touch('touchStart', [[90, 560]]);
  await touch('touchMove', [[136, 560]]);
  await phone.waitForFunction(([x, z]) => Math.hypot(game.state.x - x, game.state.z - z) > 2, [before.x, before.z], { timeout: 8000 });
  await phone.screenshot({ path: join(SHOTS, 'phone.png') });
  await touch('touchEnd', []);
  const now = await state(phone);
  const [dx, dz] = [now.x - before.x, now.z - before.z];
  assert((dx * Math.cos(now.yaw) - dz * Math.sin(now.yaw)) / Math.hypot(dx, dz) > 0.97);
  await settled(phone);
});

await check('two fingers zoom', async () => {
  const { view } = await state(phone);
  await touch('touchStart', [[180, 300], [220, 300]]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[180 - i * 8, 300], [220 + i * 8, 300]]);
  await touch('touchEnd', []);
  await phone.waitForFunction((v) => game.state.view < v - 1, view);
});

await check('touch controls stay on screen in both orientations', async () => {
  for (const size of [{ width: 390, height: 664 }, { width: 750, height: 342 }, { width: 320, height: 568 }]) {
    await phone.setViewportSize(size);
    for (const box of await phone.locator('.tools button, .place, .corner, .stick, .quest').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON())))
      assert(box.left >= 0 && box.top >= 0 && box.right <= size.width && box.bottom <= size.height, `${size.width}x${size.height}: ${JSON.stringify(box)}`);
  }
});

await check('a tap talks to someone nearby', async () => {
  await phone.setViewportSize({ width: 390, height: 664 });
  await place(phone, -6, 0.5, 3);
  await phone.locator('.prompt').tap();
  await phone.waitForFunction(() => game.state.dialogue && document.querySelector('.dialogue p').textContent.length > 10);
  await phone.screenshot({ path: join(SHOTS, 'phone-dialogue.png') });
});

await check('the hunt fits on a phone', async () => {
  for (let i = 0; i < 12 && (await state(phone)).dialogue; i++) await phone.locator('.dialogue p').tap();
  await phone.locator('.quest').tap();
  await phone.locator('.book .row button').first().tap();
  for (let i = 0; i < 12 && (await state(phone)).dialogue; i++) await phone.locator('.dialogue p').tap();
  await phone.screenshot({ path: join(SHOTS, 'phone-hunt.png') });
  await phone.locator('.quest').tap();
  for (const size of [{ width: 750, height: 342 }, { width: 320, height: 568 }, { width: 390, height: 664 }]) {
    await phone.setViewportSize(size);
    const box = await phone.locator('.book').evaluate((e) => ({ ...e.getBoundingClientRect().toJSON(), wide: e.querySelector('.page').scrollWidth > e.querySelector('.page').clientWidth }));
    assert(box.left >= 0 && box.top >= 0 && box.right <= size.width && box.bottom <= size.height && !box.wide, `${size.width}x${size.height}: ${JSON.stringify(box)}`);
  }
  await phone.screenshot({ path: join(SHOTS, 'phone-notebook.png') });
  await phone.getByRole('button', { name: '闔上筆記本' }).tap();
  assert.equal(await phone.locator('.book').isVisible(), false);
});

await browser.close();
server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
