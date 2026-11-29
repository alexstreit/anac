# Porting conventions (Pascal → TypeScript)

This project is a TypeScript port of **Anacreon: Reconstruction 4021 v2.0**. The
original Turbo Pascal source is in `reference/pascal/` (read-only reference; never
edit it). The engine lives in `src/engine/`, one module per Pascal unit, named after
the unit in lower case (`UPDATE.PAS` → `src/engine/update.ts`).

The goal of the engine is a **faithful** translation: same rules, same formulas, same
order of operations, same order of random draws. Quality-of-life features are built
on top, in the UI, not by changing rules silently.

Read `src/engine/types.ts`, `state.ts`, `int.ts`, `misc.ts`, `npetypes.ts` before
translating anything. They are the vocabulary.

## Every file

Starts with a header comment naming the Pascal unit(s) it translates and containing:

    Based in part on Anacreon: Reconstruction 4021,
    copyright (c) 1988-2003 George Moromisato. All rights reserved.

## Names

| Pascal | TypeScript |
|---|---|
| Enum values (`fgt`, `Pln`, `Empire1`, `CapTyp`) | identical spelling, imported as bare constants from the module that defines the enum |
| Types (`ShipArray`, `IDNumber`) | identical spelling |
| Constants / typed-constant tables (`MPower`, `K1`, `TechDev`) | identical spelling |
| Procedures / functions (`GetCoord`, `NPEAttack`, `LAMAttack`) | lowerCamel: lower-case the first letter; if the name starts with a run of capitals, lower-case the run except its last letter when a lower-case letter follows (`getCoord`, `npeAttack`, `lamAttack`, `iSqrt`) |
| Record fields (`XY`, `Emp`, `ScoutedBy`, `STyp`) | lowerCamel by the same rule (`xy`, `emp`, `scoutedBy`, `sTyp`) |
| Local variables / parameters | lowerCamel; rename only on a clash with an imported name (e.g. a local called `tri`) |

## Types and data

- **Enums** are numeric TS enums; ordinals equal the Pascal ordinals. `Succ(x)` is `x + 1`,
  `Ord(x)` is `x`, `FOR e:=Empire1 TO Empire8` is `for (let e = Empire1; e <= Empire8; e++)`.
- **Subranges** of an enum (ShipTypes, CargoTypes, …) are the same TS type as the base enum.
- **Arrays indexed by an enum or subrange** are JS arrays indexed by the ordinal of the
  *base* enum. So a `ShipArray` is indexed `ships[fgt]`…`ships[trn]`, and ShipArray,
  CargoArray, DefnsArray and ResourceArray all have the same physical shape
  (`newResArray()`, length 28). Constant tables declared over a subrange are built
  with `tbl(lo, [...])` from `int.ts`.
- **Arrays `[1..N]`** stay 1-based (index 0 unused but present). Loop bounds stay as in Pascal.
- **Sets** are `Set<number>`. `x IN s` → `s.has(x)`; `s := s + [x]` → `s.add(x)` when `s`
  is the stored set; use `union/diff/inter/setEq/setOf/rangeSet` from `int.ts` otherwise.
  When iterating a set, iterate the ordinal range and test membership exactly as the
  Pascal does (`for i = 1..N if set.has(i)`), so the order is the Pascal order.
- **Value semantics.** Pascal copies records, arrays and sets on assignment and when
  passing by value; JS aliases. Therefore:
  - `XYCoord`, `IDNumber`, `Location` are **immutable**: build with `xy()`, `id()`, `loc()`;
    never assign to their fields. Sharing them is then always safe.
  - Arrays (`ShipArray`, …), sets and other records must be **copied explicitly** wherever
    Pascal would copy and one side is later modified: `a.slice()`, `new Set(s)`, `clone(r)`.
    A by-value array parameter that the Pascal body modifies must be copied on entry.
- **Pointers / linked lists** become arrays (news, names, messages) or `null`-able
  references. `nil` is `null`. Preserve list order.
- **Strings** are JS strings. Where Pascal's fixed-length string would truncate
  (`String8` names), truncate explicitly.
- **Variant records** have all variant fields present.

## VAR parameters

- A `VAR` parameter that is only an **output** becomes the return value. Several outputs →
  return an object whose keys are the lowerCamel Pascal parameter names (or a tuple for
  2 obvious values). A function result plus outputs → object with `result` plus the outputs.
- A `VAR` parameter of **array / set / mutable record** type that is modified in place stays
  a parameter and is mutated in place (document it).
- A `VAR` parameter of **scalar or immutable** type that is both read and written
  (in/out) is passed as an argument *and* returned.
- Many Pascal procedures take `VAR` only for speed. If the body never writes it, it is a
  plain input.
- Above each function put a JSDoc with the original Pascal signature when it differs in shape.

## Arithmetic

- `DIV` → `div(a,b)`; `MOD` → `mod(a,b)`; `Round` → `round()` (halves away from zero);
  `Trunc` → `trunc()`. Never `Math.round`. Keep Round-vs-Trunc exactly as in each call site.
- `Random(n)` → `random(n)`, `Random` → `randomReal()`, `Rnd`, `RndVar` from `int.ts`.
  **Never** `Math.random()`. Keep the number and order of random draws identical
  (remember Pascal evaluates both operands of `AND`/`OR` unless short-circuit is on —
  the original was compiled with short-circuit evaluation, i.e. like JS `&&`/`||`).
- Integer overflow of 16-bit `Integer`/`Word`/`Byte` is not emulated. If a spot clearly
  *relies* on wrap-around or would overflow in normal play, add a `// PASCAL-OVERFLOW:` note.
- Where the Pascal stores into a subrange field (`Resources`, `Index`) it is the
  Pascal code's job to clamp (e.g. with `ThgLmt`); do not add clamps that are not there.

## State

- All persistent state is in `G` (`state.ts`): `G.universe.planet[i]`, `G.sector[x][y]`,
  `G.setOfActiveFleets`, `G.year`, `G.player`, `G.news[emp]`, `G.npeData[emp]`, …
  Import `G` and use it directly (`import { G } from './state'`); it is a live binding.
  Never cache `G` or parts of it in module-level variables.
- A unit-level Pascal `VAR`/typed constant that holds *game* state which must survive
  save/load goes in `G.ext['<module>']` (define an interface and an accessor in your
  module that lazily creates it). Purely transient working state may be module-local.
- Arrays stored in `G` must be dense (no holes).

## Screen, keyboard, files

The engine does no I/O. Engine units that mix logic with screen output: translate the
logic; replace progress output with `hooks.status(...)`; leave real interaction to the
UI layer (the UI passes choices in as parameters, or the function is split in two).
File loading becomes "take the file's text as a string".

## Bugs and dead code

- Do not fix original bugs silently. Port the behaviour and mark it
  `// PASCAL-BUG: <what and why>`. Exception: something that would crash or corrupt
  memory in JS (out-of-range array writes, infinite loops on impossible input) gets a
  minimal guard, marked `// PORT-GUARD: <why>`.
- Code inside Pascal comments (`(* ... *)`, `{ ... }`) is dead: do not port it.
- Keep the original's helpful comments (condensed), and keep procedure order roughly as
  in the Pascal file so the two can be read side by side.

## Quality bar

`npx tsc --noEmit` must pass for the files you write. No `any` unless unavoidable.
No `// @ts-ignore`. Do not leave TODOs for logic that exists in the Pascal: translate it all.
