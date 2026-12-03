// SPEC 3: the ball's outcome from the computed modifiers, in strict order.
import type { ModifierResult } from './types'

export type WicketRollResult = 'safe' | 'edge' | 'wicket'

/** SPEC 3 step 6: 1-2 safe (dot), 3-4 edge (DRS window), 5-6 wicket. */
export function wicketRollResult(d6: number): WicketRollResult {
  if (d6 <= 2) return 'safe'
  if (d6 <= 4) return 'edge'
  return 'wicket'
}

/** SPEC 3 run table, by how far the modified roll is above the threshold. */
export function runsForMargin(margin: number): number {
  if (margin <= 0) throw new Error('In the wicket zone, no runs')
  if (margin <= 2) return 0
  if (margin <= 5) return 1
  if (margin <= 8) return 2
  if (margin <= 10) return 3
  if (margin <= 12) return 4
  if (margin === 13) return 5
  return 6
}

export type PreWicket =
  | { kind: 'final'; outcome: { kind: 'runs'; runs: number; reason: string } | { kind: 'dot'; reason: string } | { kind: 'wicket'; reason: string }; usedSoftHands: boolean }
  | { kind: 'wicketRoll'; usedSoftHands: false }

export function modifiedRoll(d20: number, flatMod: number): number {
  return Math.max(1, d20 + flatMod)
}

/**
 * Steps 4-7 up to the Wicket Roll. `rawRoll` is the d20 kept after Advantage/Disadvantage.
 * `softHandsAvailable` is false once a wicket check has been ignored this over.
 */
export function resolveBeforeWicketRoll(m: ModifierResult, rawRoll: number, softHandsAvailable: boolean): PreWicket {
  if (m.autoWicket) return { kind: 'final', outcome: { kind: 'wicket', reason: 'Auto wicket (Q10)' }, usedSoftHands: false }
  if (m.forceDot) return { kind: 'final', outcome: { kind: 'dot', reason: 'Forced dot' }, usedSoftHands: false }

  const roll = modifiedRoll(rawRoll, m.flatMod)
  if (m.requiresModifiedRollAtLeast !== null && roll < m.requiresModifiedRollAtLeast) {
    return { kind: 'final', outcome: { kind: 'dot', reason: `Modified roll below ${m.requiresModifiedRollAtLeast} (Q9)` }, usedSoftHands: false }
  }

  if (roll <= m.threshold) {
    if (m.safeIfRawRollAbove !== null && rawRoll > m.safeIfRawRollAbove) {
      return { kind: 'final', outcome: { kind: 'dot', reason: `Safe: d20 above ${m.safeIfRawRollAbove}` }, usedSoftHands: false }
    }
    if (m.ignoreFirstWicketCheck && softHandsAvailable) {
      return { kind: 'final', outcome: { kind: 'dot', reason: 'Wicket check ignored' }, usedSoftHands: true }
    }
    return { kind: 'wicketRoll', usedSoftHands: false }
  }

  let runs = m.autoRuns ?? runsForMargin(roll - m.threshold)
  let reason = m.autoRuns !== null ? `Auto ${m.autoRuns} runs` : `Run table (+${roll - m.threshold})`
  if (m.maxRuns !== null && runs > m.maxRuns) {
    runs = m.maxRuns
    reason += `, capped at ${m.maxRuns}`
  }
  if (runs === 0) return { kind: 'final', outcome: { kind: 'dot', reason }, usedSoftHands: false }
  return { kind: 'final', outcome: { kind: 'runs', runs, reason }, usedSoftHands: false }
}
