import { describe, expect, it } from 'vitest'
import { qualifyingCombos } from '../src/engine/combos'
import { pendingDecisions, placeableCards, reduce } from '../src/engine/match'
import type { MatchState } from '../src/engine/types'
import { act, cardCount, finishBallPassively, newMatch, ready, rig } from './helpers'

const SIX = (id: string) => Array(6).fill(id)

function declared(s: MatchState, type: 'pace' | 'spin' = 'pace', field: 'ring' | 'split' | 'spread' = 'split', intent: 'anchor' | 'attack' = 'anchor') {
  return act(s, { type: 'declare', bowlingType: type, field }, { type: 'chooseIntent', intent }).state
}

/** Give a role's player a hand with only these event card ids (keeps it easy to reason about). */
function giveEvents(s: MatchState, role: 'batter' | 'bowler', defIds: string[]): MatchState {
  const t = structuredClone(s)
  const p = t.players[role === 'batter' ? t.innings.batting : t.innings.bowling]
  p.hand = defIds.map((defId, i) => ({ iid: `ev:${role}:${defId}#${i}`, defId }))
  return t
}

/** Find an RNG state that makes the current ball reach the given phase after reveal. */
function withRngReaching(s: MatchState, want: MatchState['phase']): MatchState {
  for (let k = 1; k < 5000; k++) {
    const t = structuredClone(s)
    t.rng = k
    let r = reduce(t, { type: 'reveal', convert: false }).state
    while (r.phase === 'events') r = reduce(r, { type: 'event', role: r.ball!.eventTurn!, card: null }).state
    if (r.phase === want) return t
  }
  throw new Error('no rng found')
}

describe('over setup flow (SPEC 2)', () => {
  it('runs draw/place -> bowler declares -> batter reacts -> balls', () => {
    let s = newMatch(1)
    expect(s.phase).toBe('placement')
    for (const p of [0, 1] as const) s = ready(s, p)
    expect(pendingDecisions(s).map((d) => d.kind)).toEqual(['place', 'place'])
    for (const p of [0, 1] as const) {
      s = reduce(s, { type: 'place', player: p, cards: placeableCards(s, p).slice(0, 6).map((c) => c.iid) }).state
    }
    expect(s.phase).toBe('declare')
    expect(() => reduce(s, { type: 'chooseIntent', intent: 'attack' })).toThrow()
    s = reduce(s, { type: 'declare', bowlingType: 'spin', field: 'ring' }).state
    expect(s.phase).toBe('intent')
    // The batter's decision happens with the declaration public in state.
    expect([s.over.bowlingType, s.over.field]).toEqual(['spin', 'ring'])
    s = reduce(s, { type: 'chooseIntent', intent: 'attack' }).state
    expect(s.phase).toBe('reveal')
    expect(s.ball!.batterCard).toEqual(s.players[s.innings.batting].placed![0])
  })

  it('draws 10 fresh cards each over and keeps 4 in hand after pre-placing 6', () => {
    let s = newMatch(3)
    for (const p of [0, 1] as const) expect(s.players[p].hand.length).toBe(10)
    s = ready(s, 0)
    const placed = reduce(s, { type: 'place', player: 0, cards: placeableCards(s, 0).slice(0, 6).map((c) => c.iid) }).state
    expect(placed.players[0].placed).toHaveLength(6)
    expect(placed.players[0].hand).toHaveLength(s.players[0].hand.length - 6)
  })

  it('rejects illegal placements', () => {
    const s = ready(newMatch(1), 0)
    const ok = placeableCards(s, 0).map((c) => c.iid)
    expect(() => reduce(s, { type: 'place', player: 0, cards: ok.slice(0, 5) })).toThrow()
    expect(() => reduce(s, { type: 'place', player: 0, cards: [ok[0], ...ok.slice(0, 5)] })).toThrow()
    expect(() => reduce(s, { type: 'place', player: 0, cards: [...ok.slice(0, 5), 'nope'] })).toThrow()
    const nonCore = s.players[0].hand.find((c) => !ok.includes(c.iid))
    if (nonCore) expect(() => reduce(s, { type: 'place', player: 0, cards: [...ok.slice(0, 5), nonCore.iid] })).toThrow()
    const once = reduce(s, { type: 'place', player: 0, cards: ok.slice(0, 6) }).state
    expect(() => reduce(once, { type: 'place', player: 0, cards: ok.slice(0, 6) })).toThrow()
  })

  it('discards the hand at end of over and keeps every card in the deck (Q6)', () => {
    let s = newMatch(2)
    for (const p of [0, 1] as const) s = reduce(ready(s, p), { type: 'place', player: p, cards: placeableCards(s, p).slice(0, 6).map((c) => c.iid) }).state
    s = declared(s)
    for (let i = 0; i < 6; i++) s = finishBallPassively(s).state
    while (s.phase === 'comboChoice') s = reduce(s, { type: 'chooseCombo', role: s.comboOptions!.batter.length ? 'batter' : 'bowler', combo: (s.comboOptions!.batter[0] ?? s.comboOptions!.bowler[0]) }).state
    expect(s.over.index).toBe(1)
    expect(s.phase).toBe('placement')
    expect(cardCount(s, 0)).toEqual({ batting: 44, bowling: 44 })
    expect(cardCount(s, 1)).toEqual({ batting: 44, bowling: 44 })
  })
})

describe('bowling type rule: mismatch and convert token (SPEC 2)', () => {
  it('a delivery of the other type is a mismatch: +3 roll and bowler -1 momentum', () => {
    let s = declared(rig(newMatch(1), SIX('flick'), SIX('off_spin')), 'pace')
    s.innings.bowlerMomentum = 3
    const { state, log } = act(s, { type: 'reveal', convert: false })
    const done = finishBallPassively(state)
    const ball = [...log, ...done.log].find((l) => l.type === 'ball')!
    if (ball.type !== 'ball') throw new Error()
    expect(ball.ball.mismatch).toBe(true)
    expect(ball.ball.breakdown).toContainEqual({ source: 'Mismatch', category: 'mismatch', target: 'roll', value: 3 })
    expect(ball.ball.momentumChanges[0]).toEqual({ role: 'bowler', value: -1, source: 'Mismatch' })
  })

  it('convert flips one card per over with no penalty', () => {
    const s = declared(rig(newMatch(1), SIX('late_cut'), SIX('off_spin')), 'pace')
    const r = finishBallPassively(reduce(s, { type: 'reveal', convert: true }).state)
    const b = r.state.history[0]
    expect(b.converted).toBe(true)
    expect(b.mismatch).toBe(false)
    expect(b.deliveryType).toBe('pace')
    // Late Cut now reads the converted type
    expect(b.breakdown).toContainEqual({ source: 'Late Cut', category: 'card', target: 'roll', value: -2 })
    expect(r.state.over.convertAvailable).toBe(false)
    // second ball: the token is gone
    expect(() => reduce(r.state, { type: 'reveal', convert: true })).toThrow()
    // and the next ball is a mismatch again
    const next = finishBallPassively(r.state).state.history[1]
    expect(next.mismatch).toBe(true)
  })

  it('the convert token resets every over', () => {
    let s = declared(rig(newMatch(1), SIX('flick'), SIX('outswinger')), 'pace')
    s = finishBallPassively(reduce(s, { type: 'reveal', convert: true }).state).state
    for (let i = 1; i < 6; i++) s = finishBallPassively(s).state
    expect(s.over.index).toBe(1)
    expect(s.over.convertAvailable).toBe(true)
  })
})

describe('event priority window (SPEC 7)', () => {
  function withEvents(): MatchState {
    let s = declared(rig(newMatch(1), SIX('flick'), SIX('outswinger')))
    s = giveEvents(s, 'bowler', ['brilliant_fielding', 'mind_game_bowl'])
    s = giveEvents(s, 'batter', ['find_the_gap', 'quick_running'])
    return s
  }

  it('opens after the roll with the bowler first', () => {
    const s = reduce(withEvents(), { type: 'reveal', convert: false }).state
    expect(s.ball!.d20).not.toBeNull()
    expect(s.phase).toBe('events')
    expect(pendingDecisions(s)).toEqual([{ player: s.innings.bowling, role: 'bowler', kind: 'event' }])
    expect(() => reduce(s, { type: 'event', role: 'batter', card: null })).toThrow()
  })

  it('bowler plays, batter may respond on the same ball; the event changes that ball only', () => {
    let s = reduce(withEvents(), { type: 'reveal', convert: false }).state
    s = reduce(s, { type: 'event', role: 'bowler', card: 'ev:bowler:brilliant_fielding#0' }).state
    expect(pendingDecisions(s)[0].role).toBe('batter')
    s = reduce(s, { type: 'event', role: 'batter', card: 'ev:batter:find_the_gap#0' }).state
    const b = s.history[0]
    expect(b.breakdown).toContainEqual({ source: 'Brilliant Fielding', category: 'event', target: 'roll', value: -3 })
    expect(b.breakdown).toContainEqual({ source: 'Find the Gap', category: 'event', target: 'roll', value: 3 })
    // both used: no more events this over
    s = reduce(s, { type: 'reveal', convert: false }).state
    expect(s.phase).not.toBe('events')
    expect(s.history[1].breakdown.some((m) => m.category === 'event')).toBe(false)
  })

  it('bowler plays, batter holds and responds on a later ball; bowler is done for the over', () => {
    let s = reduce(withEvents(), { type: 'reveal', convert: false }).state
    s = reduce(s, { type: 'event', role: 'bowler', card: 'ev:bowler:brilliant_fielding#0' }).state
    s = reduce(s, { type: 'event', role: 'batter', card: null }).state
    s = reduce(s, { type: 'reveal', convert: false }).state
    expect(pendingDecisions(s)).toEqual([{ player: s.innings.batting, role: 'batter', kind: 'event' }])
    s = reduce(s, { type: 'event', role: 'batter', card: 'ev:batter:find_the_gap#0' }).state
    expect(s.history[1].events.map((e) => e.card)).toEqual(['Find the Gap'])
  })

  it('bowler passes, batter plays now; the bowler may still play later', () => {
    let s = reduce(withEvents(), { type: 'reveal', convert: false }).state
    s = reduce(s, { type: 'event', role: 'bowler', card: null }).state
    s = reduce(s, { type: 'event', role: 'batter', card: 'ev:batter:find_the_gap#0' }).state
    s = reduce(s, { type: 'reveal', convert: false }).state
    expect(pendingDecisions(s)[0].role).toBe('bowler')
    s = reduce(s, { type: 'event', role: 'bowler', card: 'ev:bowler:mind_game_bowl#1' }).state
    expect(s.phase).not.toBe('events')
    expect(s.over.eventPlayed).toEqual({ batter: true, bowler: true })
  })

  it('max one Event per player per over, and the limit resets next over', () => {
    let s = reduce(withEvents(), { type: 'reveal', convert: false }).state
    s = reduce(s, { type: 'event', role: 'bowler', card: 'ev:bowler:brilliant_fielding#0' }).state
    s = reduce(s, { type: 'event', role: 'batter', card: null }).state
    for (let i = 1; i < 6; i++) {
      s = reduce(s, { type: 'reveal', convert: false }).state
      if (s.phase === 'events') {
        expect(s.ball!.eventTurn).toBe('batter')
        s = reduce(s, { type: 'event', role: 'batter', card: null }).state
      }
      while (s.phase === 'drs') s = reduce(s, { type: 'drs', role: pendingDecisions(s)[0].role, review: false }).state
    }
    expect(s.over.index).toBe(1)
    expect(s.over.eventPlayed).toEqual({ batter: false, bowler: false })
  })

  it('skips the window when nobody holds an Event, and when events are disabled', () => {
    let s = giveEvents(giveEvents(declared(rig(newMatch(1), SIX('flick'), SIX('outswinger'))), 'bowler', []), 'batter', [])
    expect(reduce(s, { type: 'reveal', convert: false }).state.history).toHaveLength(1)
    s = withEvents()
    s.rules.allowEvents = false
    expect(reduce(s, { type: 'reveal', convert: false }).state.history).toHaveLength(1)
  })

  it('unimplemented event effects are skipped and logged, not guessed', () => {
    let s = reduce(giveEvents(withEvents(), 'batter', ['no_ball']), { type: 'reveal', convert: false }).state
    s = reduce(s, { type: 'event', role: 'bowler', card: null }).state
    s = reduce(s, { type: 'event', role: 'batter', card: 'ev:batter:no_ball#0' }).state
    expect(s.history[0].events).toEqual([{ role: 'batter', card: 'No Ball', applied: [], skipped: ['rebowl', 'cannotBeOut'] }])
  })
})

describe('DRS window in the over flow (SPEC 5)', () => {
  function edgeState(): MatchState {
    const s = declared(rig(newMatch(1), SIX('lofted_drive'), SIX('yorker')), 'pace', 'spread', 'attack')
    return withRngReaching(giveEvents(giveEvents(s, 'bowler', []), 'batter', []), 'drs')
  }

  it('opens only on an edge, for each side with a token', () => {
    const s = reduce(edgeState(), { type: 'reveal', convert: false }).state
    expect([3, 4]).toContain(s.ball!.wicketRoll)
    expect(pendingDecisions(s).map((d) => d.role).sort()).toEqual(['batter', 'bowler'])
  })

  it('a review spends the token for the innings; edge not reviewed is out by default', () => {
    let s = reduce(edgeState(), { type: 'reveal', convert: false }).state
    s = act(s, { type: 'drs', role: 'bowler', review: false }, { type: 'drs', role: 'batter', review: true }).state
    expect(s.innings.drs).toEqual({ batter: 0, bowler: 1 })
    expect(s.history[0].drs).toMatchObject({ batter: true, bowler: false })

    let t = reduce(edgeState(), { type: 'reveal', convert: false }).state
    t = act(t, { type: 'drs', role: 'bowler', review: false }, { type: 'drs', role: 'batter', review: false }).state
    expect(t.history[0].outcome).toMatchObject({ kind: 'wicket', reason: 'Edge, not reviewed' })
    expect(t.history[0].drs).toBeNull()
  })

  it('a side without a token is not asked', () => {
    const base = edgeState()
    base.innings.drs.batter = 0
    const s = reduce(base, { type: 'reveal', convert: false }).state
    expect(pendingDecisions(s).map((d) => d.role)).toEqual(['bowler'])
    expect(() => reduce(s, { type: 'drs', role: 'batter', review: true })).toThrow()
  })
})

describe('combos (SPEC 6)', () => {
  it('detects each combo from the over\'s cards', () => {
    expect(qualifyingCombos({ shots: ['cover_drive', 'flick', 'straight_drive', 'leave', 'leave', 'leave'], deliveries: [], wickets: 1 }).batter).toEqual(['cover_drive'])
    expect(qualifyingCombos({ shots: ['cover_drive', 'flick', 'flick', 'cover_drive', 'leave', 'leave'], deliveries: [], wickets: 0 }).batter).toEqual([])
    expect(qualifyingCombos({ shots: ['late_cut', 'late_cut', 'flick', 'leave', 'leave', 'leave'], deliveries: [], wickets: 0 }).batter).toEqual(['late_cut'])
    expect(qualifyingCombos({ shots: ['forward_defense', ...SIX('leave').slice(1)], deliveries: [], wickets: 0 }).batter).toEqual(['forward_defense'])
    expect(qualifyingCombos({ shots: ['forward_defense', ...SIX('leave').slice(1)], deliveries: [], wickets: 1 }).batter).toEqual([])
    expect(qualifyingCombos({ shots: ['lofted_drive', 'pull_shot', 'leave', 'leave', 'leave', 'leave'], deliveries: [], wickets: 1 }).batter).toEqual(['lofted_drive'])
    expect(qualifyingCombos({ shots: [], deliveries: ['yorker', 'yorker', 'bouncer', 'bouncer', 'bouncer', 'bouncer'], wickets: 0 }).bowler).toEqual(['yorker'])
    expect(qualifyingCombos({ shots: [], deliveries: ['googly', 'off_spin', 'bouncer', 'bouncer', 'bouncer', 'bouncer'], wickets: 0 }).bowler).toEqual(['googly'])
    expect(qualifyingCombos({ shots: [], deliveries: ['googly', 'googly', 'bouncer', 'bouncer', 'bouncer', 'bouncer'], wickets: 0 }).bowler).toEqual([])
  })

  function playOver(s: MatchState): MatchState {
    for (let i = 0; i < 6 && s.phase !== 'comboChoice' && s.phase !== 'inningsBreak'; i++) s = finishBallPassively(s).state
    return s
  }

  it('2+ Yorkers: next over\'s first ball gets +2 wicket threshold, and only that ball', () => {
    let s = playOver(declared(rig(newMatch(1), SIX('flick'), SIX('yorker')), 'pace'))
    expect(s.innings.nextBall).toEqual([{ kind: 'thresholdMod', value: 2, source: 'Combo: Yorker' }])
    s = declared(rig(s, SIX('flick'), SIX('outswinger')), 'pace')
    s = finishBallPassively(s).state
    expect(s.history[6].breakdown).toContainEqual({ source: 'Combo: Yorker', category: 'combo', target: 'threshold', value: 2 })
    s = finishBallPassively(s).state
    expect(s.history[7].breakdown.some((m) => m.category === 'combo')).toBe(false)
  })

  it('max one combo per player per over: the owner chooses when several qualify', () => {
    // Set up the last ball of an over whose first five shots already qualify for two batter combos.
    // The sixth is a Leave (forced dot), so the over cannot contain a wicket.
    let s = rig(newMatch(1), SIX('leave'), SIX('outswinger'))
    s.over.ballIndex = 5
    s.over.shotsPlayed = ['lofted_drive', 'pull_shot', 'forward_defense', 'flick', 'flick']
    s.over.deliveriesPlayed = Array(5).fill('outswinger')
    s = finishBallPassively(declared(s)).state
    expect(s.phase).toBe('comboChoice')
    expect([...s.comboOptions!.batter].sort()).toEqual(['forward_defense', 'lofted_drive'])
    expect(pendingDecisions(s)).toEqual([{ player: s.innings.batting, role: 'batter', kind: 'chooseCombo' }])
    expect(() => reduce(s, { type: 'chooseCombo', role: 'batter', combo: 'yorker' })).toThrow()
    const before = s.innings.batterMomentum
    s = reduce(s, { type: 'chooseCombo', role: 'batter', combo: 'forward_defense' }).state
    expect(s.innings.batterMomentum).toBe(Math.min(8, before + 2))
    expect(s.innings.nextBall).toEqual([])
    expect(s.phase).toBe('placement')
  })

  it('combo effects aimed at the next over expire at the end of the innings (Q12)', () => {
    let s = newMatch(1, { rules: { overs: 1 } })
    s = playOver(declared(rig(s, SIX('flick'), SIX('yorker')), 'pace'))
    expect(s.phase).toBe('inningsBreak')
    s = reduce(s, { type: 'startInnings' }).state
    expect(s.innings.nextBall).toEqual([])
  })
})
