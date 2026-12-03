// Test-only drivers. The real AI is build step 6.
import { getCard, TEAMS } from '../src/engine/cards'
import { createMatch, mustMulligan, pendingDecisions, placeableCards, reduce, type MatchSetup } from '../src/engine/match'
import { rollDie, shuffle } from '../src/engine/rng'
import type { Action, CardInstance, LogEntry, MatchState, PlayerId } from '../src/engine/types'

export function setup(seed = 1, extra: Partial<MatchSetup> = {}): MatchSetup {
  return {
    seed,
    players: [
      { name: 'A', team: 'India', teamEventId: TEAMS[0].eventIds[0] },
      { name: 'B', team: 'Australia', teamEventId: TEAMS[1].eventIds[0] },
    ],
    ...extra,
  }
}

export function newMatch(seed = 1, extra: Partial<MatchSetup> = {}): MatchState {
  return createMatch(setup(seed, extra))
}

/** A random legal action, chosen with a separate RNG so the match RNG is untouched. */
export function randomAction(state: MatchState, bot: { rng: number }): Action {
  const d = pendingDecisions(state)[0]
  const coin = () => rollDie(bot, 2) === 1
  switch (d.kind) {
    case 'mulligan':
      return { type: 'mulligan', player: d.player }
    case 'place': {
      const cards = shuffle(bot, placeableCards(state, d.player).map((c) => c.iid)).slice(0, 6)
      return { type: 'place', player: d.player, cards }
    }
    case 'declare':
      return { type: 'declare', bowlingType: coin() ? 'pace' : 'spin', field: (['ring', 'split', 'spread'] as const)[rollDie(bot, 3) - 1] }
    case 'chooseIntent':
      return { type: 'chooseIntent', intent: coin() ? 'anchor' : 'attack' }
    case 'reveal':
      return { type: 'reveal', convert: state.over.convertAvailable && state.ball!.mismatch === false && coin() && coin() }
    case 'event': {
      const ev = state.players[d.player].hand.find((c) => getCard(c.defId).category === 'event')
      return { type: 'event', role: d.role, card: ev && coin() ? ev.iid : null }
    }
    case 'drs':
      return { type: 'drs', role: d.role, review: coin() }
    case 'chooseCombo':
      return { type: 'chooseCombo', role: d.role, combo: state.comboOptions![d.role][0] }
    case 'startInnings':
      return { type: 'startInnings' }
  }
}

export function playOut(state: MatchState, botSeed = 99, maxSteps = 5000): { state: MatchState; log: LogEntry[]; actions: Action[] } {
  const bot = { rng: botSeed }
  const log: LogEntry[] = []
  const actions: Action[] = []
  let s = state
  for (let i = 0; i < maxSteps && s.phase !== 'done'; i++) {
    const a = randomAction(s, bot)
    actions.push(a)
    const r = reduce(s, a)
    s = r.state
    log.push(...r.log)
  }
  return { state: s, log, actions }
}

/** Replace both players' six placed cards with the given card ids, and move to the declare phase. */
export function rig(state: MatchState, shots: string[], deliveries: string[]): MatchState {
  const s = structuredClone(state)
  const mk = (ids: string[], tag: string): CardInstance[] => ids.map((defId, i) => ({ iid: `rig:${tag}:${defId}#${i}`, defId }))
  s.players[s.innings.batting].placed = mk(shots, 'bat')
  s.players[s.innings.bowling].placed = mk(deliveries, 'bowl')
  s.phase = 'declare'
  return s
}

/** Mulligan until the player can pre-place a full over (forced while a mulligan is left). */
export function ready(state: MatchState, player: PlayerId): MatchState {
  let s = state
  while (mustMulligan(s, player)) s = reduce(s, { type: 'mulligan', player }).state
  return s
}

export function act(state: MatchState, ...actions: Action[]): { state: MatchState; log: LogEntry[] } {
  let s = state
  const log: LogEntry[] = []
  for (const a of actions) {
    const r = reduce(s, a)
    s = r.state
    log.push(...r.log)
  }
  return { state: s, log }
}

/** Play the current ball to completion, passing on events and DRS. */
export function finishBallPassively(state: MatchState): { state: MatchState; log: LogEntry[] } {
  let s = state
  const log: LogEntry[] = []
  const start = s.history.length
  while (s.history.length === start && s.phase !== 'done') {
    const d = pendingDecisions(s)[0]
    const a: Action =
      d.kind === 'reveal' ? { type: 'reveal', convert: false }
      : d.kind === 'event' ? { type: 'event', role: d.role, card: null }
      : d.kind === 'drs' ? { type: 'drs', role: d.role, review: false }
      : (() => { throw new Error(`unexpected ${d.kind}`) })()
    const r = reduce(s, a)
    s = r.state
    log.push(...r.log)
  }
  return { state: s, log }
}

export function cardCount(state: MatchState, player: PlayerId): { batting: number; bowling: number } {
  const p = state.players[player]
  const inHand = (prefix: string) =>
    [...p.hand, ...(p.placed ?? [])].filter((c) => c.iid.startsWith(`p${player}${prefix}`)).length
  return {
    batting: p.battingDeck.draw.length + p.battingDeck.discard.length + inHand('bat'),
    bowling: p.bowlingDeck.draw.length + p.bowlingDeck.discard.length + inHand('bowl'),
  }
}
