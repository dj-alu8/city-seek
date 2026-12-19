// Draws the character sprite sheets: node tools/assets/make-characters.mjs
// Small 3D figures are rendered from eight sides in the installed Chrome. Replace any PNG by hand-drawn art with the same layout.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';

const OUT = new URL('../../assets/characters/', import.meta.url);
const THREE = new URL('../../node_modules/three/build/', import.meta.url);
const SHEET = { frame: [128, 160], idle: 2, walk: 6, height: 2.4, focus: 0.8, elevation: 37 };

const SPRITES = {
  player: { skin: '#f6cfa8', hair: '#5a3a2c', style: 'short', top: '#f2b63c', bottom: '#4c6a94', shoes: '#f4efe4', sole: '#d2604a', backpack: '#d2604a', scarf: '#f7efe0' },
  student: { skin: '#f7d3b0', hair: '#2f2a35', style: 'bob', top: '#8fbcc4', bottom: '#5c5170', skirt: true, shoes: '#5a4038', backpack: '#e3a6a0' },
  office: { skin: '#f1c79d', hair: '#33302f', style: 'short', top: '#e9eef2', bottom: '#3f4a5c', shoes: '#3a2d28', tie: '#b5483c', bag: '#6b4a34' },
  auntie: { skin: '#f2c69c', hair: '#4a3436', style: 'perm', top: '#cf6f86', bottom: '#6d5b73', shoes: '#8a5a50', tote: '#6fa36a', glasses: '#6b4a34' },
  uncle: { skin: '#e8b98c', hair: '#a9a6a0', style: 'cap', cap: '#4f7a6a', top: '#e9dcc0', bottom: '#8a7a62', shoes: '#5c4a3c' },
  grandma: { skin: '#f3cdaa', hair: '#d9d4d0', style: 'bun', top: '#9a82b4', bottom: '#5d5468', skirt: true, shoes: '#6a4c48', glasses: '#7a6a5a', scarf: '#f0c987' },
  casual: { skin: '#eec095', hair: '#6a4630', style: 'ponytail', top: '#e98a5a', bottom: '#3d5a66', shorts: true, shoes: '#f2f2ee', sole: '#58a6a0', band: '#58a6a0' },
};

const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"/three/three.module.js"}}</script><script type="module">
import * as T from 'three';
const ramp = new T.DataTexture(new Uint8Array([150, 205, 255, 255]), 4, 1, T.RedFormat); ramp.needsUpdate = true;
const line = new T.MeshBasicMaterial({ color: '#4a2f2c', side: T.BackSide });
line.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position; ')
  .replace('#include <project_vertex>', '#include <project_vertex>\\n vec3 nn = normalize(normalMatrix * normal); gl_Position.xy += nn.xy * vec2(0.0165 / 0.96, 0.0165 / 1.2) * gl_Position.w; gl_Position.z += 0.0004;'); };
const toon = (color) => new T.MeshToonMaterial({ color, gradientMap: ramp });

function figure(c) {
  const root = new T.Group(), body = new T.Group(), head = new T.Group();
  root.add(body); body.add(head); head.position.y = 1.2;
  const add = (to, geometry, color, [x, y, z] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0], outline = true) => {
    const m = new T.Mesh(geometry, toon(color)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); to.add(m);
    if (outline) m.add(new T.Mesh(geometry, line));
    return m;
  };
  const ball = new T.SphereGeometry(1, 32, 24);
  const cap = (top, len = Math.PI) => new T.SphereGeometry(1, 32, 24, 0, Math.PI * 2, top, len);

  // Head and face
  add(head, ball, c.skin, [0, 0, 0], [0.4, 0.37, 0.37]);
  for (const s of [-1, 1]) {
    add(head, ball, '#3a2730', [s * 0.15, -0.04, 0.335], [0.043, 0.07, 0.03], [0, s * 0.35, 0], false);
    add(head, ball, '#ffffff', [s * 0.15 - 0.012, -0.012, 0.362], [0.015, 0.02, 0.01], [0, 0, 0], false);
    add(head, ball, '#f09a86', [s * 0.235, -0.13, 0.275], [0.055, 0.032, 0.02], [0, s * 0.65, 0], false);
    add(head, ball, c.skin, [s * 0.395, -0.05, 0], [0.06, 0.085, 0.05]);
  }
  add(head, ball, '#b0625a', [0, -0.155, 0.335], [0.035, 0.014, 0.02], [0, 0, 0], false);

  // Hair
  const shell = (color, tilt = -0.42, size = 1) => add(head, cap(0, 1.62), color, [0, 0.035, -0.02], [0.44 * size, 0.42 * size, 0.42 * size], [tilt, 0, 0]);
  const fringe = (color, xs) => xs.forEach(([x, w, r]) => add(head, ball, color, [x, 0.2 - Math.abs(x) * 0.2, 0.29 - Math.abs(x) * 0.35], [w, 0.1, 0.09], [0.25, x, r]));
  if (c.style === 'short') {
    shell(c.hair); fringe(c.hair, [[-0.2, 0.13, 0.5], [0.02, 0.15, 0.2], [0.22, 0.12, -0.5]]);
    add(head, ball, c.hair, [0.04, 0.43, -0.04], [0.1, 0.07, 0.08], [0.3, 0, -0.4]);
    add(head, ball, c.hair, [0, -0.06, -0.2], [0.33, 0.24, 0.22]);
  } else if (c.style === 'bob') {
    shell(c.hair); fringe(c.hair, [[-0.19, 0.14, 0.15], [0.0, 0.15, 0], [0.19, 0.14, -0.15]]);
    add(head, ball, c.hair, [0, -0.1, -0.14], [0.43, 0.33, 0.29]);
    for (const s of [-1, 1]) add(head, ball, c.hair, [s * 0.36, -0.12, 0.04], [0.1, 0.25, 0.14]);
    add(head, ball, '#f1c453', [0.3, 0.2, 0.2], [0.06, 0.035, 0.03]);
  } else if (c.style === 'perm') {
    shell(c.hair, -0.45, 1.03);
    for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 1.7 - Math.PI * 0.35 - Math.PI / 2 + Math.PI * 0.0; add(head, ball, c.hair, [Math.cos(a) * 0.36, 0.02 + (i % 2) * 0.09, Math.sin(a) * 0.33 - 0.05].map((v, k) => (k === 2 ? Math.min(v, 0.12) : v)), [0.14, 0.14, 0.14]); }
    for (const x of [-0.2, -0.02, 0.17]) add(head, ball, c.hair, [x, 0.27, 0.24], [0.12, 0.1, 0.1]);
  } else if (c.style === 'cap') {
    add(head, ball, c.hair, [0, -0.06, -0.17], [0.36, 0.25, 0.24]);
    add(head, cap(0, 1.5), c.cap, [0, 0.09, -0.02], [0.43, 0.35, 0.41], [-0.36, 0, 0]);
    add(head, new T.CylinderGeometry(1, 1, 1, 24, 1, false, -Math.PI / 2, Math.PI), c.cap, [0, 0.23, 0.27], [0.26, 0.035, 0.2], [-0.12, 0, 0]);
    for (const s of [-1, 1]) add(head, ball, c.hair, [s * 0.15, 0.07, 0.345], [0.06, 0.018, 0.02], [0, 0, -s * 0.2], false);
  } else if (c.style === 'bun') {
    shell(c.hair, -0.5); fringe(c.hair, [[-0.17, 0.17, 0.5], [0.17, 0.17, -0.5]]);
    add(head, ball, c.hair, [0, 0.36, -0.24], [0.17, 0.16, 0.17]); add(head, ball, c.hair, [0, -0.04, -0.2], [0.35, 0.24, 0.22]);
  } else if (c.style === 'ponytail') {
    shell(c.hair); fringe(c.hair, [[-0.18, 0.16, 0.35], [0.1, 0.18, -0.2]]);
    add(head, ball, c.hair, [0, -0.02, -0.2], [0.34, 0.24, 0.2]);
    add(head, ball, c.band, [0, 0.16, -0.42], [0.075, 0.075, 0.075]);
    add(head, ball, c.hair, [0, -0.02, -0.5], [0.11, 0.22, 0.11], [0.35, 0, 0]);
    add(head, new T.TorusGeometry(1, 0.08, 8, 32), c.band, [0, 0.12, 0], [0.43, 0.41, 0.6], [Math.PI / 2 - 0.2, 0, 0], false);
  }
  if (c.glasses) for (const s of [-1, 1]) add(head, new T.TorusGeometry(0.085, 0.014, 8, 24), c.glasses, [s * 0.15, -0.04, 0.37], [1, 1, 1], [0, s * 0.3, 0], false);

  // Body
  add(body, new T.CylinderGeometry(0.17, c.skirt ? 0.25 : 0.225, 0.4, 24), c.top, [0, 0.66, 0], [1, 1, 0.82]);
  add(body, ball, c.top, [0, 0.83, 0], [0.18, 0.09, 0.15]);
  if (c.skirt) add(body, new T.CylinderGeometry(0.22, 0.32, 0.24, 24), c.bottom, [0, 0.42, 0], [1, 1, 0.88]);
  else add(body, new T.CylinderGeometry(0.225, 0.22, 0.12, 24), c.bottom, [0, 0.44, 0], [1, 1, 0.84]);
  if (c.scarf) add(body, new T.TorusGeometry(0.16, 0.06, 10, 24), c.scarf, [0, 0.87, 0.01], [1, 0.95, 1], [Math.PI / 2, 0, 0]);
  if (c.tie) { add(body, new T.BoxGeometry(0.07, 0.26, 0.03), c.tie, [0, 0.7, 0.165], [1, 1, 1], [-0.1, 0, 0], false); }
  if (c.backpack) {
    add(body, ball, c.backpack, [0, 0.69, -0.24], [0.2, 0.22, 0.13]); add(body, ball, c.backpack, [0, 0.62, -0.34], [0.13, 0.1, 0.06]);
    for (const s of [-1, 1]) add(body, new T.BoxGeometry(0.05, 0.3, 0.03), c.backpack, [s * 0.12, 0.72, 0.15], [1, 1, 1], [-0.12, 0, 0], false);
  }

  const limb = (x, y, parts) => { const g = new T.Group(); g.position.set(x, y, 0); body.add(g); parts(g); return g; };
  const legs = [-1, 1].map((s) => {
    const g = new T.Group(); g.position.set(s * 0.105, 0.42, 0); root.add(g);
    add(g, new T.CylinderGeometry(0.09, 0.085, 0.3, 16), c.skirt || c.shorts ? c.skin : c.bottom, [0, -0.17, 0]);
    if (c.shorts) add(g, new T.CylinderGeometry(0.11, 0.12, 0.16, 16), c.bottom, [0, -0.07, 0]);
    add(g, ball, c.shoes, [0, -0.345, 0.04], [0.1, 0.075, 0.145]);
    if (c.sole) add(g, ball, c.sole, [0, -0.385, 0.04], [0.104, 0.035, 0.15], [0, 0, 0], false);
    return g;
  });
  const arms = [-1, 1].map((s) => limb(s * 0.2, 0.82, (g) => {
    add(g, new T.CapsuleGeometry(0.068, 0.2, 6, 14), c.top, [s * 0.035, -0.14, 0], [1, 1, 1], [0, 0, s * 0.25]);
    add(g, ball, c.skin, [s * 0.075, -0.31, 0], [0.07, 0.07, 0.07]);
    if (s > 0 && c.bag) { add(g, new T.BoxGeometry(0.08, 0.2, 0.28), c.bag, [0.1, -0.47, 0]); }
    if (s > 0 && c.tote) { add(g, ball, c.tote, [0.12, -0.5, 0], [0.12, 0.16, 0.15]); for (const z of [-0.05, 0.06]) add(g, ball, '#8fc46a', [0.12, -0.35, z], [0.05, 0.1, 0.05], [z * 6, 0, 0]); }
  }));

  root.pose = (walk, t) => {
    const swing = walk ? Math.sin(t * Math.PI * 2) : 0;
    legs[0].rotation.x = swing * 0.75; legs[1].rotation.x = -swing * 0.75;
    legs[0].position.y = 0.42 + (walk ? Math.max(0, Math.cos(t * Math.PI * 2)) * 0.05 : 0);
    legs[1].position.y = 0.42 + (walk ? Math.max(0, -Math.cos(t * Math.PI * 2)) * 0.05 : 0);
    arms[0].rotation.x = -swing * 0.7; arms[1].rotation.x = swing * 0.7 * (c.bag || c.tote ? 0.35 : 1);
    body.position.y = walk ? Math.abs(Math.cos(t * Math.PI * 2)) * 0.045 : t * -0.018;
    body.rotation.x = walk ? 0.05 : 0; body.rotation.y = swing * 0.1;
    head.position.y = 1.2 + (walk ? 0 : t * -0.012); head.rotation.y = -swing * 0.1;
  };
  return root;
}

window.draw = (c, sheet) => {
  const [w, h] = sheet.frame, K = 4, cols = sheet.idle + sheet.walk;
  const r = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(w * K, h * K); r.setClearColor(0, 0);
  const scene = new T.Scene(); const who = figure(c); scene.add(who);
  scene.add(new T.HemisphereLight('#ffffff', '#d9b8b0', 1.55));
  const sun = new T.DirectionalLight('#fff1dc', 1.75); sun.position.set(-2.2, 4, 3); scene.add(sun);
  const tall = sheet.height / 2, wide = (tall * w) / h, cam = new T.OrthographicCamera(-wide, wide, tall, -tall, 0.1, 20), e = (sheet.elevation * Math.PI) / 180;
  cam.position.set(0, sheet.focus + Math.sin(e) * 8, Math.cos(e) * 8); cam.lookAt(0, sheet.focus, 0);
  const out = document.createElement('canvas'); out.width = w * cols; out.height = h * 8; const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
  for (let row = 0; row < 8; row++) for (let col = 0; col < cols; col++) {
    who.rotation.y = (row * Math.PI) / 4;
    if (col < sheet.idle) who.pose(false, col); else who.pose(true, (col - sheet.idle) / sheet.walk);
    r.render(scene, cam); g.drawImage(r.domElement, col * w, row * h, w, h);
  }
  r.dispose(); r.forceContextLoss();
  return out.toDataURL('image/png');
};
</script>`;

const server = createServer((req, res) => {
  const file = /^\/three\/(three\.[a-z.]+\.js)$/.exec(req.url)?.[1];
  if (file) res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(new URL(file, THREE)));
  else if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
  else res.writeHead(404).end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.draw);
  mkdirSync(OUT, { recursive: true });
  for (const [name, look] of Object.entries(SPRITES)) {
    const url = await page.evaluate(([look, sheet]) => window.draw(look, sheet), [look, SHEET]);
    writeFileSync(new URL(`${name}.png`, OUT), Buffer.from(url.split(',')[1], 'base64'));
  }
  const anchor = 0.5 - (SHEET.focus * Math.cos((SHEET.elevation * Math.PI) / 180)) / SHEET.height;
  const { frame, idle, walk, height } = SHEET;
  writeFileSync(new URL('sheet.json', OUT), JSON.stringify({ frame, idle, walk, height, anchor: +anchor.toFixed(4), sprites: Object.keys(SPRITES) }, null, 2) + '\n');
} finally {
  await browser.close();
  server.close();
}
