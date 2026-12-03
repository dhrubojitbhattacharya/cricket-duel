# First prompt for Claude Code

1. Create a new GitHub repo, clone it, and copy this whole folder's contents into it (`CLAUDE.md`, `docs/`, `data/`).
2. Open Claude Code in the repo and paste:

---

Read CLAUDE.md, docs/SPEC.md, docs/OPEN_QUESTIONS.md and data/cards.json.

Build Cricket Duel as a browser game following the build order in CLAUDE.md. Start with steps 1 to 4 (the pure engine, with
Vitest tests for every rule table in SPEC.md) and stop for my review before building the UI. For any ambiguity use the default
in OPEN_QUESTIONS.md and list the ones you hit at the end. Scaffold the project with Vite + React + TypeScript, set up the GitHub Pages
deploy workflow, and commit in small steps.

---

3. After reviewing the engine, continue with: "Now do steps 5 to 7: hot-seat UI, AI opponent, and the simulator."
