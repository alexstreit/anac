/**
 * What UPDATE.PAS UpdateRevolution is expected to do to a world's revolution index at the end of
 * the year, as numbers (no drawing). Not in the original, which shows the owner only a band.
 */
import { IDNumber, CapTyp, BseTyp, men, nnj } from '../../engine/types';
import { OptMilitary } from '../../engine/datacnst';
import { div, round } from '../../engine/int';
import { getRevIndex, getStatus, getType, totalRevIndex } from '../../engine/primintr';

export interface UnrestForecast {
  /** Legions + 5 x ninja legions, as they will be when the index is updated. */
  military: number;
  /** The garrison optimum for the designation and population (the game varies it by up to 10%). */
  optimum: number;
  /** Rise from shortages, starvation, exhausted trillum and addiction (already in the forecast). */
  shocks: number;
  /** The yearly drift, lowest and highest. */
  lo: number;
  hi: number;
  /** The empire-wide unrest figure the drift is built on (0 for a capital's own rule). */
  empire: number;
  /** What the garrison does: nothing, calms (tLo..tHi), may be resented (0..tHi), or exempt. */
  garrison: 'none' | 'calms' | 'resented' | 'exempt';
  tLo: number;
  tHi: number;
  /** The index expected after the update, lowest and highest (0..100). */
  endLo: number;
  endHi: number;
}

export function unrestForecast(obj: IDNumber, next: { cargo: number[]; pop: number; revIndex: number }): UnrestForecast {
  const emp = getStatus(obj);
  const typ = getType(obj);
  const rev = getRevIndex(obj);
  const clamp = (n: number): number => Math.max(0, Math.min(100, n));

  const military = next.cargo[men] + 5 * next.cargo[nnj];
  const optimum = round((next.pop / 150) * OptMilitary[typ]);
  const shocks = next.revIndex - rev;

  const empire = totalRevIndex(emp);
  let lo: number;
  let hi: number;
  if (typ === CapTyp) {
    lo = -30; hi = -20;
  } else {
    // RndVar(TotalRevIndex,50): +/-50% of the figure. A negative figure has no spread (its range
    // comes out backwards and Rnd then returns the first bound), so it counts for half.
    const t = Math.trunc(empire * 0.5);
    lo = empire - t - 5;
    hi = (empire >= 0 ? empire + t : empire - t) + 2;
  }

  // The garrison acts on the index after the drift, against an optimum that varies by 10%.
  let garrison: UnrestForecast['garrison'] = 'none';
  let tLo = 0;
  let tHi = 0;
  const excess = military - optimum;
  const afterLo = clamp(next.revIndex + lo);
  const afterHi = clamp(next.revIndex + hi);
  if (excess > 0) {
    if (afterHi > 30) {
      garrison = 'calms';
      tLo = -Math.max(1, div(excess + round(optimum / 10), 100));
      tHi = afterLo > 30 && military > optimum * 1.1 ? -1 : 0;
    }
    if (afterLo <= 30) {
      if (typ !== CapTyp && typ !== BseTyp) {
        if (garrison === 'none') garrison = 'resented';
        tHi = 15;
      } else if (garrison === 'none') garrison = 'exempt';
    }
  }
  return {
    military, optimum, shocks, lo, hi, empire, garrison, tLo, tHi,
    endLo: clamp(afterLo + tLo), endHi: clamp(afterHi + tHi),
  };
}
