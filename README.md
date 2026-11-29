# Anacreon: Reconstruction 4021 — in the browser

A TypeScript port of the classic DOS 4X game *Anacreon: Reconstruction 4021* (v2.0 rules),
with a modern browser interface and room for quality-of-life features.

> Based in part on Anacreon: Reconstruction 4021, copyright (c) 1988-2003 George Moromisato.
> All rights reserved.

See [NOTICE.md](NOTICE.md) for licensing.

## Running

```
npm install
npm run dev        # play at the printed local address
npm run build      # static site in dist/
npm test           # engine tests (headless computer-vs-computer games)
```

## Layout

| Path | What |
|---|---|
| `reference/pascal/` | The original Turbo Pascal source (reference only). |
| `public/scenarios/` | The original scenario files. |
| `src/engine/` | The game rules: one module per Pascal unit, translated faithfully. No DOM. |
| `src/ui/` | The browser interface: map, panels, dialogs, commands, saves. |
| `PORTING.md` | Conventions used for the translation. Read before changing the engine. |

The engine keeps all game state in one object (`G` in `src/engine/state.ts`), so a saved game
is simply that object serialised.

## Differences from the DOS game

Rules, formulas and computer opponents are those of v2.0. The interface is new:

- Mouse-driven map with zoom, tooltips, fleet course lines and coordinate axes.
- Side panels (worlds, fleets, news, empires, names) with sorting and filtering, and action
  buttons for the selected object.
- Forms instead of field-by-field prompts (fleet deployment, transfers, defenses, …).
- Automatic save every turn, named saves in the browser, export/import of save files.
- No per-turn time limit.

## Status and known gaps

- All engine units are translated; `npm test` loads every shipped scenario and runs 40 years
  of computer-driven play on each.
- `PRINCES.SCN` is not offered in the scenario list: the file has a syntax error that the
  original loader rejects as well.
- The translation has not yet been checked formula-by-formula against the original program's
  output. Original bugs are kept and marked `PASCAL-BUG` in the source; places where the port
  had to guard against a crash are marked `PORT-GUARD`.
