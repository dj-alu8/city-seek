import type { Person } from '../entities/Npcs';
import type { Interactable } from '../world/MapPackage';

export type Target = { kind: 'person'; person: Person } | { kind: 'thing'; thing: Interactable };

/** The closest person or thing the player can act on. */
export function nearestTarget(x: number, z: number, people: readonly Person[], things: readonly Interactable[]): Target | null {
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
  return best;
}

export const targetName = (t: Target) => (t.kind === 'person' ? t.person.data.name : t.thing.label);
