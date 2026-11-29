/**
 * New games: the scenario (.SCN) interpreter.
 *
 * Translated from NEWGAME.PAS. API STUB: signatures are final, bodies are not yet translated.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The original is interactive: StartNewGame shows a menu of the *.SCN files,
 * LoadScenario shows the scenario's introduction pages, asks how many people
 * play, asks each player's empire name / sex / password (InputEmpireName) and
 * only then interprets the scenario commands. The port splits this in two
 * non-interactive steps; the UI does all the asking in between:
 *
 *   1. readScenarioHeader(text)  → ScenarioHeader   (pure: for the scenario
 *      menu, the introduction pages and the "how many players" prompt)
 *   2. startNewGame(text, scenaFilename, setup) / loadScenario(text, setup)
 *      → ScenarioResult          (builds the universe in G)
 *
 * The scenario file is passed as its text; read it through `TextInput`
 * (dfa.ts), which reproduces the mixed token / ReadLn access of the original.
 *
 * Scenario file layout (for reference):
 *   line 1            ANACREON <version>          (version at columns 10-11)
 *   tokens            "Title" seed minPlayers maxPlayers sizeOfGalaxy
 *                     noOfPlanets difficulty minLength maxLength firstYear
 *   BEGINTEXT … [NEWPAGE …] ENDTEXT               introduction pages
 *   commands          DEFINEZONE, DEFINEXY, CLASSTABLE, TECHTABLE,
 *                     SETTRILLUMRESERVES, CREATEPLAYEREMPIRE, CREATENPEMPIRE,
 *                     RANDOMIZEPLAYERS, CREATEWORLD, CREATERANDOMWORLDS,
 *                     CREATESTARBASE, CREATESTARGATE, CREATENEBULA,
 *                     CREATERANDOMNEBULA, CREATESRMS, REPORT, PAUSE,
 *                     DEBUGSCENARIO, BEGINDESCRIPTION…ENDDESCRIPTION (skipped
 *                     here; used by scena.ts), ENDSCENARIO
 *
 * Dead code not to port: everything inside (* … *) — artifacts, transactions,
 * the code compiler, victory conditions; and the {$IFDEF Demo} checksum.
 */
import { G } from './state';
import { div, greaterInt, randomize, rnd, rndVar, round, tbl, trunc } from './int';
import {
  CargoArray, DefnsArray, Empire, Empire1, Empire8, EmptyQuadrant, IDNumber, Indep, Limbo,
  MaxNoOfPlanets, MaxNoOfStarbases, NebulaTypes, SetOfEmpireModifiers, SetOfSpecialConditions,
  ShipArray, StarbaseTypes, StargateTypes, TechLevel, TechnologySet, TechnologyTypes, WorldClass,
  WorldTypes, XYCoord,
  AmbCls, ArtCls, EthCls, TerCls, VlcCls, PreTchLvl, GteTchLvl,
  BseTyp, CapTyp, IndTyp, OutTyp, CentralEMD,
  LAM, def, GDM, ion, fgt, hkr, jmp, jtn, pen, ssp, trn, men, nnj, amb, che, met, sup, tri,
  cmm, frt, out, Pln, Base, Gate, Void, Nebula, DenseNebula,
  id, xy, newResArray,
} from './types';
import { BasePop, MinTechForClass, TechDev, TriResByClass } from './datacnst';
import { inGalaxy, thgLmt } from './misc';
import { TextInput, dfa1NextToken } from './dfa';
import {
  createEmpire, empireActive, enemyMine, getCoord, getNebula, getObject, putCargo, putDefns, putIndus,
  putMine, putNebula, putShips, putTrillumReserves, setCapital, setClass, setEfficiency, setPopulation,
  setSpecial, setStatus, setTech, setTerraformTarget, setType,
} from './primintr';
import {
  createPlanet, createStarbase, createStargate, getOptimumIndus, nextStargateSlot, scout,
} from './intrface';
import { NPEmpireTypes } from './npetypes';
import { initializeNPE } from './npe';
import { initializeUniverse } from './loadsave';
import { setScenaText } from './scena';

/* -------------------------------------------------------------------- types */

/** ARRAY [Empire] OF String32, indexed Empire1..Indep. '' = not filled in. */
export type EmpireNameArray = string[];
/** ARRAY [Empire] OF Boolean, indexed Empire1..Indep. true = empress. */
export type SexArray = boolean[];

/** An EmpireNameArray of empty strings (Pascal FillChar(a,SizeOf(a),0)). */
export function newEmpireNameArray(): EmpireNameArray {
  const a: EmpireNameArray = [];
  for (let e: Empire = Empire1; e <= Indep; e++) a.push('');
  return a;
}

/** A SexArray of False. */
export function newSexArray(): SexArray {
  const a: SexArray = [];
  for (let e: Empire = Empire1; e <= Indep; e++) a.push(false);
  return a;
}

/* ---------------------------------------------------------------- constants */

export const NoOfRndNames = 59;

/**
 * Pre-defined empire names, [1..NoOfRndNames] (index 0 unused).
 * (IMPLEMENTATION-level in Pascal; exported because the UI's "suggestions"
 * menu of InputEmpireName lists them.)
 */
export const RndEmpireName: string[] = tbl(1, [
  'Aaraavon', 'Antramis', 'Azores',
  'Bok', 'Brekandi', 'Byzantium',
  "Cal'Dulmas", 'Cerberon', 'Chulron',
  'Dol Parem', 'Doramis', 'Drii',
  'Earon', 'Entares', 'Esperance',
  'Fahron', 'First Sun', 'Freberon',
  'Geldtried', 'Gen-Tarem', 'Ghaza',
  'Haar', 'Hasarem', 'Highguard', 'Horace',
  'Iileron', 'Illissia',
  'Jamin', 'Jasper', 'Jool Den',
  'Kandii', 'Kendrezani',
  'Lazarus', 'Lililth',
  'Moorline', 'Mu', 'Mutara',
  'Ny', "N'zares",
  'Occem', 'Ovaris',
  'Palanhoth', 'Pell', 'Pharo',
  'Quezelquan',
  'Rho Kandii', 'Rosseri',
  'Sarlok', 'Sol-Terra',
  'Terminus', 'Terra', 'Trantor',
  'Ultarion',
  'Vex', 'Vlandis',
  'Whorl',
  'Xi',
  'Yew', 'Yolandis',
]);

/**
 * Difficulty names, indexed by ScenarioHeader.difficulty (0..3), padded to 14
 * columns exactly as in GetScenarios (trim for other uses).
 */
export const DiffStr: string[] = [
  'Beginner      ',
  'Intermediate  ',
  'Advanced      ',
  'Expert        ',
];

const MaxNoOfXYPoints = 25;
/** ZoneArray = ARRAY [1..20] OF ZoneRecord */
const MaxNoOfZones = 20;

/* ------------------------------------------------------------ private types */

/** [1..100] OF WorldClass (index 0 unused). */
type ClassArray = WorldClass[];
/** [1..100] OF TechLevel (index 0 unused). */
type TechArray = TechLevel[];

interface ZoneRecord {
  x1: number; y1: number; x2: number; y2: number;
}
/** [1..20] (index 0 unused). */
type ZoneArray = ZoneRecord[];

interface XYPointRecord {
  name: string; // String8
  xy: XYCoord;
}
/** [1..MaxNoOfXYPoints] (index 0 unused). */
type XYPointArray = XYPointRecord[];

/**
 * The unit-level variables ScenarioError, DebugScena and ScenaVersion, the
 * open scenario file, and everything the original WriteLn'd. Purely transient
 * working state of one readScenarioHeader / loadScenario call.
 */
interface ScenaCtx {
  sf: TextInput;
  scenarioError: boolean;
  debugScena: boolean;
  scenaVersion: number;
  errors: string[];
  errorLine: number | null;
  reports: string[];
  output: string[];
}

function newScenaCtx(text: string): ScenaCtx {
  return {
    sf: new TextInput(text),
    scenarioError: false, debugScena: false, scenaVersion: 0,
    errors: [], errorLine: null, reports: [], output: [],
  };
}

/* ------------------------------------------- Turbo Pascal string primitives */

/** Pascal UpCase(Ch): only 'a'..'z' are changed. */
function upCase(ch: string): string {
  return ch >= 'a' && ch <= 'z' ? String.fromCharCode(ch.charCodeAt(0) - 32) : ch;
}

/** STRG.PAS AllUpCase: only 'a'..'z' are changed. */
function allUpCase(strg: string): string {
  let r = '';
  for (let i = 0; i < strg.length; i++) r += upCase(strg[i]);
  return r;
}

/** Pascal Pos(sub, s): 1-based position, 0 if not found. */
function pos(sub: string, s: string): number {
  return s.indexOf(sub) + 1;
}

/** Pascal Copy(s, index, count): 1-based; '' when count <= 0 or index is past the end. */
function copy(s: string, index: number, count: number): string {
  if (count <= 0) return '';
  if (index < 1) index = 1;
  return s.substring(index - 1, index - 1 + count);
}

/** STRG.PAS AdjustString: truncate or pad with spaces to exactly `len` characters. */
function adjustString(word: string, len: number): string {
  return word.length >= len ? word.slice(0, len) : word.padEnd(len, ' ');
}

/**
 * Pascal Val(s, v, code) for an integer variable: optional leading blanks, an
 * optional sign, then decimal digits (or '$' and hex digits); nothing may
 * follow. `error` corresponds to code <> 0; `value` is then 0.
 * (16-bit wrap-around of values outside -32768..32767 is not emulated.)
 */
function val(s: string): { value: number; error: boolean } {
  const m = /^ *([+-]?)(?:(\d+)|\$([0-9A-Fa-f]+))$/.exec(s);
  if (!m) return { value: 0, error: true };
  const v = m[2] !== undefined ? parseInt(m[2], 10) : parseInt(m[3], 16);
  return { value: m[1] === '-' ? -v : v, error: false };
}

/* ------------------------------------------------------- scenario primitives */

/** Pascal: PROCEDURE ScenaError(Line: LineStr); — WriteLn(Line); ScenarioError:=True. */
function scenaError(ctx: ScenaCtx, line: string): void {
  line = line.slice(0, 80); // LineStr
  ctx.output.push(line);
  ctx.errors.push(line);
  if (ctx.errorLine === null) ctx.errorLine = ctx.sf.lineNumber();
  ctx.scenarioError = true;
}

/** WriteLn to the "Please wait while the universe is created..." window. */
function writeLn(ctx: ScenaCtx, line: string): void {
  ctx.output.push(line);
}

/**
 * Pascal: FUNCTION NextInteger(VAR SF: Text): Integer;
 *
 * PASCAL-BUG: on a bad token or an illegal number the function result is left
 * undefined (whatever was in the result register); the port returns 0.
 */
function nextInteger(ctx: ScenaCtx): number {
  const t = dfa1NextToken(ctx.sf);
  const token = t.result;
  if (t.error) {
    scenaError(ctx, 'ERROR: Bad token "' + token + '"');
    return 0;
  }
  const v = val(token);
  if (!v.error) return v.value;
  scenaError(ctx, 'ERROR: Illegal number format "' + token + '"');
  return 0;
}

/* ------------------------------------------------------------------ header */

/**
 * Everything the UI needs to know about a scenario BEFORE asking the user
 * anything. Produced by readScenarioHeader; covers what GetScenarios reads for
 * the scenario menu and what LoadScenario / ScenarioIntroduction read up to
 * the point where the original starts prompting.
 */
export interface ScenarioHeader {
  /**
   * True if the first line starts with 'ANACREON' (GetScenarios:
   * `Copy(Ana,1,8)='ANACREON'`, case-sensitive). Files for which this is
   * false are not listed by the original and must not be loaded.
   */
  valid: boolean;
  /** The first line of the file, e.g. 'ANACREON 10' (LoadScenario: `ReadLn(ScenaFile,Vers)`). */
  versionLine: string;
  /**
   * Scenario format version (LoadScenario: `Val(Copy(Vers,10,2),ScenaVersion,Dummy)`);
   * 0 if not a number. Affects parsing: >=12 has trillum reserves and empire
   * modifier lists, >=14 has the terraformed world class.
   */
  scenaVersion: number;
  /** Scenario title: the first token (LoadScenario `Title`; window title and menu name). */
  title: string;
  /** Random seed token (`Seed`): 0 = Randomize, otherwise RandSeed := seed. */
  seed: number;
  /** Minimum number of human players (`MinPlay`). */
  minPlayers: number;
  /** Maximum number of human players (`MaxPlay`). */
  maxPlayers: number;
  /**
   * True when the original does NOT ask "How many players (min-max) ?" but
   * shows "This is a scenario for <min> player(s)" (ScenarioIntroduction:
   * `IF MinPlay<MaxPlay THEN GetNoOfPlayers ELSE NoChoice`), i.e.
   * minPlayers >= maxPlayers. The game is then for exactly minPlayers.
   */
  playersFixed: boolean;
  /** Galaxy is sizeOfGalaxy x sizeOfGalaxy sectors (`SoG`). */
  sizeOfGalaxy: number;
  /** Number of planets (`NoP`). */
  noOfPlanets: number;
  /** Difficulty 0..3 (`Diff`), index into DiffStr. */
  difficulty: number;
  /** Suggested minimum game length in years (`MinLen`). */
  minLength: number;
  /** Suggested maximum game length in years (`MaxLen`); 0 = open-ended ("<min>+ years"). */
  maxLength: number;
  /** Starting year (`FirstYear`). */
  firstYear: number;
  /**
   * The introduction text between BEGINTEXT and ENDTEXT, split into screen
   * pages at lines containing 'NEWPAGE' (ScenarioIntroduction/ReadPage; the
   * NEWPAGE/ENDTEXT lines themselves are not included; both keywords are
   * matched case-sensitively anywhere in the line, as in Pascal).
   * introPages[p][i] is line i+1 of page p+1, to be drawn at row i+1.
   * The original shows each page but the last followed by "Press any key to
   * continue..."; the LAST page stays on screen and the player-count prompt
   * is written under it (so the last page is often empty, when the text ends
   * with NEWPAGE directly before ENDTEXT). There is always at least one page.
   */
  introPages: string[][];
  /**
   * null if the header was read without problems; otherwise the first problem
   * (bad token / 'ERROR: Illegal number format "…"' from NextInteger, or a
   * port-level message when BEGINTEXT/ENDTEXT is missing — where the Pascal
   * would loop forever). The numeric fields that could not be read are 0.
   */
  error: string | null;
  /** 1-based line number in the file at which `error` was detected; null if no error. */
  errorLine: number | null;
}

/**
 * Port API (from LoadScenario's header reading, ScenarioIntroduction/ReadPage
 * and GetScenarios).
 *
 * Reads the header of the scenario file `text`: version line, title, the nine
 * numbers, and the introduction pages. PURE: does not touch G, does not draw
 * random numbers, never throws on malformed input (reports through
 * `valid` / `error`).
 */
export function readScenarioHeader(text: string): ScenarioHeader {
  return parseHeader(newScenaCtx(text));
}

/**
 * The header-reading part of LoadScenario plus ScenarioIntroduction/ReadPage
 * (without the prompts). Leaves ctx.sf just after the ENDTEXT line and sets
 * ctx.scenaVersion. Problems are raised with scenaError (the original prints
 * them and then resets ScenarioError before interpreting the commands; the
 * port reports the first one in header.error and loadScenario refuses to go on).
 */
function parseHeader(ctx: ScenaCtx): ScenarioHeader {
  const sf = ctx.sf;
  const header: ScenarioHeader = {
    valid: false, versionLine: '', scenaVersion: 0, title: '', seed: 0,
    minPlayers: 0, maxPlayers: 0, playersFixed: true, sizeOfGalaxy: 0, noOfPlanets: 0,
    difficulty: 0, minLength: 0, maxLength: 0, firstYear: 0,
    introPages: [[]], error: null, errorLine: null,
  };
  const finish = (): ScenarioHeader => {
    if (ctx.errors.length > 0) {
      header.error = ctx.errors[0];
      header.errorLine = ctx.errorLine;
    }
    return header;
  };

  // ReadLn(ScenaFile,Vers); Val(Copy(Vers,10,2),ScenaVersion,Dummy);
  const vers = sf.readLn().slice(0, 64); // String64
  header.versionLine = vers;
  header.valid = copy(vers, 1, 8) === 'ANACREON';
  ctx.scenaVersion = val(copy(vers, 10, 2)).value;
  header.scenaVersion = ctx.scenaVersion;
  if (!header.valid) {
    // Port-level: GetScenarios does not list such a file.
    scenaError(ctx, 'ERROR: Not an Anacreon scenario file.');
    return finish();
  }

  const t = dfa1NextToken(sf);
  header.title = t.result.slice(0, 64); // String64
  // The original ignores BadToken here; the port reports it (the numbers that follow fail too).
  if (t.error) scenaError(ctx, 'ERROR: Bad token "' + t.result + '"');
  header.seed = nextInteger(ctx);
  header.minPlayers = nextInteger(ctx);
  header.maxPlayers = nextInteger(ctx);
  header.sizeOfGalaxy = nextInteger(ctx);
  header.noOfPlanets = nextInteger(ctx);
  header.difficulty = nextInteger(ctx);
  header.minLength = nextInteger(ctx);
  header.maxLength = nextInteger(ctx);
  header.firstYear = nextInteger(ctx);
  // ScenarioIntroduction: IF MinPlay<MaxPlay THEN GetNoOfPlayers ELSE NoChoice
  header.playersFixed = !(header.minPlayers < header.maxPlayers);

  // ScenarioIntroduction: skip to BEGINTEXT.
  for (;;) {
    const tok = dfa1NextToken(sf);
    if (allUpCase(tok.result) === 'BEGINTEXT') break;
    if (tok.error && sf.eof()) {
      // PORT-GUARD: the original loops forever when there is no BEGINTEXT.
      scenaError(ctx, 'ERROR: BeginText not found.');
      return finish();
    }
  }
  sf.readLn();

  // ReadPage, repeated until ENDTEXT. (The original keeps a page in
  // Line: ARRAY [1..25]; a longer page overruns it. Not emulated.)
  const pages: string[][] = [];
  let endText = false;
  do {
    const page: string[] = [];
    let line: string;
    for (;;) {
      if (sf.eof()) {
        // PORT-GUARD: the original loops forever when there is no ENDTEXT.
        pages.push(page);
        header.introPages = pages;
        scenaError(ctx, 'ERROR: EndText not found.');
        return finish();
      }
      line = sf.readLn().slice(0, 80); // LineStr
      if (pos('ENDTEXT', line) !== 0 || pos('NEWPAGE', line) !== 0) break;
      page.push(line);
    }
    endText = pos('ENDTEXT', line) !== 0;
    pages.push(page);
  } while (!endText);
  header.introPages = pages;

  return finish();
}

/**
 * Port API (from GetScenarios): the scenario's line in the "Please select a
 * scenario" menu, under the heading
 * 'Name                 Difficulty      Players    Duration':
 * title adjusted to 23 columns, ' ', DiffStr[difficulty], '<min>[-<max>]
 * Player[s]' adjusted to 11 columns, ' ', '<min>+ years' or '<min>-<max> years'.
 */
export function scenarioMenuLine(header: ScenarioHeader): string {
  const title = adjustString(header.title.slice(0, 32), 23); // Title: String32
  let minStr = String(header.minPlayers);
  let maxStr = String(header.maxPlayers);
  let temp: string;
  if (header.minPlayers === header.maxPlayers) temp = minStr + ' Player';
  else temp = minStr + '-' + maxStr + ' Player';
  if (header.maxPlayers > 1) temp = temp + 's';
  temp = adjustString(temp, 11);

  // PORT-GUARD: a difficulty outside 0..3 reads beyond DiffStr in the original.
  let line = title + ' ' + (DiffStr[header.difficulty] ?? adjustString('', 14)) + temp + ' ';

  minStr = String(header.minLength);
  maxStr = String(header.maxLength);
  if (header.maxLength === 0) temp = minStr + '+ years';
  else temp = minStr + '-' + maxStr + ' years';

  line = line + temp;
  return line.slice(0, 80); // LineStr
}

/* ------------------------------------------------------------------- setup */

/**
 * What InputEmpireName asks one human player. The password confirmation loop
 * ("type your password again") is the UI's business.
 */
export interface NewPlayerSetup {
  /**
   * Name of the player's empire (InputString, max 32 characters; longer is
   * truncated). '' means "use the default": a random name from RndEmpireName
   * not used by another player, as when the user just presses Enter. The
   * first character is upper-cased (`Name[1]:=UpCase(Name[1])`).
   */
  name: string;
  /**
   * Answer to "Are you male or female (m/f) ?": false = emperor (m),
   * true = empress (f), null = anything else, in which case the original
   * picks at random (`Boolean(Rnd(0,1))`).
   */
  isAnEmpress: boolean | null;
  /** Password (String8: truncated to 8 characters). '' = none (also what Esc gives). */
  password: string;
}

/**
 * Everything LoadScenario asks the user interactively. The original prompts
 * for nothing else (no options, no time limit: InitializeUniverse sets the
 * time per turn to 300 and the other toggles are changed later from the menu).
 */
export interface NewGameSetup {
  /**
   * Number of human players (ScenarioIntroduction/GetNoOfPlayers: "How many
   * players (min-max) ?"). Must satisfy header.minPlayers <= noOfPlayers <=
   * header.maxPlayers. When header.playersFixed it is ignored and
   * header.minPlayers is used (NoChoice).
   */
  noOfPlayers: number;
  /**
   * One entry per human player, in the order the original asks them
   * ("Name of player empire #1", "#2", …): players[0] is asked first and
   * becomes Empire1's name/sex/password, players[1] Empire2's, etc. Only the
   * first noOfPlayers entries are used; missing entries count as
   * { name: '', isAnEmpress: null, password: '' }.
   * Note: a scenario's RANDOMIZEPLAYERS command may then shuffle which player
   * gets which empire; after loading, find a player's empire by name in
   * G.universe.empireData.
   */
  players: NewPlayerSetup[];
}

/** The outcome of InputEmpireName for one player. */
export interface ResolvedPlayerSetup {
  /** Final empire name (String32). */
  name: string;
  /** Final password (String8). */
  password: string;
  isAnEmpress: boolean;
}

/* ------------------------------------------------------------------ result */

/** What loadScenario / startNewGame report back (Pascal: `VAR Abort` plus the screen output). */
export interface ScenarioResult {
  /**
   * True if the scenario was interpreted without a scenario error (Pascal
   * Abort = False): G now holds the new game. False = Pascal Abort = True:
   * G is in a partially built state and must be discarded by the caller.
   */
  ok: boolean;
  /**
   * The first error message, or null when ok. Messages are the original
   * ScenaError texts, e.g. 'ERROR: Unknown command "FOO"', 'ERROR: Bad token
   * "…"', 'ERROR: Class table probabilities do not add up to 100.'; or a
   * port-level message for an invalid `setup` / invalid file.
   */
  error: string | null;
  /**
   * 1-based line number in the scenario text where the reader stood when
   * `error` was raised (the offending token is on or just before that line);
   * null when ok or when the error is not tied to the file (bad setup).
   */
  errorLine: number | null;
  /**
   * Every ScenaError message in the order raised (one command can raise
   * several before the interpreter stops). Empty when ok.
   */
  errors: string[];
  /** The arguments of the scenario's REPORT commands, in order (Pascal WriteLn's them). */
  reports: string[];
  /**
   * Everything the original WriteLn'd to the "Please wait while the universe
   * is created..." window while interpreting, in order: REPORT texts,
   * 'DEBUG: …' lines (after a DEBUGSCENARIO command) and the error messages.
   */
  output: string[];
}

/* --------------------------------------------------------------- procedures */

/**
 * Pascal (IMPLEMENTATION): PROCEDURE GetRandomEmpireName(VAR EmpireName: EmpireNameArray;
 *                                                        VAR NewName: String32);
 *
 * A random name from RndEmpireName that is not already in
 * empireName[Empire1..Empire8]; draws Rnd(1,NoOfRndNames) until one is free.
 * Exported so the UI can show the default name ('Default:"…"') before asking.
 *
 * VAR mapping: `empireName` input only; NewName output → RETURN VALUE.
 */
export function getRandomEmpireName(empireName: EmpireNameArray): string {
  void empireName;
  throw new Error('not implemented: getRandomEmpireName');
}

/**
 * Pascal: PROCEDURE InputEmpireName(NewEmp: Empire; x,y: Byte;
 *                                   VAR EmpireName: EmpireNameArray;
 *                                   VAR Name: String32; VAR Password: String8;
 *                                   VAR IsAnEmpress: Boolean);
 *
 * The non-interactive core of InputEmpireName: turns one player's answers
 * (`input`) into the final name / password / sex. Random draws, in the
 * original order: first GetRandomEmpireName(empireName) — ALWAYS drawn, even
 * if a name was typed — then, only if input.isAnEmpress is null, Rnd(0,1).
 * Used by loadScenario for each player and by the UI's "add player empire"
 * command (PROLOG.PAS AddPlayerEmpire).
 *
 * Mapping:
 *  - NewEmp, x, y: only used for the prompt text/position → DROPPED.
 *  - `empireName`: input only (names already taken; not modified — the caller
 *    stores the result, as LoadScenario does).
 *  - Name, Password, IsAnEmpress: outputs → returned object.
 *  - The prompts, the suggestions menu and the password re-typing are UI.
 */
export function inputEmpireName(empireName: EmpireNameArray, input: NewPlayerSetup): ResolvedPlayerSetup {
  void empireName; void input;
  throw new Error('not implemented: inputEmpireName');
}

/**
 * Pascal (IMPLEMENTATION): PROCEDURE LoadScenario(Filename: LineStr; VAR Abort: Boolean);
 *
 * Creates a new game in `G` from the scenario file `text` and the user's
 * answers in `setup`. Order of operations, as in the original:
 *
 *  1. read the header (version line, title, seed … firstYear);
 *  2. InitializeUniverse(firstYear, sizeOfGalaxy, noOfPlanets) (LOADSAVE.PAS) —
 *     the previous game in G is gone from here on;
 *  3. skip the introduction text (the UI has shown it from readScenarioHeader);
 *  4. for Emp := Empire1 .. Empire(noOfPlayers-1): inputEmpireName(...) with
 *     setup.players[Ord(Emp)], filling the name/password/sex tables — these
 *     random draws happen BEFORE seeding, exactly as in the original;
 *  5. zone 1 := whole galaxy, trillum reserves := 100, then seed the RNG:
 *     seed = 0 → randomize(), else G.randSeed = seed;
 *  6. interpret commands until ENDSCENARIO, end of file or the first command
 *     that raises a scenario error;
 *  7. G.player := Empire1.
 *
 * Mapping:
 *  - Filename → `text` (the file's contents).
 *  - Abort (output) → result.ok = !Abort, with the reason in result.error.
 *  - Screen: the title window, "Please wait while the universe is created...",
 *    GotoXY and "Press any key" are dropped; WriteLn output is collected in
 *    result.output / result.reports. PAUSE (a key wait when debugging) is a no-op.
 *  - The original's Esc at the player-count prompt (Abort with the universe
 *    already re-initialised) has no counterpart: the UI simply does not call
 *    this function.
 *  - Port-level validation (no Pascal counterpart, the original's UI makes
 *    these impossible): header.valid is false, or setup.noOfPlayers is outside
 *    minPlayers..maxPlayers → ok = false with a port error, BEFORE G is touched.
 *
 * Does NOT set G.scenaFilename, store the scenario text for scena.ts, or reset
 * G.empiresToMove / G.asyncTurns; see startNewGame.
 */
export function loadScenario(text: string, setup: NewGameSetup): ScenarioResult {
  void text; void setup;
  throw new Error('not implemented: loadScenario');
}

/**
 * Pascal: PROCEDURE StartNewGame(VAR Exit: Boolean);
 *
 * The non-interactive remainder of StartNewGame once the UI has let the user
 * pick a scenario (the menu loop, GetScenarios' directory search and the
 * Exit flag are UI): runs loadScenario(text, setup); then, as the original
 * does after LoadScenario, sets G.scenaFilename := scenaFilename (String16)
 * and — port addition — stores `text` with scena.setScenaText so the
 * background texts survive save/load. These two are done only when the result
 * is ok (on failure G is to be discarded anyway).
 *
 * The caller still has to do what PROLOG.PAS StartANewGame does afterwards:
 * resetEmpiresToMove() (environ.ts) and G.asyncTurns = false.
 *
 * @param text           contents of the chosen .SCN file
 * @param scenaFilename  its file name, e.g. 'FENCES.SCN'
 */
export function startNewGame(text: string, scenaFilename: string, setup: NewGameSetup): ScenarioResult {
  void text; void scenaFilename; void setup;
  throw new Error('not implemented: startNewGame');
}
