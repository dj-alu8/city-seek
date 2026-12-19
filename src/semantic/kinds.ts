/** What the world knows about each kind of thing: what people call it, how big it is, whether it can hide something. */
export interface Kind {
  label: string;
  /** Measure word, as in 「第三棵樹」. */
  unit: string;
  size: [w: number, h: number, d: number];
  /** How close the player must stand to search it. Kinds without it are only landmarks or scenery. */
  search?: number;
  /** Where a hidden thing would be, as in 「長椅下方」. */
  hide?: string;
  color?: string;
  tags?: string[];
}

export const KINDS: Record<string, Kind> = {
  tree: { label: '樹', unit: '棵', size: [1.2, 4.6, 1.2], search: 1.7, hide: '樹根旁', color: 'green', tags: ['nature', 'street'] },
  bush: { label: '灌木叢', unit: '叢', size: [1.4, 1, 1.4], search: 1.7, hide: '枝葉間', color: 'green', tags: ['nature'] },
  planter: { label: '花台', unit: '座', size: [1.5, 1, 0.6], search: 1.7, hide: '花叢裡', color: 'beige', tags: ['nature', 'street'] },
  streetlight: { label: '路燈', unit: '盞', size: [0.3, 6, 1.2], search: 1.5, hide: '燈座後', color: 'teal', tags: ['light', 'street'] },
  bench: { label: '長椅', unit: '張', size: [1.6, 0.85, 0.5], search: 1.8, hide: '椅子下', color: 'brown', tags: ['seat', 'street'] },
  bin: { label: '垃圾桶', unit: '個', size: [0.5, 0.82, 0.42], search: 1.6, hide: '桶子後', color: 'green', tags: ['street'] },
  postbox: { label: '郵筒', unit: '對', size: [1.3, 1.5, 0.6], search: 2.1, hide: '兩個郵筒之間', color: 'red', tags: ['service', 'street', 'rare'] },
  vending: { label: '自動販賣機', unit: '台', size: [1, 1.85, 0.78], search: 2.1, hide: '取物口', color: 'red', tags: ['service', 'rare'] },
  locker: { label: '置物櫃', unit: '座', size: [1.6, 1.6, 0.6], search: 2.3, hide: '最下層的格子', color: 'beige', tags: ['service', 'rare'] },
  fountain: { label: '飲水台', unit: '座', size: [0.5, 0.95, 0.5], search: 1.7, hide: '水台下', color: 'grey', tags: ['service', 'rare'] },
  utilityBox: { label: '彩繪變電箱', unit: '座', size: [1.5, 1.3, 0.82], search: 2.1, hide: '箱子背後', tags: ['art', 'street'] },
  roadSign: { label: '路名牌', unit: '支', size: [1.8, 3, 0.2], search: 1.5, hide: '桿子底下', color: 'green', tags: ['sign', 'street'] },
  busStop: { label: '公車站', unit: '座', size: [4.4, 2.9, 1.5], search: 2, hide: '站牌後', color: 'teal', tags: ['transit', 'sign', 'landmark'] },
  totem: { label: '捷運立牌', unit: '座', size: [1, 3.4, 0.42], search: 1.9, hide: '立牌後', color: 'blue', tags: ['transit', 'sign', 'landmark'] },
  mrtExit: { label: '捷運出口', unit: '座', size: [3.3, 3.2, 4.3], color: 'blue', tags: ['transit', 'landmark'] },
  youbike: { label: '公共自行車', unit: '輛', size: [0.6, 1.1, 1.8], color: 'yellow', tags: ['transit', 'vehicle'] },
  scooter: { label: '機車', unit: '輛', size: [0.8, 1.3, 1.9], tags: ['vehicle'] },
  motoBay: { label: '機車停車格', unit: '區', size: [1, 0.02, 2], tags: ['marking'] },
  cone: { label: '三角錐', unit: '個', size: [0.36, 0.65, 0.36], color: 'orange', tags: ['street'] },
  signal: { label: '紅綠燈', unit: '座', size: [0.4, 6.2, 0.4], tags: ['light', 'transit'] },
  pedSignal: { label: '行人號誌', unit: '座', size: [0.4, 2.9, 0.4], tags: ['light', 'transit'] },
  playground: { label: '遊戲場', unit: '座', size: [4.6, 3.3, 2.2], search: 3, hide: '溜滑梯下', tags: ['play', 'landmark', 'rare'] },
  greenGate: { label: '植生牆大門', unit: '座', size: [8, 5, 1.6], color: 'green', tags: ['nature', 'landmark', 'rare'] },
  building: { label: '建築', unit: '棟', size: [0, 0, 0], tags: ['building'] },
  storefront: { label: '店面', unit: '間', size: [0, 3.4, 0.5], search: 2.2, hide: '店門口', tags: ['shop'] },
  crossing: { label: '斑馬線', unit: '道', size: [0, 0.02, 0], tags: ['marking', 'transit'] },
  wall: { label: '圍牆', unit: '道', size: [0, 2, 0.3], tags: ['line'] },
  road: { label: '道路', unit: '條', size: [0, 0, 0], tags: ['line'] },
  area: { label: '區域', unit: '處', size: [0, 0, 0], tags: ['area'] },
  place: { label: '地點', unit: '處', size: [0, 0, 0], tags: ['event'] },
};

const OTHER: Kind = { label: '物件', unit: '個', size: [1, 1, 1] };
export const kindOf = (type: string): Kind => KINDS[type] ?? OTHER;

/** What each trade is called in a sentence. Trades not listed have no sign a player could read. */
export const TRADES: Record<string, string> = {
  restaurant: '餐館', fast_food: '速食店', cafe: '咖啡店', tea: '茶飲店', convenience: '便利商店', bank: '銀行', books: '書店',
  salon: '美髮店', clinic: '診所', pharmacy: '藥局', electronics: '電子材料行', hardware: '五金行', laundry: '洗衣店',
  lottery: '彩券行', clothes: '服飾店',
};

const NUMERALS = '零一二三四五六七八九十';
/** Counts below twenty the way they are written in a sentence. */
export const numeral = (n: number) => (n <= 10 ? NUMERALS[n]! : n < 20 ? `十${NUMERALS[n - 10]}` : String(n));
