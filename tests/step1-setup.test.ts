import { describe, expect, it } from 'vitest'
import { CARDS, deckRules, getCard, isCore, TEAMS } from '../src/engine/cards'
import { buildDeck, drawHand, drawOne, eventPool, newDeck } from '../src/engine/deck'
import { rollDie, shuffle } from '../src/engine/rng'

describe('seeded RNG', () => {
  it('replays the same sequence from the same seed', () => {
    const a = { rng: 42 }
    const b = { rng: 42 }
    const seqA = Array.from({ length: 50 }, () => rollDie(a, 20))
    const seqB = Array.from({ length: 50 }, () => rollDie(b, 20))
    expect(seqA).toEqual(seqB)
    expect(a.rng).toBe(b.rng)
  })

  it('rolls every face of a d20 and a d6 and nothing outside them', () => {
    const h = { rng: 7 }
    const d20 = new Set<number>()
    const d6 = new Set<number>()
    for (let i = 0; i < 5000; i++) {
      d20.add(rollDie(h, 20))
      d6.add(rollDie(h, 6))
    }
    expect([...d20].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect([...d6].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('shuffle is a permutation', () => {
    const items = Array.from({ length: 45 }, (_, i) => i)
    const out = shuffle({ rng: 3 }, [...items])
    expect([...out].sort((x, y) => x - y)).toEqual(items)
    expect(out).not.toEqual(items)
  })
})

describe('card data', () => {
  it('has 28 core cards per side', () => {
    const count = (cat: string) =>
      Object.values(CARDS)
        .filter((c) => c.category === cat)
        .reduce((n, c) => n + c.count, 0)
    expect(count('shot')).toBe(28)
    expect(count('delivery')).toBe(28)
  })

  it('has a 15-copy event pool per side (Q2)', () => {
    expect(eventPool('batting')).toHaveLength(15)
    expect(eventPool('bowling')).toHaveLength(15)
  })

  it('delivery type, length and base thresholds match SPEC 3 (Q3)', () => {
    const table: [string, string, string, number][] = [
      ['yorker', 'pace', 'full', 8],
      ['bouncer', 'pace', 'short', 5],
      ['outswinger', 'pace', 'good', 7],
      ['slower_ball', 'pace', 'good', 6],
      ['off_spin', 'spin', 'good', 6],
      ['leg_spin', 'spin', 'good', 7],
      ['googly', 'spin', 'good', 7],
      ['flighted_ball', 'spin', 'full', 6],
    ]
    for (const [id, type, length, base] of table) {
      const c = getCard(id)
      expect([c.deliveryType, c.length, c.baseThreshold]).toEqual([type, length, base])
    }
  })

  it('bowler-side "+N vs X" is stored as a negative batter roll mod (SPEC 9)', () => {
    expect(getCard('off_spin').effects[0]).toMatchObject({ kind: 'rollMod', value: -2 })
    expect(getCard('bouncer').effects[1]).toMatchObject({ kind: 'rollMod', value: -3, if: { shotName: 'Pull Shot' } })
    expect(getCard('outswinger').effects[0]).toMatchObject({ kind: 'rollMod', value: -3 })
  })

  it('Forward Defense "+4 avoid wicket" is threshold -4 (Q5)', () => {
    expect(getCard('forward_defense').effects[0]).toEqual({ kind: 'thresholdMod', value: -4 })
  })

  it('moves a momentum effect owner out of the condition', () => {
    expect(getCard('leave').effects[1]).toEqual({ kind: 'momentum', value: 1, side: 'batter' })
  })

  it('each team offers 3 team events', () => {
    expect(TEAMS).toHaveLength(4)
    for (const t of TEAMS) expect(t.eventIds).toHaveLength(3)
  })
})

describe('deck building', () => {
  const india = TEAMS[0].eventIds[0]

  it('builds a deck of 28 core + 11 events + 1 team event + 4 specials = 44 cards (SPEC 1 says 45, see NOTES N1)', () => {
    for (const side of ['batting', 'bowling'] as const) {
      const deck = buildDeck({ rng: 1 }, 'p0', side, india)
      const byCat = (cat: string) => deck.filter((c) => getCard(c.defId).category === cat).length
      expect(deck).toHaveLength(44)
      expect(byCat(side === 'batting' ? 'shot' : 'delivery')).toBe(28)
      expect(byCat('event')).toBe(11)
      expect(byCat('teamEvent')).toBe(1)
      expect(byCat('special')).toBe(4)
      expect(new Set(deck.map((c) => c.iid)).size).toBe(44)
      expect(deck.every((c) => getCard(c.defId).deckSide === side || getCard(c.defId).deckSide === 'any')).toBe(true)
    }
  })

  it('accepts any 11 of the 15 event copies and rejects over-picks (Q2)', () => {
    const pick = eventPool('batting').slice(0, 11)
    const deck = buildDeck({ rng: 1 }, 'p0', 'batting', india, { eventIds: pick })
    expect(deck.filter((c) => getCard(c.defId).category === 'event').map((c) => c.defId).sort()).toEqual([...pick].sort())

    const tooManyFinds = [...Array(10).fill('quick_running'), 'crowd_roar']
    expect(() => buildDeck({ rng: 1 }, 'p0', 'batting', india, { eventIds: tooManyFinds })).toThrow()
    expect(() => buildDeck({ rng: 1 }, 'p0', 'batting', india, { eventIds: pick.slice(0, 10) })).toThrow()
    expect(() => buildDeck({ rng: 1 }, 'p0', 'batting', india, { eventIds: eventPool('bowling').slice(0, 11) })).toThrow()
  })
})

describe('draw', () => {
  const india = TEAMS[0].eventIds[0]

  it('draws 10 fresh cards, holding at least 6 shots/deliveries', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = { rng: seed }
      const deck = newDeck(rng, buildDeck(rng, 'p0', 'batting', india))
      const hand = drawHand(rng, deck)
      expect(hand.length).toBeGreaterThanOrEqual(deckRules.handSize)
      expect(hand.filter((c) => isCore(getCard(c.defId))).length).toBeGreaterThanOrEqual(6)
      // Extra cards are only drawn when the first 10 held fewer than 6 core cards.
      if (hand.length > 10) {
        expect(hand.slice(0, 10).filter((c) => isCore(getCard(c.defId))).length).toBeLessThan(6)
      }
    }
  })

  it('reshuffles the discard pile when the draw pile runs out (Q6)', () => {
    const rng = { rng: 5 }
    const deck = newDeck(rng, buildDeck(rng, 'p0', 'bowling', india))
    const drawn = []
    for (let i = 0; i < 44; i++) drawn.push(drawOne(rng, deck)!)
    expect(deck.draw).toHaveLength(0)
    deck.discard.push(...drawn)
    const next = drawOne(rng, deck)
    expect(next).not.toBeNull()
    expect(deck.draw).toHaveLength(43)
    expect(deck.discard).toHaveLength(0)
  })
})
