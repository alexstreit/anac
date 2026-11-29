/**
 * Scenario text database: world background flavour text and numbered texts
 * stored in the scenario (.SCN) file.
 *
 * Translated from SCENA.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The original re-opens the scenario file (SceDirect + ScenaFilename) on disk
 * every time it needs a text. The port keeps the whole scenario file text in
 * the game state, in `G.ext['scena']`, so that it survives save/load and no
 * file access is needed. newgame.ts stores it there when a game is started
 * (see startNewGame). Read it with a `TextInput` (dfa.ts) using readLn/eof,
 * which reproduces the Pascal ReadLn/EoF the unit is written with.
 *
 * File format used by this unit (inside BEGINDESCRIPTION..ENDDESCRIPTION):
 *
 *     WorldBackgroundIndex
 *     <t>:<i> [E:<empires>|A:<empires>|O ...] <textNumber>     ; one entry per line
 *     EndIndex
 *     TEXT <n>
 *     ...lines, may contain [C<t>:<i>] (coordinates) and [N<t>:<i>] (name)...
 *     ENDTEXT
 *
 * where <t>:<i> is ObjectTypes ordinal : index, and the conditions mean
 * E: owned by one of the empires (not on conquest), A: owned by one of the
 * empires on conquest, O: owned by the viewing player (not on conquest);
 * <empires> is a comma list of empire ordinals or ALL.
 */
import { TextInput } from './dfa';
import { sameID, sameXY } from './misc';
import { LongFormat, getCoord, getCoordName, getStatus, objectName } from './primintr';
import { G } from './state';
import { Empire, Empire1, EmptyQuadrant, IDNumber, Indep, Limbo, ObjectTypes, TextStructure, id } from './types';

/** Persistent state of this module: `G.ext['scena']`. */
export interface ScenaExt {
  /**
   * The complete text of the scenario file the current game was created from
   * ('' if none). Replaces the Pascal file `AddDefaultPath(SceDirect, ScenaFilename)`.
   */
  text: string;
}

/** Accessor for `G.ext['scena']`; lazily creates it (with empty text). */
export function scenaExt(): ScenaExt {
  let e = G.ext['scena'] as ScenaExt | undefined;
  if (!e) {
    e = { text: '' };
    G.ext['scena'] = e;
  }
  return e;
}

/**
 * Port helper (no Pascal counterpart): remember `text` as the scenario file of
 * the current game. Called by newgame.ts after the scenario has been loaded.
 */
export function setScenaText(text: string): void {
  scenaExt().text = text;
}

/* ------------------------------------------------------------ private parts */

/** Pascal `ParmArray = ARRAY [1..10] OF String32` (1-based; index 0 unused). */
type ParmArray = string[];

/** Capacities of the Pascal string types used here. */
const LineStrMax = 80;
const String32Max = 32;
const String8Max = 8;

/** STRG.AllUpCase: 'a'..'z' → 'A'..'Z', everything else untouched. */
function allUpCase(s: string): string {
  return s.replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** Pascal `Pos(sub, s)`: 1-based position, 0 if absent. */
function pos(sub: string, s: string): number {
  return s.indexOf(sub) + 1;
}

/** Pascal `Copy(s, index, count)` (1-based; index < 1 is taken as 1, count <= 0 gives ''). */
function copy(s: string, index: number, count: number): string {
  if (count <= 0) return '';
  if (index < 1) index = 1;
  return s.substr(index - 1, count);
}

/** Pascal `ReadLn(F, Line)` with `Line: LineStr`: the line, cut to 80 characters. */
function readLine(f: TextInput): string {
  return f.readLn().slice(0, LineStrMax);
}

/**
 * Turbo Pascal `Val(S, V: Word, Code)`: the value, or null when Code <> 0.
 * (Val parses a LongInt; storing into the Word keeps the low 16 bits.)
 */
function valWord(s: string): number | null {
  const m = /^ *([+-]?)(?:(\d+)|\$([0-9A-Fa-f]+))$/.exec(s);
  if (!m) return null;
  let v: number;
  if (m[2] !== undefined) {
    v = Number(m[2]);
    if (m[1] === '-') v = -v;
    if (v < -2147483648 || v > 2147483647) return null;
  } else {
    v = parseInt(m[3], 16);
    if (v > 0xffffffff) return null;
    if (m[1] === '-') v = -v;
  }
  return v & 0xffff;
}

/**
 * Pascal: PROCEDURE FindLine(VAR ScenaFile: TEXT; LineToFind: LineStr; VAR Error: Word);
 *
 * Starts at the current file position and searches line by line for any
 * occurrence of `lineToFind` (case is ignored). Leaves the position at the
 * line AFTER the found line. Error → return value: true = found (Error=0),
 * false = end of file reached (Error=100).
 *
 * PASCAL-BUG (kept): the test is "contains", so looking for 'TEXT 1' also
 * stops at a line 'TEXT 10' (or at any text line containing it) if that comes first.
 */
function findLine(scenaFile: TextInput, lineToFind: string): boolean {
  let found = false;
  lineToFind = allUpCase(lineToFind);
  while (!found && !scenaFile.eof()) {
    const testLine = allUpCase(readLine(scenaFile));
    if (pos(lineToFind, testLine) !== 0) found = true;
  }
  return found;
}

const SplitWhiteSpace: ReadonlySet<string> = new Set(['\t', '\n', '\r', ' ']);

/**
 * Pascal: PROCEDURE SplitLine(Line: LineStr; VAR NoOfParms: Word; VAR Parm: ParmArray);
 *
 * Splits `line` (up to a ';' comment) into blank-separated parameters.
 * Outputs → returned. noOfParms is 1 even for an empty line (parm[1] = '').
 */
function splitLine(line: string): { noOfParms: number; parm: ParmArray } {
  let noOfParms = 1;
  const parm: ParmArray = [];
  for (let k = 0; k <= 10; k++) parm.push('');

  // Strip leading and trailing spaces
  let start = 1;
  let finish = line.length;
  const comment = pos(';', line);
  if (comment > 0) finish = comment - 1;

  // PORT-GUARD: on a blank line the Pascal loops run off the string (stale
  // bytes after its end; the length byte Line[0]; Finish wrapping below 0).
  // The port stops at the ends of the string, which gives "no parameters".
  while (start <= line.length && SplitWhiteSpace.has(line[start - 1])) start++;
  while (finish >= 1 && SplitWhiteSpace.has(line[finish - 1])) finish--;

  // ASSUME: First character is NOT white space
  let textReady = false; // uninitialised in the Pascal; harmless given the assumption above
  for (let i = start; i <= finish; i++) {
    if (SplitWhiteSpace.has(line[i - 1])) {
      if (textReady) {
        noOfParms++;
        // PORT-GUARD: more than 10 parameters overruns the Pascal array; the port's array just grows.
        if (noOfParms >= parm.length) parm.push('');
        textReady = false;
      }
    } else {
      if (parm[noOfParms].length < String32Max) parm[noOfParms] += line[i - 1];
      textReady = true;
    }
  }
  return { noOfParms, parm };
}

/**
 * Pascal: PROCEDURE IDMatch(IDStr: String32; VAR ID: IDNumber);
 *
 * Converts a string of the format t:i (type:index) to an ID. Example: 2:6 is
 * planet no. 6. EmptyQuadrant if the string is malformed. ID → returned.
 */
function idMatch(idStr: string): IDNumber {
  idStr = idStr.slice(0, String32Max);
  const colPos = pos(':', idStr);
  const a = valWord(copy(idStr, 1, colPos - 1));
  if (a !== null) {
    const b = valWord(copy(idStr, colPos + 1, 32));
    if (b !== null) {
      // ObjTyp is one byte. (An ordinal beyond ArtOBJ is not a valid object type;
      // the primintr accessors treat it like any non-object: Limbo / Indep.)
      return id((a & 0xff) as ObjectTypes, b);
    }
  }
  return EmptyQuadrant;
}

/**
 * Pascal: PROCEDURE InterpretSet(Parm: String32; VAR Numbers: ByteSet);
 *
 * '1,2,5' → [1,2,5]. Elements that are not numbers 0..255 are ignored.
 * Numbers → returned (fresh set).
 */
function interpretSet(parm: string): Set<number> {
  let numStr = ''; // String8
  const numbers = new Set<number>();
  const flush = (): void => {
    const num = valWord(numStr);
    if (num !== null && num >= 0 && num <= 255) numbers.add(num);
    numStr = '';
  };
  for (let i = 1; i <= parm.length; i++) {
    if (parm[i - 1] === ',' && numStr !== '') flush();
    else if (numStr.length < String8Max) numStr += parm[i - 1];
  }
  if (numStr !== '') flush();
  return numbers;
}

/**
 * Pascal: FUNCTION SatisfiesConditions(Player: Empire; Conquer: Boolean; ID: IDNumber;
 *                                      VAR Parm: ParmArray; First,Last: Word): Boolean;
 *
 * True if all the conditions parm[first..last] hold (parm is only read):
 *   E:<empires>  the world belongs to one of the empires, and this is not a conquest;
 *   A:<empires>  the world belongs to one of the empires, and this IS a conquest;
 *   O            (v2.0) the world belongs to `player`, and this is not a conquest.
 * Anything else is ignored.
 */
function satisfiesConditions(
  player: Empire,
  conquer: boolean,
  objID: IDNumber,
  parm: ParmArray,
  first: number,
  last: number,
): boolean {
  /** 'E:1,2' / 'A:ALL' → set of empires (Empires → returned). */
  function buildEmpireSet(p: string): Set<Empire> {
    p = copy(p, 3, 32);
    const numbers = interpretSet(p);
    let empires = new Set<Empire>();
    p = allUpCase(p);
    for (let emp = Empire1; emp <= Indep; emp++) if (numbers.has(emp)) empires.add(emp);
    if (p === 'ALL') {
      empires = new Set<Empire>();
      for (let emp = Empire1; emp <= Indep; emp++) empires.add(emp);
    }
    return empires;
  }

  let empires: Set<Empire>;
  let temp = true;
  for (let i = first; i <= last; i++) {
    switch (parm[i][0]) {
      case 'E':
        empires = buildEmpireSet(parm[i]);
        if (conquer || !empires.has(getStatus(objID))) temp = false;
        break;
      case 'A':
        empires = buildEmpireSet(parm[i]);
        if (!conquer || !empires.has(getStatus(objID))) temp = false;
        break;
      case 'O':
        if (conquer || !(player === getStatus(objID))) temp = false;
        break;
      default:
        break;
    }
  }
  return temp;
}

/**
 * Pascal: PROCEDURE DisplayText(VAR ScenaFile: TEXT; TextNumber,x,y,Col: Word);
 *
 * Finds `TEXT <textNumber>` searching FORWARD from the current file position
 * (the index always precedes the texts) and returns its lines with the
 * [C..]/[N..] references expanded. x,y,Col dropped: the lines are returned
 * instead of written. [] if the text is not found.
 *
 * As in the Pascal, the first line after the TEXT line is always produced,
 * even if it is the ENDTEXT line (an empty text block shows 'ENDTEXT').
 */
function displayText(scenaFile: TextInput, textNumber: number): string[] {
  const out: string[] = [];

  /** Expands every [C<t>:<i>] and [N<t>:<i>] of the line (Line is in/out → returned). */
  function parseLine(line: string): string {
    /** Pascal Insert(src, line, index) into a LineStr. */
    const insert = (src: string, index: number): void => {
      line = (line.slice(0, index - 1) + src + line.slice(index - 1)).slice(0, LineStrMax);
    };

    let openB = pos('[', line);
    let closeB = pos(']', line);

    while (openB + closeB > 0) {
      // PORT-GUARD: an unmatched '[' or ']' makes the Pascal loop for ever
      // (nothing is deleted, so the same bracket is found again); the port
      // leaves the rest of the line as it is.
      if (openB === 0 || closeB < openB) break;

      const oldStr = copy(line, openB, closeB - openB + 1).slice(0, String32Max);
      line = line.slice(0, openB - 1) + line.slice(openB - 1 + oldStr.length); // Delete
      if (oldStr[1] === 'C') {
        const objID = idMatch(copy(oldStr, 3, oldStr.length - 3));
        const coord = getCoord(objID);
        // v2.0: nothing is shown for an object that is nowhere (void coordinates).
        if (!sameXY(coord, Limbo)) insert(getCoordName(coord), openB);
        else insert('     ', openB);
      }
      if (oldStr[1] === 'N') {
        const objID = idMatch(copy(oldStr, 3, oldStr.length - 3));
        const coord = getCoord(objID);
        if (!sameXY(coord, Limbo)) {
          // PASCAL-BUG (kept): this is the GLOBAL Environ.Player, not the Player
          // parameter of DisplayBackground (DisplayText has no such parameter).
          insert(objectName(G.player, objID, LongFormat).slice(0, String32Max), openB);
        } else insert('     ', openB);
      }
      openB = pos('[', line);
      closeB = pos(']', line);
    }
    return line;
  }

  if (findLine(scenaFile, 'TEXT ' + String(textNumber))) {
    let line = readLine(scenaFile);
    do {
      line = parseLine(line);
      out.push(line);
      // PORT-GUARD: without an ENDTEXT line the Pascal never stops (ReadLn at
      // end of file keeps returning ''); the port stops at the end of the file.
      if (scenaFile.eof()) break;
      line = readLine(scenaFile);
    } while (!(pos('ENDTEXT', line) !== 0));
  }
  return out;
}

/* ------------------------------------------------------------------ interface */

/**
 * Pascal: PROCEDURE DisplayBackground(Player: Empire; WorldID: IDNumber; x,y,Col: Word;
 *                                     Conquer: Boolean; VAR Found: Boolean);
 *
 * Looks `worldID` up in the scenario's WorldBackgroundIndex; the first entry
 * whose conditions hold for (`player`, `conquer`) selects a TEXT block, whose
 * lines (with [C..]/[N..] references expanded) are the world's background.
 *
 * Mapping:
 *  - x, y, Col (screen position and colour) are DROPPED: instead of writing
 *    the lines at (x,y), (x,y+1), … the function returns them in `lines`
 *    (in order, one per screen row) and the UI draws them.
 *  - Found is output only → `found` (false, with `lines` empty, when the
 *    scenario has no text, no index, or no matching entry).
 *  - Reads scenaExt().text; does not modify any state and draws no random numbers.
 *
 * PASCAL-BUG to preserve: the [N..] object-name expansion uses the GLOBAL
 * Environ.Player (G.player), not the `player` parameter (ATTCOMM calls this
 * with a dummy empire).
 */
export function displayBackground(
  player: Empire,
  worldID: IDNumber,
  conquer: boolean,
): { found: boolean; lines: string[] } {
  let found = false;
  let lines: string[] = [];

  const text = scenaExt().text;
  // Pascal: Reset fails (IOResult<>0) when there is no scenario file.
  if (text === '') return { found, lines };
  const scenaFile = new TextInput(text);

  if (findLine(scenaFile, 'WORLDBACKGROUNDINDEX')) {
    // ASSERT: WorldBackgroundIndex found.
    let indexEntry: string;
    do {
      // PORT-GUARD: without an ENDINDEX line the Pascal never stops; the port
      // gives up at the end of the file.
      const atEnd = scenaFile.eof();
      indexEntry = allUpCase(readLine(scenaFile));

      const { noOfParms, parm } = splitLine(indexEntry);
      const tempID = idMatch(parm[1]);
      if (sameID(tempID, worldID)) {
        if (satisfiesConditions(player, conquer, worldID, parm, 2, noOfParms - 1)) {
          // ASSERT: Entry found.
          const textNumber = valWord(parm[noOfParms]);
          if (textNumber !== null) {
            // ASSERT: TextNumber found.
            lines = displayText(scenaFile, textNumber);
            found = true;
          }
        }
      }
      if (atEnd) break;
    } while (!(pos('ENDINDEX', indexEntry) !== 0 || found));
  }

  return { found, lines };
}

/**
 * Pascal: PROCEDURE LoadScenaText(TextNum: Word; VAR Txt: TextStructure);
 *
 * Returns the lines of scenario text block `TEXT <textNum>` (up to but not
 * including the ENDTEXT line), unexpanded.
 *
 * VAR mapping: the only caller passes a freshly initialised empty Txt, so Txt
 * is treated as output only → RETURN VALUE (a fresh array; [] if the scenario
 * text is empty or the block is not found).
 * Reads scenaExt().text, searching from the start of the file.
 */
export function loadScenaText(textNum: number): TextStructure {
  const txt: TextStructure = [];

  const text = scenaExt().text;
  if (text === '') return txt;
  const scenaFile = new TextInput(text);

  if (findLine(scenaFile, 'TEXT ' + String(textNum))) {
    let line: string;
    do {
      // PORT-GUARD: without an ENDTEXT line the Pascal never stops; the port
      // stops at the end of the file.
      if (scenaFile.eof()) break;
      line = readLine(scenaFile);
      // As in the Pascal: a line that merely CONTAINS 'ENDTEXT' ends the text
      // but is itself still stored unless it is exactly 'ENDTEXT'.
      if (line !== 'ENDTEXT') txt.push(line);
    } while (!(pos('ENDTEXT', line) !== 0));
  }
  return txt;
}
