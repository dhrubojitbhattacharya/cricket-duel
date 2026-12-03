// Core types for the Cricket Duel engine. Everything here is JSON-serialisable.
// Vocabulary is deliberate (CLAUDE.md): shot subtype = defensive/balanced/aggressive,
// intent = anchor/attack, field = ring/split/spread, bowling type = pace/spin.

export type PlayerId = 0 | 1
export type DeckSide = 'batting' | 'bowling'
export type Role = 'batter' | 'bowler'

export type BowlingType = 'pace' | 'spin'
export type DeliveryLength = 'full' | 'good' | 'short'
export type Field = 'ring' | 'split' | 'spread'
export type Intent = 'anchor' | 'attack'
export type ShotSubtype = 'defensive' | 'balanced' | 'aggressive'

export type CardCategory = 'shot' | 'delivery' | 'event' | 'special' | 'teamEvent'

export interface Condition {
  deliveryType?: BowlingType
  deliveryLength?: DeliveryLength
  deliveryName?: string
  shotName?: string
  shotNameIn?: string[]
  shotSubtype?: ShotSubtype
  batterMomentumAtLeast?: number
  bowlerMomentumAtLeast?: number
  bowlerMomentumAtMost?: number
  ifResult?: 'dot' | 'wicket' | 'runs'
  ifRunsAtLeast?: number
  ifRunsAtMost?: number
  // Keys below appear in the drafted event data and are not evaluated yet (events are step 8).
  [unknownKey: string]: unknown
}

export interface Effect {
  kind: string
  value?: number | string
  /** For `momentum` effects: who gains or loses. */
  side?: Role
  if?: Condition
}

export interface ComboDef {
  condition: string
  effect: string
}

export interface CardDef {
  id: string
  name: string
  category: CardCategory
  deckSide: DeckSide | 'any'
  count: number
  text: string[]
  effects: Effect[]
  implemented: boolean
  /** Shots only. */
  shotSubtype?: ShotSubtype
  /** Deliveries only. */
  deliveryType?: BowlingType
  length?: DeliveryLength
  baseThreshold?: number
  combo?: ComboDef
  /** Team events only. */
  team?: string
}

/** One physical card in a deck. `iid` is unique within a match. */
export interface CardInstance {
  iid: string
  defId: string
}

export interface Deck {
  draw: CardInstance[]
  discard: CardInstance[]
}

export interface DeckChoice {
  /** Exactly `deckRules.events` event card ids chosen from the side's event pool (Q2). Omit to pick at random. */
  eventIds?: string[]
}

export interface PlayerSetup {
  name: string
  team: string
  /** Id of one of the team's three Team Events. */
  teamEventId: string
  batting?: DeckChoice
  bowling?: DeckChoice
}

// ---------------------------------------------------------------------------
// Rules config. Each Open Question default lives behind a flag here (OPEN_QUESTIONS.md).

export interface RulesConfig {
  overs: number
  ballsPerOver: number
  /** Not in the spec. An innings also ends at this many wickets. */
  maxWickets: number
  flatModCap: number
  momentumMax: number
  /** Q4: 'card' uses each delivery's printed base threshold; 'flat' uses `flatBaseThreshold` for all. */
  baseThresholdMode: 'card' | 'flat'
  flatBaseThreshold: number
  /** Not in the spec: what an edge (wicket roll 3-4) is when nobody reviews. See NOTES. */
  edgeWithoutReview: 'out' | 'notOut'
  /** Designer decision: each player may mulligan (reshuffle the hand into the draw pile and draw again)
   *  this many times per over, before placing. A hand still short of 6 shots/deliveries once
   *  mulligans run out is topped up by drawing until it has 6. */
  mulligansPerOver: number
  /** Q13: the chase ends as soon as the target is passed. */
  chaseEndsImmediately: boolean
  /** Momentum both sides start each innings with. Not in the spec. */
  startingMomentum: number
  /** Events are drafted but not implemented (build step 8). When true, they can be played in the
   *  event window and only their generic effect kinds are applied. */
  allowEvents: boolean
}

// ---------------------------------------------------------------------------
// Match state

export interface PlayerState {
  name: string
  team: string
  teamEventId: string
  battingDeck: Deck
  bowlingDeck: Deck
  hand: CardInstance[]
  /** The 6 face-down cards for this over, ball 1 first. null until placed. */
  placed: CardInstance[] | null
  extraDrawNextOver: number
  /** Cards drawn for this over's hand (10 + any extra), reused by a mulligan. */
  drawSizeThisOver: number
  mulligansLeft: number
}

/** An effect waiting for the next ball. `origin` says whether a combo or a card's after-effect set it. */
export type CarryEffect = { source: string; origin?: 'combo' | 'card' } & (
  | { kind: 'rollMod'; value: number }
  | { kind: 'thresholdMod'; value: number }
  | { kind: 'advantage' }
  | { kind: 'disadvantage' }
)

export interface InningsState {
  number: 1 | 2
  batting: PlayerId
  bowling: PlayerId
  runs: number
  wickets: number
  /** Completed balls in this innings. */
  balls: number
  batterMomentum: number
  bowlerMomentum: number
  drs: { batter: number; bowler: number }
  /** Applied to the first ball of the next over (combos), then removed. */
  nextBall: CarryEffect[]
  target: number | null
  ended: boolean
}

export interface DieRoll {
  mode: 'single' | 'advantage' | 'disadvantage'
  rolls: number[]
  value: number
}

export interface OverState {
  index: number
  bowlingType: BowlingType | null
  field: Field | null
  intent: Intent | null
  convertAvailable: boolean
  ballIndex: number
  eventPlayed: { batter: boolean; bowler: boolean }
  softHandsUsed: boolean
  shotsPlayed: string[]
  deliveriesPlayed: string[]
  wickets: number
}

export interface EventPlay {
  role: Role
  iid: string
  defId: string
}

export interface BallInProgress {
  batterCard: CardInstance
  bowlerCard: CardInstance
  effectiveType: BowlingType
  converted: boolean
  mismatch: boolean
  d20: DieRoll | null
  events: EventPlay[]
  /** Whose turn it is in the event window. */
  eventTurn: Role | null
  wicketRoll: number | null
  drsDecisions: { batter: boolean | null; bowler: boolean | null }
  /** Wicket-roll and DRS phases resume from this snapshot. */
  pending: PendingResolution | null
  momentumBefore: { batter: number; bowler: number }
}

/** Everything computed in steps 4-5 that the wicket roll / DRS steps need. */
export interface PendingResolution {
  calc: ModifierResult
  partialLog: Partial<BallLog>
}

export type Phase =
  | 'placement'
  | 'declare'
  | 'intent'
  | 'reveal'
  | 'events'
  | 'drs'
  | 'comboChoice'
  | 'inningsBreak'
  | 'done'

export interface MatchResult {
  winner: PlayerId | null
  margin: string
  scores: [number, number]
}

export interface MatchState {
  version: 1
  seed: number
  rng: number
  rules: RulesConfig
  players: [PlayerState, PlayerState]
  phase: Phase
  innings: InningsState
  /** Scores of finished innings, in order. */
  completedInnings: { batting: PlayerId; runs: number; wickets: number; balls: number }[]
  over: OverState
  ball: BallInProgress | null
  comboOptions: { batter: string[]; bowler: string[] } | null
  history: BallLog[]
  result: MatchResult | null
}

// ---------------------------------------------------------------------------
// Actions

export type Action =
  | { type: 'mulligan'; player: PlayerId }
  | { type: 'place'; player: PlayerId; cards: string[] }
  | { type: 'declare'; bowlingType: BowlingType; field: Field }
  | { type: 'chooseIntent'; intent: Intent }
  | { type: 'reveal'; convert: boolean }
  | { type: 'event'; role: Role; card: string | null }
  | { type: 'drs'; role: Role; review: boolean }
  | { type: 'chooseCombo'; role: Role; combo: string }
  | { type: 'startInnings' }

// ---------------------------------------------------------------------------
// Logs

export type ModifierCategory = 'card' | 'intent' | 'field' | 'momentum' | 'event' | 'mismatch' | 'combo' | 'carry' | 'cap' | 'base'

export interface ModifierEntry {
  source: string
  category: ModifierCategory
  target: 'roll' | 'threshold' | 'dice' | 'rule'
  value?: number
  note?: string
}

export interface ModifierResult {
  rollMods: ModifierEntry[]
  thresholdMods: ModifierEntry[]
  rawFlatMod: number
  flatMod: number
  threshold: number
  advantage: boolean
  disadvantage: boolean
  /** Sources of special rules active this ball (forceDot, maxRuns, ...). */
  rules: ModifierEntry[]
  maxRuns: number | null
  autoRuns: number | null
  autoWicket: boolean
  forceDot: boolean
  safeIfRawRollAbove: number | null
  requiresModifiedRollAtLeast: number | null
  ignoreFirstWicketCheck: boolean
}

export type BallOutcome =
  | { kind: 'runs'; runs: number; reason: string }
  | { kind: 'dot'; reason: string }
  | { kind: 'wicket'; reason: string }

export interface DrsLog {
  batter: boolean
  bowler: boolean
  diff: number
  roll: number
  overturned: boolean
  out: boolean
}

export interface BallLog {
  innings: number
  over: number
  ball: number
  batterCard: string
  bowlerCard: string
  batterCardId: string
  bowlerCardId: string
  deliveryType: BowlingType
  deliveryLength: DeliveryLength
  converted: boolean
  mismatch: boolean
  intent: Intent
  field: Field
  d20: DieRoll
  events: { role: Role; card: string; applied: string[]; skipped: string[] }[]
  breakdown: ModifierEntry[]
  rawFlatMod: number
  flatMod: number
  modifiedRoll: number
  threshold: number
  wicketRoll: number | null
  drs: DrsLog | null
  outcome: BallOutcome
  momentumBefore: { batter: number; bowler: number }
  momentumAfter: { batter: number; bowler: number }
  momentumChanges: { role: Role; value: number; source: string }[]
  scoreAfter: { runs: number; wickets: number }
}

export type LogEntry =
  | { type: 'ball'; ball: BallLog }
  | { type: 'info'; text: string }

export interface ReduceResult {
  state: MatchState
  log: LogEntry[]
}
