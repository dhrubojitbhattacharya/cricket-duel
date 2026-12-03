import { useState, useSyncExternalStore } from 'react'
import { TEAMS } from './engine/cards'
import { controller as c, type PlayerInfo } from './ui/controller'
import { GamePanel } from './ui/Game'
import { Rules } from './ui/Rules'

const stored = (k: string, d: string) => {
  try {
    return localStorage.getItem(k) ?? d
  } catch {
    return d
  }
}
const store = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* private mode */
  }
}

export default function App() {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot)
  const [rules, setRules] = useState(false)
  return (
    <div className="app">
      <header className="topbar">
        <span className="logo">🏏 Cricket Duel</span>
        {s.mode === 'online' && s.net?.code && <span className="tag">Game {s.net.code}</span>}
        <span className="spacer" />
        <button className="btn small" onClick={() => setRules(!rules)}>{rules ? 'Close rules' : 'Rules'}</button>
        {s.screen !== 'start' && <button className="btn small" onClick={() => confirm('Leave this game?') && c.leave()}>Leave</button>}
      </header>
      {rules && <Rules />}
      {s.toast && (
        <div className="toast" onClick={() => c.clearToast()}>
          {s.toast} <span className="muted">(tap to dismiss)</span>
        </div>
      )}
      {s.screen === 'start' && <Start />}
      {s.screen === 'lobby' && <Lobby />}
      {s.screen === 'game' && <GameScreen />}
    </div>
  )
}

function TeamPick({ value, onChange }: { value: string; onChange: (t: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {TEAMS.map((t) => (
        <option key={t.name} value={t.name}>
          {t.name} ({t.style.replace('_', ' ')})
        </option>
      ))}
    </select>
  )
}

function Start() {
  const [name, setName] = useState(stored('cd-name', ''))
  const [team, setTeam] = useState(stored('cd-team', TEAMS[0].name))
  const [name2, setName2] = useState('Player 2')
  const [team2, setTeam2] = useState(TEAMS[1].name)
  const [code, setCode] = useState('')
  const me = (): PlayerInfo => {
    store('cd-name', name)
    store('cd-team', team)
    return { name: name || 'Player 1', team }
  }
  return (
    <div className="start">
      <p className="intro">A two-player cricket strategy card game. One of you bats, the other bowls; then you swap. Five overs each, higher total wins.</p>
      <div className="panel">
        <h2>You</h2>
        <div className="row">
          <input placeholder="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          <TeamPick value={team} onChange={setTeam} />
        </div>
        <p className="muted small">Teams and team events are cosmetic for now; they arrive with build step 8.</p>
      </div>
      <div className="start-modes">
        <div className="panel">
          <h2>Online PvP</h2>
          <p className="muted">Play a friend on another device. The host gets a 4-digit code to share.</p>
          <button className="btn pri" onClick={() => c.host(me())}>Host a game</button>
          <div className="row">
            <input placeholder="Code" inputMode="numeric" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <button className="btn" disabled={code.length !== 4} onClick={() => c.join(code, me())}>Join</button>
          </div>
        </div>
        <div className="panel">
          <h2>Hot-seat</h2>
          <p className="muted">Two players on this device. A curtain hides your cards when you pass it over.</p>
          <div className="row">
            <input placeholder="Player 2" value={name2} maxLength={16} onChange={(e) => setName2(e.target.value)} />
            <TeamPick value={team2} onChange={setTeam2} />
          </div>
          <button className="btn pri" onClick={() => c.startHotseat(me(), { name: name2 || 'Player 2', team: team2 })}>Start hot-seat game</button>
        </div>
      </div>
    </div>
  )
}

function Lobby() {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot)
  const net = s.net!
  return (
    <div className="panel lobby">
      {net.role === 'host' && net.status === 'waiting' ? (
        <>
          <h2>Share this code</h2>
          <div className="code">{net.code}</div>
          <p className="muted"><span className="spinner" /> Waiting for your opponent to join…</p>
        </>
      ) : (
        <>
          <h2>{net.status === 'error' ? 'Could not connect' : 'Connecting'}</h2>
          <p className={net.status === 'error' ? 'bad' : 'muted'}>{net.status !== 'error' && <span className="spinner" />} {net.text}</p>
        </>
      )}
      <button className="btn" onClick={() => c.leave()}>Back</button>
      <p className="muted small">Players are paired through PeerJS's public server; game data then flows directly between the two browsers.</p>
    </div>
  )
}

function GameScreen() {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot)
  const viewer = c.viewer()
  if (!s.match || viewer === null) return null
  const net = s.net
  if (s.mode === 'hotseat' && viewer !== s.shownTo && s.match.phase !== 'done') {
    const p = s.match.players[viewer]
    return (
      <div className="curtain">
        <div className="curtain-box">
          <div className="label">Pass the device to</div>
          <div className="curtain-name">{p.name}</div>
          <p className="muted">{s.match.innings.batting === viewer ? 'Batting' : 'Bowling'} · {s.match.innings.runs}/{s.match.innings.wickets}</p>
          <button className="btn pri big" onClick={() => c.reveal()}>I'm {p.name}: show my cards</button>
        </div>
      </div>
    )
  }
  return (
    <>
      {net && net.status === 'disconnected' && (
        <div className="banner banner-bad">
          {net.text}
          {net.role === 'guest' && <button className="btn small" onClick={() => c.reconnect()}>Reconnect</button>}
        </div>
      )}
      {net && net.status === 'error' && <div className="banner banner-bad">{net.text}</div>}
      <GamePanel c={c} s={s} viewer={viewer} />
    </>
  )
}
