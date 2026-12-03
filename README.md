# Cricket Duel

Browser version of Cricket Duel, a 2-player asymmetric cricket strategy card game.

- Rules: `docs/SPEC.md`, open questions: `docs/OPEN_QUESTIONS.md`, implementation decisions: `docs/NOTES.md`
- Cards: `data/cards.json`
- Engine: `src/engine` (pure TypeScript, seeded RNG, `reduce(state, action) -> { state, log }`)

## Play

- **Online PvP:** choose *Host a game* and share the 4-digit code; your friend enters it under *Join*. The host is player 1 and the first batter is decided by a coin toss.
- **Hot-seat:** two players on one device. A "pass the device" curtain hides each player's cards between turns.

### How online play works

Same design as cook-off. Both browsers run the same engine from the same seed and exchange only moves. The host puts the moves in order: it applies its own moves at once and the guest's in arrival order, then broadcasts each with a state checksum. A banner warns if the two games ever differ. If the guest drops, they press *Reconnect* (or rejoin with the code) and the host replays the move log. The game lives in the host's browser, so if the host closes or reloads the page the game is lost. After the match the host can start a rematch, with the batting order swapped.

Players are paired through PeerJS's free public server (`0.peerjs.com`). The game data then flows directly between the browsers over WebRTC. Very strict networks can block WebRTC. To use your own pairing server, add `?peerhost=HOST&peerport=PORT&peerpath=/PATH` to the URL, plus `&peersecure=0` for plain http.

Hidden cards are hidden by the UI only, because both browsers hold the full game state. It's fine for friendly games but not cheat-proof.

## Develop

```bash
npm install
npm test          # engine rules, plus the online lockstep test
npm run dev
npm run e2e       # two real browsers play a full online match (needs Playwright + Chromium)
```

Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml` (enable Pages → "GitHub Actions" in the repo settings).
