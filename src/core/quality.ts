export type QualityName = 'low' | 'medium' | 'high';

export interface Quality {
  name: QualityName;
  pixelRatio: number;
  shadowSize: number;
  atlasScale: number;
  ssao: boolean;
  antialias: boolean;
  /** Small façade parts are hidden when the view is taller than this many metres. */
  detailView: number;
  traffic: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', pixelRatio: 1, shadowSize: 1024, atlasScale: 0.5, ssao: false, antialias: false, detailView: 24, traffic: 8 },
  medium: { name: 'medium', pixelRatio: 1.5, shadowSize: 2048, atlasScale: 0.5, ssao: false, antialias: true, detailView: 40, traffic: 14 },
  high: { name: 'high', pixelRatio: 2, shadowSize: 4096, atlasScale: 1, ssao: true, antialias: true, detailView: 80, traffic: 20 },
};

const KEY = 'virtual-map.quality';

export function initialQuality(requested: string | null): QualityName {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // Storage can be blocked; the device default is fine.
  }
  for (const name of [requested, saved]) if (name && name in QUALITY) return name as QualityName;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!touch) return 'high';
  return (navigator.hardwareConcurrency ?? 4) >= 6 ? 'medium' : 'low';
}

export function saveQuality(name: QualityName): void {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // Not being able to remember the choice is harmless.
  }
}
