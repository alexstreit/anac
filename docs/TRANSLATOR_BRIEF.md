# Brief for unit translators

You are helping port the DOS game "Anacreon: Reconstruction 4021 v2.0" from Turbo Pascal to
TypeScript in the repo at /home/user/anac. The original source is in `reference/pascal/`
(read-only; licensed for derived works).

1. Read `PORTING.md` (binding conventions) in full.
2. Read `src/engine/types.ts`, `state.ts`, `int.ts`, `misc.ts`, `npetypes.ts`, and skim the
   export list of `datacnst.ts`.
3. The API of every engine module has already been fixed "header first": each
   `src/engine/<unit>.ts` exists with final exported signatures, JSDoc explaining how each
   Pascal VAR parameter was mapped, and bodies that `throw new Error('not implemented: ...')`.
   Other agents are filling in the other modules **right now, in parallel**.

Your job: replace the stub bodies in YOUR assigned file(s) with complete, faithful
translations of the Pascal implementation, and add all the private (non-interface) procedures
and local constants/types those bodies need.

Rules:
- Keep every exported signature exactly as it is. Other modules are being written against
  them. If you become convinced a signature in your file is wrong (cannot express what the
  Pascal does), make the smallest fix, update the JSDoc, and list it prominently in your final
  report. Never change a signature in a file that is not yours; if a signature of another
  module looks wrong for your needs, work with it as documented and report it.
- Call other modules through their exported API, reading their JSDoc to see which values are
  copies and which are live references. Do not reach around an accessor to "optimise" unless
  the Pascal itself accesses `Universe^` directly at that spot (then use `G.universe...` directly too).
- Nested Pascal procedures: translate as nested functions or module-private functions; watch
  for nested procedures that read/write the enclosing procedure's variables.
- Pascal `WITH` blocks: resolve every identifier carefully; a field of the WITH record shadows
  an outer variable of the same name.
- Translate everything that is live code. Skip only what is inside comments or `{$IFDEF Demo}`-
  style branches that are not compiled (the build defines `Overlay` only; `Demo`, `DebugNPE`,
  `DebugScena` are NOT defined).
- Screen/keyboard code inside an engine unit is dropped (see PORTING.md "Screen, keyboard, files").
- Verify with `cd /home/user/anac && npx tsc --noEmit -p .` — there must be no errors in your
  file(s). Errors in files you do not own (e.g. `src/ui/*`, which imports modules not yet
  written) are not yours to fix. Do not edit files you were not assigned (exception: adding a
  missing zero-constructor/helper to `types.ts`/`int.ts` is allowed if truly needed — append
  only, and report it).
- When done, re-read each Pascal procedure against your translation once more, specifically
  hunting for: off-by-one loop bounds, `Round` vs `Trunc` vs `DIV`, missed value copies
  (aliasing bugs), swapped parameters, missing `ELSE` branches, changed order of random draws,
  and Pascal `CASE` ranges.
- Do not run git commands that change state. Do not create extra files (no tests, no notes).

Final report (keep it short): signatures you had to change (ideally none); every PASCAL-BUG /
PORT-GUARD / PASCAL-OVERFLOW you marked, one line each; anything in another module's API that
looked wrong or that you had to guess about.
