# Open questions (decide before or during the build)

Claude Code: when you reach one of these, implement the **Default** behind a config flag, note it in the PR, and keep going.
Do not block on them.

| # | Question | Default to implement |
|---|---|---|
| Q1 | A match has 2 innings. Does each player build two decks (one batting, one bowling), or one deck with both card types? | Two decks per player (batting deck + bowling deck), 45 cards each |
| Q2 | Event pool: the export lists 15 copies of Events per side (11 distinct names for batting, 12 for bowling) and decks use 11. How does a player choose 11 of 15? | Deck builder: pick any 11 of the 15 copies |
| Q3 | **Decided:** deliveries carry a length tag (full / good / short) | Yorker, Flighted Ball = full; Bouncer = short; Outswinger, Slower Ball, Off Spin, Leg Spin, Googly = good. Encoded in cards.json `length` and `lengthTags` |
| Q4 | Delivery base thresholds (8/5/7/6...) and per-card "+N wicket" text may double-count (e.g. Bouncer base 5 AND "+2 wicket"). | Keep both as written; run the simulator and compare against a flat base of 6 |
| Q5 | Card text "+4 avoid wicket" (Forward Defense) | Implemented as `thresholdMod -4` |
| Q6 | What happens to unplayed Events at end of over, given a fresh 10-card draw every over? | Hand is discarded and a fresh 10 drawn from the remaining deck; reshuffle discard when the draw pile runs out |
| Q7 | Team Event timing and limits | Once per match, playable like an Event in the event window, not counted against the 1 Event per over limit. Confirm |
| Q8 | "Momentum >=4 -> Advantage/Disadvantage" on cards (Cover Drive, Yorker...) vs the global momentum rule. Whose momentum, and is it additional? | Uses the owner's own momentum value (not the difference); grants Advantage/Disadvantage for that ball only |
| Q9 | Inside-Out "Requires >=12": what happens if the modified roll is below 12? | Treated as a dot ball (no runs, no wicket check) |
| Q10 | "Ramp Shot: Out vs Bouncer" and "Auto 4 runs" | Auto-wicket vs Bouncer (no wicket roll); otherwise 4 runs and skip run table; still skipped if in wicket zone |
| Q11 | What do the specials do exactly (Hat-Trick Ball "+6 wicket", Perfect Line "fixed roll control", Field Masterstroke "force low roll")? | Marked `implemented:false`. Draft: Perfect Line sets the d20 to 10; Field Masterstroke sets the d20 to min(d20, 8); Hat-Trick Ball +6 threshold. Confirm |
| Q12 | Combos that trigger "next over first ball" for the bowler (2+ Yorkers). Does it carry across innings? | Expires at end of innings |
| Q13 | Chasing: does the innings end immediately when the target is passed? | Yes |
| Q14 | Tie at end of match | Declare a tie; optional 1-over super over later |

Known simplification in the earlier prototype simulations: they used placeholder per-card numbers and random choices, not the
real card text. Do not treat their results as balance data.
