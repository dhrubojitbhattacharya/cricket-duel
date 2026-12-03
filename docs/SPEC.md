# Cricket Duel — Web Game Spec (v1.1)

Authoritative rules + engine design for a browser version of Cricket Duel, a 2-player asymmetric cricket card game.
Card data lives in `data/cards.json`. Unresolved design questions live in `docs/OPEN_QUESTIONS.md`. Where this
spec and the card text disagree, flag it, do not silently pick one.

## 1. Game overview

- 2 players: one bats, one bowls. 2 innings, 5 overs each, 6 balls per over. Higher total wins.
- Teams: India (control), Australia (aggression), England (high risk), New Zealand (consistency). Each team offers
  3 Team Events; a player picks 1 when building a deck.
- Deck per player: 45 cards = 28 Core + 11 Event (chosen from the 15 listed copies) + 1 Team Event + 4 Special.
  Batting decks use batting cards; bowling decks use bowling cards. In a 2-innings match each player builds one deck
  per side (a batting deck and a bowling deck) — see Open Question Q1.
- Hand: at the start of every over each player draws **10 fresh cards** (no carry-over). They pre-place **6** face-down,
  one per ball. The other 4 stay in hand (Events and Specials are played from hand).
- DRS: 1 token per player per innings. Convert token: 1 per over (bowler only).

## 2. Over setup flow

1. Both players draw 10 and pre-place 6 cards (secretly).
2. Specials window (between overs): each player may play ONE Special per innings. Effect shapes the start of the next over.
3. **Bowler declares publicly:** Bowling Type = `pace | spin`, Field = `ring | split | spread`.
4. **Batter reacts** (sees the bowler's declaration): Intent = `anchor | attack`.
5. Play 6 balls.

### Bowling type rule
All 6 pre-placed delivery cards must match the declared type. A delivery of the other type is a **mismatch**:
batter gets **+3 roll** and bowler loses **1 momentum**, for that ball only.
**Convert token:** at reveal, the bowler may flip ONE card to the other type with no penalty. One token per over.

### Intent / Field tables
| System | Option | Roll mod | Threshold mod |
|---|---|---|---|
| Intent | anchor | -2 | -2 |
| Intent | attack | +2 | +1 |
| Field | ring (aggressive) | +1 | 0 |
| Field | split (balanced) | 0 | 0 |
| Field | spread (defensive) | -2 | 0 |

Vocabulary rule: never reuse a word across systems. Shot subtypes are Defensive / Balanced / Aggressive
(+ high-risk as a UI label for Ramp-type shots), intent is Anchor / Attack, field is Ring / Split / Spread.

## 3. Ball resolution (strict order)

1. **Reveal** both cards. Bowler may spend the Convert token.
2. **Roll d20** (Advantage = 2d20 take higher; Disadvantage = 2d20 take lower; both cancel to a single d20).
3. **Event window (after the roll):** bowler chooses first, play an Event or pass. Then the batter may play one or pass.
   Event effects change this ball's modifiers. (See section 7.)
4. **Modifiers:** `flatMod = clamp(cardEffects + intent + field + momentum + events + mismatch, -8, +8)`.
   `modifiedRoll = max(1, d20 + flatMod)`. Cap applies to the flat total only; Advantage/Disadvantage sit on top.
5. **Wicket check:** `threshold = deliveryBase + shotThresholdMods + intentThreshold + eventThresholdMods`.
   If `modifiedRoll <= threshold` -> Wicket Roll. Otherwise -> step 7.
6. **Wicket Roll (d6):** 1-2 safe (dot), 3-4 edge (DRS window), 5-6 wicket. DRS only on 3-4.
7. **Runs** from the run table (relative to threshold). A ball never scores runs and takes a wicket.
8. **Momentum update**, then check combos at end of over.

### Deliveries: type, length and base threshold
Every delivery has a **type** (pace or spin), a **length** (full, good or short) and a base wicket threshold.
Length is what cards like "+3 vs Full" and "+3 vs Short" check.

| Delivery | Type | Length | Base threshold |
|---|---|---|---|
| Yorker | pace | full | 8 |
| Bouncer | pace | short | 5 |
| Outswinger | pace | good | 7 |
| Slower Ball | pace | good | 6 |
| Off Spin | spin | good | 6 |
| Leg Spin | spin | good | 7 |
| Googly | spin | good | 7 |
| Flighted Ball | spin | full | 6 |

Show the length as a small tag on every delivery card in the UI. Currently only Cover Drive (+3 vs Full) and
Backfoot Punch (+3 vs Short) read length. (Flag: base thresholds may double-count with per-card "+N wicket" text. See Q4.)

### Run table (relative to threshold)
| Modified roll | Runs |
|---|---|
| <= threshold | wicket zone (no runs) |
| threshold +1..+2 | 0 (dot) |
| +3..+5 | 1 |
| +6..+8 | 2 |
| +9..+10 | 3 |
| +11..+12 | 4 |
| +13 | 5 |
| +14 or more | 6 |

## 4. Momentum

Track `batterMomentum` and `bowlerMomentum`, each clamped 0..8. `diff = batter - bowler`.
| diff | effect on the batter's roll |
|---|---|
| +2..+3 | +2 roll |
| >= +4 | Advantage |
| -2..-3 | -2 roll |
| <= -4 | Disadvantage |

Updates after each ball:
- Boundary (4 or 6): batter +2
- Wicket: bowler +3
- Dot: bowler +1
- 1-3 runs: no change
- Batter survives a DRS: batter +1. Bowler converts a DRS: bowler +1
- Mismatch (no convert): bowler -1
- Failed DRS: invoking player -1

## 5. DRS

Only when the Wicket Roll is 3 or 4. Either player may invoke (batter to survive, bowler to convert). 1 token each per innings.
Roll a d6 against the momentum difference:
| diff | batter survives on | bowler wicket on |
|---|---|---|
| batter +4 or more | 2-6 | 6 |
| batter +2..+3 | 3-6 | 5-6 |
| level (-1..+1) | 3-6 | 4-6 |
| bowler +2..+3 | 4-6 | 3-6 |
| bowler +4 or more | 5-6 | 2-6 |

Both invoke on the same ball: both tokens spent, one flat d6 (1-3 survive, 4-6 wicket), no momentum penalty.

## 6. Combos
Max **1 combo per over**, checked at end of over. If several qualify, the owning player chooses. Combo definitions are in
`cards.json` (`combo` field on core cards). Examples: 2 Late Cut + 1 Flick -> draw 1; 3 different Balanced shots -> +2 momentum;
2+ Yorkers -> next over first ball +2 wicket threshold.

## 7. Events and Specials
- **Event:** played from hand in the event window (after the d20 roll). Max **1 per player per over**. Effect applies to that ball only.
- **Priority:** after each roll, bowler decides first (play/pass). If the bowler plays, the batter may respond on the same ball
  OR any later ball. If the bowler passes, the batter may play now or hold, and the bowler may still play later. Once both
  have played, no more Events this over. Unplayed Events are lost at end of over (they are not discarded from the deck, they simply stay in hand/are redrawn next over per Q6).
- **Special:** played between overs, max 1 per player per innings, affects the next over from ball 1.
- **Team Event:** one per match chosen from 3 options (timing: see Q7).

## 8. Architecture (recommended)

Stack: **Vite + TypeScript + React**, **Vitest** for tests, deploy to **GitHub Pages** via GitHub Actions.
No backend for v1. Hot-seat 2-player on one screen (with a "pass the device" curtain for hidden info), plus a basic AI opponent.

```
src/
  engine/            # PURE TypeScript. No React, no DOM, no Math.random().
    rng.ts           # seeded RNG (mulberry32); every roll goes through it
    types.ts         # Card, Effect, Condition, MatchState, Action, Event
    cards.ts         # loads data/cards.json, builds decks
    deck.ts          # build, shuffle, draw 10
    modifiers.ts     # computeModifiers(ball) -> {flatMod, threshold, adv, disadv, breakdown[]}
    resolve.ts       # resolveBall() following section 3 strictly
    momentum.ts, drs.ts, combos.ts, events.ts
    match.ts         # state machine: setup -> overSetup -> ball loop -> inningsBreak -> done
  ai/                # heuristic bot (see section 10)
  ui/                # React components
  sim/               # headless Monte Carlo runner (CLI) for balance work
data/cards.json
tests/               # Vitest: one test per rule in this spec
```

Engine contract: `reduce(state, action) -> {state, log[]}`. State is JSON-serialisable (enables save/load, replays, undo).
Every ball emits a `BallLog` with the full modifier breakdown so the UI can show the same "batter card, bowler card, d20 roll,
effect, event card" sequence the designer wants to see.

## 9. Effect vocabulary (for cards.json `effects`)
`{ "kind": string, "value"?: number, "if"?: {conditions} }`

Kinds: `rollMod`, `thresholdMod`, `maxRuns`, `autoRuns`, `autoWicket`, `forceDot`, `momentum` (with `side`),
`advantage`, `disadvantage`, `cancelShotBonuses`, `ignoreField`, `ignoreFirstWicketCheckThisOver`, `safeIfRawRollAbove`,
`requiresModifiedRollAtLeast`. Event/special kinds (rebowl, changeIntent, blockOpponentEvents, setField, etc.) are drafted in
`cards.json` but `implemented: false`; build them after the core loop works.

Condition keys: `deliveryType` (pace|spin), `deliveryLength` (full|short|good), `deliveryName`, `shotName`, `shotNameIn`,
`shotSubtype`, `batterMomentumAtLeast`, `bowlerMomentumAtLeast`, `bowlerMomentumAtMost`, `ifResult`, `ifRunsAtLeast`.

**Important:** the per-card numbers like "+3 vs Full" are the Card Matchup layer. Do not invent extra matchup numbers.
The bowler-side phrasing "+3 vs Defensive" means the bowler gains an edge, so it is encoded as a NEGATIVE `rollMod` for the batter
(already done in cards.json; verify).

## 10. AI opponent (v1, heuristic)
- Bowler: declare the type matching the majority of the pre-placed hand; choose Ring when batter momentum is low, Spread when high.
- Batter: pick Attack when momentum >= 0 and field is Ring or when chasing a high required rate; otherwise Anchor.
- Events: bowler plays when the batter is on a boundary-ish roll; batter plays when the result would be a wicket or a dot.
- Make the bot swappable behind an interface so smarter bots can be added.

## 11. UI requirements
- One screen per phase: Over Setup, Ball Reveal, Over Summary, Innings Break, Match Result.
- Ball view order (top to bottom): **Batter card, Bowler card, d20 roll with modifier chips, Effect, Event card(s) played.**
- Show public info (bowling type, field) before the batter chooses intent. Hide each player's pre-placed cards behind a curtain.
- Persistent scoreboard: score/wickets, over.ball, both momentum bars, DRS tokens, convert token, event availability.
- Every number shown should be explainable by hover/tap (modifier breakdown).
- Desktop first, usable on mobile.

## 12. Testing and balance
- Vitest tests for every rule table above (run table, momentum, DRS windows, cap +/-8, mismatch, convert token, event priority, combos).
- `npm run sim -- --matches 1000 --seed 1` prints runs/over, wickets/innings, boundary %, DRS usage, bat-first win %, win % per team.
- Design target: roughly 3-5 wickets per innings in 5 overs and no team above ~55% win rate. These are targets, not facts: confirm by simulation.
