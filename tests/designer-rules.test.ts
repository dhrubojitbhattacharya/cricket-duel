// Rules decided by the designer after the first engine review (docs/NOTES.md, "Designer decisions").
import { describe, expect, it } from 'vitest'
import { getCard } from '../src/engine/cards'
import { DEFAULT_RULES } from '../src/engine/config'
import { coreCount } from '../src/engine/deck'
import { computeModifiers } from '../src/engine/modifiers'
import { mustMulligan, pendingDecisions, reduce } from '../src/engine/match'
import type { MatchState, PlayerId } from '../src/engine/types'
import { cardCount, finishBallPassively, newMatch, ready, rig } from './helpers'

const SIX = (id: string) => Array(6).fill(id)

/** First seed where `player` is dealt a hand with fewer than 6 shots/deliveries. */
function shortHandMatch(player: PlayerId, rules = {}): MatchState {
  for (let seed = 1; seed < 500; seed++) {
    const s = newMatch(seed, { rules })
    if (coreCount(s.players[player].hand) < 6) return s
  }
  throw new Error('no short hand found')
}

describe('mulligans: 2 per player per over', () => {
  it('a short hand must be mulliganed while a mulligan is left', () => {
    const s = shortHandMatch(0)
    expect(s.players[0].hand).toHaveLength(10)
    expect(mustMulligan(s, 0)).toBe(true)
    expect(pendingDecisions(s).find((d) => d.player === 0)!.kind).toBe('mulligan')
  })

  it('shuffles the hand back and draws 10 fresh, keeping every card', () => {
    const s = shortHandMatch(0)
    const before = cardCount(s, 0)
    const t = reduce(s, { type: 'mulligan', player: 0 }).state
    expect(t.players[0].mulligansLeft).toBe(1)
    expect(cardCount(t, 0)).toEqual(before)
    // The hand went back to the draw pile, not the discard.
    expect(t.players[0].battingDeck.discard).toEqual(s.players[0].battingDeck.discard)
  })

  it('may be used on any hand, at most twice, and only before placing', () => {
    let s = newMatch(3)
    s = reduce(s, { type: 'mulligan', player: 1 }).state
    s = reduce(s, { type: 'mulligan', player: 1 }).state
    expect(s.players[1].mulligansLeft).toBe(0)
    expect(() => reduce(s, { type: 'mulligan', player: 1 })).toThrow()
    s = ready(s, 0)
    const placed = reduce(s, { type: 'place', player: 0, cards: s.players[0].hand.filter((c) => getCard(c.defId).category === 'shot').slice(0, 6).map((c) => c.iid) }).state
    expect(() => reduce(placed, { type: 'mulligan', player: 0 })).toThrow()
  })

  it('a hand still short after the last mulligan is topped up to 6 shots/deliveries', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let s = newMatch(seed)
      s = reduce(reduce(s, { type: 'mulligan', player: 0 }).state, { type: 'mulligan', player: 0 }).state
      expect(coreCount(s.players[0].hand)).toBeGreaterThanOrEqual(6)
      if (s.players[0].hand.length > 10) expect(coreCount(s.players[0].hand.slice(0, 10))).toBeLessThan(6)
    }
  })

  it('resets every over', () => {
    let s = rig(newMatch(1), SIX('flick'), SIX('outswinger'))
    s.players[0].mulligansLeft = 0
    s = reduce(reduce(s, { type: 'declare', bowlingType: 'pace', field: 'split' }).state, { type: 'chooseIntent', intent: 'anchor' }).state
    for (let i = 0; i < 6; i++) s = finishBallPassively(s).state
    expect(s.over.index).toBe(1)
    expect(s.players.map((p) => p.mulligansLeft)).toEqual([2, 2])
  })

  it('with mulligansPerOver 0, short hands are topped up at the draw', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = newMatch(seed, { rules: { mulligansPerOver: 0 } })
      for (const p of [0, 1] as const) {
        expect(coreCount(s.players[p].hand)).toBeGreaterThanOrEqual(6)
        expect(mustMulligan(s, p)).toBe(false)
      }
    }
  })
})

describe('Bouncer and Googly: next ball Disadvantage unless this ball goes for 2+ runs', () => {
  function firstBallWith(delivery: string, want: (runs: number, kind: string) => boolean): MatchState {
    for (let k = 1; k < 3000; k++) {
      let s = rig(newMatch(1), SIX('flick'), SIX(delivery))
      s = reduce(reduce(s, { type: 'declare', bowlingType: getCard(delivery).deliveryType!, field: 'split' }).state, { type: 'chooseIntent', intent: 'attack' }).state
      s.players[0].hand = []
      s.players[1].hand = []
      s.rng = k
      s = finishBallPassively(s).state
      const o = s.history[0].outcome
      if (want(o.kind === 'runs' ? o.runs : 0, o.kind)) return s
    }
    throw new Error('not found')
  }

  it('no longer gives Disadvantage on its own ball, even at bowler momentum 0', () => {
    for (const id of ['bouncer', 'googly']) {
      const m = computeModifiers({
        shot: getCard('flick'), delivery: getCard(id), deliveryType: getCard(id).deliveryType!, intent: 'anchor', field: 'split',
        batterMomentum: 0, bowlerMomentum: 0, mismatch: false, events: [], carry: [], rules: DEFAULT_RULES,
      })
      expect(m.disadvantage).toBe(false)
    }
  })

  it.each(['bouncer', 'googly'])('%s for 0-1 runs: the next ball has Disadvantage', (id) => {
    const s = firstBallWith(id, (runs) => runs <= 1)
    const name = getCard(id).name
    expect(s.innings.nextBall).toEqual([{ kind: 'disadvantage', source: `${name} (previous ball)`, origin: 'card' }])
    const next = finishBallPassively(s).state.history[1]
    expect(next.breakdown).toContainEqual({ source: `${name} (previous ball)`, category: 'carry', target: 'dice', note: 'Disadvantage' })
  })

  it.each(['bouncer', 'googly'])('%s for 2+ runs: no Disadvantage next ball', (id) => {
    const s = firstBallWith(id, (runs) => runs >= 2)
    expect(s.innings.nextBall).toEqual([])
  })

  it('a wicket counts as under 2 runs', () => {
    const s = firstBallWith('bouncer', (_, kind) => kind === 'wicket')
    expect(s.innings.nextBall.map((c) => c.kind)).toEqual(['disadvantage'])
  })

  it('carries from the last ball of an over to the first ball of the next', () => {
    let s = rig(newMatch(1), SIX('leave'), SIX('bouncer'))
    s = reduce(reduce(s, { type: 'declare', bowlingType: 'pace', field: 'split' }).state, { type: 'chooseIntent', intent: 'anchor' }).state
    for (let i = 0; i < 6; i++) s = finishBallPassively(s).state
    expect(s.over.index).toBe(1)
    expect(s.innings.nextBall).toEqual([{ kind: 'disadvantage', source: 'Bouncer (previous ball)', origin: 'card' }])
  })
})

describe('Leg Spin "Weak vs Aggressive" (designer confirmed +2)', () => {
  it('gives an aggressive shot +2 and nothing to other shots', () => {
    const m = (shot: string) =>
      computeModifiers({
        shot: getCard(shot), delivery: getCard('leg_spin'), deliveryType: 'spin', intent: 'anchor', field: 'split',
        batterMomentum: 0, bowlerMomentum: 0, mismatch: false, events: [], carry: [], rules: DEFAULT_RULES,
      }).rollMods.filter((r) => r.source === 'Leg Spin')
    expect(m('pull_shot')).toEqual([{ source: 'Leg Spin', category: 'card', target: 'roll', value: 2 }])
    expect(m('flick')).toEqual([])
  })
})
