import { describe, expect, it } from 'vitest'
import { getCard } from '../src/engine/cards'
import { DEFAULT_RULES } from '../src/engine/config'
import { drsWindow, resolveEdge } from '../src/engine/drs'
import { computeModifiers, diceMode, type BallContext } from '../src/engine/modifiers'
import { applyMomentum, momentumRollEffect, resultMomentum } from '../src/engine/momentum'
import { resolveBeforeWicketRoll, runsForMargin, wicketRollResult } from '../src/engine/resolve'
import type { CardDef } from '../src/engine/types'

const byName = (name: string): CardDef => {
  const ids: Record<string, string> = {
    'Cover Drive': 'cover_drive', 'Straight Drive': 'straight_drive', Flick: 'flick', 'Backfoot Punch': 'backfoot_punch',
    'Late Cut': 'late_cut', 'Forward Defense': 'forward_defense', Leave: 'leave', 'Soft Hands': 'soft_hands',
    'Pull Shot': 'pull_shot', 'Lofted Drive': 'lofted_drive', 'Slog Sweep': 'slog_sweep', 'Ramp Shot': 'ramp_shot',
    'Inside-Out Shot': 'inside_out', Yorker: 'yorker', Bouncer: 'bouncer', Outswinger: 'outswinger',
    'Slower Ball': 'slower_ball', 'Off Spin': 'off_spin', 'Leg Spin': 'leg_spin', Googly: 'googly', 'Flighted Ball': 'flighted_ball',
  }
  return getCard(ids[name])
}

function ctx(shot: string, delivery: string, over: Partial<BallContext> = {}): BallContext {
  const d = byName(delivery)
  return {
    shot: byName(shot),
    delivery: d,
    deliveryType: d.deliveryType!,
    intent: 'anchor',
    field: 'split',
    batterMomentum: 1,
    bowlerMomentum: 1,
    mismatch: false,
    events: [],
    carry: [],
    rules: DEFAULT_RULES,
    ...over,
  }
}

const cardMods = (m: ReturnType<typeof computeModifiers>) =>
  m.rollMods.filter((x) => x.category === 'card').map((x) => [x.source, x.value])

describe('intent table (SPEC 2)', () => {
  it('anchor -2 roll / -2 threshold, attack +2 roll / +1 threshold', () => {
    // Forward Defense vs Off Spin: Off Spin "+2 vs Defensive" also applies; isolate the intent rows.
    for (const [intent, roll, thr] of [['anchor', -2, -2], ['attack', 2, 1]] as const) {
      const m = computeModifiers(ctx('Flick', 'Slower Ball', { intent }))
      expect(m.rollMods.find((x) => x.category === 'intent')!.value).toBe(roll)
      expect(m.thresholdMods.find((x) => x.category === 'intent')!.value).toBe(thr)
    }
  })
})

describe('field table (SPEC 2)', () => {
  it('ring +1, split 0, spread -2 roll; no threshold change', () => {
    for (const [field, roll] of [['ring', 1], ['split', 0], ['spread', -2]] as const) {
      const m = computeModifiers(ctx('Flick', 'Slower Ball', { field }))
      expect(m.rollMods.find((x) => x.category === 'field')!.value).toBe(roll)
      expect(m.thresholdMods.some((x) => x.category === 'field')).toBe(false)
    }
  })

  it('Inside-Out Shot ignores the field', () => {
    const m = computeModifiers(ctx('Inside-Out Shot', 'Slower Ball', { field: 'spread' }))
    expect(m.rollMods.find((x) => x.category === 'field')!.value).toBe(0)
  })
})

describe('momentum table (SPEC 4)', () => {
  it.each([
    [0, 0, false, false], [1, 0, false, false], [-1, 0, false, false],
    [2, 2, false, false], [3, 2, false, false], [4, 0, true, false], [8, 0, true, false],
    [-2, -2, false, false], [-3, -2, false, false], [-4, 0, false, true], [-8, 0, false, true],
  ])('diff %i -> roll %i, advantage %s, disadvantage %s', (diff, roll, adv, dis) => {
    expect(momentumRollEffect(diff)).toEqual({ rollMod: roll, advantage: adv, disadvantage: dis })
  })

  it('enters the breakdown from the two momentum values', () => {
    const m = computeModifiers(ctx('Flick', 'Slower Ball', { batterMomentum: 3, bowlerMomentum: 0 }))
    expect(m.rollMods.find((x) => x.category === 'momentum')!.value).toBe(2)
    const m2 = computeModifiers(ctx('Flick', 'Slower Ball', { batterMomentum: 0, bowlerMomentum: 5 }))
    expect(m2.disadvantage).toBe(true)
  })

  it('updates: boundary +2 batter, wicket +3 bowler, dot +1 bowler, 1-3 runs nothing', () => {
    expect(resultMomentum({ kind: 'runs', runs: 4, reason: '' }, null, [])).toEqual([{ role: 'batter', value: 2, source: 'Boundary' }])
    expect(resultMomentum({ kind: 'runs', runs: 6, reason: '' }, null, [])).toEqual([{ role: 'batter', value: 2, source: 'Boundary' }])
    expect(resultMomentum({ kind: 'wicket', reason: '' }, null, [])).toEqual([{ role: 'bowler', value: 3, source: 'Wicket' }])
    expect(resultMomentum({ kind: 'dot', reason: '' }, null, [])).toEqual([{ role: 'bowler', value: 1, source: 'Dot ball' }])
    for (const runs of [1, 2, 3, 5]) expect(resultMomentum({ kind: 'runs', runs, reason: '' }, null, [])).toEqual([])
  })

  it('updates: DRS survived +1 batter, converted +1 bowler, failed -1 invoker, both none', () => {
    const dot = { kind: 'dot' as const, reason: '' }
    const wk = { kind: 'wicket' as const, reason: '' }
    expect(resultMomentum(dot, 'batterSurvived', [])).toContainEqual({ role: 'batter', value: 1, source: 'DRS survived' })
    expect(resultMomentum(wk, 'bowlerConverted', [])).toContainEqual({ role: 'bowler', value: 1, source: 'DRS converted' })
    expect(resultMomentum(wk, 'batterFailed', [])).toContainEqual({ role: 'batter', value: -1, source: 'Failed DRS' })
    expect(resultMomentum(dot, 'bowlerFailed', [])).toContainEqual({ role: 'bowler', value: -1, source: 'Failed DRS' })
    expect(resultMomentum(wk, 'both', [])).toEqual([{ role: 'bowler', value: 3, source: 'Wicket' }])
  })

  it('card momentum effects apply (Leave +1 batter on top of the dot)', () => {
    const ch = resultMomentum({ kind: 'dot', reason: '' }, null, [{ card: byName('Leave'), role: 'batter', applies: true }])
    expect(ch).toContainEqual({ role: 'batter', value: 1, source: 'Leave' })
    expect(ch).toContainEqual({ role: 'bowler', value: 1, source: 'Dot ball' })
  })

  it('clamps to 0..8', () => {
    expect(applyMomentum({ batter: 7, bowler: 0 }, [{ role: 'batter', value: 2, source: '' }, { role: 'bowler', value: -1, source: '' }], 8)).toEqual({ batter: 8, bowler: 0 })
  })
})

describe('mismatch (SPEC 2)', () => {
  it('gives the batter +3 roll', () => {
    const m = computeModifiers(ctx('Flick', 'Slower Ball', { mismatch: true }))
    expect(m.rollMods.find((x) => x.category === 'mismatch')!.value).toBe(3)
  })
})

describe('cap (SPEC 3 step 4)', () => {
  it('clamps the flat total to +8 and records the cut', () => {
    // Lofted Drive +5, attack +2, ring +1, momentum +2, mismatch +3 = +13
    const m = computeModifiers(ctx('Lofted Drive', 'Off Spin', { intent: 'attack', field: 'ring', batterMomentum: 2, bowlerMomentum: 0, mismatch: true }))
    expect(m.rawFlatMod).toBe(13)
    expect(m.flatMod).toBe(8)
    expect(m.rollMods.find((x) => x.category === 'cap')!.value).toBe(-5)
  })

  it('clamps to -8', () => {
    // Slog Sweep -3 vs pace, Outswinger nothing, anchor -2, spread -2, momentum -2 = -9
    const m = computeModifiers(ctx('Slog Sweep', 'Outswinger', { intent: 'anchor', field: 'spread', batterMomentum: 0, bowlerMomentum: 3 }))
    expect(m.rawFlatMod).toBe(-9)
    expect(m.flatMod).toBe(-8)
  })

  it('does not cap Advantage, which sits on top', () => {
    const m = computeModifiers(ctx('Lofted Drive', 'Off Spin', { intent: 'attack', field: 'ring', batterMomentum: 5, bowlerMomentum: 0, mismatch: true }))
    expect(m.flatMod).toBe(8)
    expect(m.advantage).toBe(true)
  })
})

describe('Advantage and Disadvantage (SPEC 3 step 2)', () => {
  it('cancel to a single d20', () => {
    expect(diceMode({ advantage: true, disadvantage: true })).toBe('single')
    expect(diceMode({ advantage: true, disadvantage: false })).toBe('advantage')
    expect(diceMode({ advantage: false, disadvantage: true })).toBe('disadvantage')
  })

  it('card Advantage uses the owner\'s own momentum (Q8)', () => {
    expect(computeModifiers(ctx('Cover Drive', 'Off Spin', { batterMomentum: 4, bowlerMomentum: 4 })).advantage).toBe(true)
    expect(computeModifiers(ctx('Cover Drive', 'Off Spin', { batterMomentum: 3, bowlerMomentum: 0 })).advantage).toBe(false)
    expect(computeModifiers(ctx('Flick', 'Yorker', { batterMomentum: 4, bowlerMomentum: 4 })).disadvantage).toBe(true)
  })
})

describe('card matchup layer (cards.json effects)', () => {
  it('Cover Drive +3 vs Full only', () => {
    expect(cardMods(computeModifiers(ctx('Cover Drive', 'Yorker')))).toEqual([['Cover Drive', 3]])
    expect(cardMods(computeModifiers(ctx('Cover Drive', 'Flighted Ball')))).toEqual([['Cover Drive', 3]])
    expect(cardMods(computeModifiers(ctx('Cover Drive', 'Outswinger')))).toEqual([['Outswinger', -3]])
  })

  it('Backfoot Punch +3 vs Short, -2 vs Yorker', () => {
    expect(cardMods(computeModifiers(ctx('Backfoot Punch', 'Bouncer')))).toEqual([['Backfoot Punch', 3]])
    expect(cardMods(computeModifiers(ctx('Backfoot Punch', 'Yorker')))).toEqual([['Backfoot Punch', -2]])
  })

  it('pace/spin conditions use the type after a convert', () => {
    const c = ctx('Late Cut', 'Off Spin')
    expect(cardMods(computeModifiers(c))).toEqual([['Late Cut', 4]])
    expect(cardMods(computeModifiers({ ...c, deliveryType: 'pace' }))).toEqual([['Late Cut', -2]])
  })

  it('Slower Ball cancels an aggressive shot\'s bonuses but not its wicket risk', () => {
    const m = computeModifiers(ctx('Lofted Drive', 'Slower Ball', { batterMomentum: 3 }))
    expect(cardMods(m)).toEqual([])
    expect(m.advantage).toBe(false)
    expect(m.thresholdMods.find((x) => x.source === 'Lofted Drive')!.value).toBe(3)
    // Not for a balanced shot
    expect(cardMods(computeModifiers(ctx('Flick', 'Slower Ball')))).toEqual([['Flick', 2]])
  })

  it('Yorker +4 wicket vs aggressive and Bouncer +2 wicket go into the threshold', () => {
    const y = computeModifiers(ctx('Pull Shot', 'Yorker', { intent: 'attack' }))
    // base 8 + Pull Shot 3 + Yorker 4 + attack 1
    expect(y.threshold).toBe(16)
    const b = computeModifiers(ctx('Flick', 'Bouncer', { intent: 'anchor' }))
    // base 5 + Bouncer 2 + anchor -2
    expect(b.threshold).toBe(5)
  })

  it('Q4 flat base threshold mode replaces the printed base', () => {
    const m = computeModifiers(ctx('Flick', 'Yorker', { rules: { ...DEFAULT_RULES, baseThresholdMode: 'flat' } }))
    expect(m.thresholdMods[0]).toMatchObject({ category: 'base', value: 6 })
  })
})

describe('run table (SPEC 3)', () => {
  it.each([
    [1, 0], [2, 0], [3, 1], [5, 1], [6, 2], [8, 2], [9, 3], [10, 3], [11, 4], [12, 4], [13, 5], [14, 6], [30, 6],
  ])('margin +%i -> %i runs', (margin, runs) => {
    expect(runsForMargin(margin)).toBe(runs)
  })
  it('margin 0 or less is the wicket zone', () => {
    expect(() => runsForMargin(0)).toThrow()
  })
})

describe('wicket roll (SPEC 3 step 6)', () => {
  it('1-2 safe, 3-4 edge, 5-6 wicket', () => {
    expect([1, 2, 3, 4, 5, 6].map(wicketRollResult)).toEqual(['safe', 'safe', 'edge', 'edge', 'wicket', 'wicket'])
  })
})

describe('resolution order (SPEC 3)', () => {
  const base = (shot: string, delivery: string, o: Partial<BallContext> = {}) => computeModifiers(ctx(shot, delivery, o))

  it('modified roll <= threshold goes to the wicket roll; above it scores', () => {
    const m = base('Flick', 'Off Spin', { intent: 'attack' }) // flat +4, threshold 6+1 = 7
    expect(m.flatMod).toBe(4)
    expect(m.threshold).toBe(7)
    expect(resolveBeforeWicketRoll(m, 3, true).kind).toBe('wicketRoll') // 7 <= 7
    expect(resolveBeforeWicketRoll(m, 4, true)).toMatchObject({ outcome: { kind: 'dot' } }) // 8: +1
    expect(resolveBeforeWicketRoll(m, 14, true)).toMatchObject({ outcome: { kind: 'runs', runs: 4 } }) // 18: +11
    expect(resolveBeforeWicketRoll(m, 20, true)).toMatchObject({ outcome: { kind: 'runs', runs: 6 } }) // 24: +17
  })

  it('modified roll never drops below 1', () => {
    const m = base('Slog Sweep', 'Outswinger', { field: 'spread', bowlerMomentum: 3, batterMomentum: 0 }) // -8
    // d20 2 - 8 -> 1, threshold 7 - 2 = 5 -> wicket roll
    expect(resolveBeforeWicketRoll(m, 2, true).kind).toBe('wicketRoll')
  })

  it('Leave forces a dot without a wicket check', () => {
    expect(resolveBeforeWicketRoll(base('Leave', 'Yorker'), 1, true)).toMatchObject({ kind: 'final', outcome: { kind: 'dot' } })
  })

  it('Ramp Shot is out vs Bouncer, no wicket roll (Q10)', () => {
    expect(resolveBeforeWicketRoll(base('Ramp Shot', 'Bouncer'), 20, true)).toMatchObject({ outcome: { kind: 'wicket' } })
  })

  it('Ramp Shot scores 4 outside the wicket zone, wicket roll inside it (Q10)', () => {
    const m = base('Ramp Shot', 'Off Spin')
    expect(resolveBeforeWicketRoll(m, 20, true)).toMatchObject({ outcome: { kind: 'runs', runs: 4 } })
    expect(resolveBeforeWicketRoll(m, 2, true).kind).toBe('wicketRoll')
  })

  it('max runs caps auto runs (Ramp Shot vs Yorker -> 2)', () => {
    expect(resolveBeforeWicketRoll(base('Ramp Shot', 'Yorker'), 20, true)).toMatchObject({ outcome: { kind: 'runs', runs: 2 } })
  })

  it('Forward Defense: threshold -4 and max 2 runs', () => {
    const m = base('Forward Defense', 'Slower Ball', { intent: 'attack', field: 'ring', batterMomentum: 3, bowlerMomentum: 0 })
    expect(m.threshold).toBe(6 - 4 + 1)
    expect(resolveBeforeWicketRoll(m, 20, true)).toMatchObject({ outcome: { kind: 'runs', runs: 2 } })
  })

  it('Inside-Out below 12 is a dot, not a wicket check (Q9)', () => {
    const m = base('Inside-Out Shot', 'Off Spin')
    expect(resolveBeforeWicketRoll(m, 3, true)).toMatchObject({ outcome: { kind: 'dot' } })
    expect(resolveBeforeWicketRoll(m, 14, true)).toMatchObject({ outcome: { kind: 'runs' } })
  })

  it('Straight Drive is safe in the wicket zone if the raw d20 is above 5', () => {
    const m = base('Straight Drive', 'Yorker', { intent: 'anchor', field: 'spread' }) // flat +2-2-2 = -2, thr 8-2 = 6
    expect(resolveBeforeWicketRoll(m, 6, true)).toMatchObject({ outcome: { kind: 'dot' } })
    expect(resolveBeforeWicketRoll(m, 5, true).kind).toBe('wicketRoll')
  })

  it('Soft Hands ignores the first wicket check of the over only', () => {
    const m = base('Soft Hands', 'Yorker')
    expect(resolveBeforeWicketRoll(m, 1, true)).toMatchObject({ kind: 'final', usedSoftHands: true, outcome: { kind: 'dot' } })
    expect(resolveBeforeWicketRoll(m, 1, false).kind).toBe('wicketRoll')
    expect(resolveBeforeWicketRoll(m, 20, true)).toMatchObject({ outcome: { kind: 'runs', runs: 1 } })
  })
})

describe('DRS (SPEC 5)', () => {
  it.each([
    [4, 2, 6], [8, 2, 6], [2, 3, 5], [3, 3, 5], [1, 3, 4], [0, 3, 4], [-1, 3, 4], [-2, 4, 3], [-3, 4, 3], [-4, 5, 2], [-8, 5, 2],
  ])('diff %i: batter survives on %i+, bowler wicket on %i+', (diff, bat, bowl) => {
    expect(drsWindow(diff)).toEqual({ batterSurvivesOn: bat, bowlerWicketOn: bowl })
  })

  it('batter review survives on the window', () => {
    expect(resolveEdge(true, false, 0, 3, 'out')).toMatchObject({ out: false, momentum: 'batterSurvived' })
    expect(resolveEdge(true, false, 0, 2, 'out')).toMatchObject({ out: true, momentum: 'batterFailed' })
  })

  it('bowler review converts on the window', () => {
    expect(resolveEdge(false, true, 0, 4, 'notOut')).toMatchObject({ out: true, momentum: 'bowlerConverted' })
    expect(resolveEdge(false, true, 0, 3, 'notOut')).toMatchObject({ out: false, momentum: 'bowlerFailed' })
  })

  it('both review: flat d6, 1-3 survive, 4-6 wicket, no momentum penalty', () => {
    expect([1, 2, 3, 4, 5, 6].map((r) => resolveEdge(true, true, 8, r, 'out').out)).toEqual([false, false, false, true, true, true])
    expect(resolveEdge(true, true, 0, 1, 'out').momentum).toBe('both')
  })

  it('no review: the edge stands as configured', () => {
    expect(resolveEdge(false, false, 0, 6, 'out').out).toBe(true)
    expect(resolveEdge(false, false, 0, 6, 'notOut').out).toBe(false)
  })
})
