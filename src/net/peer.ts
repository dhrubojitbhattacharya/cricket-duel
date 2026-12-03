// Online PvP transport over PeerJS (browser only), following the cook-off design.
//
// The host's peer id is PREFIX + a random 4-digit code; the guest connects with the same code.
// Both browsers build the same match from the same seed and exchange only moves. The host is the
// sequencer: it applies its own moves at once and the guest's in arrival order, logs them, and
// broadcasts each with a state checksum. If the guest reconnects, the host resends the move log.
//
// Messages: guest -> host  {t:'join', name, team}  {t:'req', id, a}
//           host -> guest  {t:'start', setup, log}  {t:'act', pid, a, h, id?}  {t:'rej', id, err}  {t:'full'}
//
// Pairing server: PeerJS's free public server by default. To self-host or test locally add
//   ?peerhost=HOST&peerport=PORT&peerpath=/PATH&peersecure=0  to the page URL.
import Peer, { type DataConnection, type PeerOptions } from 'peerjs'
import type { Action, PlayerId } from '../engine/types'
import type { MatchSetup } from '../engine/match'
import { TEAMS } from '../engine/cards'

const PREFIX = 'cricketduel-pvp-v1-'

export interface LoggedMove {
  pid: PlayerId
  a: Action
}

export interface StartInfo {
  setup: MatchSetup
  /** Which player this browser controls. The host is always player 0. */
  me: PlayerId
  log: LoggedMove[]
}

export type NetStatus = 'connecting' | 'waiting' | 'connected' | 'disconnected' | 'error'

export interface NetHandlers {
  onStatus(kind: NetStatus, text: string): void
  onStart(info: StartInfo): void
  /** Host: a move the guest asks to make. Apply it and call commit(), or reject(). */
  onRequest(a: Action, id: number): void
  /** Guest: a move confirmed by the host (the host's own, or one of ours echoed back). */
  onAct(m: LoggedMove, hash: string, id?: number): void
  /** Guest: the host refused one of our moves. */
  onReject(id: number, err: string): void
}

type Msg =
  | { t: 'join'; name: string; team: string }
  | { t: 'req'; id: number; a: Action }
  | { t: 'start'; setup: MatchSetup; log: LoggedMove[] }
  | { t: 'act'; pid: PlayerId; a: Action; h: string; id?: number }
  | { t: 'rej'; id: number; err: string }
  | { t: 'full' }

function peerOptions(): PeerOptions {
  const o: PeerOptions = { debug: 0 }
  const q = new URLSearchParams(window.location.search)
  const host = q.get('peerhost')
  if (host) {
    o.host = host
    o.port = Number(q.get('peerport') || 443)
    o.path = q.get('peerpath') || '/'
    o.secure = q.get('peersecure') !== '0'
    if (!o.secure) o.config = { iceServers: [] } // local testing: no STUN needed
  }
  return o
}

const newCode = () => String(1000 + Math.floor(Math.random() * 9000))
const newSeed = () => Math.floor(Math.random() * 2 ** 31)

export class OnlineSession {
  role: 'host' | 'guest'
  code: string | null = null
  private peer: Peer | null = null
  private conn: DataConnection | null = null
  private setup: MatchSetup | null = null
  private log: LoggedMove[] = []
  private reqId = 0
  private closed = false

  private me: { name: string; team: string; teamEventId: string }
  private h: NetHandlers

  private constructor(role: 'host' | 'guest', me: { name: string; team: string; teamEventId: string }, h: NetHandlers) {
    this.role = role
    this.me = me
    this.h = h
  }

  /** Host a game. The handlers get the code through onStatus('waiting', code). */
  static host(me: { name: string; team: string; teamEventId: string }, h: NetHandlers): OnlineSession {
    const s = new OnlineSession('host', me, h)
    s.openHost(0)
    return s
  }

  static join(code: string, me: { name: string; team: string; teamEventId: string }, h: NetHandlers): OnlineSession {
    const s = new OnlineSession('guest', me, h)
    s.code = code
    s.openGuest()
    return s
  }

  private status(kind: NetStatus, text: string) {
    if (!this.closed) this.h.onStatus(kind, text)
  }

  private send(m: Msg) {
    if (this.conn?.open) this.conn.send(m)
  }

  // ── host
  private openHost(tries: number) {
    this.code = newCode()
    const peer = (this.peer = new Peer(PREFIX + this.code, peerOptions()))
    peer.on('open', () => this.status('waiting', this.code!))
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && tries < 5) {
        peer.destroy()
        this.openHost(tries + 1) // code taken: pick another
        return
      }
      if (e.type === 'peer-unavailable') return
      this.status('error', `Connection problem: ${e.type || e.message}`)
    })
    peer.on('disconnected', () => {
      // Lost the pairing server, not the guest.
      if (this.peer === peer && !peer.destroyed) peer.reconnect()
    })
    peer.on('connection', (c) => {
      if (this.conn?.open) {
        c.on('open', () => {
          c.send({ t: 'full' } satisfies Msg)
          setTimeout(() => c.close(), 300)
        })
        return
      }
      this.conn = c
      c.on('data', (m) => this.hostData(m as Msg))
      c.on('close', () => {
        if (this.conn === c) {
          this.conn = null
          this.status('disconnected', `Your opponent disconnected. They can rejoin with code ${this.code}.`)
        }
      })
    })
  }

  private hostData(m: Msg) {
    if (!m || typeof m !== 'object') return
    if (m.t === 'join') {
      const first = !this.setup
      if (first) {
        const guestName = String(m.name || 'Guest').slice(0, 16)
        const team = TEAMS.find((t) => t.name === m.team) ?? TEAMS[0]
        this.setup = {
          seed: newSeed(),
          firstBatter: (Math.random() < 0.5 ? 0 : 1) as PlayerId,
          players: [
            { name: this.me.name, team: this.me.team, teamEventId: this.me.teamEventId },
            { name: guestName, team: team.name, teamEventId: team.eventIds[0] },
          ],
        }
      }
      this.send({ t: 'start', setup: this.setup!, log: this.log })
      if (first) this.h.onStart({ setup: this.setup!, me: 0, log: [] })
      this.status('connected', `${this.setup!.players[1].name} ${first ? 'joined' : 'rejoined'}.`)
    } else if (m.t === 'req') {
      this.h.onRequest(m.a, m.id)
    }
  }

  /** Host: record a move that was applied locally and send it to the guest. */
  commit(pid: PlayerId, a: Action, hash: string, id?: number) {
    this.log.push({ pid, a })
    this.send({ t: 'act', pid, a, h: hash, id })
  }

  reject(id: number, err: string) {
    this.send({ t: 'rej', id, err })
  }

  /** Host: a new match with the same guest; the batting order flips. */
  rematch() {
    if (this.role !== 'host' || !this.setup) return
    this.setup = { ...this.setup, seed: newSeed(), firstBatter: (1 - (this.setup.firstBatter ?? 0)) as PlayerId }
    this.log = []
    this.send({ t: 'start', setup: this.setup, log: [] })
    this.h.onStart({ setup: this.setup, me: 0, log: [] })
  }

  // ── guest
  private openGuest() {
    const code = this.code!
    const peer = (this.peer = new Peer(peerOptions()))
    const timer = setTimeout(() => {
      if (!this.conn?.open) this.status('error', `Could not reach game ${code}. Check the code and that the host is waiting.`)
    }, 15000)
    peer.on('open', () => {
      const c = (this.conn = peer.connect(PREFIX + code, { reliable: true }))
      c.on('open', () => {
        clearTimeout(timer)
        c.send({ t: 'join', name: this.me.name, team: this.me.team } satisfies Msg)
        this.status('connected', `Connected to game ${code}.`)
      })
      c.on('data', (raw) => {
        const m = raw as Msg
        if (!m || typeof m !== 'object') return
        if (m.t === 'start') this.h.onStart({ setup: m.setup, me: 1, log: m.log ?? [] })
        else if (m.t === 'act') this.h.onAct({ pid: m.pid, a: m.a }, m.h, m.id)
        else if (m.t === 'rej') this.h.onReject(m.id, m.err)
        else if (m.t === 'full') this.status('error', `Game ${code} already has two players.`)
      })
      c.on('close', () => {
        if (this.conn === c) this.status('disconnected', 'Connection to the host was lost.')
      })
    })
    peer.on('error', (e) => {
      clearTimeout(timer)
      this.status('error', e.type === 'peer-unavailable' ? `No game found with code ${code}.` : `Connection problem: ${e.type || e.message}`)
    })
  }

  /** Guest: ask the host to apply a move. Returns the request id. */
  request(a: Action): number {
    const id = ++this.reqId
    this.send({ t: 'req', id, a })
    return id
  }

  /** Guest: reconnect to the same game after a drop. */
  reconnect() {
    if (this.role !== 'guest') return
    this.peer?.destroy()
    this.conn = null
    this.openGuest()
  }

  leave() {
    this.closed = true
    try {
      this.peer?.destroy()
    } catch {
      /* already gone */
    }
    this.peer = null
    this.conn = null
  }
}
