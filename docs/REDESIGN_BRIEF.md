# Brief: converting screens to the new interface

Project: a TypeScript browser port of the DOS game "Anacreon: Reconstruction 4021 v2.0" in
/home/user/anac. `src/engine/` is the faithful, finished translation of the rules (do NOT edit
it). `src/ui/` is the browser interface. The owner has approved a new, **phone-first** look
("dark sci-fi console") that replaces the old text-mode-inspired UI everywhere; the goal is a
game that is *easier to understand and play* than the 1988 original while keeping its rules.

Read first:
- `PORTING.md` (engine data conventions: enums as bare constants, ordinal-indexed arrays, Sets,
  immutable XYCoord/IDNumber), `docs/UI_BRIEF.md` (how commands relate to the Pascal originals
  in `reference/pascal/` — the rules-stay-identical contract still applies in full).
- The approved design, as built: `src/ui/next/nextscreen.ts` (shell, selection card, lists),
  `src/ui/next/deploy.ts` (the model for a form), `src/ui/next/kit.ts` (shared building blocks:
  card, section, stat/statGrid, ownerChip, actions, listRow, stepperRow, meter, stickyFoot,
  details), `src/ui/next/next.css` (tokens and classes; `body.nx-theme` is always on),
  `src/ui/next/nextmap.ts` (`empireColor`), `src/ui/dialogs.ts`, `src/ui/dom.ts`, `src/ui/ctx.ts`.

## Design rules

1. **Phone first.** Design every screen for a 390px-wide touch screen, then let it breathe on
   desktop. No horizontal page scroll; a genuinely tabular block may scroll sideways inside its
   own container, but prefer cards / stacked rows over wide tables. Touch targets >= 44px.
   Dialogs are bottom sheets on phones (already handled by next.css for anything using
   `openDialog`); keep the primary action reachable and important totals/errors in a
   `stickyFoot`.
2. **Plain language over codes.** Full words ("Jumpships", "Legions", "Metals"), units
   ("24.1 bn", "85%"), sentences that say what will happen. Original abbreviations may appear
   as secondary text or tooltips only. Keep the adviser's voice for results and errors
   (`myLord(player)`), and the original wording where it is a game message.
3. **Show consequences before commitment** wherever the engine can compute them without
   changing state or consuming random numbers (capacity, fuel, range, time to arrive, what a
   choice will cost or produce). Never call a function that draws random numbers or mutates G
   just to preview. If a preview is not safely computable, leave it out.
4. **Rules, checks, order of engine calls, random draws and state changes stay exactly as they
   are in the current implementation** (which was ported from the Pascal). You are changing
   presentation and interaction, not behaviour. Visibility rules (what a player may know about
   foreign objects: masked values, estimate bands) are game rules — keep them exactly.
5. **Use the kit and existing classes**; add new shared-looking pieces to your own CSS file,
   using the colour tokens (`--panel`, `--panel-2`, `--line`, `--text`, `--dim`, `--accent`,
   `--white`, `--yellow`, `--radius`), never literal one-off colours except semantic
   red/green already used in next.css. Not colour alone: pair colour with text or shape.
6. Keyboard and screen-reader basics: every control labelled, visible focus, dialogs fully
   usable with a keyboard, `role="alert"` for errors.
7. Remove now-dead classic-only markup/CSS in the files you own; do not leave two versions.

## Working rules

- Edit only the files assigned to you (plus your own new files). Other agents are editing
  other UI files at the same time. If you need a change in a file you do not own (kit.ts,
  next.css, nextscreen.ts, dialogs.ts, game.ts, ctx.ts), work around it locally in your own
  files and list the request in your report. Exported function names and signatures that
  other files import must not change.
- `npx tsc --noEmit -p .` must pass for your files.
- **Verify in a real browser** — the game is fully playable now. Build to your own folder and
  port so you do not collide with others:
  `npx vite build --outDir <scratch>/dist-<you> && (npx vite preview --outDir <scratch>/dist-<you> --port <your port> --strictPort &)`
  then drive it with Playwright using `scripts/browser.cjs` (`open({port, phone:true})` starts
  a new game with the capital selected; see the file). Put your scripts and screenshots under
  `<scratch>` = /tmp/claude-0/-home-user-anac/3d9486a1-9667-5abe-906f-976720f5ef5a/scratchpad/<you>/ ,
  never in the repo. Exercise every screen you changed at phone size (and glance at desktop
  1400px), LOOK at the screenshots (Read tool) and fix what is clipped, cramped, overflowing
  or confusing. Check there are no console/page errors. Stop your preview server when done
  (`pkill -f "port <your port>"`). Do not write `rm -rf` commands.
- `npx vitest run` must still pass (engine tests).
- No git commands that change state.

Final report (short): what each screen looks like now and what the player can newly see or do;
which flows you actually exercised in the browser and which you could not reach; anything you
need changed in shared files.
