import { useState } from 'react'
import { getCard, isCore } from '../engine/cards'
import { canPlayEvent, mustMulligan, pendingDecisions } from '../engine/match'
import { FIELD_TABLE, INTENT_TABLE } from '../engine/modifiers'
import { momentumRollEffect } from '../engine/momentum'
import type { BowlingType, Field, Intent, MatchState, PlayerId, Role } from '../engine/types'
import { BallView, Dice, outcomeShort } from './BallView'
import { CardBack, CardView } from './Card'
import type { Controller, Snapshot } from './controller'

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function roleOf(m: MatchState, p: PlayerId): Role {
  return m.innings.batting === p ? 'batter' : 'bowler'
}

function oversText(balls: number, per: number) {
  return `${Math.floor(balls / per)}.${balls % per}`
}

// ---------------------------------------------------------------------------

export function Scoreboard({ m, viewer }: { m: MatchState; viewer: PlayerId | null }) {
  const inn = m.innings
  const bat = m.players[inn.batting]
  const bowl = m.players[inn.bowling]
  const per = m.rules.ballsPerOver
  const diff = inn.batterMomentum - inn.bowlerMomentum
  const eff = momentumRollEffect(diff)
  const effText = eff.advantage ? 'batter Advantage' : eff.disadvantage ? 'batter Disadvantage' : eff.rollMod ? `batter ${signed(eff.rollMod)}` : 'no effect'
  const need = inn.target !== null ? inn.target - inn.runs : null
  const ballsLeft = m.rules.overs * per - inn.balls
  const thisOver = m.history.filter((b) => b.innings === inn.number && b.over === m.over.index + 1)
  const you = (p: PlayerId) => (viewer === p ? ' (you)' : '')
  const first = m.completedInnings[0]
  return (
    <div className="scoreboard">
      <div className="sb-main">
        <div className="sb-team">
          <div className="label">Innings {inn.number} · batting</div>
          <div className="sb-name">{bat.name}{you(inn.batting)} <span className="muted">{bat.team}</span></div>
          <div className="sb-score">
            {inn.runs}/{inn.wickets} <span className="sb-overs">({oversText(inn.balls, per)} / {m.rules.overs} ov)</span>
          </div>
          {need !== null && m.phase !== 'done' && <div className="sb-target">Target {inn.target}: need {Math.max(0, need)} off {ballsLeft}</div>}
          {inn.number === 2 && first && <div className="muted">{m.players[first.batting].name} scored {first.runs}/{first.wickets}</div>}
        </div>
        <div className="sb-team">
          <div className="label">bowling</div>
          <div className="sb-name">{bowl.name}{you(inn.bowling)} <span className="muted">{bowl.team}</span></div>
          <div className="sb-over">
            {m.over.bowlingType && <span className="tag">{cap(m.over.bowlingType)}</span>}
            {m.over.field && <span className="tag">{cap(m.over.field)} field</span>}
            {m.over.intent && <span className="tag">{cap(m.over.intent)}</span>}
          </div>
          <div className="sb-ticker" title="This over">
            {Array.from({ length: per }, (_, i) => {
              const b = thisOver[i]
              return <span key={i} className={`tick ${b ? `tick-${b.outcome.kind}` : ''}`}>{b ? outcomeShort(b.outcome) : ''}</span>
            })}
          </div>
        </div>
      </div>
      <div className="sb-meters">
        <Meter label="Batter momentum" value={inn.batterMomentum} max={m.rules.momentumMax} tone="bat" />
        <Meter label="Bowler momentum" value={inn.bowlerMomentum} max={m.rules.momentumMax} tone="bowl" />
        <div className="muted" title="Momentum difference (batter - bowler): +2..+3 gives +2 roll, 4+ Advantage; -2..-3 gives -2, -4 or less Disadvantage">
          Difference {signed(diff)}: {effText}
        </div>
      </div>
      <div className="sb-tokens">
        <Token label="DRS (batter)" on={inn.drs.batter > 0} />
        <Token label="DRS (bowler)" on={inn.drs.bowler > 0} />
        <Token label="Convert" on={m.over.convertAvailable} />
        <Token label="Batter event" on={!m.over.eventPlayed.batter} />
        <Token label="Bowler event" on={!m.over.eventPlayed.bowler} />
        {inn.nextBall.length > 0 && (
          <span className="tag tag-warn" title="Applies to the next ball">Next ball: {inn.nextBall.map((c) => c.source).join(', ')}</span>
        )}
      </div>
    </div>
  )
}

function Meter({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  return (
    <div className="meter" title={`${label}: ${value} / ${max}`}>
      <span className="meter-label">{label}</span>
      <span className="meter-bar">
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={`pip ${i < value ? `pip-on pip-${tone}` : ''}`} />
        ))}
      </span>
      <b>{value}</b>
    </div>
  )
}

function Token({ label, on }: { label: string; on: boolean }) {
  return <span className={`token ${on ? 'token-on' : 'token-off'}`}>{label}</span>
}

// ---------------------------------------------------------------------------

export function GamePanel({ c, s, viewer }: { c: Controller; s: Snapshot; viewer: PlayerId }) {
  const m = s.match!
  const role = roleOf(m, viewer)
  const me = m.players[viewer]
  const busy = s.pending > 0
  const waitingOn = pendingDecisions(m)
  const myTurn = waitingOn.some((d) => d.player === viewer)
  const otherName = m.players[(1 - viewer) as PlayerId].name

  let action: React.ReactNode = null
  switch (m.phase) {
    case 'placement':
      action = me.placed ? <Waiting text={`Waiting for ${otherName} to place their cards.`} /> : <Placement c={c} m={m} viewer={viewer} busy={busy} />
      break
    case 'declare':
      action = role === 'bowler' ? <Declare c={c} m={m} viewer={viewer} busy={busy} /> : <Waiting text={`${otherName} is choosing bowling type and field.`} />
      break
    case 'intent':
      action = role === 'batter' ? <IntentPick c={c} m={m} busy={busy} /> : <Waiting text={`${otherName} is choosing intent.`} />
      break
    case 'reveal':
    case 'events':
    case 'drs':
      action = <LiveBall c={c} m={m} viewer={viewer} busy={busy} />
      break
    case 'comboChoice':
      action = (m.comboOptions?.[role].length ?? 0) > 0 ? <ComboPick c={c} m={m} role={role} busy={busy} /> : <Waiting text={`${otherName} is choosing a combo.`} />
      break
    case 'inningsBreak': {
      const f = m.completedInnings[0]
      action = (
        <div className="panel">
          <h2>Innings break</h2>
          <p>
            {m.players[f.batting].name} made <b>{f.runs}/{f.wickets}</b> in {oversText(f.balls, m.rules.ballsPerOver)} overs.{' '}
            {m.players[1 - f.batting].name} needs <b>{f.runs + 1}</b> to win.
          </p>
          <button className="btn pri" disabled={busy} onClick={() => c.dispatch({ type: 'startInnings' })}>Start the chase</button>
        </div>
      )
      break
    }
    case 'done':
      action = <Result c={c} s={s} viewer={viewer} />
      break
  }

  return (
    <div className="game">
      <Scoreboard m={m} viewer={viewer} />
      {s.desync && <div className="banner banner-bad">The two games have gone out of sync. Finish or start a rematch; please report this.</div>}
      {busy && <div className="banner">Sending your move…</div>}
      <div className="game-cols">
        <div className="game-main">
          {action}
          {m.phase !== 'placement' && m.phase !== 'done' && m.phase !== 'inningsBreak' && me.placed && <MyPlacement m={m} viewer={viewer} />}
          <HandView m={m} viewer={viewer} />
          {!myTurn && m.phase !== 'done' && <div className="muted small">Your hand stays hidden from your opponent.</div>}
        </div>
        <div className="game-side">
          <LastBall m={m} />
          <History m={m} />
        </div>
      </div>
    </div>
  )
}

function Waiting({ text }: { text: string }) {
  return <div className="panel waiting"><span className="spinner" /> {text}</div>
}

// ---------------------------------------------------------------------------

function Placement({ c, m, viewer, busy }: { c: Controller; m: MatchState; viewer: PlayerId; busy: boolean }) {
  const me = m.players[viewer]
  const [order, setOrder] = useState<string[]>([])
  const core = me.hand.filter((x) => isCore(getCard(x.defId)))
  const short = mustMulligan(m, viewer)
  const n = m.rules.ballsPerOver
  // Keep only selections still in hand (after a mulligan the hand changes).
  const sel = order.filter((iid) => core.some((x) => x.iid === iid))
  const toggle = (iid: string) => setOrder(sel.includes(iid) ? sel.filter((x) => x !== iid) : sel.length < n ? [...sel, iid] : sel)
  const role = roleOf(m, viewer)
  return (
    <div className="panel">
      <h2>Over {m.over.index + 1}: place your {role === 'batter' ? 'shots' : 'deliveries'}</h2>
      <p className="muted">
        Pick {n} cards in the order you'll play them, ball 1 first. They stay face down until each ball.
        {role === 'bowler' && ' Deliveries that don\'t match the bowling type you declare are a mismatch (+3 to the batter, -1 your momentum) unless you convert them.'}
      </p>
      {short && <div className="banner">Your hand has only {core.length} {role === 'batter' ? 'shots' : 'deliveries'}. Take a mulligan to draw a new hand.</div>}
      <div className="slots">
        {Array.from({ length: n }, (_, i) => {
          const iid = sel[i]
          const card = core.find((x) => x.iid === iid)
          return card ? <CardView key={i} defId={card.defId} order={i + 1} small onClick={() => toggle(card.iid)} /> : <div key={i} className="slot">Ball {i + 1}</div>
        })}
      </div>
      <div className="row">
        <button className="btn pri" disabled={busy || sel.length !== n} onClick={() => { c.dispatch({ type: 'place', player: viewer, cards: sel }); setOrder([]) }}>
          Place {n} cards
        </button>
        <button className="btn" disabled={busy || me.mulligansLeft <= 0} onClick={() => { setOrder([]); c.dispatch({ type: 'mulligan', player: viewer }) }}
          title="Shuffle your hand back into the deck and draw a new one">
          Mulligan ({me.mulligansLeft} left this over)
        </button>
        {sel.length > 0 && <button className="btn" onClick={() => setOrder([])}>Clear</button>}
      </div>
      <div className="hand">
        {core.map((x) => (
          <CardView key={x.iid} defId={x.defId} selected={sel.includes(x.iid)} order={sel.includes(x.iid) ? sel.indexOf(x.iid) + 1 : undefined} onClick={() => toggle(x.iid)} />
        ))}
      </div>
    </div>
  )
}

function Declare({ c, m, viewer, busy }: { c: Controller; m: MatchState; viewer: PlayerId; busy: boolean }) {
  const placed = m.players[viewer].placed!
  const counts = { pace: 0, spin: 0 }
  for (const x of placed) counts[getCard(x.defId).deliveryType!]++
  const [type, setType] = useState<BowlingType>(counts.pace >= counts.spin ? 'pace' : 'spin')
  const [field, setField] = useState<Field>('split')
  return (
    <div className="panel">
      <h2>Declare bowling type and field</h2>
      <p className="muted">Both are public. The batter sees them before choosing intent. You've placed {counts.pace} pace and {counts.spin} spin.</p>
      <div className="row">
        <span className="label">Bowling type</span>
        {(['pace', 'spin'] as const).map((t) => (
          <button key={t} className={`btn ${type === t ? 'on' : ''}`} onClick={() => setType(t)}>
            {cap(t)} <span className="muted">({6 - counts[t]} mismatch)</span>
          </button>
        ))}
      </div>
      <div className="row">
        <span className="label">Field</span>
        {(['ring', 'split', 'spread'] as const).map((f) => (
          <button key={f} className={`btn ${field === f ? 'on' : ''}`} onClick={() => setField(f)}>
            {cap(f)} <span className="muted">(batter {signed(FIELD_TABLE[f].roll)})</span>
          </button>
        ))}
      </div>
      <button className="btn pri" disabled={busy} onClick={() => c.dispatch({ type: 'declare', bowlingType: type, field })}>Declare</button>
    </div>
  )
}

function IntentPick({ c, m, busy }: { c: Controller; m: MatchState; busy: boolean }) {
  return (
    <div className="panel">
      <h2>Choose your intent</h2>
      <p>
        The bowler declared <b>{cap(m.over.bowlingType!)}</b> with a <b>{cap(m.over.field!)}</b> field (your roll {signed(FIELD_TABLE[m.over.field!].roll)}).
      </p>
      <div className="row">
        {(['anchor', 'attack'] as Intent[]).map((i) => (
          <button key={i} className="btn big" disabled={busy} onClick={() => c.dispatch({ type: 'chooseIntent', intent: i })}>
            {cap(i)}
            <span className="muted"> roll {signed(INTENT_TABLE[i].roll)}, wicket threshold {signed(INTENT_TABLE[i].threshold)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function LiveBall({ c, m, viewer, busy }: { c: Controller; m: MatchState; viewer: PlayerId; busy: boolean }) {
  const ball = m.ball!
  const role = roleOf(m, viewer)
  const other = m.players[(1 - viewer) as PlayerId].name
  const del = getCard(ball.bowlerCard.defId)
  let controls: React.ReactNode = null
  if (m.phase === 'reveal') {
    if (role === 'bowler') {
      const flipTo = ball.effectiveType === 'pace' ? 'spin' : 'pace'
      const mismatch = ball.effectiveType !== m.over.bowlingType
      controls = (
        <div className="row">
          <button className="btn pri" disabled={busy} onClick={() => c.dispatch({ type: 'reveal', convert: false })}>
            Bowl it{mismatch ? ' (mismatch!)' : ''}
          </button>
          <button className="btn" disabled={busy || !m.over.convertAvailable} onClick={() => c.dispatch({ type: 'reveal', convert: true })}
            title="Flip this delivery to the other type with no penalty. One per over.">
            Convert to {flipTo} and bowl{m.over.convertAvailable ? '' : ' (used)'}
          </button>
        </div>
      )
    } else controls = <Waiting text={`${other} may use the convert token, then the d20 is rolled.`} />
  } else if (m.phase === 'events') {
    if (ball.eventTurn === role) {
      const evs = m.players[viewer].hand.filter((x) => getCard(x.defId).category === 'event')
      controls = (
        <div>
          <p>Event window: play one Event this over (it changes this ball only), or pass.{role === 'batter' && ' The bowler has had their chance first.'}</p>
          <div className="hand">
            {evs.map((x) => (
              <CardView key={x.iid} defId={x.defId} onClick={busy ? undefined : () => c.dispatch({ type: 'event', role, card: x.iid })} />
            ))}
          </div>
          <button className="btn" disabled={busy} onClick={() => c.dispatch({ type: 'event', role, card: null })}>Pass</button>
        </div>
      )
    } else controls = <Waiting text={`${other} may play an Event.`} />
  } else if (m.phase === 'drs') {
    const mine = ball.drsDecisions[role]
    const tokens = m.innings.drs[role]
    controls =
      mine === null ? (
        <div>
          <p>
            <b>Edge!</b> Wicket roll {ball.wicketRoll}. Unreviewed, the edge is {m.rules.edgeWithoutReview === 'out' ? 'out' : 'not out'}.
            {role === 'batter' ? ' Review to try to survive.' : ' Review to try to convert it.'} Your opponent decides at the same time.
          </p>
          <div className="row">
            <button className="btn pri" disabled={busy || tokens <= 0} onClick={() => c.dispatch({ type: 'drs', role, review: true })}>Review (DRS)</button>
            <button className="btn" disabled={busy} onClick={() => c.dispatch({ type: 'drs', role, review: false })}>Don't review</button>
          </div>
        </div>
      ) : (
        <Waiting text={`Edge! Waiting for ${other} to decide on a review.`} />
      )
  }
  return (
    <div className="panel">
      <h2>Over {m.over.index + 1}, ball {m.over.ballIndex + 1}</h2>
      <div className="ballview-cards">
        <div>
          <div className="label">Batter</div>
          <CardView defId={ball.batterCard.defId} />
        </div>
        <div>
          <div className="label">Bowler</div>
          <CardView defId={del.id} typeOverride={ball.effectiveType} note={ball.converted ? 'converted' : ball.d20 && ball.mismatch ? 'mismatch!' : undefined} />
        </div>
      </div>
      {ball.d20 && (
        <div className="row">
          <span className="label">d20</span>
          <Dice d20={ball.d20} />
        </div>
      )}
      {ball.events.length > 0 && <div className="muted">Events played: {ball.events.map((e) => `${e.role}: ${getCard(e.defId).name}`).join(', ')}</div>}
      {controls}
    </div>
  )
}

function ComboPick({ c, m, role, busy }: { c: Controller; m: MatchState; role: Role; busy: boolean }) {
  return (
    <div className="panel">
      <h2>Choose a combo</h2>
      <p className="muted">More than one combo qualifies. You may take one per over.</p>
      <div className="row">
        {m.comboOptions![role].map((id) => {
          const card = getCard(id)
          return (
            <button key={id} className="btn" disabled={busy} onClick={() => c.dispatch({ type: 'chooseCombo', role, combo: id })}>
              <b>{card.name}</b>: {card.combo?.condition} → {card.combo?.effect}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Result({ c, s, viewer }: { c: Controller; s: Snapshot; viewer: PlayerId }) {
  const m = s.match!
  const r = m.result!
  const won = r.winner === viewer
  return (
    <div className="panel result-panel">
      <h2>{r.winner === null ? 'Tie!' : s.mode === 'online' ? (won ? 'You win!' : 'You lose') : `${m.players[r.winner].name} wins!`}</h2>
      <p>{r.margin}</p>
      <p>
        {m.players[0].name} {r.scores[0]} · {m.players[1].name} {r.scores[1]}
      </p>
      <div className="row">
        {s.mode === 'online' && s.net?.role === 'guest' ? <span className="muted">The host can start a rematch.</span> : <button className="btn pri" onClick={() => c.rematch()}>Rematch</button>}
        <button className="btn" onClick={() => c.leave()}>Leave</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------

function MyPlacement({ m, viewer }: { m: MatchState; viewer: PlayerId }) {
  const placed = m.players[viewer].placed!
  const opp = m.players[(1 - viewer) as PlayerId].placed
  const cur = m.over.ballIndex
  return (
    <div className="panel">
      <div className="label">Your cards this over</div>
      <div className="slots">
        {placed.map((x, i) => (
          <CardView key={x.iid} defId={x.defId} order={i + 1} small dim={i < cur} selected={i === cur && m.phase !== 'comboChoice'} />
        ))}
      </div>
      {opp && (
        <>
          <div className="label">Opponent's cards</div>
          <div className="slots">
            {opp.map((x, i) => (i < cur || (i === cur && m.ball) ? <CardView key={x.iid} defId={x.defId} order={i + 1} small dim={i < cur} /> : <CardBack key={x.iid} order={i + 1} />))}
          </div>
        </>
      )}
    </div>
  )
}

function HandView({ m, viewer }: { m: MatchState; viewer: PlayerId }) {
  const me = m.players[viewer]
  const rest = me.hand.filter((x) => m.phase !== 'placement' || !isCore(getCard(x.defId)))
  if (rest.length === 0) return null
  const role = roleOf(m, viewer)
  const canEvent = canPlayEvent(m, role)
  return (
    <div className="panel">
      <div className="label">
        {m.phase === 'placement' ? 'Also in your hand' : 'Your hand'} · Events {m.over.eventPlayed[role] ? 'used this over' : canEvent ? 'available after each roll' : 'none'}
      </div>
      <div className="hand">
        {rest.map((x) => (
          <CardView key={x.iid} defId={x.defId} small={isCore(getCard(x.defId))} dim={getCard(x.defId).category === 'special' || getCard(x.defId).category === 'teamEvent'}
            note={getCard(x.defId).category === 'special' || getCard(x.defId).category === 'teamEvent' ? 'not playable yet' : undefined} />
        ))}
      </div>
    </div>
  )
}

function LastBall({ m }: { m: MatchState }) {
  const b = m.history[m.history.length - 1]
  if (!b) return <div className="panel muted">No balls bowled yet.</div>
  return <div className="panel"><BallView b={b} title={`Last ball: innings ${b.innings}, over ${b.over}.${b.ball}`} /></div>
}

function History({ m }: { m: MatchState }) {
  const [open, setOpen] = useState<number | null>(null)
  if (m.history.length < 2) return null
  const rows = m.history.slice(0, -1).map((b, i) => ({ b, i })).reverse()
  return (
    <div className="panel">
      <div className="label">Ball by ball</div>
      <ul className="history">
        {rows.map(({ b, i }) => (
          <li key={i}>
            <button className="linkish" onClick={() => setOpen(open === i ? null : i)}>
              <span className={`tick tick-${b.outcome.kind}`}>{outcomeShort(b.outcome)}</span> I{b.innings} {b.over}.{b.ball} {b.batterCard} v {b.bowlerCard}
              <span className="muted"> · {b.modifiedRoll} v {b.threshold}</span>
            </button>
            {open === i && <BallView b={b} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

