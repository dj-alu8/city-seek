import type { Person } from '../entities/Npcs';
import { nearestSpot, type Spot } from '../quest/spots';
import type { Interactable } from '../world/MapPackage';

export type Target = { kind: 'person'; person: Person } | { kind: 'thing'; thing: Interactable } | { kind: 'spot'; spot: Spot } | { kind: 'photo' };

/** What the current treasure hunt adds: places to search, or a photo that can be compared anywhere. */
export interface Hunting { spots: readonly Spot[]; photo: boolean }
/** Only something clearly closer than its edge comes before comparing the photo. */
const PHOTO_SCORE = 0.6;

/** The closest person or thing the player can act on. */
export function nearestTarget(x: number, z: number, people: readonly Person[], things: readonly Interactable[], hunting?: Hunting | null): Target | null {
  let best: Target | null = null;
  let score = 1;
  const offer = (d: number, radius: number, target: Target) => {
    // Relative distance, so standing right next to a person wins over the edge of a large area.
    if (d / radius >= score) return;
    score = d / radius;
    best = target;
  };
  for (const person of people) offer(Math.hypot(person.figure.x - x, person.figure.z - z), person.data.radius, { kind: 'person', person });
  for (const thing of things) offer(Math.hypot(thing.x - x, thing.z - z), thing.radius, { kind: 'thing', thing });
  const spot = hunting && nearestSpot(x, z, hunting.spots);
  if (spot) offer(Math.hypot(spot.x - x, spot.z - z), spot.radius, { kind: 'spot', spot });
  if (hunting?.photo) offer(PHOTO_SCORE, 1, { kind: 'photo' });
  return best;
}

export function targetName(t: Target): string {
  switch (t.kind) {
    case 'person': return t.person.data.name;
    case 'thing': return t.thing.label;
    case 'spot': return `搜尋${t.spot.label}`;
    case 'photo': return '在這裡比對照片';
  }
}
