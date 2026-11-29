/**
 * Scenario-file tokenizer (a small deterministic finite automaton).
 *
 * Translated from DFA.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The original reads from a Pascal `TEXT` file. The port reads from a string
 * through `TextInput`, which reproduces the three Turbo Pascal text-file
 * primitives the scenario code mixes freely on ONE file position:
 * `Read(F,Ch)` (the tokenizer), `ReadLn(F,S)` (intro text, SkipText,
 * SkipDescriptions, SCENA.PAS) and `EoF(F)`.
 */

export const EoFCh = '\x1a';
export const ReturnCh = '\r';
export const LineFeedCh = '\n';
export const TabCh = '\t';

/** Pascal `WhiteSpace: SET OF Char`. Test with `WhiteSpace.has(ch)`. */
export const WhiteSpace: ReadonlySet<string> = new Set([EoFCh, ReturnCh, LineFeedCh, TabCh, ' ']);

/**
 * A Pascal `TEXT` file opened for reading, held in memory.
 *
 * (Port infrastructure; no Pascal counterpart. Fully implemented.)
 * Semantics follow the Turbo Pascal run-time library: the file ends at the
 * physical end or at the first Ctrl-Z (#26); reading at end of file yields
 * `EoFCh` without advancing. `Read(F,Ch)` returns CR and LF as ordinary
 * characters. For `ReadLn` the end-of-line marker is CR (a following LF is
 * swallowed with it); see `readLn` for what that means when Read and ReadLn
 * are mixed. Files with lone-LF line ends (not the original format) are also
 * accepted.
 */
export class TextInput {
  readonly text: string;
  /** Index of the next character to be read (0-based). */
  pos = 0;
  /** Index one past the last readable character (physical end or first Ctrl-Z). */
  private readonly end: number;

  constructor(text: string) {
    this.text = text;
    const z = text.indexOf(EoFCh);
    this.end = z < 0 ? text.length : z;
  }

  /** Pascal `Reset(F)`: back to the start of the file. */
  reset(): void {
    this.pos = 0;
  }

  /** Pascal `EoF(F)`. */
  eof(): boolean {
    return this.pos >= this.end;
  }

  /**
   * Pascal `Read(F, Ch)`: the next character, including CR and LF.
   * At end of file returns `EoFCh` (and stays there).
   */
  read(): string {
    if (this.pos >= this.end) return EoFCh;
    return this.text[this.pos++];
  }

  /**
   * Pascal `ReadLn(F, S)` (use the result) or `ReadLn(F)` (ignore it): the rest
   * of the current line without its terminator; the position moves to the
   * start of the next line. At end of file returns ''.
   *
   * Turbo Pascal reads the string up to the next CR (or end of file), then
   * skips that CR and one LF after it. LF by itself is NOT an end-of-line
   * marker. This matters when ReadLn follows the tokenizer: a token that ended
   * at a line break was ended by its CR (which `Read` consumed), so the LF is
   * still unread, and the following ReadLn returns that LF plus the WHOLE NEXT
   * LINE. (That is why ScenarioIntroduction's `ReadLn(SF)` after the BEGINTEXT
   * token swallows the line after BEGINTEXT; every scenario has a blank line
   * there.) This is reproduced: an LF at the starting position that directly
   * follows a CR is ordinary data.
   *
   * Port extension: any other LF (a "lone" LF, i.e. a file with Unix line
   * ends) is accepted as an end-of-line marker, and the case above behaves the
   * same way for such files (the line after the token's line is consumed).
   *
   * The result is NOT truncated; a caller reading into a `LineStr` (STRING[80])
   * truncates it itself where that matters.
   */
  readLn(): string {
    const start = this.pos;
    let i = start;
    while (i < this.end) {
      const c = this.text[i];
      if (c === ReturnCh) break;
      if (c === LineFeedCh && !(i > 0 && this.text[i - 1] === ReturnCh)) break;
      i++;
    }
    const line = this.text.slice(start, i);
    if (i < this.end) {
      if (this.text[i] === ReturnCh) {
        i++;
        if (i < this.end && this.text[i] === LineFeedCh) i++;
      } else {
        i++; // lone LF
      }
    }
    this.pos = i;
    return line;
  }

  /**
   * 1-based number of the line containing the next character to be read
   * (for error reporting; not in the original). After a token that ended at a
   * line break this is already the following line.
   */
  lineNumber(): number {
    let n = 1;
    const stop = Math.min(this.pos, this.text.length);
    for (let i = 0; i < stop; i++) {
      const c = this.text[i];
      if (c === LineFeedCh) n++;
      else if (c === ReturnCh && this.text[i + 1] !== LineFeedCh) n++;
    }
    return n;
  }
}

const EoFMessage = 'ERROR: Unexpected end of file.';
const LBrkMessage = 'ERROR: Unexpected line break.';

/** Capacity of a Pascal `LineStr` (STRING[80]). */
const LineStrMax = 80;

/** Pascal `StateTypes` of DFA1NextToken. */
enum State { Start, Comment, Quote, Slash1, Slash2, Token1, Token2, Final }

/**
 * Turbo Pascal `Val(S, V: LongInt, Code)`: the value, or null when Code <> 0.
 * Accepts leading blanks, an optional sign, then decimal digits or `$` and
 * hexadecimal digits; nothing may follow; the value must fit a LongInt.
 */
function valLongInt(s: string): number | null {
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
    v = v | 0; // $FFFFFFFF is -1
    if (m[1] === '-') v = -v | 0;
  }
  return v;
}

/**
 * Pascal: FUNCTION DFA1NextToken(VAR Input: TEXT; VAR Error: Boolean): LineStr;
 *
 * Returns the next token of `input`, reading character by character with
 * `input.read()` (so the position is left just AFTER the character that ended
 * the token). Syntax recognised (keep the original 8-state machine
 * Start/Comment/Quote/Slash1/Slash2/Token1/Token2/Final exactly):
 *  - tokens are separated by white space;
 *  - "..." makes a token that may contain spaces;
 *  - \ escapes the next character (inside or outside quotes);
 *  - ; starts a comment that runs to the end of the line.
 *
 * VAR mapping: `input` is mutated in place (its position advances);
 * `Error` is an output → `error`. On error `result` is the error message
 * ('ERROR: Unexpected end of file.' / 'ERROR: Unexpected line break.').
 */
export function dfa1NextToken(input: TextInput): { result: string; error: boolean } {
  let error = false;
  let token = '';
  let state: State = State.Start;

  // Token is a LineStr (STRING[80]): appending to a full string is silently dropped.
  const add = (ch: string): void => {
    if (token.length < LineStrMax) token += ch;
  };

  do {
    const ch = input.read();
    switch (state) {
      case State.Start:
        if (ch === ';') state = State.Comment;
        else if (ch === '"') state = State.Quote;
        else if (ch === '\\') state = State.Slash2;
        else if (ch === EoFCh) {
          error = true;
          token = EoFMessage;
        } else if (!WhiteSpace.has(ch)) {
          state = State.Token2;
          add(ch);
        }
        break;
      case State.Comment:
        if (ch === ReturnCh || ch === LineFeedCh) state = State.Start;
        else if (ch === EoFCh) {
          error = true;
          token = EoFMessage;
        }
        break;
      case State.Quote:
        // PASCAL-BUG (kept): an empty string "" does not make a token; the
        // machine just goes back to Start and returns the token after it.
        if (ch === '"') state = State.Start;
        else if (ch === '\\') state = State.Slash1;
        else if (ch === EoFCh || ch === ReturnCh || ch === LineFeedCh) {
          error = true;
          token = LBrkMessage;
        } else {
          state = State.Token1;
          add(ch);
        }
        break;
      case State.Slash1:
        if (ch === EoFCh || ch === LineFeedCh || ch === ReturnCh) {
          error = true;
          token = LBrkMessage;
        } else {
          state = State.Token1;
          add(ch);
        }
        break;
      case State.Slash2:
        if (ch === EoFCh || ch === LineFeedCh || ch === ReturnCh) {
          error = true;
          token = LBrkMessage;
        } else {
          state = State.Token2;
          add(ch);
        }
        break;
      case State.Token1:
        // A quoted token is also (silently) ended by a line break or end of file.
        if (ch === '"' || ch === LineFeedCh || ch === ReturnCh || ch === EoFCh) state = State.Final;
        else if (ch === '\\') state = State.Slash1;
        else add(ch);
        break;
      case State.Token2:
        // Note: ';' and '"' inside an unquoted token are ordinary characters.
        if (WhiteSpace.has(ch)) state = State.Final;
        else if (ch === '\\') state = State.Slash2;
        else add(ch);
        break;
      default:
        break;
    }
  } while (!(state === State.Final || error));

  return { result: token, error };
}

/**
 * Pascal: FUNCTION DFANextInteger(VAR Input: TEXT; VAR Error: Boolean): LongInt;
 *
 * Next token converted with Pascal `Val`. `error` is true if the token was bad
 * OR is not a valid integer.
 *
 * VAR mapping: `input` mutated in place; `Error` output → `error`.
 * PASCAL-BUG: when the number is malformed the Pascal function result is left
 * undefined; the port returns `result: 0` in that case.
 */
export function dfaNextInteger(input: TextInput): { result: number; error: boolean } {
  const tok = dfa1NextToken(input);
  const value = valLongInt(tok.result);
  if (value !== null) return { result: value, error: tok.error };
  return { result: 0, error: true };
}
