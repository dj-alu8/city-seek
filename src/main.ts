import './ui/style.css';
import { Game } from './core/Game';
import { initialQuality } from './core/quality';
import { lastMap } from './core/storage';
import { fetchJson } from './world/MapPackage';

const query = new URLSearchParams(location.search);
const host = document.querySelector<HTMLElement>('#app')!;

try {
  const list = (await fetchJson('maps/index.json')) as { default: string; maps: string[] };
  const last = lastMap();
  // Without a map in the address, continue on the one played last.
  const id = query.get('map') ?? (last && list.maps.includes(last) ? last : list.default);
  const game = await Game.start(host, id, initialQuality(query.get('quality')));
  if (query.get('debug') === '1') {
    Object.assign(window, { game });
    const { DebugOverlay } = await import('./debug/DebugOverlay');
    new DebugOverlay(game, host);
  }
} catch (error) {
  console.error(error);
  const note = document.createElement('p');
  note.className = 'fatal';
  note.textContent = '遊戲無法啟動。請確認網路連線，並使用支援 WebGL 2 的瀏覽器。';
  host.append(note);
}
