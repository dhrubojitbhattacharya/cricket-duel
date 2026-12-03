// Deck building, shuffling and the per-over draw.
import { cardsWhere, deckRules, getCard, isCore, TEAMS } from './cards'
import { shuffle, type RngHolder } from './rng'
import type { CardInstance, Deck, DeckChoice, DeckSide } from './types'

/** Every event copy available to a side, one entry per copy (the 15-card pool, Q2). */
export function eventPool(side: DeckSide): string[] {
  const out: string[] = []
  for (const c of cardsWhere((c) => c.category === 'event' && c.deckSide === side)) {
    for (let i = 0; i < c.count; i++) out.push(c.id)
  }
  return out
}

/** Checks that `eventIds` is a legal pick of `deckRules.events` copies from the pool (Q2). */
export function validateEventChoice(side: DeckSide, eventIds: string[]): void {
  if (eventIds.length !== deckRules.events) {
    throw new Error(`A ${side} deck needs exactly ${deckRules.events} events, got ${eventIds.length}`)
  }
  const available = new Map<string, number>()
  for (const id of eventPool(side)) available.set(id, (available.get(id) ?? 0) + 1)
  for (const id of eventIds) {
    const left = available.get(id) ?? 0
    if (left <= 0) throw new Error(`Event ${id} is not available (or over its copy count) for a ${side} deck`)
    available.set(id, left - 1)
  }
}

/**
 * Build a deck: 28 core + 11 events + 1 team event + 4 specials (SPEC 1, Q1).
 * Card instance ids are `<prefix>:<defId>#<n>` so they are unique within a match.
 */
export function buildDeck(
  rng: RngHolder,
  prefix: string,
  side: DeckSide,
  teamEventId: string,
  choice: DeckChoice = {},
): CardInstance[] {
  const defIds: string[] = []
  const coreCategory = side === 'batting' ? 'shot' : 'delivery'
  for (const c of cardsWhere((c) => c.category === coreCategory)) {
    for (let i = 0; i < c.count; i++) defIds.push(c.id)
  }
  if (defIds.length !== deckRules.core) throw new Error(`Expected ${deckRules.core} core cards, data has ${defIds.length}`)

  let events = choice.eventIds
  if (!events) events = shuffle(rng, eventPool(side)).slice(0, deckRules.events)
  validateEventChoice(side, events)
  defIds.push(...events)

  const team = getCard(teamEventId)
  if (team.category !== 'teamEvent') throw new Error(`${teamEventId} is not a team event`)
  defIds.push(teamEventId)

  const specials = cardsWhere((c) => c.category === 'special' && c.deckSide === side)
  if (specials.length !== deckRules.special) throw new Error(`Expected ${deckRules.special} specials for ${side}`)
  defIds.push(...specials.map((c) => c.id))

  // SPEC 1 and deckRules say 45, but 28 + 11 + 1 + 4 = 44. We build from the listed parts and
  // flag the total (see docs/NOTES.md, N1).
  const expected = deckRules.core + deckRules.events + deckRules.teamEvent + deckRules.special
  if (defIds.length !== expected) throw new Error(`Deck has ${defIds.length} cards, expected ${expected}`)

  const seen = new Map<string, number>()
  return defIds.map((defId) => {
    const n = (seen.get(defId) ?? 0) + 1
    seen.set(defId, n)
    return { iid: `${prefix}:${defId}#${n}`, defId }
  })
}

export function newDeck(rng: RngHolder, cards: CardInstance[]): Deck {
  return { draw: shuffle(rng, [...cards]), discard: [] }
}

/** Draw one card, reshuffling the discard pile into the draw pile when it runs out (Q6). */
export function drawOne(rng: RngHolder, deck: Deck): CardInstance | null {
  if (deck.draw.length === 0) {
    if (deck.discard.length === 0) return null
    deck.draw = shuffle(rng, deck.discard)
    deck.discard = []
  }
  return deck.draw.pop() ?? null
}

export function coreCount(hand: CardInstance[]): number {
  return hand.filter((c) => isCore(getCard(c.defId))).length
}

/**
 * Draw `size` cards for an over's hand. With `topUp`, a hand holding fewer than `preplaced`
 * shots/deliveries keeps drawing until it does (used once a player has no mulligans left).
 */
export function drawHand(rng: RngHolder, deck: Deck, size: number = deckRules.handSize, topUp = true): CardInstance[] {
  const hand: CardInstance[] = []
  for (let i = 0; i < size; i++) {
    const c = drawOne(rng, deck)
    if (!c) break
    hand.push(c)
  }
  while (topUp && coreCount(hand) < deckRules.preplaced) {
    const c = drawOne(rng, deck)
    if (!c) throw new Error('Deck ran out of shots/deliveries')
    hand.push(c)
  }
  return hand
}

/** Mulligan: shuffle the hand back into the draw pile and draw a new hand of the same base size. */
export function mulliganHand(rng: RngHolder, deck: Deck, hand: CardInstance[], size: number, topUp: boolean): CardInstance[] {
  deck.draw = shuffle(rng, [...deck.draw, ...hand])
  return drawHand(rng, deck, size, topUp)
}

export function teamEventIds(team: string): string[] {
  const t = TEAMS.find((t) => t.name === team)
  if (!t) throw new Error(`Unknown team ${team}`)
  return t.eventIds
}
