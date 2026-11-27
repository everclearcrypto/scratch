# Scratch — notes for AI assistants

Read README.md, ARCHITECTURE.md and ROADMAP.md first. The product spec is scratch_spec.md; where the owner has said something different in conversation, the owner wins (notably: they *want* gradients and colourful surfaces, with plain options in settings).

- Windows-only target; keep platform code isolated (`src/lib/platform.ts`, Rust side) so macOS/Linux stay possible.
- User data safety beats everything: no silent deletes, atomic writes, migrations with backups, tests for persistence changes (`cargo test`, `npm test`).
- Use `SCRATCH_DATA_DIR` for any test run of the desktop app — never test against the owner's real library.
- Design bar is high ("looks like a $20/mo app"). Check UI changes with `scripts/shot.mjs` screenshots in dark and light, and keep accents readable under a blue-light filter (Flux) — contrast by brightness, not hue alone.
- Keep ROADMAP.md and CHANGELOG.md current.
