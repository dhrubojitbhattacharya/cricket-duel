// Runs a match for the UI: hot-seat on one device, or one side of an online game (see net/peer.ts).
// React reads it through useSyncExternalStore; every change replaces `snap`.
import { TEAMS } from '../engine/cards'
import { createMatch, pendingDecisions, reduce, type MatchSetup } from '../engine/match'
import { mayAct, stateHash } from '../engine/online'
import type { Action, LogEntry, MatchState, PlayerId } from '../engine/types'
import { OnlineSession, type NetStatus } from '../net/peer'

export interface PlayerInfo {
  name: string
  team: string
}

export interface Snapshot {
  screen: 'start' | 'lobby' | 'game'
  mode: 'hotseat' | 'online' | null
  match: MatchState | null
  /** Online: the player this browser controls. Hot-seat: null. */
  me: PlayerId | null
  /** Hot-seat: the player the screen was last handed to (curtain logic). */
  shownTo: PlayerId | null
  net: { role: 'host' | 'guest'; status: NetStatus; text: string; code: string | null } | null
  /** Guest moves sent to the host and not yet confirmed. */
  pending: number
  desync: boolean
  toast: string | null
  /** Log lines of the current match, newest last. */
  log: LogEntry[]
}

const initial: Snapshot = {
  screen: 'start',
  mode: null,
  match: null,
  me: null,
  shownTo: null,
  net: null,
  pending: 0,
  desync: false,
  toast: null,
  log: [],
}

export function teamSetup(p: PlayerInfo) {
  const t = TEAMS.find((x) => x.name === p.team) ?? TEAMS[0]
  return { name: p.name.trim().slice(0, 16) || 'Player', team: t.name, teamEventId: t.eventIds[0] }
}

export class Controller {
  snap: Snapshot = initial
  private listeners = new Set<() => void>()
  private session: OnlineSession | null = null
  private hotseatSetup: MatchSetup | null = null

  subscribe = (f: () => void) => {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }
  getSnapshot = () => this.snap

  private set(patch: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...patch }
    for (const f of this.listeners) f()
  }

  private toast(text: string) {
    this.set({ toast: text })
  }
  clearToast() {
    this.set({ toast: null })
  }

  /** Player whose view is on screen. */
  viewer(): PlayerId | null {
    const s = this.snap
    if (!s.match) return null
    if (s.mode === 'online') return s.me
    const next = pendingDecisions(s.match)[0]
    return next ? next.player : s.shownTo
  }

  // ── hot-seat
  startHotseat(a: PlayerInfo, b: PlayerInfo) {
    this.leave()
    this.hotseatSetup = {
      seed: Math.floor(Math.random() * 2 ** 31),
      firstBatter: (Math.random() < 0.5 ? 0 : 1) as PlayerId,
      players: [teamSetup(a), teamSetup(b)],
    }
    this.set({ ...initial, screen: 'game', mode: 'hotseat', match: createMatch(this.hotseatSetup) })
  }

  reveal() {
    this.set({ shownTo: this.viewer() })
  }

  // ── online
  host(me: PlayerInfo) {
    this.leave()
    this.set({ ...initial, screen: 'lobby', mode: 'online', net: { role: 'host', status: 'connecting', text: 'Getting a game code…', code: null } })
    this.session = OnlineSession.host(teamSetup(me), this.handlers())
  }

  join(code: string, me: PlayerInfo) {
    this.leave()
    this.set({ ...initial, screen: 'lobby', mode: 'online', net: { role: 'guest', status: 'connecting', text: `Connecting to game ${code}…`, code } })
    this.session = OnlineSession.join(code, teamSetup(me), this.handlers())
  }

  reconnect() {
    if (!this.session || this.session.role !== 'guest') return
    this.set({ net: { ...this.snap.net!, status: 'connecting', text: 'Reconnecting…' }, pending: 0 })
    this.session.reconnect()
  }

  rematch() {
    if (this.snap.mode === 'hotseat' && this.hotseatSetup) {
      const [a, b] = this.hotseatSetup.players
      this.startHotseat(a, b)
      return
    }
    this.session?.rematch()
  }

  leave() {
    this.session?.leave()
    this.session = null
    this.hotseatSetup = null
    this.set({ ...initial })
  }

  private handlers() {
    return {
      onStatus: (status: NetStatus, text: string) => {
        const net = this.snap.net
        if (!net) return
        this.set({
          net: { ...net, status, text: status === 'waiting' ? '' : text, code: status === 'waiting' ? text : (this.session?.code ?? net.code) },
        })
      },
      onStart: ({ setup, me, log }: { setup: MatchSetup; me: PlayerId; log: { pid: PlayerId; a: Action }[] }) => {
        let match = createMatch(setup)
        const lines: LogEntry[] = []
        for (const m of log) {
          const r = reduce(match, m.a)
          match = r.state
          lines.push(...r.log)
        }
        this.set({ screen: 'game', match, me, log: lines, pending: 0, desync: false })
      },
      onRequest: (a: Action, id: number) => {
        const match = this.snap.match
        if (!match || !this.session) return
        if (!mayAct(match, 1, a)) {
          this.session.reject(id, 'That move belongs to the other player')
          return
        }
        try {
          const r = reduce(match, a)
          this.apply(r.state, r.log)
          this.session.commit(1, a, stateHash(r.state), id)
        } catch (e) {
          this.session.reject(id, (e as Error).message)
        }
      },
      onAct: (m: { pid: PlayerId; a: Action }, hash: string, id?: number) => {
        const match = this.snap.match
        if (!match) return
        const pending = id !== undefined ? Math.max(0, this.snap.pending - 1) : this.snap.pending
        try {
          const r = reduce(match, m.a)
          this.apply(r.state, r.log, { pending, desync: this.snap.desync || stateHash(r.state) !== hash })
        } catch {
          this.set({ desync: true, pending })
        }
      },
      onReject: (_id: number, err: string) => {
        this.set({ pending: Math.max(0, this.snap.pending - 1), toast: err })
      },
    }
  }

  private apply(match: MatchState, lines: LogEntry[], extra: Partial<Snapshot> = {}) {
    this.set({ match, log: [...this.snap.log, ...lines], ...extra })
  }

  // ── moves
  dispatch(a: Action) {
    const s = this.snap
    if (!s.match) return
    if (s.mode === 'hotseat') {
      try {
        const r = reduce(s.match, a)
        this.apply(r.state, r.log)
      } catch (e) {
        this.toast((e as Error).message)
      }
      return
    }
    if (!this.session || s.me === null) return
    if (!mayAct(s.match, s.me, a)) {
      this.toast('That move belongs to the other player')
      return
    }
    if (this.session.role === 'host') {
      try {
        const r = reduce(s.match, a)
        this.apply(r.state, r.log)
        this.session.commit(0, a, stateHash(r.state))
      } catch (e) {
        this.toast((e as Error).message)
      }
    } else {
      // Validate locally first so an obviously illegal move doesn't round-trip.
      try {
        reduce(s.match, a)
      } catch (e) {
        this.toast((e as Error).message)
        return
      }
      this.set({ pending: s.pending + 1 })
      this.session.request(a)
    }
  }
}

export const controller = new Controller()
