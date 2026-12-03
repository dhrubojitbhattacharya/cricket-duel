// SPEC 6: combos, checked at the end of a completed over. Each combo belongs to the card that prints
// it and needs that card among the over's six. The conditions are prose in cards.json, so each one
// is coded here by card id. Max one combo per player per over (see NOTES N6).
import { getCard } from './cards'
import type { CarryEffect, Role } from './types'

export interface OverPlay {
  shots: string[]
  deliveries: string[]
  wickets: number
}

export type ComboEffect =
  | { kind: 'momentum'; role: Role; value: number }
  | { kind: 'extraDraw'; value: number }
  | { kind: 'nextBall'; effect: CarryEffect }

export interface ComboDefinition {
  cardId: string
  role: Role
  qualifies: (o: OverPlay) => boolean
  effect: ComboEffect
}

const count = (list: string[], id: string) => list.filter((x) => x === id).length

export const COMBOS: ComboDefinition[] = [
  {
    // "3 different balanced shots in the over" -> "+2 momentum (batter)"
    cardId: 'cover_drive',
    role: 'batter',
    qualifies: (o) =>
      o.shots.includes('cover_drive') && new Set(o.shots.filter((s) => getCard(s).shotSubtype === 'balanced')).size >= 3,
    effect: { kind: 'momentum', role: 'batter', value: 2 },
  },
  {
    // "2 Late Cut + 1 Flick in the over" -> "Draw 1 card". Unreachable while Late Cut has 1 copy (NOTES N7).
    cardId: 'late_cut',
    role: 'batter',
    qualifies: (o) => count(o.shots, 'late_cut') >= 2 && o.shots.includes('flick'),
    effect: { kind: 'extraDraw', value: 1 },
  },
  {
    // "No wicket this over" -> "+2 momentum (batter)"
    cardId: 'forward_defense',
    role: 'batter',
    qualifies: (o) => o.shots.includes('forward_defense') && o.wickets === 0,
    effect: { kind: 'momentum', role: 'batter', value: 2 },
  },
  {
    // "2+ aggressive shots in the over" -> "Next ball Advantage"
    cardId: 'lofted_drive',
    role: 'batter',
    qualifies: (o) => o.shots.includes('lofted_drive') && o.shots.filter((s) => getCard(s).shotSubtype === 'aggressive').length >= 2,
    effect: { kind: 'nextBall', effect: { kind: 'advantage', source: 'Combo: Lofted Drive' } },
  },
  {
    // "2+ Yorkers in the over" -> "Next over, first ball +2 wicket threshold"
    cardId: 'yorker',
    role: 'bowler',
    qualifies: (o) => count(o.deliveries, 'yorker') >= 2,
    effect: { kind: 'nextBall', effect: { kind: 'thresholdMod', value: 2, source: 'Combo: Yorker' } },
  },
  {
    // "2 spin types in the over" -> "Batter -2 next ball"
    cardId: 'googly',
    role: 'bowler',
    qualifies: (o) =>
      o.deliveries.includes('googly') && new Set(o.deliveries.filter((d) => getCard(d).deliveryType === 'spin')).size >= 2,
    effect: { kind: 'nextBall', effect: { kind: 'rollMod', value: -2, source: 'Combo: Googly' } },
  },
]

export function qualifyingCombos(o: OverPlay): { batter: string[]; bowler: string[] } {
  const out = { batter: [] as string[], bowler: [] as string[] }
  for (const c of COMBOS) if (c.qualifies(o)) out[c.role].push(c.cardId)
  return out
}

export function comboByCard(cardId: string): ComboDefinition {
  const c = COMBOS.find((c) => c.cardId === cardId)
  if (!c) throw new Error(`No combo on ${cardId}`)
  return c
}
