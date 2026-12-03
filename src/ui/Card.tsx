import { getCard } from '../engine/cards'
import type { CardDef } from '../engine/types'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function tags(c: CardDef): string[] {
  switch (c.category) {
    case 'shot':
      return [cap(c.shotSubtype!)]
    case 'delivery':
      return [cap(c.deliveryType!), cap(c.length!)]
    case 'event':
      return ['Event']
    case 'special':
      return ['Special']
    case 'teamEvent':
      return [`${c.team} team event`]
  }
}

export function CardView({
  defId,
  order,
  selected,
  dim,
  onClick,
  note,
  small,
  typeOverride,
}: {
  defId: string
  order?: number
  selected?: boolean
  dim?: boolean
  onClick?: () => void
  note?: string
  small?: boolean
  typeOverride?: string
}) {
  const c = getCard(defId)
  const t = tags(c)
  if (typeOverride && c.category === 'delivery') t[0] = cap(typeOverride)
  const cls = ['card', `card-${c.category}`, c.deliveryType ? `card-${typeOverride ?? c.deliveryType}` : '', c.shotSubtype ? `card-${c.shotSubtype}` : '']
  if (selected) cls.push('selected')
  if (dim) cls.push('dim')
  if (onClick) cls.push('clickable')
  if (small) cls.push('small')
  return (
    <div className={cls.join(' ')} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}>
      {order !== undefined && <span className="card-order">{order}</span>}
      <div className="card-name">{c.name}</div>
      <div className="card-tags">
        {t.map((x) => (
          <span key={x} className="tag">{x}</span>
        ))}
        {c.baseThreshold !== undefined && <span className="tag tag-base" title="Base wicket threshold">W{c.baseThreshold}</span>}
      </div>
      {!small && (
        <ul className="card-text">
          {c.text.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {!small && !c.implemented && c.category !== 'shot' && c.category !== 'delivery' && (
        <div className="card-wip" title="Only roll, wicket and momentum effects apply until events are built">partly implemented</div>
      )}
      {note && <div className="card-note">{note}</div>}
    </div>
  )
}

export function CardBack({ order, label }: { order?: number; label?: string }) {
  return (
    <div className="card card-back">
      {order !== undefined && <span className="card-order">{order}</span>}
      <div className="card-back-mark">{label ?? 'CD'}</div>
    </div>
  )
}
