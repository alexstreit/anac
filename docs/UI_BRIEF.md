# Brief for UI authors (commands and panels)

You are helping port the DOS game "Anacreon: Reconstruction 4021 v2.0" from Turbo Pascal to a
TypeScript browser game in the repo at /home/user/anac. The original source is in
`reference/pascal/` (read-only; licensed for derived works).

The **engine** (`src/engine/*.ts`) is a faithful translation of the non-UI Pascal units. Its
exported API is final (signatures + JSDoc); the bodies are being filled in by other agents
right now, so many functions still `throw new Error('not implemented')` — code against the
signatures and JSDoc, you cannot run the game yet.

The **UI** (`src/ui/`) is new: a modern browser interface, vanilla TypeScript + DOM, no
framework. It keeps the original's commands, wording and rules, but replaces the 80x25
text-mode screens with dialogs, forms and panels.

Read first:
- `PORTING.md` — conventions for engine types (enums as bare constants, ordinal-indexed
  arrays, 1-based arrays, Sets, immutable XYCoord/IDNumber/Location, value copies).
- `src/engine/types.ts`, `state.ts` (the global `G`), and the export lists + JSDoc of
  `primintr.ts`, `intrface.ts`, `misc.ts`, `datacnst.ts`, and whichever other engine modules
  your Pascal unit uses.
- `src/ui/ctx.ts` (UIContext: message/error lines, map picking, refresh, selection,
  runCommand), `src/ui/dialogs.ts` (notice, confirm, choose, promptText, promptNumber, form,
  showLines, showPages, editLines, openDialog/openDialogHandle for custom dialogs),
  `src/ui/dom.ts` (`h`, `pre`, `table`, `clear`), `src/ui/styles.css` (available classes:
  `btn`, `grid` tables, `kv` lists, `own/enemy/unk/dim/warn/bad/good`, `actions`, …), and the
  import block + `dispatch()` of `src/ui/game.ts` to see exactly how your functions are called.

How to translate a Pascal command procedure into this UI:
- The **rules stay identical**: every check, limit, formula, state change, news item,
  random draw and message text that the Pascal command performs must be performed by yours,
  in the same order. Where the Pascal calls engine procedures, call the same ones. Game logic
  that lives inline in the Pascal command (it often does) is translated inline, faithfully,
  following PORTING.md.
- The **interaction is redesigned**: instead of the original's field-by-field prompts on a
  text screen, show one clear dialog (usually `form()` or a custom `openDialog`) that presents
  what the original showed (available amounts, capacity, fuel, costs…) and collects the same
  inputs, validating with the original's limits and showing the original's error wording.
  Esc/Cancel anywhere must abort cleanly exactly like Esc did in the original (no state change
  unless the original had already made one at that point).
- Flavour matters: keep the adviser's voice and the original texts
  (`'… , ' + myLord(player) + '.'`). `WriteCommLine` → `ui.message()`, `WriteErrorMessage` →
  `ui.error()`, `AttentionWindow(l1,l2,Abort)` → `confirm([l1], …)` or `notice([l1])`
  (drop "Press any key"/"<Esc>" instructions, the buttons replace them).
- Parameters listed in `ParameterData` (PLAYTURN.PAS) have ALREADY been asked for and
  validated by game.ts before your command function is called (see `getParameters` there).
  If the Pascal command asks for further objects/sectors itself, use `ui.pickObject` /
  `ui.pickSector` or a `choose()` list of the valid candidates (prefer a list when the valid
  set is small and computable — that is a quality-of-life win).
- Characters above ASCII 127 in Pascal string literals are CP437; the checked-in copy has some
  mangled to U+FFFD. Byte-exact originals (CRLF, CP437) are in
  /tmp/claude-0/-home-user-anac/3d9486a1-9667-5abe-906f-976720f5ef5a/scratchpad/dl/ref-csharp/reference/DOSAnacreonSource20/
- After changing game state call `ui.refresh()`. Never keep game state in module variables.
- Accessibility/usability: every input labelled, dialogs usable by keyboard alone, nothing
  conveyed by colour only, layouts that work on a narrow (phone) screen: tables inside a
  dialog should scroll horizontally rather than overflow.
- You may add CSS: put it in a NEW file `src/ui/commands/<yourfile>.css` (or
  `src/ui/panels.css` for the panels author) and `import './<yourfile>.css'` from your module.
  Do not edit `styles.css`, `dialogs.ts`, `dom.ts`, `ctx.ts`, `game.ts`, or any engine file.
  If you need something from them that is missing, work around it locally and report it.
- TypeScript must pass: `cd /home/user/anac && npx tsc --noEmit -p .` with no errors in your
  file(s) (errors elsewhere, from modules other agents have not finished, are not yours).
- No tests, no extra files beyond those assigned, no state-changing git commands.

Final report (short): what each exported function does differently from the original
interaction (not rules); anything in the engine API or UI kit that was missing or looked
wrong; any original behaviour you could not reproduce.
