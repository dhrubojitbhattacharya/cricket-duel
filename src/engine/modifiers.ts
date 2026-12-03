// SPEC 3 step 4-5: turn the two cards, intent, field, momentum, events, mismatch and carried combo
// effects into a flat roll modifier, a wicket threshold, Advantage/Disadvantage and special rules.
// Every contribution is recorded as a ModifierEntry so the UI can explain each number.
import { momentumRollEffect } from './momentum'
import type {
  BowlingType,
  CardDef,
  CarryEffect,
  Condition,
  Effect,
  Field,
  Intent,
  ModifierCategory,
  ModifierEntry,
  ModifierResult,
  Role,
  RulesConfig,
} from './types'

export const INTENT_TABLE: Record<Intent, { roll: number; threshold: number }> = {
  anchor: { roll: -2, threshold: -2 },
  attack: { roll: 2, threshold: 1 },
}

export const FIELD_TABLE: Record<Field, { roll: number; threshold: number }> = {
  ring: { roll: 1, threshold: 0 },
  split: { roll: 0, threshold: 0 },
  spread: { roll: -2, threshold: 0 },
}

export const MISMATCH_ROLL_BONUS = 3

export interface BallContext {
  shot: CardDef
  delivery: CardDef
  /** The delivery's type after any convert token. */
  deliveryType: BowlingType
  intent: Intent
  field: Field
  batterMomentum: number
  bowlerMomentum: number
  mismatch: boolean
  events: { role: Role; card: CardDef }[]
  carry: CarryEffect[]
  rules: RulesConfig
}

/** Condition keys that only make sense once the ball's result is known (momentum effects). */
const RESULT_KEYS = new Set(['ifResult', 'ifRunsAtLeast', 'ifRunsAtMost'])

/**
 * Evaluate a pre-result condition. Returns 'unsupported' if it uses a key the engine does not
 * understand yet (drafted event data), so the caller can skip and log it instead of guessing.
 */
export function evaluateCondition(cond: Condition | undefined, ctx: BallContext): boolean | 'unsupported' {
  if (!cond) return true
  for (const [key, want] of Object.entries(cond)) {
    if (RESULT_KEYS.has(key)) continue
    switch (key) {
      case 'deliveryType':
        if (ctx.deliveryType !== want) return false
        break
      case 'deliveryLength':
        if (ctx.delivery.length !== want) return false
        break
      case 'deliveryName':
        if (ctx.delivery.name !== want) return false
        break
      case 'shotName':
        if (ctx.shot.name !== want) return false
        break
      case 'shotNameIn':
        if (!(want as string[]).includes(ctx.shot.name)) return false
        break
      case 'shotSubtype':
        if (ctx.shot.shotSubtype !== want) return false
        break
      case 'batterMomentumAtLeast':
        if (ctx.batterMomentum < (want as number)) return false
        break
      case 'bowlerMomentumAtLeast':
        if (ctx.bowlerMomentum < (want as number)) return false
        break
      case 'bowlerMomentumAtMost':
        if (ctx.bowlerMomentum > (want as number)) return false
        break
      default:
        return 'unsupported'
    }
  }
  return true
}

/** Effect kinds the core loop understands (SPEC 9). Anything else is skipped and logged. */
export const CORE_EFFECT_KINDS = new Set([
  'rollMod',
  'thresholdMod',
  'maxRuns',
  'autoRuns',
  'autoWicket',
  'forceDot',
  'momentum',
  'advantage',
  'disadvantage',
  'cancelShotBonuses',
  'ignoreField',
  'ignoreFirstWicketCheckThisOver',
  'safeIfRawRollAbove',
  'requiresModifiedRollAtLeast',
  'disadvantageNextBall',
])

/** Kinds an Event may use while events are unimplemented. Dice changes happen before the event
 *  window, so `advantage`/`disadvantage` from an Event need step 8. */
const EVENT_KINDS_SUPPORTED = new Set(['rollMod', 'thresholdMod', 'momentum'])

/** A shot effect counts as a "bonus" for Slower Ball's "Cancel aggressive bonuses". */
function isShotBonus(e: Effect): boolean {
  return (e.kind === 'rollMod' && typeof e.value === 'number' && e.value > 0) || e.kind === 'advantage' || e.kind === 'autoRuns'
}

export interface EventApplication {
  role: Role
  card: string
  applied: string[]
  skipped: string[]
}

export interface ComputedBall extends ModifierResult {
  eventApplications: EventApplication[]
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export function computeModifiers(ctx: BallContext): ComputedBall {
  const rollMods: ModifierEntry[] = []
  const thresholdMods: ModifierEntry[] = []
  const rules: ModifierEntry[] = []
  const r: ComputedBall = {
    rollMods,
    thresholdMods,
    rules,
    rawFlatMod: 0,
    flatMod: 0,
    threshold: 0,
    advantage: false,
    disadvantage: false,
    maxRuns: null,
    autoRuns: null,
    autoWicket: false,
    forceDot: false,
    safeIfRawRollAbove: null,
    requiresModifiedRollAtLeast: null,
    ignoreFirstWicketCheck: false,
    eventApplications: [],
  }

  // Does the delivery cancel the shot's bonuses (Slower Ball vs aggressive)?
  const cancelBonuses = ctx.delivery.effects.some(
    (e) => e.kind === 'cancelShotBonuses' && evaluateCondition(e.if, ctx) === true,
  )

  const ignoreField = ctx.shot.effects.some((e) => e.kind === 'ignoreField' && evaluateCondition(e.if, ctx) === true)

  const applyEffect = (e: Effect, source: string, category: ModifierCategory): boolean => {
    const v = typeof e.value === 'number' ? e.value : 0
    switch (e.kind) {
      case 'rollMod':
        rollMods.push({ source, category, target: 'roll', value: v })
        return true
      case 'thresholdMod':
        thresholdMods.push({ source, category, target: 'threshold', value: v })
        return true
      case 'advantage':
        r.advantage = true
        rules.push({ source, category, target: 'dice', note: 'Advantage' })
        return true
      case 'disadvantage':
        r.disadvantage = true
        rules.push({ source, category, target: 'dice', note: 'Disadvantage' })
        return true
      case 'maxRuns':
        r.maxRuns = r.maxRuns === null ? v : Math.min(r.maxRuns, v)
        rules.push({ source, category, target: 'rule', value: v, note: `Max ${v} run${v === 1 ? '' : 's'}` })
        return true
      case 'autoRuns':
        r.autoRuns = v
        rules.push({ source, category, target: 'rule', value: v, note: `Auto ${v} runs outside the wicket zone` })
        return true
      case 'autoWicket':
        r.autoWicket = true
        rules.push({ source, category, target: 'rule', note: 'Auto wicket' })
        return true
      case 'forceDot':
        r.forceDot = true
        rules.push({ source, category, target: 'rule', note: 'Dot ball' })
        return true
      case 'safeIfRawRollAbove':
        r.safeIfRawRollAbove = v
        rules.push({ source, category, target: 'rule', value: v, note: `No wicket check if d20 > ${v}` })
        return true
      case 'requiresModifiedRollAtLeast':
        r.requiresModifiedRollAtLeast = v
        rules.push({ source, category, target: 'rule', value: v, note: `Needs modified roll >= ${v}, else dot (Q9)` })
        return true
      case 'ignoreFirstWicketCheckThisOver':
        r.ignoreFirstWicketCheck = true
        rules.push({ source, category, target: 'rule', note: 'Ignore first wicket check this over' })
        return true
      case 'ignoreField':
        rules.push({ source, category, target: 'rule', note: 'Ignore field' })
        return true
      case 'cancelShotBonuses':
        rules.push({ source, category, target: 'rule', note: 'Cancel aggressive bonuses' })
        return true
      case 'momentum':
        // Applied in the momentum update (SPEC 4), after the result is known.
        return true
      case 'disadvantageNextBall': {
        const most = e.if?.ifRunsAtMost
        rules.push({
          source,
          category,
          target: 'rule',
          note: typeof most === 'number' ? `Next ball Disadvantage if this ball scores ${most} or fewer` : 'Next ball Disadvantage',
        })
        return true
      }
      default:
        return false
    }
  }

  // Card matchup layer: shot card, then delivery card.
  for (const e of ctx.shot.effects) {
    if (evaluateCondition(e.if, ctx) !== true) continue
    if (cancelBonuses && isShotBonus(e)) {
      rules.push({ source: ctx.shot.name, category: 'card', target: 'rule', note: `Cancelled by ${ctx.delivery.name}: ${describe(e)}` })
      continue
    }
    applyEffect(e, ctx.shot.name, 'card')
  }
  for (const e of ctx.delivery.effects) {
    if (evaluateCondition(e.if, ctx) !== true) continue
    applyEffect(e, ctx.delivery.name, 'card')
  }

  // Intent (SPEC 2 table).
  const intent = INTENT_TABLE[ctx.intent]
  rollMods.push({ source: `Intent: ${cap(ctx.intent)}`, category: 'intent', target: 'roll', value: intent.roll })
  thresholdMods.push({ source: `Intent: ${cap(ctx.intent)}`, category: 'intent', target: 'threshold', value: intent.threshold })

  // Field (SPEC 2 table).
  const field = FIELD_TABLE[ctx.field]
  if (ignoreField) {
    rollMods.push({ source: `Field: ${cap(ctx.field)}`, category: 'field', target: 'roll', value: 0, note: `ignored by ${ctx.shot.name}` })
  } else {
    rollMods.push({ source: `Field: ${cap(ctx.field)}`, category: 'field', target: 'roll', value: field.roll })
    if (field.threshold !== 0) {
      thresholdMods.push({ source: `Field: ${cap(ctx.field)}`, category: 'field', target: 'threshold', value: field.threshold })
    }
  }

  // Momentum difference (SPEC 4).
  const mom = momentumRollEffect(ctx.batterMomentum - ctx.bowlerMomentum)
  const momSource = `Momentum ${ctx.batterMomentum}-${ctx.bowlerMomentum}`
  if (mom.rollMod !== 0) rollMods.push({ source: momSource, category: 'momentum', target: 'roll', value: mom.rollMod })
  if (mom.advantage) {
    r.advantage = true
    rules.push({ source: momSource, category: 'momentum', target: 'dice', note: 'Advantage' })
  }
  if (mom.disadvantage) {
    r.disadvantage = true
    rules.push({ source: momSource, category: 'momentum', target: 'dice', note: 'Disadvantage' })
  }

  // Mismatch (SPEC 2 bowling type rule).
  if (ctx.mismatch) {
    rollMods.push({ source: 'Mismatch', category: 'mismatch', target: 'roll', value: MISMATCH_ROLL_BONUS })
  }

  // Carried combo effects (next ball).
  for (const c of ctx.carry) {
    const category: ModifierCategory = c.origin === 'card' ? 'carry' : 'combo'
    if (c.kind === 'rollMod') rollMods.push({ source: c.source, category, target: 'roll', value: c.value })
    else if (c.kind === 'thresholdMod') thresholdMods.push({ source: c.source, category, target: 'threshold', value: c.value })
    else if (c.kind === 'advantage') {
      r.advantage = true
      rules.push({ source: c.source, category, target: 'dice', note: 'Advantage' })
    } else {
      r.disadvantage = true
      rules.push({ source: c.source, category, target: 'dice', note: 'Disadvantage' })
    }
  }

  // Events played this ball (SPEC 7). Only generic kinds until step 8.
  for (const ev of ctx.events) {
    const app: EventApplication = { role: ev.role, card: ev.card.name, applied: [], skipped: [] }
    for (const e of ev.card.effects) {
      const cond = evaluateCondition(e.if, ctx)
      const ok = EVENT_KINDS_SUPPORTED.has(e.kind) && cond !== 'unsupported'
      if (!ok) {
        app.skipped.push(describe(e))
        continue
      }
      if (cond === true) applyEffect(e, ev.card.name, 'event')
      app.applied.push(describe(e))
    }
    r.eventApplications.push(app)
  }

  // Cap (SPEC 3 step 4): the flat total only.
  r.rawFlatMod = rollMods.reduce((n, m) => n + (m.value ?? 0), 0)
  r.flatMod = clamp(r.rawFlatMod, -ctx.rules.flatModCap, ctx.rules.flatModCap)
  if (r.flatMod !== r.rawFlatMod) {
    rollMods.push({
      source: `Cap ±${ctx.rules.flatModCap}`,
      category: 'cap',
      target: 'roll',
      value: r.flatMod - r.rawFlatMod,
      note: `${signed(r.rawFlatMod)} capped to ${signed(r.flatMod)}`,
    })
  }

  // Threshold (SPEC 3 step 5).
  const base = ctx.rules.baseThresholdMode === 'flat' ? ctx.rules.flatBaseThreshold : (ctx.delivery.baseThreshold ?? 0)
  thresholdMods.unshift({
    source: `${ctx.delivery.name} base`,
    category: 'base',
    target: 'threshold',
    value: base,
    note: ctx.rules.baseThresholdMode === 'flat' ? 'flat base (Q4)' : undefined,
  })
  r.threshold = thresholdMods.reduce((n, m) => n + (m.value ?? 0), 0)

  return r
}

/** Advantage and Disadvantage cancel to a single d20 (SPEC 3 step 2). */
export function diceMode(m: { advantage: boolean; disadvantage: boolean }): 'single' | 'advantage' | 'disadvantage' {
  if (m.advantage && !m.disadvantage) return 'advantage'
  if (m.disadvantage && !m.advantage) return 'disadvantage'
  return 'single'
}

export function describe(e: Effect): string {
  const v = e.value === undefined ? '' : ` ${typeof e.value === 'number' ? signed(e.value) : e.value}`
  return `${e.kind}${v}${e.side ? ` (${e.side})` : ''}`
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1)
}

export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`
}
