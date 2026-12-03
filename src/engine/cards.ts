// Loads data/cards.json into normalised CardDefs. The JSON's `effects` are a draft translation of
// `text`; the loader only normalises shape and does not change any number.
import raw from '../../data/cards.json'
import type { BowlingType, CardDef, DeckSide, DeliveryLength, Effect, Role, ShotSubtype } from './types'

interface RawCard {
  id: string
  name: string
  subtype?: string
  length?: string
  baseThreshold?: number
  count?: number
  side?: string
  text: string[]
  effects?: Effect[]
  combo?: { condition: string; effect: string }
  implemented?: boolean
}

interface RawData {
  battingCore: RawCard[]
  bowlingCore: RawCard[]
  battingEvents: RawCard[]
  bowlingEvents: RawCard[]
  specials: RawCard[]
  teams: { name: string; style: string; events: { name: string; text: string[] }[] }[]
  deckRules: DeckRules
}

export interface DeckRules {
  deckSize: number
  core: number
  events: number
  eventPool: number
  teamEvent: number
  special: number
  handSize: number
  preplaced: number
}

export interface TeamDef {
  name: string
  style: string
  eventIds: string[]
}

const data = raw as unknown as RawData

export const deckRules: DeckRules = data.deckRules

/**
 * The draft data writes a momentum effect's owner as `if: { side }`. SPEC 9 says momentum effects
 * carry `side` directly, so move it out of the condition.
 */
function normaliseEffect(e: Effect): Effect {
  if (e.kind === 'momentum' && e.if && typeof e.if.side === 'string') {
    const { side, ...rest } = e.if
    const out: Effect = { ...e, side: side as Role }
    if (Object.keys(rest).length > 0) out.if = rest
    else delete out.if
    return out
  }
  return { ...e }
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

function build(): { cards: Record<string, CardDef>; teams: TeamDef[] } {
  const cards: Record<string, CardDef> = {}
  const add = (c: CardDef) => {
    if (cards[c.id]) throw new Error(`Duplicate card id ${c.id}`)
    cards[c.id] = c
  }
  for (const c of data.battingCore) {
    add({
      id: c.id,
      name: c.name,
      category: 'shot',
      deckSide: 'batting',
      count: c.count ?? 1,
      text: c.text,
      effects: (c.effects ?? []).map(normaliseEffect),
      implemented: c.implemented ?? true,
      shotSubtype: c.subtype as ShotSubtype,
      combo: c.combo,
    })
  }
  for (const c of data.bowlingCore) {
    add({
      id: c.id,
      name: c.name,
      category: 'delivery',
      deckSide: 'bowling',
      count: c.count ?? 1,
      text: c.text,
      effects: (c.effects ?? []).map(normaliseEffect),
      implemented: c.implemented ?? true,
      deliveryType: c.subtype as BowlingType,
      length: c.length as DeliveryLength,
      baseThreshold: c.baseThreshold,
      combo: c.combo,
    })
  }
  for (const [list, side] of [
    [data.battingEvents, 'batting'],
    [data.bowlingEvents, 'bowling'],
  ] as const) {
    for (const c of list) {
      add({
        id: c.id,
        name: c.name,
        category: 'event',
        deckSide: side,
        count: c.count ?? 1,
        text: c.text,
        effects: (c.effects ?? []).map(normaliseEffect),
        implemented: c.implemented ?? false,
      })
    }
  }
  for (const c of data.specials) {
    add({
      id: c.id,
      name: c.name,
      category: 'special',
      deckSide: c.side as DeckSide,
      count: 1,
      text: c.text,
      effects: (c.effects ?? []).map(normaliseEffect),
      implemented: c.implemented ?? false,
    })
  }
  const teams: TeamDef[] = data.teams.map((t) => {
    const eventIds = t.events.map((e) => {
      const id = `team_${slug(t.name)}_${slug(e.name)}`
      add({
        id,
        name: e.name,
        category: 'teamEvent',
        deckSide: 'any',
        count: 1,
        text: e.text,
        effects: [],
        implemented: false,
        team: t.name,
      })
      return id
    })
    return { name: t.name, style: t.style, eventIds }
  })
  return { cards, teams }
}

const built = build()

export const CARDS: Readonly<Record<string, CardDef>> = built.cards
export const TEAMS: readonly TeamDef[] = built.teams

export function getCard(defId: string): CardDef {
  const c = CARDS[defId]
  if (!c) throw new Error(`Unknown card ${defId}`)
  return c
}

export function cardsWhere(pred: (c: CardDef) => boolean): CardDef[] {
  return Object.values(CARDS).filter(pred)
}

export function isCore(c: CardDef): boolean {
  return c.category === 'shot' || c.category === 'delivery'
}
