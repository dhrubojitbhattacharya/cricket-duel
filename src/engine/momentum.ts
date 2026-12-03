// SPEC 4: momentum. Both values are clamped to 0..momentumMax; diff = batter - bowler.
import type { BallOutcome, CardDef, Condition, Role } from './types'

/** Result-dependent condition keys (ifResult, ifRunsAtLeast, ifRunsAtMost). Other keys are ignored here. */
export function resultConditionHolds(cond: Condition | undefined, outcome: BallOutcome): boolean {
  if (!cond) return true
  const runs = outcome.kind === 'runs' ? outcome.runs : 0
  const result = outcome.kind === 'runs' ? 'runs' : outcome.kind
  if (cond.ifResult && cond.ifResult !== result) return false
  if (typeof cond.ifRunsAtLeast === 'number' && runs < cond.ifRunsAtLeast) return false
  if (typeof cond.ifRunsAtMost === 'number' && runs > cond.ifRunsAtMost) return false
  return true
}

/** Effect of the momentum difference on the batter's roll. */
export function momentumRollEffect(diff: number): { rollMod: number; advantage: boolean; disadvantage: boolean } {
  if (diff >= 4) return { rollMod: 0, advantage: true, disadvantage: false }
  if (diff >= 2) return { rollMod: 2, advantage: false, disadvantage: false }
  if (diff <= -4) return { rollMod: 0, advantage: false, disadvantage: true }
  if (diff <= -2) return { rollMod: -2, advantage: false, disadvantage: false }
  return { rollMod: 0, advantage: false, disadvantage: false }
}

export interface MomentumChange {
  role: Role
  value: number
  source: string
}

export type DrsMomentum = 'batterSurvived' | 'batterFailed' | 'bowlerConverted' | 'bowlerFailed' | 'both' | null

/**
 * Result-based momentum updates after a ball (SPEC 4). Mismatch (-1 bowler) is applied at reveal
 * and is not part of this list.
 */
export function resultMomentum(
  outcome: BallOutcome,
  drs: DrsMomentum,
  cards: { card: CardDef; role: Role; applies: boolean }[],
): MomentumChange[] {
  const out: MomentumChange[] = []
  const runs = outcome.kind === 'runs' ? outcome.runs : 0
  if (outcome.kind === 'runs' && (runs === 4 || runs === 6)) out.push({ role: 'batter', value: 2, source: 'Boundary' })
  if (outcome.kind === 'wicket') out.push({ role: 'bowler', value: 3, source: 'Wicket' })
  if (outcome.kind === 'dot') out.push({ role: 'bowler', value: 1, source: 'Dot ball' })
  switch (drs) {
    case 'batterSurvived':
      out.push({ role: 'batter', value: 1, source: 'DRS survived' })
      break
    case 'batterFailed':
      out.push({ role: 'batter', value: -1, source: 'Failed DRS' })
      break
    case 'bowlerConverted':
      out.push({ role: 'bowler', value: 1, source: 'DRS converted' })
      break
    case 'bowlerFailed':
      out.push({ role: 'bowler', value: -1, source: 'Failed DRS' })
      break
  }
  // Card and event momentum effects (e.g. Leave "+1 momentum").
  for (const { card, applies } of cards) {
    if (!applies) continue
    for (const e of card.effects) {
      if (e.kind !== 'momentum' || typeof e.value !== 'number' || !e.side) continue
      if (!resultConditionHolds(e.if, outcome)) continue
      out.push({ role: e.side, value: e.value, source: card.name })
    }
  }
  return out
}

export function applyMomentum(
  m: { batter: number; bowler: number },
  changes: MomentumChange[],
  max: number,
): { batter: number; bowler: number } {
  const next = { ...m }
  for (const c of changes) next[c.role] = Math.max(0, Math.min(max, next[c.role] + c.value))
  return next
}
