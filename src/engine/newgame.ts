/**
 * New games: the scenario (.SCN) interpreter.
 *
 * Translated from NEWGAME.PAS.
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
  let newName: string;
  let ok: boolean;
  do {
    ok = true;

    newName = RndEmpireName[rnd(1, NoOfRndNames)];
    for (let emp: Empire = Empire1; emp <= Empire8; emp++) {
      if (empireName[emp] === newName) ok = false;
    }
  } while (!ok);
  return newName;
}

/** The local variables of LoadScenario that the command procedures share (VAR parameters in Pascal). */
interface LoadState {
  firstWorld: number;
  firstBase: number;
  nextEmpToCreate: number;
  noOfPlayers: Empire;
  empireName: EmpireNameArray;
  password: EmpireNameArray;
  sex: SexArray;
  classTable: ClassArray;
  techTable: TechArray;
  zone: ZoneArray;
  xyPoint: XYPointArray;
  triRes: number;
}

/**
 * Pascal: PROCEDURE GetRandomXY(VAR XY: XYCoord; x1,y1,x2,y2: Integer; CheckWorld: Boolean);
 * XY (output) → return value.
 */
function getRandomXY(ctx: ScenaCtx, x1: number, y1: number, x2: number, y2: number, checkWorld: boolean): XYCoord {
  let p: XYCoord;
  let objectThere: IDNumber;
  let count = 0;
  do {
    const x = rnd(x1, x2);
    const y = rnd(y1, y2);
    p = xy(x, y);
    objectThere = getObject(p);
    count++;
  } while (!(
    !checkWorld || count > 100
    || (objectThere.objTyp === Void && enemyMine(p) === Indep && getNebula(p) !== DenseNebula)
  ));

  if (count > 100) {
    scenaError(ctx, 'ERROR: No room for random world in zone.');
    return Limbo;
  }
  return p;
}

/**
 * Pascal: PROCEDURE GetRandomRange(Line: String16; VAR Low,High: Integer);
 * 'n' → n..n; 'a..b' → a..b; anything else → 0..0.
 */
function getRandomRange(line: string): { low: number; high: number } {
  line = line.slice(0, 16); // String16
  let low = 0;
  let high = 0;
  const dashPos = pos('..', line);
  if (dashPos === 0) {
    const v = val(line);
    if (v.error) low = 0;
    else {
      low = v.value;
      high = low;
    }
  } else {
    const v = val(copy(line, 1, dashPos - 1));
    if (!v.error) {
      low = v.value;
      const w = val(copy(line, dashPos + 2, 10));
      if (w.error) {
        low = 0;
        high = 0;
      } else high = w.value;
    } else low = 0;
  }
  return { low, high };
}

/** A zone number outside ZoneArray's bounds. PORT-GUARD: the original reads memory beyond the array. */
function zoneOf(ctx: ScenaCtx, st: LoadState, z: number): ZoneRecord | null {
  if (!Number.isInteger(z) || z < 1 || z > MaxNoOfZones) {
    scenaError(ctx, 'ERROR: Illegal zone number "' + z + '"');
    return null;
  }
  return st.zone[z];
}

/**
 * Pascal: PROCEDURE GetNextXY(VAR SF: Text; VAR XYPoint: XYPointArray; VAR Zone: ZoneArray;
 *                             CheckWorlds: Boolean; VAR RetXY: XYCoord);
 *
 * Reads a coordinate token: 'x,y' (absolute), 'Z:n' (random in zone n),
 * 'R:a..b,c..d' (random in a rectangle) or 'NAME:dx,dy' (relative to a
 * DEFINEXY point; dx and dy may be ranges).
 * RetXY (output) → return value. PASCAL-BUG: on a bad token and on a token of
 * none of the forms RetXY is left unassigned; the port returns Limbo.
 */
function getNextXY(ctx: ScenaCtx, st: LoadState, checkWorlds: boolean): XYCoord {
  /** Nested PROCEDURE GetXY(Line: LineStr; VAR x,y: Integer). */
  const getXY = (line: string): { x: number; y: number } => {
    if (line === '') return { x: 0, y: 0 };
    const commaPos = pos(',', line);
    const vx = val(copy(line, 1, commaPos - 1));
    if (vx.error) {
      scenaError(ctx, 'ERROR: Illegal coordinate "' + line + '"');
      return { x: 0, y: 0 };
    }
    const vy = val(copy(line, commaPos + 1, 5));
    if (vy.error) {
      scenaError(ctx, 'ERROR: Illegal coordinate "' + line + '"');
      return { x: 0, y: 0 };
    }
    return { x: vx.value, y: vy.value };
  };

  const t = dfa1NextToken(ctx.sf);
  let token = t.result;
  if (t.error) {
    scenaError(ctx, 'ERROR: Bad token "' + token + '"');
    return Limbo;
  }

  const commaPos = pos(',', token);
  const colonPos = pos(':', token);
  let header = copy(token, 1, 2);
  if (header.length > 0) header = upCase(header[0]) + header.slice(1);
  if (header === 'Z:') {
    const v = val(copy(token, 3, 5));
    if (v.error) {
      scenaError(ctx, 'ERROR: Illegal zone coordinate "' + token + '"');
      return Limbo;
    }
    const zone = zoneOf(ctx, st, v.value);
    if (zone === null) return Limbo;
    return getRandomXY(ctx, zone.x1, zone.y1, zone.x2, zone.y2, checkWorlds);
  } else if (header === 'R:') {
    const rx = getRandomRange(copy(token, 3, commaPos - 3));
    const ry = getRandomRange(copy(token, commaPos + 1, 10));
    if (inGalaxy(rx.low, ry.low) && inGalaxy(rx.high, ry.high)) {
      return getRandomXY(ctx, rx.low, ry.low, rx.high, ry.high, checkWorlds);
    }
    scenaError(ctx, 'ERROR: Illegal random coordinates "' + token + '"');
    return Limbo;
  } else if (colonPos !== 0) {
    const rx = getRandomRange(copy(token, colonPos + 1, commaPos - colonPos - 1));
    const ry = getRandomRange(copy(token, commaPos + 1, 10));
    token = allUpCase(copy(token, 1, colonPos - 1));
    // (XYPoint names are String8: a longer name was truncated when defined and never matches here.)
    let i = MaxNoOfXYPoints;
    while (i > 0 && token !== st.xyPoint[i].name) i--;

    if (i !== 0) {
      const tempX1 = st.xyPoint[i].xy.x + rx.low;
      const tempX2 = st.xyPoint[i].xy.x + rx.high;
      const tempY1 = st.xyPoint[i].xy.y + ry.low;
      const tempY2 = st.xyPoint[i].xy.y + ry.high;
      if (inGalaxy(tempX1, tempY1) && inGalaxy(tempX2, tempY2)) {
        return getRandomXY(ctx, tempX1, tempY1, tempX2, tempY2, checkWorlds);
      }
      scenaError(ctx, 'ERROR: Relative coordinates outside of galaxy.');
      return Limbo;
    }
    scenaError(ctx, 'ERROR: XYPoint not found "' + token + '"');
    return Limbo;
  } else if (commaPos !== 0) {
    const c = getXY(token);
    if (inGalaxy(c.x, c.y)) return xy(c.x, c.y);
    scenaError(ctx, 'ERROR: Absolute coordinates outside of galaxy.');
    return Limbo;
  }
  scenaError(ctx, 'ERROR: Illegal coordinate "' + token + '"');
  return Limbo;
}

/** Pascal: PROCEDURE SetTrillumReserves(VAR SF: TEXT; VAR TriRes: Word); */
function setTrillumReserves(ctx: ScenaCtx, st: LoadState): void {
  st.triRes = nextInteger(ctx);
  // (TriRes is a Word: a negative number wraps to a large one and fails the >100 test.)
  if (st.triRes < 0 || st.triRes > 100) scenaError(ctx, 'ERROR: Illegal trillum reserve setting.');
}

/**
 * Pascal: PROCEDURE LoadClassArray(VAR SF: TEXT; VAR CA: ClassArray);
 * Sets up the class distribution table from the percentages in the file.
 */
function loadClassArray(ctx: ScenaCtx, ca: ClassArray): void {
  if (ctx.debugScena) writeLn(ctx, 'DEBUG: ClassTable');

  let index = 1;
  for (let clsI: WorldClass = AmbCls; clsI <= VlcCls; clsI++) {
    if (ctx.scenaVersion > 13 || clsI !== TerCls) {
      const prob = nextInteger(ctx);
      for (let i = index; i <= index + prob - 1; i++) {
        // PORT-GUARD: a table adding up to more than 100 overruns CA in the original.
        if (i >= 1 && i <= 100) ca[i] = clsI;
      }
      index = index + prob;
    }
  }

  if (index !== 101) scenaError(ctx, 'ERROR: Class table probabilities do not add up to 100.');
}

/**
 * Pascal: PROCEDURE LoadTechArray(VAR SF: TEXT; VAR TA: TechArray);
 * Sets up the tech distribution table from the percentages in the file.
 */
function loadTechArray(ctx: ScenaCtx, ta: TechArray): void {
  if (ctx.debugScena) writeLn(ctx, 'DEBUG: TechTable');

  let index = 1;
  for (let tchI: TechLevel = PreTchLvl; tchI <= GteTchLvl; tchI++) {
    const prob = nextInteger(ctx);
    for (let i = index; i <= index + prob - 1; i++) {
      // PORT-GUARD: a table adding up to more than 100 overruns TA in the original.
      if (i >= 1 && i <= 100) ta[i] = tchI;
    }
    index = index + prob;
  }

  if (index !== 101) scenaError(ctx, 'ERROR: Tech table probabilities do not add up to 100.');
}

/** Pascal: PROCEDURE DefineXYPoint(VAR SF: TEXT; VAR XYPoint: XYPointArray; VAR Zone: ZoneArray); */
function defineXYPoint(ctx: ScenaCtx, st: LoadState): void {
  let i = MaxNoOfXYPoints;
  while (i > 0 && st.xyPoint[i].name !== '') i--;

  const t = dfa1NextToken(ctx.sf);
  if (t.error) scenaError(ctx, 'ERROR: Bad token "' + t.result + '"');
  else {
    const newXYPoint = t.result.slice(0, 8); // String8
    const newXY = getNextXY(ctx, st, false);

    if (i === 0) scenaError(ctx, 'ERROR: Too many XYPoints defined.');
    else {
      st.xyPoint[i].name = allUpCase(newXYPoint);
      st.xyPoint[i].xy = newXY;

      if (ctx.debugScena) {
        writeLn(ctx, 'DEBUG: DefineXY (' + st.xyPoint[i].xy.x + ',' + st.xyPoint[i].xy.y + ')');
      }
    }
  }
}

/** Pascal: PROCEDURE DefineZone(VAR SF: TEXT; VAR XYPoint: XYPointArray; VAR Zone: ZoneArray); */
function defineZone(ctx: ScenaCtx, st: LoadState): void {
  const zNumber = nextInteger(ctx);
  const xy1 = getNextXY(ctx, st, false);
  const xy2 = getNextXY(ctx, st, false);
  const zone = zoneOf(ctx, st, zNumber);
  if (zone === null) return;
  zone.x1 = xy1.x;
  zone.y1 = xy1.y;
  zone.x2 = xy2.x;
  zone.y2 = xy2.y;

  if (ctx.debugScena) {
    writeLn(ctx, 'DEBUG: DefineZone ' + zNumber + '  (' + zone.x1 + ',' + zone.y1 + ' ' + zone.x2 + ',' + zone.y2 + ')');
  }
}

/** Pascal: FUNCTION RandomTrillumReserves(Cls: WorldClass; RegionReserves: Word): Word; */
function randomTrillumReserves(cls: WorldClass, regionReserves: number): number {
  const temp = greaterInt(regionReserves + rnd(-25, 25), 0);
  return round(temp * (TriResByClass[cls] / 100) + rnd(1, 100));
}

/** Pascal: PROCEDURE RndShips(...; VAR Ships: ShipArray); Ships (output) → return value. */
function rndShips(
  nfgt: number, nhkr: number, njmp: number, njtn: number, npen: number, nstr: number, ntrn: number,
  tech: TechLevel, perCentVar: number, checkTech: boolean,
): ShipArray {
  const ships = newResArray();
  ships[fgt] = thgLmt(rndVar(nfgt, perCentVar));
  ships[hkr] = thgLmt(rndVar(nhkr, perCentVar));
  ships[jmp] = thgLmt(rndVar(njmp, perCentVar));
  ships[jtn] = thgLmt(rndVar(njtn, perCentVar));
  ships[pen] = thgLmt(rndVar(npen, perCentVar));
  ships[ssp] = thgLmt(rndVar(nstr, perCentVar));
  ships[trn] = thgLmt(rndVar(ntrn, perCentVar));

  if (checkTech) {
    for (let shpI = fgt; shpI <= trn; shpI++) {
      if (!TechDev[tech].has(shpI)) ships[shpI] = 0;
    }
  }
  return ships;
}

/** Pascal: PROCEDURE RndCargo(...; VAR Cargo: CargoArray); Cargo (output) → return value. */
function rndCargo(
  nmen: number, nnnj: number, namb: number, nche: number, nmet: number, nsup: number, ntri: number,
  tech: TechLevel, perCentVar: number, checkTech: boolean,
): CargoArray {
  const cargo = newResArray();
  cargo[men] = thgLmt(rndVar(nmen, perCentVar));
  cargo[nnj] = thgLmt(rndVar(nnnj, perCentVar));
  cargo[amb] = thgLmt(rndVar(namb, perCentVar));
  cargo[che] = thgLmt(rndVar(nche, perCentVar));
  cargo[met] = thgLmt(rndVar(nmet, perCentVar));
  cargo[sup] = thgLmt(rndVar(nsup, perCentVar));
  cargo[tri] = thgLmt(rndVar(ntri, perCentVar));

  if (checkTech) {
    for (let carI = men; carI <= tri; carI++) {
      if (!TechDev[tech].has(carI)) cargo[carI] = 0;
    }
  }
  return cargo;
}

/** Pascal: PROCEDURE RndDefns(...; VAR Defns: DefnsArray); Defns (output) → return value. */
function rndDefns(
  nLAM: number, ndef: number, nGDM: number, nion: number,
  tech: TechLevel, perCentVar: number, checkTech: boolean,
): DefnsArray {
  const defns = newResArray();
  defns[LAM] = thgLmt(rndVar(nLAM, perCentVar));
  defns[def] = thgLmt(rndVar(ndef, perCentVar));
  defns[GDM] = thgLmt(rndVar(nGDM, perCentVar));
  defns[ion] = thgLmt(rndVar(nion, perCentVar));

  if (checkTech) {
    for (let defI = LAM; defI <= ion; defI++) {
      if (!TechDev[tech].has(defI)) defns[defI] = 0;
    }
  }
  return defns;
}

/**
 * Pascal: PROCEDURE SetUpWorld(WorldID; Cls; Tech; Typ; Emp; Pop; Eff; Special;
 *                              Nfgt..Ntrn; Nmen..Ntri; NLAM..Nion: Integer; CheckTech: Boolean);
 *
 * `ships`, `cargo`, `defns` are the three groups of seven / seven / four
 * integer parameters, in the Pascal parameter order.
 *
 * `skipped` (port addition, see the PORT-GUARDs in createWorld, createBase and
 * createRandomWorlds): the object does not exist because its slot number is
 * beyond the array; only the random draws are made, so that the rest of the
 * scenario is generated from the same random sequence as in the original.
 */
function setUpWorld(
  worldID: IDNumber, cls: WorldClass, tech: TechLevel, typ: WorldTypes, emp: Empire,
  pop: number, eff: number, special: SetOfSpecialConditions,
  ships: [number, number, number, number, number, number, number],
  cargo: [number, number, number, number, number, number, number],
  defns: [number, number, number, number],
  checkTech: boolean,
  skipped = false,
): void {
  if (skipped) {
    rndShips(...ships, tech, 20, checkTech);
    rndCargo(...cargo, tech, 20, checkTech);
    rndDefns(...defns, tech, 20, checkTech);
    return;
  }
  setClass(worldID, cls);
  setTech(worldID, tech);
  setType(worldID, typ);
  setStatus(worldID, emp);
  setPopulation(worldID, pop);
  setEfficiency(worldID, eff);
  setSpecial(worldID, special);
  const coord = getCoord(worldID);
  scout(emp, coord);
  const indus = getOptimumIndus(worldID);
  putIndus(worldID, indus);
  putShips(worldID, rndShips(...ships, tech, 20, checkTech));
  putCargo(worldID, rndCargo(...cargo, tech, 20, checkTech));
  putDefns(worldID, rndDefns(...defns, tech, 20, checkTech));
}

/** CreateRndPlanet's local typed constant RndMilTechAdj: ARRAY [TechLevel] OF Real. */
const RndMilTechAdj: number[] = [
  // pt     p    pa     a    pw     w     j     b     s    pg     g
  0.01, 0.02, 0.04, 0.05, 0.10, 0.30, 0.35, 0.60, 0.75, 0.95, 1.00,
];

/**
 * Pascal: PROCEDURE CreateRndPlanet(ID: IDNumber; Coord: XYCoord; Class: WorldClass; T: TechLevel);
 * `skipped`: see setUpWorld.
 */
function createRndPlanet(idn: IDNumber, coord: XYCoord, cls: WorldClass, t: TechLevel, skipped = false): void {
  if (!skipped) {
    createPlanet(idn, coord);
    if (cls === TerCls) setTerraformTarget(idn, EthCls);
  }
  const eff = rnd(40, 60);
  const pop = rndVar(trunc((1 + (eff - 50) / 500) * BasePop[t]), 10);
  let mi = rnd(1, 33) + rnd(1, 34) + rnd(1, 33);
  mi = round(mi * RndMilTechAdj[t]);

  setUpWorld(idn, cls, t, IndTyp, Indep, pop, eff, new Set(),
    [80 * mi, 7 * mi, 10 * mi, 6 * mi, 4 * mi, mi, 30 * mi],
    [40 * mi, 0, 0, 30 * mi, 50 * mi, 25 * mi, 10 * mi],
    [0, 30 * mi, 50 * mi, 40 * mi], true, skipped);
  if (!skipped && cls === TerCls) setTerraformTarget(idn, EthCls);
}

/** Pascal: PROCEDURE Pause; — waits for a key when debugging. The key wait is dropped. */
function pause(ctx: ScenaCtx): void {
  if (ctx.debugScena) writeLn(ctx, 'Press any key ...');
}

/**
 * Pascal: PROCEDURE CreateWorld(VAR SF: TEXT; VAR FirstWorld: Word; VAR NoOfPlayers: Empire;
 *                               VAR XYPoint: XYPointArray; VAR Zone: ZoneArray);
 */
function createWorld(ctx: ScenaCtx, st: LoadState): void {
  const n = nextInteger(ctx);

  if (ctx.debugScena) writeLn(ctx, 'DEBUG: CreateWorld ' + n);

  const coord = getNextXY(ctx, st, true);
  let c = nextInteger(ctx);
  if (ctx.scenaVersion < 14 && c >= 20) c++; // Change the class from Terraforming
  const tl = nextInteger(ctx);
  const t = nextInteger(ctx);
  const e = nextInteger(ctx);
  const pp = nextInteger(ctx);
  const ef = nextInteger(ctx);
  let triRes: number;
  if (ctx.scenaVersion >= 12) triRes = nextInteger(ctx);
  else triRes = 100;
  const nLAM = nextInteger(ctx);
  const ndef = nextInteger(ctx);
  const nGDM = nextInteger(ctx);
  const nion = nextInteger(ctx);
  const nfgt = nextInteger(ctx);
  const nhkr = nextInteger(ctx);
  const njmp = nextInteger(ctx);
  const njtn = nextInteger(ctx);
  const npen = nextInteger(ctx);
  const nssp = nextInteger(ctx);
  const ntrn = nextInteger(ctx);
  const nmen = nextInteger(ctx);
  const nnnj = nextInteger(ctx);
  const namb = nextInteger(ctx);
  const nche = nextInteger(ctx);
  const nmet = nextInteger(ctx);
  const nsup = nextInteger(ctx);
  const ntri = nextInteger(ctx);

  const objID = id(Pln, st.firstWorld);
  st.firstWorld++;
  let emp = e as Empire;
  let typ = t as WorldTypes;
  if (emp !== Indep && !empireActive(emp)) {
    emp = Indep;
    typ = IndTyp;
  }

  // PORT-GUARD: a scenario that creates more than MaxNoOfPlanets worlds
  // (AWAKEN.SCN creates 212) makes the original write beyond Universe^.Planet,
  // into the starbase array. The port skips such a world: nothing is placed,
  // but its random draws are still made (see setUpWorld).
  const skipped = objID.index > MaxNoOfPlanets;

  if (!skipped) createPlanet(objID, coord);
  setUpWorld(objID, c as WorldClass, tl as TechLevel, typ, emp, rndVar(pp, 15), ef, new Set(),
    [nfgt, nhkr, njmp, njtn, npen, nssp, ntrn],
    [nmen, nnnj, namb, nche, nmet, nsup, ntri],
    [nLAM, ndef, nGDM, nion], false, skipped);
  const reserves = randomTrillumReserves(c as WorldClass, triRes);
  if (skipped) return;
  putTrillumReserves(objID, reserves);

  if (typ === CapTyp) setCapital(emp, objID);
}

/**
 * Pascal: PROCEDURE CreateBase(VAR SF: TEXT; VAR FirstBase: Word; VAR NoOfPlayers: Empire;
 *                              VAR XYPoint: XYPointArray; VAR Zone: ZoneArray);
 */
function createBase(ctx: ScenaCtx, st: LoadState): void {
  const n = nextInteger(ctx);

  if (ctx.debugScena) writeLn(ctx, 'DEBUG: CreateStarbase ' + n);

  const coord = getNextXY(ctx, st, true);
  const sTyp = nextInteger(ctx);
  const tl = nextInteger(ctx);
  const t = nextInteger(ctx);
  const e = nextInteger(ctx);
  const pp = nextInteger(ctx);
  const ef = nextInteger(ctx);
  const nLAM = nextInteger(ctx);
  const ndef = nextInteger(ctx);
  const nGDM = nextInteger(ctx);
  const nion = nextInteger(ctx);
  const nfgt = nextInteger(ctx);
  const nhkr = nextInteger(ctx);
  const njmp = nextInteger(ctx);
  const njtn = nextInteger(ctx);
  const npen = nextInteger(ctx);
  const nssp = nextInteger(ctx);
  const ntrn = nextInteger(ctx);
  const nmen = nextInteger(ctx);
  const nnnj = nextInteger(ctx);
  const namb = nextInteger(ctx);
  const nche = nextInteger(ctx);
  const nmet = nextInteger(ctx);
  const nsup = nextInteger(ctx);
  const ntri = nextInteger(ctx);

  const objID = id(Base, st.firstBase);
  const emp = e as Empire;
  const baseTyp = sTyp as StarbaseTypes;

  let typ: WorldTypes;
  if (baseTyp === out) typ = OutTyp;
  else if (baseTyp === cmm || baseTyp === frt) typ = BseTyp;
  else typ = t as WorldTypes;

  if (emp === Indep || empireActive(emp)) {
    st.firstBase++;
    // PORT-GUARD: more than MaxNoOfStarbases bases would write beyond
    // Universe^.Starbase in the original; skipped like a surplus world.
    const skipped = objID.index > MaxNoOfStarbases;
    if (!skipped) createStarbase(objID, emp, coord, baseTyp);
    setUpWorld(objID, ArtCls, tl as TechLevel, typ, emp, rndVar(pp, 15), ef, new Set(),
      [nfgt, nhkr, njmp, njtn, npen, nssp, ntrn],
      [nmen, nnnj, namb, nche, nmet, nsup, ntri],
      [nLAM, ndef, nGDM, nion], false, skipped);
    if (skipped) return;

    if (typ === CapTyp) setCapital(emp, objID);
  }
}

/**
 * Pascal: PROCEDURE CreateGate(VAR SF: TEXT; NoOfPlayers: Empire;
 *                              VAR XYPoint: XYPointArray; VAR Zone: ZoneArray);
 */
function createGate(ctx: ScenaCtx, st: LoadState): void {
  const coord = getNextXY(ctx, st, true);
  const gTyp = nextInteger(ctx) as StargateTypes;
  const emp = nextInteger(ctx) as Empire;
  const gateID = id(Gate, nextStargateSlot());
  if (gateID.index > 0) createStargate(gateID, emp, gTyp, coord);
  else scenaError(ctx, 'ERROR: Too many stargates created.');
}

/**
 * Pascal: PROCEDURE CreateRandomWorlds(VAR SF: TEXT; VAR FirstWorld: Word;
 *                                      VAR ClassTable: ClassArray; VAR TechTable: TechArray;
 *                                      TriRes: Word; VAR Zone: ZoneArray);
 */
function createRandomWorlds(ctx: ScenaCtx, st: LoadState): void {
  const noOfWorlds = nextInteger(ctx);
  const zNumber = nextInteger(ctx);
  const zone = zoneOf(ctx, st, zNumber);
  if (zone === null) return;

  for (let i = st.firstWorld; i <= st.firstWorld + noOfWorlds - 1; i++) {
    const objID = id(Pln, i);
    const coord = getRandomXY(ctx, zone.x1, zone.y1, zone.x2, zone.y2, true);
    let safety = 0;
    let cls: WorldClass;
    let tech: TechLevel;
    do {
      cls = st.classTable[rnd(1, 100)];
      tech = st.techTable[rnd(1, 100)];
      safety++;
    } while (!(safety > 100 || tech >= MinTechForClass[cls]));
    if (safety > 100) scenaError(ctx, 'ERROR: Incompatible class and tech tables.');
    // PORT-GUARD: worlds beyond MaxNoOfPlanets are skipped (see createWorld).
    const skipped = i > MaxNoOfPlanets;
    createRndPlanet(objID, coord, cls, tech, skipped);
    const reserves = randomTrillumReserves(cls, st.triRes);
    if (!skipped) putTrillumReserves(objID, reserves);
  }

  st.firstWorld = st.firstWorld + noOfWorlds;
}

/**
 * Pascal: PROCEDURE ReadModifierList(VAR SF: TEXT; VAR Modifiers: SetOfEmpireModifiers);
 * Modifiers (output) → return value.
 */
function readModifierList(ctx: ScenaCtx): SetOfEmpireModifiers {
  const modifiers: SetOfEmpireModifiers = new Set();
  if (ctx.scenaVersion >= 12) {
    const noOfModifiers = nextInteger(ctx);
    for (let i = 1; i <= noOfModifiers; i++) {
      const modToken = allUpCase(dfa1NextToken(ctx.sf).result.slice(0, 16)); // String16
      if (modToken === 'CENTRAL') modifiers.add(CentralEMD);
    }
  }
  return modifiers;
}

/**
 * The technology-list part shared by CreatePlayerEmpire and CreateNPEmpire:
 * everything of the previous tech level, plus the listed technologies, limited
 * to what exists at `tech`. Reads NoOfTechs and the list from the file.
 */
function readKnownTechs(ctx: ScenaCtx, tech: TechLevel): TechnologySet {
  // PORT-GUARD: Pred(PreTchLvl) indexes before TechDev in the original; taken as [].
  const knownTechs: TechnologySet = new Set(tech > PreTchLvl ? TechDev[tech - 1] : []);
  const noOfTechs = nextInteger(ctx);
  for (let i = 1; i <= noOfTechs; i++) knownTechs.add(nextInteger(ctx) as TechnologyTypes);
  const limit = TechDev[tech];
  for (const x of [...knownTechs]) if (!limit || !limit.has(x)) knownTechs.delete(x);
  return knownTechs;
}

/**
 * Pascal: PROCEDURE CreatePlayerEmpire(VAR SF: TEXT; NoOfPlayers: Empire;
 *                                      VAR EmpireName,Password: EmpireNameArray;
 *                                      VAR Sex: SexArray; VAR EmpsCreated: Word);
 */
function createPlayerEmpire(ctx: ScenaCtx, st: LoadState): void {
  const pl = nextInteger(ctx);
  const revFactor = nextInteger(ctx);
  const tl = nextInteger(ctx);
  const tech = tl as TechLevel;
  const knownTechs = readKnownTechs(ctx, tech);

  const modifiers = readModifierList(ctx);

  const emp = pl as Empire;
  // In other words, if the empire name has been filled in
  if ((st.empireName[emp] ?? '') !== '') {
    createEmpire(emp, true, st.sex[emp], st.empireName[emp], st.password[emp],
      EmptyQuadrant, tech, knownTechs, revFactor, modifiers, G.year);
    st.nextEmpToCreate++;
  }
}

/** Pascal: PROCEDURE CreateNPEmpire(VAR SF: TEXT; VAR EmpireName: EmpireNameArray; VAR NextEmp: Word); */
function createNPEmpire(ctx: ScenaCtx, st: LoadState): void {
  const e = nextInteger(ctx);
  const et = nextInteger(ctx);
  let name = dfa1NextToken(ctx.sf).result.slice(0, 32); // String32
  const revFactor = nextInteger(ctx);
  const tl = nextInteger(ctx);
  const tech = tl as TechLevel;
  // (The Pascal reads NoOfTechs before taking TechDev[Pred(Tech)]; no difference.)
  const knownTechs = readKnownTechs(ctx, tech);

  const modifiers = readModifierList(ctx);

  const emp = e as Empire;
  const eTyp = et as NPEmpireTypes;

  if (!empireActive(emp)) {
    // (The chosen name is not entered in EmpireName, so two NPEs can draw the same one.)
    if (name === 'RndName') name = getRandomEmpireName(st.empireName);

    createEmpire(emp, false, Boolean(rnd(0, 1)), name, '',
      EmptyQuadrant, tech, knownTechs, revFactor, modifiers, G.year);
    initializeNPE(emp, eTyp);
    st.nextEmpToCreate++;
  }
}

/** Pascal: PROCEDURE NebulaeBand; */
function nebulaeBand(): void {
  // InitX is the x-coordinate on which the strip of nebula will start. It
  // goes from the top down and tilts either to the left or the right.
  const initX = rnd(1, G.sizeOfGalaxy);

  let xDisp: number;
  if (initX <= div(G.sizeOfGalaxy, 4)) xDisp = rnd(0, 3);
  else if (initX >= div(G.sizeOfGalaxy * 3, 4)) xDisp = rnd(-3, 0);
  else xDisp = rnd(-3, 3);

  let startX = initX;
  for (let y = 1; y <= G.sizeOfGalaxy; y++) {
    const from = startX - rnd(1, 5);
    const to = startX + rnd(1, 5);
    for (let x = from; x <= to; x++) {
      if (inGalaxy(x, y)) putNebula(xy(x, y), Nebula);
    }

    startX = startX + xDisp;
  }
}

/** Pascal: PROCEDURE NebulaePatches(NoOfPatches: Word); */
function nebulaePatches(noOfPatches: number): void {
  for (let patch = 1; patch <= noOfPatches; patch++) {
    const initX = rnd(1, G.sizeOfGalaxy);
    const initY = rnd(1, G.sizeOfGalaxy);
    const fromY = initY - rnd(1, 3);
    const toY = initY + rnd(1, 3);
    for (let y = fromY; y <= toY; y++) {
      const fromX = initX - rnd(1, 4 - Math.abs(y - initY));
      const toX = initX + rnd(1, 4 - Math.abs(y - initY));
      for (let x = fromX; x <= toX; x++) {
        if (inGalaxy(x, y)) putNebula(xy(x, y), Nebula);
      }
    }
  }
}

/** Pascal: PROCEDURE CreateNebula(VAR SF: TEXT; VAR XYPoint: XYPointArray; VAR Zone: ZoneArray); */
function createNebula(ctx: ScenaCtx, st: LoadState): void {
  const nTyp = nextInteger(ctx);
  const upperLeft = getNextXY(ctx, st, false);
  const lowerRight = getNextXY(ctx, st, false);
  for (let x = upperLeft.x; x <= lowerRight.x; x++) {
    for (let y = upperLeft.y; y <= lowerRight.y; y++) {
      if (inGalaxy(x, y)) putNebula(xy(x, y), nTyp as NebulaTypes);
    }
  }
}

/** Pascal: PROCEDURE CreateRandomNebula(VAR SF: TEXT); */
function createRandomNebula(ctx: ScenaCtx): void {
  const typ = nextInteger(ctx);
  const min = nextInteger(ctx);
  const max = nextInteger(ctx);
  switch (typ) {
    case 1:
      nebulaeBand();
      break;
    case 2:
      nebulaePatches(rnd(min, max));
      break;
  }
}

/** Pascal: PROCEDURE CreateSRMs(VAR SF: TEXT; VAR XYPoint: XYPointArray; VAR Zone: ZoneArray); */
function createSRMs(ctx: ScenaCtx, st: LoadState): void {
  const e = nextInteger(ctx);
  const upperLeft = getNextXY(ctx, st, false);
  const lowerRight = getNextXY(ctx, st, false);
  for (let x = upperLeft.x; x <= lowerRight.x; x++) {
    for (let y = upperLeft.y; y <= lowerRight.y; y++) {
      if (inGalaxy(x, y)) {
        const p = xy(x, y);
        const objID = getObject(p);
        if (objID.objTyp === Void) putMine(p, e as Empire);
      }
    }
  }
}

/** Pascal: PROCEDURE SkipDescriptions(VAR SF: TEXT); */
function skipDescriptions(ctx: ScenaCtx): void {
  let line: string;
  do {
    line = allUpCase(ctx.sf.readLn().slice(0, 80)); // LineStr
  } while (!(pos('ENDDESCRIPTION', line) !== 0 || ctx.sf.eof()));

  // (Also raised when ENDDESCRIPTION is the very last line of the file, as in the original.)
  if (ctx.sf.eof()) scenaError(ctx, 'ERROR: EndDescription not found.');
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
  const rndName = getRandomEmpireName(empireName);

  let name = input.name.slice(0, 32); // InputString(...,32,Name)
  if (name === '') name = rndName;
  name = upCase(name[0]) + name.slice(1);

  // get sex
  let isAnEmpress: boolean;
  if (input.isAnEmpress === false) isAnEmpress = false;
  else if (input.isAnEmpress === true) isAnEmpress = true;
  else isAnEmpress = Boolean(rnd(0, 1));

  // get password
  const password = input.password.slice(0, 8); // String8

  return { name, password, isAnEmpress };
}

/**
 * Pascal: PROCEDURE RandomizePlayers(Next,Max: Word; VAR EmpNames: EmpireNameArray;
 *                                    VAR Passes: EmpireNameArray; VAR Sexes: SexArray);
 *
 * v2.0: shuffles the names / passwords / sexes of the empire slots Next..Max
 * (the player empires not yet created; Max = MaxPlay-1, so slots nobody
 * plays take part and a player can end up in any of them).
 * The three arrays are modified in place.
 */
function randomizePlayers(
  ctx: ScenaCtx, next: number, max: number,
  empNames: EmpireNameArray, passes: EmpireNameArray, sexes: SexArray,
): void {
  // PORT-GUARD: Order is ARRAY [0..7] (this assumes a MaxNoOfEmpires of Empire8).
  if (max > 7) max = 7;
  const order: number[] = new Array<number>(8).fill(0);
  const tmpNames = newEmpireNameArray();
  const tmpPasses = newEmpireNameArray();
  const tmpSex = newSexArray();

  if (ctx.debugScena) {
    writeLn(ctx, 'DEBUG: RandomizePlayers');
    for (let i = next; i <= max; i++) writeLn(ctx, i + ':  ' + empNames[i]);
  }
  if (next < max) { // That is, more than 1 player empire has yet to be made
    order[next] = rnd(next, max);
    for (let i = next + 1; i <= max; i++) {
      let ok: boolean;
      do {
        ok = true;
        order[i] = rnd(next, max);
        for (let j = next; j <= i - 1; j++) {
          if (order[j] === order[i]) ok = false;
        }
      } while (!ok); // repeat until it doesn't repeat any previous value in Order[]
    }

    // Now each number from Next to Max has a unique place in Order[Next..Max].
    // So now let's shuffle stuff according to that.
    for (let i = next; i <= max; i++) {
      tmpNames[i] = empNames[order[i]];
      tmpPasses[i] = passes[order[i]];
      tmpSex[i] = sexes[order[i]];
    }
    for (let i = next; i <= max; i++) {
      empNames[i] = tmpNames[i];
      passes[i] = tmpPasses[i];
      sexes[i] = tmpSex[i];
      if (ctx.debugScena) writeLn(ctx, i + ':  ' + empNames[i]);
    }
  }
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
  const portError = (message: string, errorLine: number | null): ScenarioResult => ({
    ok: false, error: message, errorLine, errors: [message], reports: [], output: [message],
  });

  const ctx = newScenaCtx(text);
  const header = parseHeader(ctx);

  // Port-level validation, before G is touched.
  if (!header.valid) return portError('ERROR: Not an Anacreon scenario file.', null);
  // (The original prints header errors and carries on with undefined numbers,
  // or loops forever when BEGINTEXT / ENDTEXT is missing.)
  if (header.error !== null) return portError(header.error, header.errorLine);
  const players = header.playersFixed ? header.minPlayers : setup.noOfPlayers;
  if (!Number.isInteger(players) || players < 1 || players > Empire8 + 1
    || (!header.playersFixed && (players < header.minPlayers || players > header.maxPlayers))) {
    return portError('ERROR: Illegal number of players "' + players + '"', null);
  }

  initializeUniverse(header.firstYear, header.sizeOfGalaxy, header.noOfPlanets);
  ctx.scenarioError = false;
  ctx.debugScena = false;

  const noOfPlayers = (players - 1) as Empire;
  const st: LoadState = {
    firstWorld: 1,
    firstBase: 1,
    nextEmpToCreate: 0,
    noOfPlayers,
    empireName: newEmpireNameArray(),
    password: newEmpireNameArray(),
    sex: newSexArray(), // (not initialised in the original)
    // (ClassTable / TechTable are not initialised in the original either.)
    classTable: new Array<WorldClass>(101).fill(AmbCls),
    techTable: new Array<TechLevel>(101).fill(PreTchLvl),
    zone: [],
    xyPoint: [],
    triRes: 100,
  };
  for (let i = 0; i <= MaxNoOfZones; i++) st.zone.push({ x1: 0, y1: 0, x2: 0, y2: 0 });
  for (let i = 0; i <= MaxNoOfXYPoints; i++) st.xyPoint.push({ name: '', xy: Limbo });

  for (let emp: Empire = Empire1; emp <= noOfPlayers; emp++) {
    const input = setup.players[emp] ?? { name: '', isAnEmpress: null, password: '' };
    const r = inputEmpireName(st.empireName, input);
    st.empireName[emp] = r.name;
    st.password[emp] = r.password;
    st.sex[emp] = r.isAnEmpress;
  }

  st.zone[1].x1 = 1;
  st.zone[1].y1 = 1;
  st.zone[1].x2 = header.sizeOfGalaxy;
  st.zone[1].y2 = header.sizeOfGalaxy;

  st.triRes = 100;

  if (header.seed === 0) randomize();
  else G.randSeed = header.seed >>> 0; // RandSeed:=Seed (an Integer, sign-extended)

  const sf = ctx.sf;
  let line: string;
  do {
    const t = dfa1NextToken(sf);
    line = t.result;
    if (t.error) scenaError(ctx, 'ERROR: Bad command token "' + line + '"');
    else {
      line = allUpCase(line);
      if (line === 'DEBUGSCENARIO') ctx.debugScena = true;
      else if (line === 'BEGINDESCRIPTION') skipDescriptions(ctx);
      else if (line === 'CLASSTABLE') loadClassArray(ctx, st.classTable);
      else if (line === 'CREATENEBULA') createNebula(ctx, st);
      else if (line === 'CREATERANDOMNEBULA') createRandomNebula(ctx);
      else if (line === 'RANDOMIZEPLAYERS') {
        randomizePlayers(ctx, st.nextEmpToCreate, header.maxPlayers - 1, st.empireName, st.password, st.sex);
      } else if (line === 'CREATESRMS') createSRMs(ctx, st);
      else if (line === 'CREATEPLAYEREMPIRE') createPlayerEmpire(ctx, st);
      else if (line === 'CREATENPEMPIRE') createNPEmpire(ctx, st);
      else if (line === 'CREATERANDOMWORLDS') createRandomWorlds(ctx, st);
      else if (line === 'CREATEWORLD') createWorld(ctx, st);
      else if (line === 'CREATESTARBASE') createBase(ctx, st);
      else if (line === 'CREATESTARGATE') createGate(ctx, st);
      else if (line === 'DEFINEZONE') defineZone(ctx, st);
      else if (line === 'DEFINEXY') defineXYPoint(ctx, st);
      else if (line === 'REPORT') {
        const report = dfa1NextToken(sf).result;
        ctx.reports.push(report);
        writeLn(ctx, report);
      } else if (line === 'PAUSE') pause(ctx);
      else if (line === 'TECHTABLE') loadTechArray(ctx, st.techTable);
      else if (line === 'SETTRILLUMRESERVES') setTrillumReserves(ctx, st);
      else if (line !== 'ENDSCENARIO') scenaError(ctx, 'ERROR: Unknown command "' + line + '"');
    }
  } while (!(line === 'ENDSCENARIO' || sf.eof() || ctx.scenarioError));

  G.player = Empire1;

  return {
    ok: !ctx.scenarioError,
    error: ctx.scenarioError ? ctx.errors[0] : null,
    errorLine: ctx.scenarioError ? ctx.errorLine : null,
    errors: ctx.errors,
    reports: ctx.reports,
    output: ctx.output,
  };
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
  const result = loadScenario(text, setup);
  if (result.ok) {
    G.scenaFilename = scenaFilename.slice(0, 16); // String16
    setScenaText(text);
  }
  return result;
}
