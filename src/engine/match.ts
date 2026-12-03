// The match state machine: reduce(state, action) -> { state, log }.
// placement -> declare -> intent -> (reveal -> events? -> drs?)x6 -> comboChoice? -> next over
// ... -> inningsBreak -> innings 2 -> done.
import { deckRules, getCard, isCore } from './cards'
import { comboByCard, qualifyingCombos } from './combos'
import { DEFAULT_RULES } from './config'
import { buildDeck, coreCount, drawHand, mulliganHand, newDeck, teamEventIds } from './deck'
import { resolveEdge } from './drs'
import { computeModifiers, diceMode, type BallContext, type ComputedBall } from './modifiers'
import { applyMomentum, resultConditionHolds, resultMomentum, type DrsMomentum, type MomentumChange } from './momentum'
import { modifiedRoll, resolveBeforeWicketRoll, wicketRollResult } from './resolve'
import { rollDie, seedToState } from './rng'
import type {
  Action,
  BallLog,
  BallOutcome,
  CardInstance,
  DieRoll,
  DrsLog,
  InningsState,
  LogEntry,
  MatchState,
  PlayerId,
  PlayerSetup,
  PlayerState,
  ReduceResult,
  Role,
  RulesConfig,
} from './types'

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IllegalActionError'
  }
}

function illegal(msg: string): never {
  throw new IllegalActionError(msg)
}

export interface MatchSetup {
  seed: number
  players: [PlayerSetup, PlayerSetup]
  /** Who bats first. Default 0. */
  firstBatter?: PlayerId
  rules?: Partial<RulesConfig>
}

// ---------------------------------------------------------------------------
// Helpers

export function playerFor(state: MatchState, role: Role): PlayerId {
  return role === 'batter' ? state.innings.batting : state.innings.bowling
}

function deckFor(state: MatchState, role: Role) {
  const p = state.players[playerFor(state, role)]
  return role === 'batter' ? p.battingDeck : p.bowlingDeck
}

function handOf(state: MatchState, role: Role): CardInstance[] {
  return state.players[playerFor(state, role)].hand
}

const ROLES: Role[] = ['bowler', 'batter']

function freshInnings(number: 1 | 2, batting: PlayerId, rules: RulesConfig, target: number | null): InningsState {
  return {
    number,
    batting,
    bowling: (1 - batting) as PlayerId,
    runs: 0,
    wickets: 0,
    balls: 0,
    batterMomentum: rules.startingMomentum,
    bowlerMomentum: rules.startingMomentum,
    drs: { batter: 1, bowler: 1 },
    nextBall: [],
    target,
    ended: false,
  }
}

function freshOver(index: number): MatchState['over'] {
  return {
    index,
    bowlingType: null,
    field: null,
    intent: null,
    convertAvailable: true,
    ballIndex: 0,
    eventPlayed: { batter: false, bowler: false },
    softHandsUsed: false,
    shotsPlayed: [],
    deliveriesPlayed: [],
    wickets: 0,
  }
}

// ---------------------------------------------------------------------------
// Setup

export function createMatch(setup: MatchSetup): MatchState {
  const rules: RulesConfig = { ...DEFAULT_RULES, ...setup.rules }
  const holder = { rng: seedToState(setup.seed) }
  const players = setup.players.map((p, i): PlayerState => {
    if (!teamEventIds(p.team).includes(p.teamEventId)) illegal(`${p.teamEventId} is not a ${p.team} team event`)
    const bat = buildDeck(holder, `p${i}bat`, 'batting', p.teamEventId, p.batting)
    const bowl = buildDeck(holder, `p${i}bowl`, 'bowling', p.teamEventId, p.bowling)
    return {
      name: p.name,
      team: p.team,
      teamEventId: p.teamEventId,
      battingDeck: newDeck(holder, bat),
      bowlingDeck: newDeck(holder, bowl),
      hand: [],
      placed: null,
      extraDrawNextOver: 0,
      drawSizeThisOver: deckRules.handSize,
      mulligansLeft: 0,
    }
  }) as [PlayerState, PlayerState]

  const state: MatchState = {
    version: 1,
    seed: setup.seed,
    rng: holder.rng,
    rules,
    players,
    phase: 'placement',
    innings: freshInnings(1, setup.firstBatter ?? 0, rules, null),
    completedInnings: [],
    over: freshOver(0),
    ball: null,
    comboOptions: null,
    history: [],
    result: null,
  }
  startOver(state, [])
  return state
}

function startOver(state: MatchState, log: LogEntry[]): void {
  const index = state.innings.balls / state.rules.ballsPerOver
  state.over = freshOver(index)
  for (const role of ROLES) {
    const p = state.players[playerFor(state, role)]
    p.drawSizeThisOver = deckRules.handSize + p.extraDrawNextOver
    p.extraDrawNextOver = 0
    p.mulligansLeft = state.rules.mulligansPerOver
    // While a mulligan is left, a short hand is the player's to fix; after that it is topped up.
    p.hand = drawHand(state, deckFor(state, role), p.drawSizeThisOver, p.mulligansLeft === 0)
    p.placed = null
  }
  state.phase = 'placement'
  log.push({ type: 'info', text: `Innings ${state.innings.number}, over ${index + 1}: both players draw` })
}

/** Q6: the hand (and the six played cards) go to the discard at the end of the over. */
function discardHands(state: MatchState): void {
  for (const role of ROLES) {
    const p = state.players[playerFor(state, role)]
    const deck = deckFor(state, role)
    deck.discard.push(...p.hand, ...(p.placed ?? []))
    p.hand = []
    p.placed = null
  }
}

// ---------------------------------------------------------------------------
// Reducer

export function reduce(prev: MatchState, action: Action): ReduceResult {
  const state = structuredClone(prev)
  const log: LogEntry[] = []
  switch (action.type) {
    case 'mulligan':
      mulligan(state, action.player, log)
      break
    case 'place':
      place(state, action.player, action.cards, log)
      break
    case 'declare':
      if (state.phase !== 'declare') illegal('Not the declare phase')
      state.over.bowlingType = action.bowlingType
      state.over.field = action.field
      state.phase = 'intent'
      log.push({ type: 'info', text: `Bowler declares ${action.bowlingType}, ${action.field} field` })
      break
    case 'chooseIntent':
      if (state.phase !== 'intent') illegal('Not the intent phase')
      state.over.intent = action.intent
      log.push({ type: 'info', text: `Batter chooses ${action.intent}` })
      startBall(state)
      break
    case 'reveal':
      if (state.phase !== 'reveal') illegal('Not the reveal phase')
      rollBall(state, action.convert, log)
      break
    case 'event':
      playEvent(state, action.role, action.card, log)
      break
    case 'drs':
      drsDecision(state, action.role, action.review, log)
      break
    case 'chooseCombo':
      chooseCombo(state, action.role, action.combo, log)
      break
    case 'startInnings':
      startSecondInnings(state, log)
      break
    default:
      illegal(`Unknown action ${(action as { type: string }).type}`)
  }
  return { state, log }
}

function roleOf(state: MatchState, player: PlayerId): Role {
  return player === state.innings.batting ? 'batter' : 'bowler'
}

/** True when a player cannot pre-place a full over from their hand and still has a mulligan. */
export function mustMulligan(state: MatchState, player: PlayerId): boolean {
  const p = state.players[player]
  return state.phase === 'placement' && !p.placed && p.mulligansLeft > 0 && coreCount(p.hand) < state.rules.ballsPerOver
}

function mulligan(state: MatchState, player: PlayerId, log: LogEntry[]): void {
  if (state.phase !== 'placement') illegal('Mulligans happen before placing')
  const p = state.players[player]
  if (p.placed) illegal(`Player ${player} has already placed`)
  if (p.mulligansLeft <= 0) illegal('No mulligans left this over')
  p.mulligansLeft--
  p.hand = mulliganHand(state, deckFor(state, roleOf(state, player)), p.hand, p.drawSizeThisOver, p.mulligansLeft === 0)
  log.push({ type: 'info', text: `${p.name} mulligans (${p.mulligansLeft} left this over)` })
}

function place(state: MatchState, player: PlayerId, cards: string[], log: LogEntry[]): void {
  if (state.phase !== 'placement') illegal('Not the placement phase')
  const p = state.players[player]
  if (p.placed) illegal(`Player ${player} has already placed`)
  const role = roleOf(state, player)
  const n = state.rules.ballsPerOver
  if (cards.length !== n) illegal(`Place exactly ${n} cards`)
  if (new Set(cards).size !== n) illegal('Each placed card must be different')
  const placed = cards.map((iid) => {
    const c = p.hand.find((h) => h.iid === iid)
    if (!c) illegal(`${iid} is not in hand`)
    const def = getCard(c.defId)
    const want = role === 'batter' ? 'shot' : 'delivery'
    if (def.category !== want) illegal(`${def.name} is not a ${want}`)
    return c
  })
  p.placed = placed
  p.hand = p.hand.filter((h) => !cards.includes(h.iid))
  log.push({ type: 'info', text: `${p.name} places ${n} cards face down` })
  if (state.players.every((pl) => pl.placed)) state.phase = 'declare'
}

function startBall(state: MatchState): void {
  const i = state.over.ballIndex
  const bat = state.players[state.innings.batting].placed![i]
  const bowl = state.players[state.innings.bowling].placed![i]
  state.ball = {
    batterCard: bat,
    bowlerCard: bowl,
    effectiveType: getCard(bowl.defId).deliveryType!,
    converted: false,
    mismatch: false,
    d20: null,
    events: [],
    eventTurn: null,
    wicketRoll: null,
    drsDecisions: { batter: null, bowler: null },
    pending: null,
    momentumBefore: { batter: state.innings.batterMomentum, bowler: state.innings.bowlerMomentum },
  }
  state.phase = 'reveal'
}

function ballContext(state: MatchState, withEvents: boolean): BallContext {
  const ball = state.ball!
  return {
    shot: getCard(ball.batterCard.defId),
    delivery: getCard(ball.bowlerCard.defId),
    deliveryType: ball.effectiveType,
    intent: state.over.intent!,
    field: state.over.field!,
    batterMomentum: state.innings.batterMomentum,
    bowlerMomentum: state.innings.bowlerMomentum,
    mismatch: ball.mismatch,
    events: withEvents ? ball.events.map((e) => ({ role: e.role, card: getCard(e.defId) })) : [],
    carry: state.innings.nextBall,
    rules: state.rules,
  }
}

function rollD20(state: MatchState, mode: DieRoll['mode']): DieRoll {
  if (mode === 'single') {
    const v = rollDie(state, 20)
    return { mode, rolls: [v], value: v }
  }
  const rolls = [rollDie(state, 20), rollDie(state, 20)]
  return { mode, rolls, value: mode === 'advantage' ? Math.max(...rolls) : Math.min(...rolls) }
}

/** Mismatch momentum is applied at reveal, before modifiers; it is reported with the ball's changes. */
const mismatchChange: MomentumChange = { role: 'bowler', value: -1, source: 'Mismatch' }

function rollBall(state: MatchState, convert: boolean, log: LogEntry[]): void {
  const ball = state.ball!
  const over = state.over
  if (convert) {
    if (!over.convertAvailable) illegal('Convert token already used this over')
    ball.effectiveType = ball.effectiveType === 'pace' ? 'spin' : 'pace'
    ball.converted = true
    over.convertAvailable = false
    log.push({ type: 'info', text: `Bowler converts ${getCard(ball.bowlerCard.defId).name} to ${ball.effectiveType}` })
  }
  // A converted card never counts as a mismatch ("no penalty").
  ball.mismatch = !ball.converted && ball.effectiveType !== over.bowlingType
  if (ball.mismatch) {
    const m = applyMomentum(
      { batter: state.innings.batterMomentum, bowler: state.innings.bowlerMomentum },
      [mismatchChange],
      state.rules.momentumMax,
    )
    state.innings.bowlerMomentum = m.bowler
  }
  // Advantage/Disadvantage must be known before the roll; Events come after it (SPEC 3 steps 2-3).
  const pre = computeModifiers(ballContext(state, false))
  ball.d20 = rollD20(state, diceMode(pre))
  openEventWindow(state, 'bowler', log)
}

// ---------------------------------------------------------------------------
// Event window (SPEC 7): after the roll, bowler first, then batter; max one Event per player per over.

export function canPlayEvent(state: MatchState, role: Role): boolean {
  if (!state.rules.allowEvents) return false
  if (state.over.eventPlayed[role]) return false
  return handOf(state, role).some((c) => getCard(c.defId).category === 'event')
}

function openEventWindow(state: MatchState, from: Role, log: LogEntry[]): void {
  const order: Role[] = from === 'bowler' ? ['bowler', 'batter'] : ['batter']
  const next = order.find((r) => canPlayEvent(state, r))
  if (next) {
    state.ball!.eventTurn = next
    state.phase = 'events'
  } else {
    state.ball!.eventTurn = null
    resolveBall(state, log)
  }
}

function playEvent(state: MatchState, role: Role, iid: string | null, log: LogEntry[]): void {
  if (state.phase !== 'events') illegal('Not the event window')
  const ball = state.ball!
  if (ball.eventTurn !== role) illegal(`It is the ${ball.eventTurn}'s turn in the event window`)
  if (iid !== null) {
    const p = state.players[playerFor(state, role)]
    const card = p.hand.find((c) => c.iid === iid)
    if (!card) illegal(`${iid} is not in hand`)
    if (getCard(card.defId).category !== 'event') illegal(`${getCard(card.defId).name} is not an Event`)
    p.hand = p.hand.filter((c) => c.iid !== iid)
    deckFor(state, role).discard.push(card)
    ball.events.push({ role, iid, defId: card.defId })
    state.over.eventPlayed[role] = true
    log.push({ type: 'info', text: `${role === 'batter' ? 'Batter' : 'Bowler'} plays ${getCard(card.defId).name}` })
  }
  if (role === 'bowler') openEventWindow(state, 'batter', log)
  else {
    ball.eventTurn = null
    resolveBall(state, log)
  }
}

// ---------------------------------------------------------------------------
// Resolution

function resolveBall(state: MatchState, log: LogEntry[]): void {
  const ball = state.ball!
  const calc = computeModifiers(ballContext(state, true))
  ball.pending = { calc, partialLog: {} }
  const pre = resolveBeforeWicketRoll(calc, ball.d20!.value, !state.over.softHandsUsed)
  if (pre.usedSoftHands) state.over.softHandsUsed = true
  if (pre.kind === 'final') return finishBall(state, pre.outcome, null, log)

  const d6 = rollDie(state, 6)
  ball.wicketRoll = d6
  const wr = wicketRollResult(d6)
  if (wr === 'safe') return finishBall(state, { kind: 'dot', reason: `Wicket roll ${d6}: safe` }, null, log)
  if (wr === 'wicket') return finishBall(state, { kind: 'wicket', reason: `Wicket roll ${d6}` }, null, log)

  // Edge: DRS window for anyone holding a token.
  ball.drsDecisions = {
    batter: state.innings.drs.batter > 0 ? null : false,
    bowler: state.innings.drs.bowler > 0 ? null : false,
  }
  if (ball.drsDecisions.batter === null || ball.drsDecisions.bowler === null) {
    state.phase = 'drs'
    return
  }
  settleEdge(state, log)
}

function drsDecision(state: MatchState, role: Role, review: boolean, log: LogEntry[]): void {
  if (state.phase !== 'drs') illegal('Not the DRS window')
  const ball = state.ball!
  if (ball.drsDecisions[role] !== null) illegal(`The ${role} has already decided or has no DRS token`)
  ball.drsDecisions[role] = review
  if (ball.drsDecisions.batter !== null && ball.drsDecisions.bowler !== null) settleEdge(state, log)
}

function settleEdge(state: MatchState, log: LogEntry[]): void {
  const ball = state.ball!
  const batter = ball.drsDecisions.batter === true
  const bowler = ball.drsDecisions.bowler === true
  const diff = state.innings.batterMomentum - state.innings.bowlerMomentum
  let drs: DrsLog | null = null
  let drsMomentum: DrsMomentum = null
  let out: boolean
  if (batter || bowler) {
    if (batter) state.innings.drs.batter--
    if (bowler) state.innings.drs.bowler--
    const roll = rollDie(state, 6)
    const r = resolveEdge(batter, bowler, diff, roll, state.rules.edgeWithoutReview)
    drs = { batter, bowler, diff, roll, overturned: r.overturned, out: r.out }
    drsMomentum = r.momentum
    out = r.out
  } else {
    out = state.rules.edgeWithoutReview === 'out'
  }
  const outcome: BallOutcome = out
    ? { kind: 'wicket', reason: drs ? 'Edge, out after DRS' : 'Edge, not reviewed' }
    : { kind: 'dot', reason: drs ? 'Edge, not out after DRS' : 'Edge, not reviewed' }
  finishBall(state, outcome, { drs, drsMomentum }, log)
}

function finishBall(
  state: MatchState,
  outcome: BallOutcome,
  drsInfo: { drs: DrsLog | null; drsMomentum: DrsMomentum } | null,
  log: LogEntry[],
): void {
  const ball = state.ball!
  const calc = ball.pending!.calc as ComputedBall
  const inn = state.innings
  const over = state.over
  const shot = getCard(ball.batterCard.defId)
  const delivery = getCard(ball.bowlerCard.defId)

  // Momentum (SPEC 4).
  const cardSources = [
    { card: shot, role: 'batter' as Role, applies: true },
    { card: delivery, role: 'bowler' as Role, applies: true },
    ...ball.events.map((e) => ({ card: getCard(e.defId), role: e.role, applies: true })),
  ]
  const changes = resultMomentum(outcome, drsInfo?.drsMomentum ?? null, cardSources)
  const after = applyMomentum({ batter: inn.batterMomentum, bowler: inn.bowlerMomentum }, changes, state.rules.momentumMax)
  inn.batterMomentum = after.batter
  inn.bowlerMomentum = after.bowler

  // Score.
  if (outcome.kind === 'runs') inn.runs += outcome.runs
  if (outcome.kind === 'wicket') {
    inn.wickets++
    over.wickets++
  }
  inn.balls++
  over.shotsPlayed.push(shot.id)
  over.deliveriesPlayed.push(delivery.id)
  // Carried effects only ever apply to one ball.
  inn.nextBall = []
  // Bouncer / Googly: Disadvantage on the batter's next ball unless this one went for 2+ runs.
  for (const card of [shot, delivery]) {
    for (const e of card.effects) {
      if (e.kind === 'disadvantageNextBall' && resultConditionHolds(e.if, outcome)) {
        inn.nextBall.push({ kind: 'disadvantage', source: `${card.name} (previous ball)`, origin: 'card' })
      }
    }
  }

  const entry: BallLog = {
    innings: inn.number,
    over: over.index + 1,
    ball: over.ballIndex + 1,
    batterCard: shot.name,
    bowlerCard: delivery.name,
    batterCardId: shot.id,
    bowlerCardId: delivery.id,
    deliveryType: ball.effectiveType,
    deliveryLength: delivery.length!,
    converted: ball.converted,
    mismatch: ball.mismatch,
    intent: over.intent!,
    field: over.field!,
    d20: ball.d20!,
    events: calc.eventApplications,
    breakdown: [...calc.rollMods, ...calc.thresholdMods, ...calc.rules],
    rawFlatMod: calc.rawFlatMod,
    flatMod: calc.flatMod,
    modifiedRoll: modifiedRoll(ball.d20!.value, calc.flatMod),
    threshold: calc.threshold,
    wicketRoll: ball.wicketRoll,
    drs: drsInfo?.drs ?? null,
    outcome,
    momentumBefore: ball.momentumBefore,
    momentumAfter: after,
    momentumChanges: [...(ball.mismatch ? [mismatchChange] : []), ...changes],
    scoreAfter: { runs: inn.runs, wickets: inn.wickets },
  }
  state.history.push(entry)
  log.push({ type: 'ball', ball: entry })

  over.ballIndex++
  state.ball = null

  if (inningsOver(state)) {
    endInnings(state, log)
    return
  }
  if (over.ballIndex >= state.rules.ballsPerOver) {
    endOver(state, log)
    return
  }
  startBall(state)
}

function inningsOver(state: MatchState): boolean {
  const inn = state.innings
  if (inn.target !== null && inn.runs >= inn.target && state.rules.chaseEndsImmediately) return true
  if (inn.wickets >= state.rules.maxWickets) return true
  return inn.balls >= state.rules.overs * state.rules.ballsPerOver
}

// ---------------------------------------------------------------------------
// End of over: combos (SPEC 6)

function endOver(state: MatchState, log: LogEntry[]): void {
  const opts = qualifyingCombos({
    shots: state.over.shotsPlayed,
    deliveries: state.over.deliveriesPlayed,
    wickets: state.over.wickets,
  })
  // A single option applies straight away; several need the owner's choice.
  for (const role of ROLES) {
    if (opts[role].length === 1) {
      applyCombo(state, role, opts[role][0], log)
      opts[role] = []
    }
  }
  if (opts.batter.length > 1 || opts.bowler.length > 1) {
    state.comboOptions = opts
    state.phase = 'comboChoice'
    return
  }
  nextOver(state, log)
}

function chooseCombo(state: MatchState, role: Role, combo: string, log: LogEntry[]): void {
  if (state.phase !== 'comboChoice' || !state.comboOptions) illegal('No combo to choose')
  if (!state.comboOptions[role].includes(combo)) illegal(`${combo} is not an option for the ${role}`)
  applyCombo(state, role, combo, log)
  state.comboOptions[role] = []
  if (state.comboOptions.batter.length === 0 && state.comboOptions.bowler.length === 0) {
    state.comboOptions = null
    nextOver(state, log)
  }
}

function applyCombo(state: MatchState, role: Role, cardId: string, log: LogEntry[]): void {
  const c = comboByCard(cardId)
  const e = c.effect
  if (e.kind === 'momentum') {
    const m = applyMomentum(
      { batter: state.innings.batterMomentum, bowler: state.innings.bowlerMomentum },
      [{ role: e.role, value: e.value, source: `Combo: ${getCard(cardId).name}` }],
      state.rules.momentumMax,
    )
    state.innings.batterMomentum = m.batter
    state.innings.bowlerMomentum = m.bowler
  } else if (e.kind === 'extraDraw') {
    state.players[playerFor(state, role)].extraDrawNextOver += e.value
  } else {
    state.innings.nextBall.push(e.effect)
  }
  log.push({ type: 'info', text: `Combo (${role}): ${getCard(cardId).name} — ${getCard(cardId).combo?.effect ?? ''}` })
}

function nextOver(state: MatchState, log: LogEntry[]): void {
  discardHands(state)
  startOver(state, log)
}

// ---------------------------------------------------------------------------
// Innings and match end

function endInnings(state: MatchState, log: LogEntry[]): void {
  const inn = state.innings
  inn.ended = true
  state.ball = null
  discardHands(state)
  state.completedInnings.push({ batting: inn.batting, runs: inn.runs, wickets: inn.wickets, balls: inn.balls })
  log.push({ type: 'info', text: `Innings ${inn.number} ends: ${inn.runs}/${inn.wickets}` })
  if (inn.number === 1) {
    state.phase = 'inningsBreak'
    return
  }
  state.result = matchResult(state)
  state.phase = 'done'
  log.push({ type: 'info', text: state.result.margin })
}

function startSecondInnings(state: MatchState, log: LogEntry[]): void {
  if (state.phase !== 'inningsBreak') illegal('Not the innings break')
  const first = state.completedInnings[0]
  // Q12: next-over combo effects expire with the innings (freshInnings has an empty nextBall).
  state.innings = freshInnings(2, state.innings.bowling, state.rules, first.runs + 1)
  for (const p of state.players) p.extraDrawNextOver = 0
  startOver(state, log)
}

export function matchResult(state: MatchState): NonNullable<MatchState['result']> {
  const [first, second] = state.completedInnings
  const scores: [number, number] = [0, 0]
  scores[first.batting] = first.runs
  scores[second.batting] = second.runs
  if (first.runs === second.runs) return { winner: null, margin: 'Match tied (Q14)', scores }
  if (first.runs > second.runs) {
    return { winner: first.batting, margin: `${state.players[first.batting].name} wins by ${first.runs - second.runs} runs`, scores }
  }
  const left = state.rules.overs * state.rules.ballsPerOver - second.balls
  return {
    winner: second.batting,
    margin: `${state.players[second.batting].name} wins with ${left} ball${left === 1 ? '' : 's'} to spare`,
    scores,
  }
}

// ---------------------------------------------------------------------------
// Who acts next (for the UI, bots and tests)

export interface PendingDecision {
  player: PlayerId
  role: Role
  kind: 'mulligan' | 'place' | 'declare' | 'chooseIntent' | 'reveal' | 'event' | 'drs' | 'chooseCombo' | 'startInnings'
}

export function pendingDecisions(state: MatchState): PendingDecision[] {
  const bat = state.innings.batting
  const bowl = state.innings.bowling
  switch (state.phase) {
    case 'placement':
      return ([bat, bowl] as PlayerId[])
        .filter((p) => !state.players[p].placed)
        .map((p) => ({ player: p, role: p === bat ? 'batter' : 'bowler', kind: mustMulligan(state, p) ? 'mulligan' : 'place' }))
    case 'declare':
      return [{ player: bowl, role: 'bowler', kind: 'declare' }]
    case 'intent':
      return [{ player: bat, role: 'batter', kind: 'chooseIntent' }]
    case 'reveal':
      return [{ player: bowl, role: 'bowler', kind: 'reveal' }]
    case 'events': {
      const r = state.ball!.eventTurn!
      return [{ player: playerFor(state, r), role: r, kind: 'event' }]
    }
    case 'drs':
      return ROLES.filter((r) => state.ball!.drsDecisions[r] === null).map((r) => ({ player: playerFor(state, r), role: r, kind: 'drs' }))
    case 'comboChoice':
      return ROLES.filter((r) => (state.comboOptions?.[r].length ?? 0) > 0).map((r) => ({
        player: playerFor(state, r),
        role: r,
        kind: 'chooseCombo',
      }))
    case 'inningsBreak':
      return [{ player: bat, role: 'batter', kind: 'startInnings' }]
    case 'done':
      return []
  }
}

/** Core (shot/delivery) cards in a player's hand: what they may pre-place. */
export function placeableCards(state: MatchState, player: PlayerId): CardInstance[] {
  return state.players[player].hand.filter((c) => isCore(getCard(c.defId)))
}
