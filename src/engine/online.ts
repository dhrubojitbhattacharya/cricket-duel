// Support for lockstep play (online PvP, replays): who may send an action, and a state checksum.
import { playerFor } from './match'
import type { Action, MatchState, PlayerId } from './types'

/**
 * The player an action belongs to, or 'either' for actions any player may send.
 * The online host uses this to refuse a move sent on the other player's behalf.
 */
export function actorOf(state: MatchState, action: Action): PlayerId | 'either' {
  switch (action.type) {
    case 'mulligan':
    case 'place':
      return action.player
    case 'declare':
    case 'reveal':
      return state.innings.bowling
    case 'chooseIntent':
      return state.innings.batting
    case 'event':
    case 'drs':
    case 'chooseCombo':
      return playerFor(state, action.role)
    case 'startInnings':
      return 'either'
  }
}

export function mayAct(state: MatchState, player: PlayerId, action: Action): boolean {
  const who = actorOf(state, action)
  return who === 'either' || who === player
}

/** Short checksum of the whole state (djb2 over its JSON), sent with every online move. */
export function stateHash(state: MatchState): string {
  const s = JSON.stringify(state)
  let h = 5381
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}
