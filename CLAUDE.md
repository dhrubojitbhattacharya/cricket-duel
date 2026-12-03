# Cricket Duel

A browser version of Cricket Duel, a 2-player asymmetric cricket strategy card game. Hosted on GitHub Pages.

## Source of truth
- Rules and architecture: `docs/SPEC.md`
- Card data: `data/cards.json` (`text` = original wording, `effects` = draft machine translation, verify against `text`)
- Unresolved design questions + the default to use: `docs/OPEN_QUESTIONS.md`

## Stack and commands
- Vite + TypeScript + React, Vitest. Node 20+.
- `npm run dev`, `npm test`, `npm run build`, `npm run sim -- --matches 1000 --seed 1`
- Deploy: GitHub Actions to GitHub Pages (set Vite `base` to the repo name).

## Rules of the codebase
- `src/engine/**` is pure TypeScript: no React, no DOM, no `Math.random`. All randomness goes through the seeded RNG so any match can be replayed from a seed.
- State is JSON-serialisable. `reduce(state, action) -> {state, log}`.
- Every ball produces a log entry with the full modifier breakdown (card, intent, field, momentum, events, mismatch, cap) for the UI.
- One Vitest test per rule in SPEC.md. A rule is not done until its test exists.
- Do not invent card numbers. If a card is ambiguous, follow OPEN_QUESTIONS.md and note the choice.
- Vocabulary is deliberate: shots = Defensive/Balanced/Aggressive, intent = Anchor/Attack, field = Ring/Split/Spread, bowling type = Pace/Spin. Never reuse a word across systems in code or UI.

## Build order
1. Types + seeded RNG + cards loader + deck building and 10-card draw.
2. Ball resolution (SPEC section 3) with tests: modifiers, cap, run table, wicket roll, momentum, DRS.
3. Over flow: bowler declares, batter reacts, mismatch + convert token, event priority window, combos.
4. Match state machine: 2 innings, chase end, result.
5. Hot-seat UI with pass-the-device curtain, then the ball view in the order Batter card, Bowler card, d20, Effect, Event.
6. Heuristic AI opponent behind an interface.
7. Headless simulator CLI and a balance report.
8. Implement Events, Specials and Team Events (data is already in cards.json with `implemented:false`).
9. GitHub Pages deploy workflow.

Keep commits small and ask before changing a rule.
