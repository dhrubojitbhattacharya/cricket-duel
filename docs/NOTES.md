# Implementation notes (engine, build steps 1-4)

Decisions made while building the engine. Each one is either an OPEN_QUESTIONS default (Q#) or a gap
found during the build (N#). Rule flags live in `src/engine/config.ts` (`DEFAULT_RULES`).

## Open Question defaults used
| Q | Where | Flag |
|---|---|---|
| Q1 two decks per player | `createMatch` builds a batting and a bowling deck | - |
| Q2 pick any 11 of 15 | `buildDeck` / `validateEventChoice`; random 11 if not chosen | - |
| Q3 delivery length | read from cards.json | - |
| Q4 base thresholds | printed bases by default | `baseThresholdMode: 'card' \| 'flat'`, `flatBaseThreshold: 6` |
| Q5 Forward Defense | threshold -4 (in data) | - |
| Q6 unplayed cards | hand + played six go to discard each over; reshuffle when the draw pile is empty | - |
| Q8 card Advantage/Disadvantage | owner's own momentum, this ball only | - |
| Q9 Inside-Out below 12 | dot, no wicket check | - |
| Q10 Ramp Shot | auto wicket vs Bouncer (no wicket roll, no DRS); else 4 runs outside the wicket zone | - |
| Q12 next-over combos | expire at end of innings | - |
| Q13 chase | ends when target reached | `chaseEndsImmediately` |
| Q14 tie | declared a tie | - |

Not reached yet: Q7 (team events), Q11 (specials). They are step 8.

## Designer decisions (after the first engine review)
| # | Decision | Where |
|---|---|---|
| N1 | Decks stay at 44. The 45th card comes when teams are built. | `buildDeck` |
| N2 | Each player gets **2 mulligans per over**, usable on any hand before placing. A mulligan shuffles the hand back into the draw pile and draws 10 fresh. A short hand must be mulliganed while one is left; once none are left, it is topped up to 6 shots/deliveries. | `mulligansPerOver`, `mulligan` action |
| N3 | An unreviewed edge stays **out**. | `edgeWithoutReview` |
| N7 | The Late Cut combo is left as is for now. | - |
| N11 | Leg Spin "Weak vs Aggressive" = batter +2. | cards.json |
| N12 | Bouncer / Googly "Low momentum -> Disadvantage" now affects the **next ball**: if this ball goes for 0-1 runs (dot or wicket included), the batter's next ball has Disadvantage; 2+ runs, none. Momentum no longer matters for this. It carries over the end of an over and expires at the end of the innings. | cards.json `disadvantageNextBall` + `ifRunsAtMost: 1` |

## Gaps found (original notes, kept for history; see decisions above)
- **N1 Deck size.** SPEC 1 says 45 = 28 + 11 + 1 + 4, but that sums to 44. Decks are built from the parts (44).
- **N2 Short hands.** A 10-card draw holds fewer than 6 shots/deliveries about 26% of the time, so the player can't
  pre-place 6. Current rule: keep drawing until the hand has 6 (`shortHand: 'drawUntilEnough'`).
- **N3 Unreviewed edge.** The spec doesn't say what an edge (wicket roll 3-4) is if nobody reviews. The batter's
  "survives on" column implies the default is out, and the bowler's "wicket on" column implies not out.
  Current: out (`edgeWithoutReview: 'out' | 'notOut'`). With 'out', a bowler review alone never helps; it only
  matters as a counter that forces the flat 50/50 roll. Both sides choose without seeing the other's choice.
- **N4 Mismatch momentum.** The bowler's -1 is applied at reveal, so it already counts in this ball's momentum diff,
  and it is kept (it appears in SPEC 4's "updates after each ball").
- **N5 Convert token.** The bowler may also flip a card that matches the declared type (still "no penalty"), which
  can be a tactical play against Late Cut or Slog Sweep. Pace/spin conditions read the converted type, and the base
  threshold stays the card's.
- **N6 Combos.** "Max 1 combo per over" is applied per player (the batter and bowler can each get one). A combo
  needs its own card among the over's six. Combos are checked only when an over is completed.
- **N7 Late Cut combo can't trigger.** It needs 2 Late Cuts, but the deck has 1.
- **N8 Soft Hands.** "Ignore first wicket check": the first wicket check of the over that lands on a Soft Hands ball
  is ignored (dot). Later ones in the same over aren't.
- **N9 Slower Ball "Cancel aggressive bonuses".** Cancels the shot's positive roll mods, Advantage and auto runs.
  The shot's wicket risk (+3 threshold) stays.
- **N10 Straight Drive "Safe if roll >5".** The draft data uses the raw d20 (after Advantage/Disadvantage), not the
  modified roll.
- **N11 Leg Spin "Weak vs Aggressive".** The draft data gives the batter +2, but the card text has no number.
  It's kept as drafted, but by CLAUDE.md's "do not invent card numbers" this needs your number.
- **N12 Bouncer / Googly "Low momentum -> Disadvantage".** The draft data reads this as bowler momentum <= 0. Momentum
  starts at 0, so every early Bouncer or Googly gives the batter Disadvantage. Whose momentum, and what counts as "low"?
- **N13 Max runs vs auto runs.** Ramp Shot's auto 4 is capped by a Yorker's "max 2". A forced dot (Leave) counts as
  a dot for momentum (bowler +1), on top of Leave's own batter +1.
- **N14 Momentum start.** Both sides start each innings at 0 (`startingMomentum`). DRS tokens are 1 each per innings.
- **N15 Wicket limit.** Not in the spec. An innings also ends at 10 wickets (`maxWickets`).
- **N16 Events before step 8.** The priority window is fully built and tested. Events can be played
  (`allowEvents`), but only their roll mod, threshold mod and momentum effects apply. Every other effect, including
  Event Advantage (the d20 is already rolled when Events are played), is skipped and named in the ball log. Team
  events sit in the deck as placeholder cards and can't be played yet, and specials and the specials window
  are not built.
