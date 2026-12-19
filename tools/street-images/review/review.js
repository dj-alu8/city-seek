// Photo review page. All texts come from third parties: they are only ever set as text, never as markup.
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const STATUS = { usable: '可用', rejected: '內容或品質不符', duplicate: '重複', unlicensed: '授權未確認或不允許' };
const FLAGS = { allowLocalStorage: '本地保存', allowRedistribution: '再發布', allowModification: '修改', allowAIAnalysis: 'AI 分析', allowGameAsset: '遊戲素材' };

let data;
let selected = null;
let picking = null; // null | 'building' | 'heading'
let view;
const shapes = new Map();

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
};
const svg = (tag, attrs, parent) => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent?.append(node);
  return node;
};
const nameOf = (id) => data.buildings.find((b) => b.id === id)?.name ?? id;
const strong = (p) => p.matches.filter((m) => m.confidence >= data.counts);
const current = () => data.photos.find((p) => p.id === selected);

async function call(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

/** Save a change to the correction of the selected photo; null removes a field. */
async function correct(change) {
  const correction = { ...current().correction, ...change };
  for (const key of Object.keys(correction)) if (correction[key] === null || correction[key] === false || correction[key] === '') delete correction[key];
  // An approval belongs to a usable photo; it does not survive a rejection.
  if (correction.decision === 'rejected') delete correction.gameAsset;
  try {
    data = await call('/api/correct', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selected, correction }) });
    render();
  } catch (error) {
    hint(`無法儲存：${error.message}`);
  }
}

const hint = (text) => { $('hint').textContent = text; };
function pick(mode) {
  picking = picking === mode ? null : mode;
  $('map').classList.toggle('picking', !!picking);
  hint(picking === 'building' ? '點選照片拍到的建築；再點一次取消' : picking === 'heading' ? '點選照片拍攝的方向' : '');
  renderDetail();
}

function drawMap() {
  const root = $('map');
  root.replaceChildren();
  for (const r of data.roads) svg('polyline', { class: 'road', points: r.line.join(' '), 'stroke-width': r.width }, root);
  for (const b of data.buildings) {
    const path = svg('path', { class: 'b', d: b.rings.map((r) => `M${r.join('L')}Z`).join('') }, root);
    svg('title', {}, path).textContent = `${b.name ?? '（無名）'} ${b.id}`;
    path.addEventListener('click', () => {
      if (dragged) return;
      if (picking === 'building') {
        const have = current().correction.buildings ?? strong(current()).map((m) => m.id);
        correct({ buildings: have.includes(b.id) ? have.filter((i) => i !== b.id) : [...have, b.id] });
      } else if (!picking) {
        $('f-text').value = b.name ?? b.id;
        renderList();
      }
    });
    shapes.set(b.id, path);
  }
  svg('circle', { class: 'ring', cx: 0, cy: 0, r: data.radius }, root);
  for (const b of data.buildings) {
    if (!b.name || !b.counted) continue;
    const ring = b.rings[0];
    const mid = [0, 1].map((i) => (Math.min(...ring.map((p) => p[i])) + Math.max(...ring.map((p) => p[i]))) / 2);
    svg('text', { class: 'label', x: mid[0], y: mid[1] }, root).textContent = b.name;
  }
  svg('g', { id: 'photos' }, root);
}

function drawPhotos() {
  const layer = document.getElementById('photos');
  layer.replaceChildren();
  const shown = filtered().filter((p) => p.x != null);
  shown.sort((a, b) => (a.id === selected) - (b.id === selected) || (a.status === 'usable') - (b.status === 'usable'));
  for (const p of shown) {
    const g = svg('g', { class: `photo ${p.status} ${p.id === selected ? 'sel' : ''}`, transform: `translate(${p.x} ${p.z})` }, layer);
    if (p.panorama) svg('path', { d: 'M0-14A14 14 0 1 1 0 14A14 14 0 1 1 0-14Z' }, g);
    else if (p.trueHeading != null) {
      const half = ((p.fov ?? 60) / 2) * (Math.PI / 180);
      const a = p.trueHeading * (Math.PI / 180);
      const at = (t) => `${(Math.sin(t) * 24).toFixed(2)} ${(-Math.cos(t) * 24).toFixed(2)}`;
      svg('path', { d: `M0 0L${at(a - half)}A24 24 0 0 1 ${at(a + half)}Z` }, g);
    }
    svg('circle', { r: p.id === selected ? 3.6 : 2.6 }, g);
    svg('title', {}, g).textContent = p.title;
    g.addEventListener('click', () => { if (!dragged && !picking) select(p.id); });
  }
  const covered = new Set(data.photos.filter((p) => p.status === 'usable').flatMap((p) => strong(p).map((m) => m.id)));
  const chosen = new Set(current() ? strong(current()).map((m) => m.id) : []);
  for (const b of data.buildings) {
    shapes.get(b.id).setAttribute('class', `b ${b.counted ? (covered.has(b.id) ? 'covered' : '') : 'outside'} ${chosen.has(b.id) ? 'chosen' : ''}`);
  }
  const inside = data.buildings.filter((b) => b.counted);
  const done = inside.filter((b) => covered.has(b.id)).length;
  $('summary').textContent = `${data.photos.length} 張照片，${data.photos.filter((p) => p.status === 'usable').length} 張可用；建築覆蓋 ${done} / ${inside.length}（${Math.round((100 * done) / inside.length)}%）`;
}

function filtered() {
  const [status, match, provider] = ['f-status', 'f-match', 'f-provider'].map((i) => $(i).value);
  const text = $('f-text').value.trim().toLowerCase();
  return data.photos.filter((p) => {
    const good = strong(p);
    return (!status || p.status === status) && (!provider || p.provider === provider)
      && (!match || (match === 'matched' ? good.length : match === 'unmatched' ? !good.length
        : match === 'manual' ? Object.keys(p.correction).length : good.length && good[0].confidence < 0.7))
      && (!text || [p.title, p.author, p.id, ...good.flatMap((m) => [nameOf(m.id), m.id])].join(' ').toLowerCase().includes(text));
  });
}

const picture = (p) => (p.file ? el('img', { src: p.file, alt: '', loading: 'lazy' }) : el('div', { className: 'noimg', textContent: '無本地檔' }));

function renderList() {
  const top = $('list').scrollTop;
  $('list').replaceChildren(...filtered().map((p) => {
    const button = el('button', { type: 'button', onclick: () => select(p.id) }, picture(p),
      el('div', {}, el('b', { textContent: p.title }), el('span', { textContent: strong(p).map((m) => nameOf(m.id)).join('、') || '未配對建築' }),
        el('span', { textContent: `${STATUS[p.status]} · ${p.license.name ?? '授權不明'} · ${p.capturedAt?.slice(0, 10) ?? '日期不明'}` })));
    button.setAttribute('aria-current', p.id === selected);
    return el('li', {}, button);
  }));
  $('list').scrollTop = top;
  drawPhotos();
}

function renderDetail() {
  const p = current();
  $('detail').hidden = !p;
  if (!p) return;
  const top = $('detail').scrollTop;
  const row = (name, ...value) => [el('dt', { textContent: name }), el('dd', {}, ...value)];
  const toggle = (text, on, onclick, disabled = false) => {
    const b = el('button', { type: 'button', textContent: text, onclick, disabled });
    b.setAttribute('aria-pressed', on);
    return b;
  };
  const source = /^https:\/\//.test(p.sourceUrl ?? '') ? el('a', { href: p.sourceUrl, target: '_blank', rel: 'noopener noreferrer', textContent: '來源頁面' }) : '無';
  const c = p.correction;
  const heading = el('input', { type: 'number', min: 0, max: 360, value: p.heading == null ? '' : Math.round(p.heading), ariaLabel: '拍攝方向（度）' });
  heading.addEventListener('change', () => correct({ heading: heading.value === '' ? null : Number(heading.value) }));
  const note = el('input', { type: 'text', value: c.note ?? '', placeholder: '備註', maxLength: 500, ariaLabel: '備註' });
  note.addEventListener('change', () => correct({ note: note.value }));
  const reasons = [...p.problems, ...(p.duplicateOf ? [`與 ${p.duplicateOf} 重複`] : []), ...p.license.problems];
  $('detail').replaceChildren(
    picture(p), el('h2', { textContent: p.title }),
    el('dl', {},
      ...row('狀態', STATUS[p.status]),
      ...(reasons.length ? row('注意', el('span', { className: 'warn', textContent: reasons.join('；') })) : []),
      ...row('建築', p.matches.length ? el('div', {}, ...p.matches.map((m) => el('div', { textContent: `${m.confidence >= data.counts ? '' : '候選：'}${nameOf(m.id)}（${m.id}，${m.method}，${m.confidence.toFixed(2)}）` }))) : '未配對'),
      ...row('拍攝', `${p.capturedAt ?? '時間不明'}；${p.lat == null ? '無座標' : `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}，距中心 ${Math.round(p.distance)} m`}`),
      ...row('方向', p.panorama ? '360° 全景' : p.heading == null ? '未記錄' : `${Math.round(p.heading)}°（${p.headingSource}）`),
      ...row('作者', [p.author, p.credit].filter(Boolean).join('；') || '不明'),
      ...row('授權', `${p.license.name ?? '不明'} `, source),
      ...(p.license.obligations.length ? row('義務', p.license.obligations.join(' ')) : [])),
    el('ul', { className: 'flags' }, ...data.flags.map((f) => el('li', { className: p.license[f] ? '' : 'no', title: f, textContent: `${p.license[f] ? '✓' : '✕'} ${FLAGS[f]}` }))),
    el('div', { className: 'row' },
      toggle('在地圖上指定建築', picking === 'building', () => pick('building')),
      toggle('沒有拍到建築', c.buildings?.length === 0, () => correct({ buildings: c.buildings?.length === 0 ? null : [] }))),
    el('div', { className: 'row' }, '方向', heading, '度', toggle('在地圖上指方向', picking === 'heading', () => pick('heading'), p.x == null)),
    el('div', { className: 'row' },
      toggle('採用', c.decision === 'accepted', () => correct({ decision: c.decision === 'accepted' ? null : 'accepted' })),
      toggle('不採用', c.decision === 'rejected', () => correct({ decision: c.decision === 'rejected' ? null : 'rejected' })),
      toggle('核准為遊戲素材', p.gameAsset, () => correct({ gameAsset: !p.gameAsset }), !p.gameAsset && !(p.license.allowGameAsset && p.status === 'usable' && p.file)),
      toggle('還原自動結果', false, () => correct({ buildings: null, heading: null, decision: null, gameAsset: null, note: null }), !Object.keys(c).length)),
    note);
  $('detail').scrollTop = top;
}

function select(id) {
  selected = id;
  if (picking) pick(picking);
  hint('');
  render();
  $('detail').scrollTop = 0;
  $('list').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
}

function render() {
  renderDetail();
  renderList();
}

// Pan and zoom
let dragged = false;
let from = null;
const apply = () => $('map').setAttribute('viewBox', view.join(' '));
const toMap = (e) => {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform($('map').getScreenCTM().inverse());
  return [p.x, p.y];
};
$('map').addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY, ...view]; dragged = false; });
window.addEventListener('pointermove', (e) => {
  if (!from) return;
  const dx = e.clientX - from[0], dy = e.clientY - from[1];
  if (Math.hypot(dx, dy) > 4) dragged = true;
  if (!dragged) return;
  const k = 1 / $('map').getScreenCTM().a;
  view = [from[2] - dx * k, from[3] - dy * k, view[2], view[3]];
  apply();
});
window.addEventListener('pointerup', () => { from = null; });
$('map').addEventListener('wheel', (e) => {
  e.preventDefault();
  const [x, y] = toMap(e);
  const k = Math.min(Math.max(Math.exp(e.deltaY * 0.0012), 40 / view[2]), 900 / view[2]);
  view = [x - (x - view[0]) * k, y - (y - view[1]) * k, view[2] * k, view[3] * k];
  apply();
}, { passive: false });
$('map').addEventListener('click', (e) => {
  if (dragged || picking !== 'heading') return;
  const [x, y] = toMap(e), p = current();
  pick('heading');
  correct({ heading: Math.round((Math.atan2(x - p.x, p.z - y) * 180) / Math.PI + 360) % 360 });
});

try {
  data = await call('/api/data');
  $('map-name').textContent = data.map;
  const fill = (id, entries) => $(id).replaceChildren(...[['', '全部'], ...entries].map(([value, textContent]) => el('option', { value, textContent })));
  fill('f-status', Object.entries(STATUS));
  fill('f-provider', [...new Set(data.photos.map((p) => p.provider))].map((p) => [p, p]));
  $('f-status').value = 'usable';
  for (const id of ['f-status', 'f-match', 'f-provider', 'f-text']) $(id).addEventListener('input', renderList);
  view = [-data.search, -data.search, 2 * data.search, 2 * data.search];
  apply();
  drawMap();
  render();
} catch (error) {
  hint(`無法載入照片庫：${error.message}`);
}
