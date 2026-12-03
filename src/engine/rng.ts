// Seeded RNG (mulberry32). The generator state is a single uint32 stored in MatchState.rng,
// so a match can be serialised and replayed from its seed. Never use Math.random in the engine.

export interface RngHolder {
  rng: number
}

/** Advance the holder's RNG and return a float in [0, 1). */
export function nextFloat(holder: RngHolder): number {
  let a = (holder.rng + 0x6d2b79f5) | 0
  holder.rng = a >>> 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Roll one die with `sides` faces: an integer in 1..sides. */
export function rollDie(holder: RngHolder, sides: number): number {
  return 1 + Math.floor(nextFloat(holder) * sides)
}

/** In-place Fisher-Yates shuffle. */
export function shuffle<T>(holder: RngHolder, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(nextFloat(holder) * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function seedToState(seed: number): number {
  return seed >>> 0
}
