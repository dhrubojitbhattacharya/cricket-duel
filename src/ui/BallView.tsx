import type { BallLog, BallOutcome, DieRoll, ModifierEntry } from '../engine/types'
import { getCard } from '../engine/cards'
import { CardView } from './Card'

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

export function outcomeText(o: BallOutcome): string {
  if (o.kind === 'runs') return `${o.runs} run${o.runs === 1 ? '' : 's'}${o.runs === 4 || o.runs === 6 ? ' — boundary!' : ''}`
  if (o.kind === 'wicket') return 'WICKET'
  return 'Dot ball'
}

export function outcomeShort(o: BallOutcome): string {
  if (o.kind === 'runs') return String(o.runs)
  if (o.kind === 'wicket') return 'W'
  return '•'
}

export function Dice({ d20 }: { d20: DieRoll }) {
  return (
    <div className="dice" title={d20.mode === 'single' ? 'One d20' : `${d20.mode === 'advantage' ? 'Advantage' : 'Disadvantage'}: 2d20, keep the ${d20.mode === 'advantage' ? 'higher' : 'lower'}`}>
      {d20.rolls.map((r, i) => (
        <span key={i} className={`die ${d20.rolls.length > 1 && r !== d20.value ? 'die-dropped' : ''}`}>{r}</span>
      ))}
      {d20.mode !== 'single' && <span className={`tag ${d20.mode === 'advantage' ? 'tag-good' : 'tag-bad'}`}>{d20.mode === 'advantage' ? 'Advantage' : 'Disadvantage'}</span>}
    </div>
  )
}

function Chip({ m }: { m: ModifierEntry }) {
  const isNum = typeof m.value === 'number' && (m.target === 'roll' || m.target === 'threshold')
  const tone = !isNum ? 'chip-rule' : m.target === 'threshold' ? 'chip-thr' : (m.value ?? 0) > 0 ? 'chip-pos' : (m.value ?? 0) < 0 ? 'chip-neg' : 'chip-zero'
  const label = m.target === 'threshold' ? (m.category === 'base' ? `${m.value}` : signed(m.value ?? 0)) : isNum ? signed(m.value!) : (m.note ?? '')
  return (
    <span className={`chip ${tone}`} title={[m.source, m.category, m.note].filter(Boolean).join(' · ')}>
      <b>{m.source}</b> {label}
    </span>
  )
}

/** A finished ball, in the spec's order: Batter card, Bowler card, d20 + modifiers, Effect, Events. */
export function BallView({ b, title }: { b: BallLog; title?: string }) {
  const rolls = b.breakdown.filter((m) => m.target === 'roll')
  const thr = b.breakdown.filter((m) => m.target === 'threshold')
  const rules = b.breakdown.filter((m) => m.target === 'dice' || m.target === 'rule')
  return (
    <div className={`ballview outcome-${b.outcome.kind}`}>
      <div className="ballview-head">{title ?? `Over ${b.over}.${b.ball}`}</div>
      <div className="ballview-cards">
        <div>
          <div className="label">Batter</div>
          <CardView defId={b.batterCardId} small note={b.intent === 'attack' ? 'Attack' : 'Anchor'} />
        </div>
        <div>
          <div className="label">Bowler</div>
          <CardView defId={b.bowlerCardId} small typeOverride={b.deliveryType} note={[b.converted && 'converted', b.mismatch && 'mismatch!', `${b.field} field`].filter(Boolean).join(' · ')} />
        </div>
      </div>
      <div className="ballview-roll">
        <Dice d20={b.d20} />
        <div className="chips">{rolls.map((m, i) => <Chip key={i} m={m} />)}</div>
        <div className="calc">
          d20 {b.d20.value} {signed(b.flatMod)}{b.rawFlatMod !== b.flatMod ? ` (capped from ${signed(b.rawFlatMod)})` : ''} = <b>{b.modifiedRoll}</b> vs wicket threshold <b title={thr.map((m) => `${m.source} ${m.value}`).join(', ')}>{b.threshold}</b>
        </div>
        <div className="chips">{thr.map((m, i) => <Chip key={i} m={m} />)}</div>
        {rules.length > 0 && <div className="chips">{rules.map((m, i) => <Chip key={i} m={m} />)}</div>}
      </div>
      <div className="ballview-effect">
        <span className={`result result-${b.outcome.kind}`}>{outcomeText(b.outcome)}</span>
        <span className="muted"> {b.outcome.reason}</span>
        {b.wicketRoll !== null && <div className="muted">Wicket roll d6: {b.wicketRoll} ({b.wicketRoll <= 2 ? 'safe' : b.wicketRoll <= 4 ? 'edge' : 'out'})</div>}
        {b.drs && (
          <div className="muted">
            DRS by {[b.drs.batter && 'batter', b.drs.bowler && 'bowler'].filter(Boolean).join(' and ')}: d6 {b.drs.roll} → {b.drs.out ? 'out' : 'not out'}
          </div>
        )}
        {b.momentumChanges.length > 0 && (
          <div className="muted">Momentum: {b.momentumChanges.map((c) => `${c.role} ${signed(c.value)} (${c.source})`).join(', ')}</div>
        )}
      </div>
      {b.events.length > 0 && (
        <div className="ballview-events">
          {b.events.map((e, i) => (
            <div key={i} className="muted">
              <b>{e.role === 'batter' ? 'Batter' : 'Bowler'} event: {e.card}</b>
              {e.skipped.length > 0 && ` (not yet implemented: ${e.skipped.join(', ')})`}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export const nameOf = (defId: string) => getCard(defId).name
