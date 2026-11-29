/**
 * Integer / real helpers and the random number generator.
 *
 * Translated from INT.PAS and REAL1.PAS, plus the Turbo Pascal runtime
 * behaviours (Round, Trunc, DIV, MOD, Random) that the rest of the port relies on.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G } from './state';
import { MaxInt } from './types';

/* ------------------------------------------------------ Pascal arithmetic */

/** Pascal `Trunc`: toward zero. */
export function trunc(x: number): number {
  return Math.trunc(x);
}

/** Pascal `Round`: nearest integer, halves away from zero. */
export function round(x: number): number {
  return x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5);
}

/** Pascal `a DIV b`: integer division truncating toward zero. */
export function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

/** Pascal `a MOD b`: remainder with the sign of the dividend (same as JS %). */
export function mod(a: number, b: number): number {
  return a % b;
}

/** Pascal `Sqr`. */
export function sqr(x: number): number {
  return x * x;
}

/** REAL1.PAS Expnt(Base, Exponent). */
export function expnt(base: number, exponent: number): number {
  return Math.pow(base, exponent);
}

/* -------------------------------------------------------------------- RNG */

/** Pascal `Randomize`: seed from the clock. */
export function randomize(): void {
  G.randSeed = (Date.now() ^ (Math.floor(Math.random() * 0x100000000))) >>> 0;
}

function nextSeed(): number {
  // Turbo Pascal's linear congruential generator.
  G.randSeed = (Math.imul(G.randSeed, 0x08088405) + 1) >>> 0;
  return G.randSeed;
}

/** Pascal `Random(Range)`: integer in 0..Range-1 (0 when Range <= 0). */
export function random(range: number): number {
  const s = nextSeed();
  if (range <= 0) return 0;
  return Math.floor((s / 0x100000000) * range);
}

/** Pascal `Random` with no argument: real in [0,1). */
export function randomReal(): number {
  return nextSeed() / 0x100000000;
}

/* ---------------------------------------------------------------- INT.PAS */

export function sgn(x: number): number {
  return x === 0 ? 0 : x < 0 ? -1 : 1;
}

/** Truncates a real to an integer in -MaxInt..MaxInt. */
export function intLmt(x: number): number {
  if (x > MaxInt) return MaxInt;
  if (x < -MaxInt) return -MaxInt;
  return Math.trunc(x);
}

export function greaterInt(a: number, b: number): number {
  return a > b ? a : b;
}

export function lesserInt(a: number, b: number): number {
  return a < b ? a : b;
}

/** Square root of X rounded to the nearest integer (same algorithm as the original). */
export function iSqrt(x: number): number {
  let oddSeq = -1;
  let square = 0;
  do {
    oddSeq += 2;
    square += oddSeq;
  } while (!(x < square));
  let root = (oddSeq >> 1) + 1;
  if (x <= square - root) root -= 1;
  return root;
}

/** Random number between min and max inclusive. If max<=min, min is returned WITHOUT drawing. */
export function rnd(min: number, max: number): number {
  if (max <= min) return min;
  return random(max - min + 1) + min;
}

/** An integer that is +/- `variation`% of `value`. */
export function rndVar(value: number, variation: number): number {
  const temp1 = Math.trunc(value * (variation / 100));
  return rnd(value - temp1, value + temp1);
}

/* ------------------------------------------------------------ set helpers */

/** Pascal set constructor: setOf(a, b, c). */
export function setOf<T extends number>(...items: T[]): Set<T> {
  return new Set(items);
}

/** Pascal [lo..hi]. */
export function rangeSet<T extends number>(lo: T, hi: T): Set<T> {
  const s = new Set<T>();
  for (let i: number = lo; i <= hi; i++) s.add(i as T);
  return s;
}

/** Pascal a + b (new set). */
export function union<T>(a: Iterable<T>, b: Iterable<T>): Set<T> {
  const s = new Set(a);
  for (const x of b) s.add(x);
  return s;
}

/** Pascal a - b (new set). */
export function diff<T>(a: Iterable<T>, b: Set<T>): Set<T> {
  const s = new Set<T>();
  for (const x of a) if (!b.has(x)) s.add(x);
  return s;
}

/** Pascal a * b (new set). */
export function inter<T>(a: Iterable<T>, b: Set<T>): Set<T> {
  const s = new Set<T>();
  for (const x of a) if (b.has(x)) s.add(x);
  return s;
}

/** Pascal a = b for sets. */
export function setEq<T>(a: Set<T>, b: Set<T>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** Pascal a <= b for sets (a is a subset of b). */
export function subset<T>(a: Set<T>, b: Set<T>): boolean {
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/**
 * Build an ordinal-indexed table for a Pascal typed constant declared
 * `ARRAY [lo..hi] OF T = (v0, v1, ...)`: result[lo + i] = values[i].
 */
export function tbl<T>(lo: number, values: T[]): T[] {
  const a: T[] = [];
  for (let i = 0; i < values.length; i++) a[lo + i] = values[i];
  return a;
}
