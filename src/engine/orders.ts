/**
 * Fleet orders: compiling order text to command records and back.
 *
 * Translated from ORDERS.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Data model. Pascal's `OrderStructure` (Len + heap pointer) is a plain
 * `CommandRecord[]` (types.ts). Command number n (1-based in Pascal) is
 * `code[n - 1]`. A fleet's compiled orders live in `G.universe.fleet[i].orders`
 * and its next statement (1-based; 0 = no orders) in `.nextOrder`.
 *
 * Sharing rules (they mirror the Pascal, where GetFleetCode copies the POINTER):
 *  - getFleetCode returns the fleet's LIVE array (shared, not a copy).
 *  - setFleetCode stores the given array BY REFERENCE (ownership passes to the fleet).
 *  - disposeOrders empties the given array IN PLACE; addOrders appends IN PLACE.
 *    So `disposeOrders(getFleetCode(f))` clears the fleet's orders, with or without
 *    a following setFleetCode (in Pascal the fleet would be left with a dangling
 *    pointer; every such caller also resets the next statement to 0 or destroys the fleet).
 *  - initializeOrders / compileOrders return NEW arrays.
 *  - Never store one array in two fleets.
 */
import { G } from './state';
import { tbl } from './int';
import { sameID, sameXY } from './misc';
import { getLocation, getName, ShortFormat } from './primintr';
import {
  CommandRecord, Empire, IDNumber, Location, OrderStructure, ResourceTypes, TextStructure,
  DestCOM, NoCOM, RepeatCOM, SweepCOM, TransCOM, WaitCOM,
  EmptyQuadrant, Limbo, NoLocation, NoRes, fgt, tri,
} from './types';

export type { CommandRecord, OrderStructure } from './types';
export {
  CommandTypes, NoCOM, DestCOM, TransCOM, RepeatCOM, AbortCOM, SweepCOM, StopCOM, WaitCOM,
} from './types';

/* ---------------------------------------------------------------- constants */

/** Order errors. */
export const NoOER = 0;
export const BadCommandOER = 1;
export const BadDestOER = 2;
export const BadResourceOER = 3;
export const BadTransferOER = 4;

const MaxNoOfParms = 4;

/** [fgt..tri] */
const ResourceName: string[] = tbl(fgt, [
  'FGT', 'HKR', 'JMP', 'JTN', 'PEN', 'STR', 'TRN',
  'MEN', 'NNJ', 'AMB', 'CHE', 'MET', 'SUP', 'TRI',
]);

/** [1..MaxNoOfParms] of String32 */
type ParmArray = string[];

/* --------------------------------------------------------------- procedures */

/**
 * `PROCEDURE AddOrders(VAR Code: OrderStructure; NewComm: CommandRecord)` — appends a command.
 * VAR Code is MUTATED IN PLACE (a COPY of `newComm` is pushed, as Pascal copies the record).
 */
export function addOrders(code: OrderStructure, newComm: CommandRecord): void {
  code.push({ ...newComm });
}

/** Strg.AllUpCase: only 'a'..'z' are converted. */
function allUpCase(strg: string): string {
  return strg.replace(/[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * Pascal SplitLine(Line; VAR Parm): splits the line at blanks into at most MaxNoOfParms words
 * (each a String32). Everything after the 3rd word is run together, blanks removed, in Parm[4].
 * VAR Parm is output only → returned (1-based).
 * PASCAL-BUG: only Parm[1] and the parameters actually present are assigned; the rest of the
 * caller's (stack) array is uninitialised garbage in the Pascal — often the words of the
 * previously parsed line. Here missing parameters are empty strings.
 */
function splitLine(line: string): ParmArray {
  const parm: ParmArray = [];
  for (let i = 0; i <= MaxNoOfParms; i++) parm.push('');
  let pNum = 1;
  let skipBlanks = true;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === ' ') {
      if (!skipBlanks) {
        if (pNum < MaxNoOfParms) {
          pNum++;
          parm[pNum] = '';
        }
        skipBlanks = true;
      }
    } else {
      skipBlanks = false;
      // String32: characters beyond the 32nd are dropped.
      if (parm[pNum].length < 32) parm[pNum] += line[i];
    }
  }
  return parm;
}

/**
 * Pascal GetResourceType(Line; VAR Res; VAR Error). `res` is output; `error` is in/out
 * (only set on failure). On failure res is Succ(tri), as the Pascal search loop leaves it.
 */
function getResourceType(line: string, error: number): { res: ResourceTypes; error: number } {
  line = allUpCase(line);
  line = line.substring(0, 3);

  let res: ResourceTypes = fgt;
  while (res <= tri && ResourceName[res] !== line) res++;

  if (res > tri) error = BadResourceOER;
  return { res, error };
}

/**
 * Turbo Pascal `Val(S, V: Integer, Code)`: optional sign, then decimal digits or `$` + hex digits.
 * Returns ok=false where Val reports an error position.
 */
function valInteger(strg: string): { value: number; ok: boolean } {
  let i = 0;
  while (i < strg.length && strg[i] === ' ') i++; // Val skips leading blanks
  let negative = false;
  if (strg[i] === '+' || strg[i] === '-') {
    negative = strg[i] === '-';
    i++;
  }
  let hex = false;
  if (strg[i] === '$') {
    hex = true;
    i++;
  }
  const digits = strg.substring(i);
  if (digits.length === 0 || !(hex ? /^[0-9A-Fa-f]+$/ : /^[0-9]+$/).test(digits)) return { value: 0, ok: false };
  let value = parseInt(digits, hex ? 16 : 10);
  // Val parses into a LongInt and fails when that overflows.
  if (hex ? value > 0xffffffff : value > 2147483647 + (negative ? 1 : 0)) return { value: 0, ok: false };
  if (hex) value |= 0;
  if (negative) value = -value;
  // PASCAL-OVERFLOW: the LongInt result is stored into a 16-bit Integer without a range check
  // (the units are compiled without $R+), so e.g. "TRANSFER 40000 MET" compiles to -25536.
  value = (value << 16) >> 16;
  return { value, ok: true };
}

/** Pascal GetTransfer(Line; VAR Trans; VAR Error). `trans` is output; `error` is in/out (only set on failure). */
function getTransfer(line: string, error: number): { trans: number; error: number } {
  const { value, ok } = valInteger(line);
  if (!ok) error = BadTransferOER;
  return { trans: value, error };
}

/** Pascal GetDestination(Line; Emp; VAR Loc; VAR Error). `loc` is output; `error` is in/out (only set on failure). */
function getDestination(line: string, emp: Empire, error: number): { loc: Location; error: number } {
  // GetLocation takes a String32 (the parameters already are).
  const locn = getLocation(emp, line);
  if (sameID(locn.id, EmptyQuadrant) && sameXY(locn.xy, Limbo)) error = BadDestOER;
  return { loc: locn, error };
}

/**
 * Pascal ParseLine(Emp; Line; VAR Comm; VAR Error): converts an input line
 * (e.g. "TRANSFER 1000 metals") to a CommandRecord. Both VARs are outputs → returned.
 * (In the Pascal, Comm is the caller's variable and the fields of the variant not written for
 * this command keep whatever the previous line left there; here they are zeroed.)
 */
function parseLine(emp: Empire, line: string): { comm: CommandRecord; error: number } {
  const comm: CommandRecord = { typ: NoCOM, loc: NoLocation, res: NoRes, trns: 0 };
  let error = 0;
  line = allUpCase(line);
  const parm = splitLine(line);
  parm[1] = parm[1].substring(0, 4);
  if (parm[1] === 'TRAN') {
    comm.typ = TransCOM;
    const r = getResourceType(parm[3], error);
    comm.res = r.res;
    error = r.error;
    // A bad amount overrides a bad resource.
    const t = getTransfer(parm[2], error);
    comm.trns = t.trans;
    error = t.error;
  } else if (parm[1] === 'SRMS') {
    comm.typ = SweepCOM;
  } else if (parm[1] === 'DEST') {
    comm.typ = DestCOM;
    const d = getDestination(parm[2], emp, error);
    comm.loc = d.loc;
    error = d.error;
  } else if (parm[1] === 'REPE') {
    comm.typ = RepeatCOM;
  } else if (parm[1] === 'WAIT') {
    comm.typ = WaitCOM;
  } else if (parm[1] === '') {
    comm.typ = NoCOM;
  } else {
    error = BadCommandOER;
    comm.typ = NoCOM;
  }
  return { comm, error };
}

/**
 * `PROCEDURE CompileOrders(Emp: Empire; VAR Source: TextStructure; VAR Code: OrderStructure;
 *  VAR Error,LineNo: Word)` — converts order text (one command per line, e.g. "TRANSFER 1000 metals")
 * to compiled orders; destinations are resolved with emp's names. Blank lines produce no command.
 * VAR Source is an input (not modified). VAR Code: the Pascal appends to a variable the caller has
 * just initialised (always empty) → output: a NEW array is returned as `code` (it holds the commands
 * compiled before the error, if any). VAR Error → `error` (NoOER..BadTransferOER). VAR LineNo →
 * `lineNo`: 1-based number of the offending line when error <> NoOER, otherwise 0 (Pascal leaves it
 * unassigned).
 */
export function compileOrders(emp: Empire, source: TextStructure): { code: OrderStructure; error: number; lineNo: number } {
  const code: OrderStructure = [];
  const noOfLines = source.length;
  let i = 1;
  let error = NoOER;
  let lineNo = 0;
  while (i <= noOfLines && error === NoOER) {
    // LineStr = STRING[80]
    const line = source[i - 1].substring(0, 80);
    const parsed = parseLine(emp, line);
    error = parsed.error;
    // Note: a TRANSFER / DESTINATION command with a bad argument is still added (as in the Pascal).
    if (parsed.comm.typ !== NoCOM) addOrders(code, parsed.comm);

    i++;
  }

  if (error !== NoOER) lineNo = i - 1;
  return { code, error, lineNo };
}

/**
 * `PROCEDURE DeCompileOrders(Emp: Empire; VAR Source: TextStructure; VAR Code: OrderStructure)` —
 * converts compiled orders back to text (destinations shown with emp's names, short format).
 * VAR Code is an input (not modified). VAR Source: the Pascal fills a freshly initialised text →
 * output: returned as a NEW array with one line per command FOLLOWED BY ONE EMPTY LINE (the Pascal
 * inserts a blank line after every command line, so an initialised one-line text ends up with
 * N + 1 lines; with no commands the result is `['']`).
 */
export function deCompileOrders(emp: Empire, code: OrderStructure): TextStructure {
  const source: TextStructure = [''];
  // PASCAL-BUG: Line is not assigned for command types the CASE does not list (NoCOM, AbortCOM,
  // StopCOM): the previous line is repeated (garbage for the first command; '' here).
  let line = '';
  for (let i = 1; i <= code.length; i++) {
    const comm = code[i - 1];
    switch (comm.typ) {
      case SweepCOM:
        line = 'SRMSweep';
        break;
      case DestCOM:
        line = 'DESTination ';
        line = line + getName(emp, comm.loc, ShortFormat);
        break;
      case TransCOM:
        line = 'TRANsfer ';
        // PORT-GUARD: res is outside fgt..tri only for a command compiled with BadResourceOER.
        line = line + String(comm.trns) + ' ' + (ResourceName[comm.res] ?? '');
        break;
      case RepeatCOM:
        line = 'REPEat';
        break;
      case WaitCOM:
        line = 'WAIT';
        break;
    }
    // TXTSetLine on the current (last) line, then InsertLine: a blank line follows.
    source[source.length - 1] = line.substring(0, 80);
    source.push('');
  }
  return source;
}

/**
 * `PROCEDURE DisposeOrders(VAR Code: OrderStructure)` — frees the orders: empties the array
 * IN PLACE (`code.length = 0`). See the sharing rules in the file header.
 */
export function disposeOrders(code: OrderStructure): void {
  code.length = 0;
}

/** `FUNCTION FleetNextStatement(FltID: IDNumber): Word` — the fleet's next order statement (1-based); 0 = no orders. */
export function fleetNextStatement(fltID: IDNumber): number {
  return G.universe.fleet[fltID.index]!.nextOrder;
}

/**
 * `PROCEDURE GetCommandRecord(VAR Code: OrderStructure; CNum: Word; VAR Comm: CommandRecord)` —
 * command number cNum (1-BASED: `code[cNum - 1]`). VAR Code is an input; VAR Comm is output only →
 * returned as a COPY of the record.
 */
export function getCommandRecord(code: OrderStructure, cNum: number): CommandRecord {
  return { ...code[cNum - 1] };
}

/**
 * `PROCEDURE GetFleetCode(FltID: IDNumber; VAR Code: OrderStructure)` — the fleet's compiled orders.
 * VAR Code is output only → returns the fleet's LIVE array `G.universe.fleet[fltID.index].orders`
 * (shared, NOT a copy).
 */
export function getFleetCode(fltID: IDNumber): OrderStructure {
  return G.universe.fleet[fltID.index]!.orders;
}

/**
 * `PROCEDURE InitializeOrders(VAR Code: OrderStructure)` — an empty order structure.
 * VAR Code is output only → returns a NEW empty array.
 */
export function initializeOrders(): OrderStructure {
  return [];
}

/** `FUNCTION NumberOfCommands(VAR Code: OrderStructure): Word` — `code.length`. VAR Code is an input. */
export function numberOfCommands(code: OrderStructure): number {
  return code.length;
}

/**
 * `PROCEDURE SetFleetCode(FltID: IDNumber; VAR Code: OrderStructure)` — sets the fleet's compiled
 * orders. VAR Code is an input; the array is stored BY REFERENCE (not copied): the caller must not
 * keep using it for another fleet.
 */
export function setFleetCode(fltID: IDNumber, code: OrderStructure): void {
  G.universe.fleet[fltID.index]!.orders = code;
}

/** `PROCEDURE SetFleetNextStatement(FltID: IDNumber; Com: Word)` — sets the fleet's next order statement (0 = no orders). */
export function setFleetNextStatement(fltID: IDNumber, com: number): void {
  G.universe.fleet[fltID.index]!.nextOrder = com;
}
