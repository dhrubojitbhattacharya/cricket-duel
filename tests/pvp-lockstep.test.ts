// Online PvP lockstep (no network), as in cook-off's scripts/pvp-test.js: every move is applied to the host's
// game, sent over the wire (JSON), applied to the guest's game, and the checksums must match after every move.
// The full move log replayed into a fresh game (a rejoining guest) must reproduce the game.
import { describe, expect, it } from 'vitest'
import { createMatch, reduce } from '../src/engine/match'
import { actorOf, mayAct, stateHash } from '../src/engine/online'
import type { Action, MatchState, PlayerId } from '../src/engine/types'
import { randomAction, setup } from './helpers'

describe('online lockstep', () => {
  it('host and guest stay identical over full matches, and a replay reproduces them', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const opts = setup(1000 + seed, { firstBatter: (seed % 2) as PlayerId })
      let host = createMatch(opts)
      let guest = createMatch(JSON.parse(JSON.stringify(opts)))
      const log: { pid: PlayerId; a: Action }[] = []
      const bot = { rng: seed * 7919 }
      while (host.phase !== 'done') {
        const a = randomAction(host, bot)
        const who = actorOf(host, a)
        const pid: PlayerId = who === 'either' ? 0 : who
        host = reduce(host, a).state
        log.push({ pid, a })
        guest = reduce(guest, JSON.parse(JSON.stringify(a))).state
        expect(stateHash(guest)).toBe(stateHash(host))
      }
      let replay: MatchState = createMatch(opts)
      for (const m of log) replay = reduce(replay, m.a).state
      expect(stateHash(replay)).toBe(stateHash(host))
    }
  }, 30000)

  it('the checksum changes when the state changes', () => {
    const s = createMatch(setup(1))
    const t = structuredClone(s)
    t.innings.runs = 1
    expect(stateHash(t)).not.toBe(stateHash(s))
    expect(stateHash(structuredClone(s))).toBe(stateHash(s))
  })

  it('a player may only send their own moves', () => {
    const s = createMatch(setup(1)) // player 0 bats first
    expect(mayAct(s, 0, { type: 'place', player: 0, cards: [] })).toBe(true)
    expect(mayAct(s, 1, { type: 'place', player: 0, cards: [] })).toBe(false)
    expect(mayAct(s, 1, { type: 'mulligan', player: 1 })).toBe(true)
    expect(mayAct(s, 1, { type: 'declare', bowlingType: 'pace', field: 'ring' })).toBe(true)
    expect(mayAct(s, 0, { type: 'declare', bowlingType: 'pace', field: 'ring' })).toBe(false)
    expect(mayAct(s, 0, { type: 'chooseIntent', intent: 'attack' })).toBe(true)
    expect(mayAct(s, 1, { type: 'reveal', convert: false })).toBe(true)
    expect(mayAct(s, 0, { type: 'drs', role: 'batter', review: true })).toBe(true)
    expect(mayAct(s, 0, { type: 'drs', role: 'bowler', review: true })).toBe(false)
    expect(mayAct(s, 1, { type: 'event', role: 'bowler', card: null })).toBe(true)
    expect(mayAct(s, 0, { type: 'startInnings' })).toBe(true)
    expect(mayAct(s, 1, { type: 'startInnings' })).toBe(true)
  })
})
