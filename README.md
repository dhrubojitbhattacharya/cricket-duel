# Cricket Duel

Browser version of Cricket Duel, a 2-player asymmetric cricket strategy card game.

- Rules: `docs/SPEC.md`, open questions: `docs/OPEN_QUESTIONS.md`, implementation decisions: `docs/NOTES.md`
- Cards: `data/cards.json`
- Engine: `src/engine` (pure TypeScript, seeded RNG, `reduce(state, action) -> { state, log }`)

```bash
npm install
npm test
npm run dev
```

Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml` (enable Pages → "GitHub Actions" in the repo settings).
