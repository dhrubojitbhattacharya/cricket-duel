import { describe, expect, it } from 'vitest'
import { createMatch, matchResult, reduce } from '../src/engine/match'
import type { MatchState } from '../src/engine/types'
import { finishBallPassively, newMatch, playOut, rig, setup } from './helpers'

const SIX = (id: string) => Array(6).fill(id)

describe('match state machine (SPEC 1, 8)', () => {
  it('plays 2 innings of 5 overs to a result', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { state } = playOut(newMatch(seed), seed + 1000)
      expect(state.phase).toBe('done')
      expect(state.completedInnings).toHaveLength(2)
      const [first, second] = state.completedInnings
      expect(first.batting).not.toBe(second.batting)
      expect(first.balls === 30 || first.wickets === 10).toBe(true)
      expect(second.balls).toBeLessThanOrEqual(30)
      expect(state.history.filter((b) => b.innings === 1)).toHaveLength(first.balls)
      expect(state.result).not.toBeNull()
    }
  })

  it('every ball has a full log entry, and never both runs and a wicket', () => {
    const { state, log } = playOut(newMatch(5), 7)
    const balls = log.filter((l) => l.type === 'ball')
    expect(balls).toHaveLength(state.history.length)
    for (const b of state.history) {
      expect(b.breakdown.some((m) => m.category === 'intent')).toBe(true)
      expect(b.breakdown.some((m) => m.category === 'field')).toBe(true)
      expect(b.breakdown.some((m) => m.category === 'base')).toBe(true)
      expect(Math.abs(b.flatMod)).toBeLessThanOrEqual(8)
      expect(b.modifiedRoll).toBeGreaterThanOrEqual(1)
      if (b.outcome.kind === 'runs') expect(b.outcome.runs).toBeGreaterThan(0)
      if (b.wicketRoll !== null) expect(b.outcome.kind).not.toBe('runs')
      for (const v of [...Object.values(b.momentumAfter)]) expect(v).toBeGreaterThanOrEqual(0)
    }
  })

  it('the second innings swaps roles, resets momentum and DRS, and sets the target', () => {
    let s = newMatch(1, { rules: { overs: 1 } })
    s = rig(s, SIX('lofted_drive'), SIX('off_spin'))
    s = reduce(reduce(s, { type: 'declare', bowlingType: 'spin', field: 'ring' }).state, { type: 'chooseIntent', intent: 'attack' }).state
    for (let i = 0; i < 6 && s.phase !== 'inningsBreak'; i++) s = finishBallPassively(s).state
    expect(s.phase).toBe('inningsBreak')
    const firstRuns = s.innings.runs
    s = reduce(s, { type: 'startInnings' }).state
    expect(s.innings).toMatchObject({ number: 2, batting: 1, bowling: 0, runs: 0, wickets: 0, batterMomentum: 0, bowlerMomentum: 0, drs: { batter: 1, bowler: 1 }, target: firstRuns + 1 })
    expect(s.phase).toBe('placement')
    expect(() => reduce(s, { type: 'startInnings' })).toThrow()
  })

  it('the chase ends as soon as the target is passed (Q13)', () => {
    let s = newMatch(1, { rules: { overs: 1 } })
    s = rig(s, SIX('leave'), SIX('off_spin'))
    s = reduce(reduce(s, { type: 'declare', bowlingType: 'spin', field: 'ring' }).state, { type: 'chooseIntent', intent: 'attack' }).state
    for (let i = 0; i < 6; i++) s = finishBallPassively(s).state
    s = reduce(s, { type: 'startInnings' }).state // target 1: first innings was all Leaves
    expect(s.innings.target).toBe(1)
    // Ramp Shot vs Off Spin, roll permitting, is 4 runs; find a ball that scores.
    s = rig(s, SIX('ramp_shot'), SIX('off_spin'))
    s = reduce(reduce(s, { type: 'declare', bowlingType: 'spin', field: 'ring' }).state, { type: 'chooseIntent', intent: 'attack' }).state
    while (s.phase !== 'done') s = finishBallPassively(s).state
    const scoring = s.history.filter((b) => b.innings === 2)
    const firstRunsBall = scoring.findIndex((b) => b.outcome.kind === 'runs')
    if (firstRunsBall >= 0) expect(scoring).toHaveLength(firstRunsBall + 1)
    expect(s.result!.winner).toBe(firstRunsBall >= 0 ? 1 : null)
  })

  it('without chaseEndsImmediately the chase plays on', () => {
    const { state } = playOut(newMatch(4, { rules: { chaseEndsImmediately: false } }), 4)
    expect(state.completedInnings[1].balls).toBe(30)
  })

  it('an innings also ends at maxWickets', () => {
    const { state } = playOut(newMatch(9, { rules: { maxWickets: 1 } }), 9)
    for (const inn of state.completedInnings) {
      expect(inn.wickets <= 1).toBe(true)
      if (inn.balls < 30 && inn.batting === state.completedInnings[0].batting) expect(inn.wickets).toBe(1)
    }
  })

  it('result: higher total wins; equal totals tie (Q14)', () => {
    const base = newMatch(1)
    const mk = (a: number, b: number): MatchState => ({ ...base, completedInnings: [{ batting: 0, runs: a, wickets: 2, balls: 30 }, { batting: 1, runs: b, wickets: 3, balls: 24 }] })
    expect(matchResult(mk(40, 30))).toMatchObject({ winner: 0, scores: [40, 30], margin: 'A wins by 10 runs' })
    expect(matchResult(mk(40, 41))).toMatchObject({ winner: 1, margin: 'B wins with 6 balls to spare' })
    expect(matchResult(mk(40, 40))).toMatchObject({ winner: null, margin: 'Match tied (Q14)' })
  })

  it('first batter is configurable', () => {
    expect(newMatch(1, { firstBatter: 1 }).innings).toMatchObject({ batting: 1, bowling: 0 })
  })
})

describe('determinism and serialisation (CLAUDE.md)', () => {
  it('replays the same match from the same seed and actions', () => {
    const a = playOut(newMatch(11), 3)
    let s = createMatch(setup(11))
    for (const act of a.actions) s = reduce(s, act).state
    expect(s).toEqual(a.state)
  })

  it('different seeds give different matches', () => {
    expect(playOut(newMatch(1), 3).state.history).not.toEqual(playOut(newMatch(2), 3).state.history)
  })

  it('state survives a JSON round-trip mid-match and play continues identically', () => {
    const full = playOut(newMatch(12), 5)
    let s = createMatch(setup(12))
    const half = Math.floor(full.actions.length / 2)
    for (const act of full.actions.slice(0, half)) s = reduce(s, act).state
    s = JSON.parse(JSON.stringify(s))
    for (const act of full.actions.slice(half)) s = reduce(s, act).state
    expect(s).toEqual(full.state)
  })

  it('reduce does not mutate its input', () => {
    const { actions } = playOut(newMatch(1), 3)
    let s = createMatch(setup(1))
    for (const a of actions.slice(0, 40)) {
      const before = structuredClone(s)
      const next = reduce(s, a).state
      expect(s).toEqual(before)
      s = next
    }
  })
})
