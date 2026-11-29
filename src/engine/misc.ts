/**
 * Miscellaneous geometry, fleet and industry helpers.
 *
 * Translated from MISC.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G } from './state';
import { expnt, greaterInt, round } from './int';
import {
  CargoArray, DefnsArray, IDNumber, IndusArray, IndusTypes, Location, MaxResources, ShipArray, TechLevel,
  XYCoord, LAM, ion, fgt, trn, jtn, men, tri, SYGInd, SYTInd,
} from './types';
import { CargoSpace, FuelCap, FuelCons, K1, K2, K3, MPower, TechAdj, TrnAdj } from './datacnst';

/** Military power of a force of ships and defenses. See MPower. */
export function militaryPower(ship: ShipArray, defns: DefnsArray): number {
  let temp = 0;
  for (let resI = LAM; resI <= ion; resI++) temp += defns[resI] * MPower[resI];
  for (let resI = fgt; resI <= trn; resI++) temp += ship[resI] * MPower[resI];
  return temp;
}

export function hiLo(ind: number): string {
  if (ind >= 0 && ind <= 10) return 'no ';
  if (ind >= 11 && ind <= 25) return 'Lo-';
  if (ind >= 26 && ind <= 50) return 'Lo+';
  if (ind >= 51 && ind <= 75) return 'Hi-';
  if (ind >= 76 && ind <= 100) return 'Hi+';
  return '---';
}

export function yesNo(ind: number): string {
  if (ind === 0) return '   no';
  if (ind >= 1 && ind <= 500) return ' yes-';
  if (ind >= 501 && ind <= 1500) return ' yes1';
  if (ind >= 1501 && ind <= 2500) return ' yes2';
  if (ind >= 2501 && ind <= 3500) return ' yes3';
  if (ind >= 3501 && ind <= 4500) return ' yes4';
  if (ind >= 4501 && ind <= 5500) return ' yes5';
  if (ind >= 5501 && ind <= 6500) return ' yes6';
  if (ind >= 6501 && ind <= 7500) return ' yes7';
  if (ind >= 7501 && ind <= 8500) return ' yes8';
  if (ind >= 8501 && ind <= 9500) return ' yes9';
  if (ind >= 9501 && ind <= 9999) return ' yes+';
  return ' ----';
}

/** Makes sure that no value for a thing goes above MaxResources (or below 0). Truncates. */
export function thgLmt(x: number): number {
  if (x > MaxResources) return MaxResources;
  if (x < 0) return 0;
  return Math.trunc(x);
}

/** Note: row/column 0 is outside the galaxy. */
export function inGalaxy(x: number, y: number): boolean {
  return x > 0 && y > 0 && x <= G.sizeOfGalaxy && y <= G.sizeOfGalaxy;
}

/** Chebyshev distance. */
export function distance(first: XYCoord, second: XYCoord): number {
  return greaterInt(Math.abs(first.x - second.x), Math.abs(first.y - second.y));
}

export function sameXY(coord1: XYCoord, coord2: XYCoord): boolean {
  return coord1.x === coord2.x && coord1.y === coord2.y;
}

export function sameID(id1: IDNumber, id2: IDNumber): boolean {
  return id1.objTyp === id2.objTyp && id1.index === id2.index;
}

export function sameLocation(c1: Location, c2: Location): boolean {
  return sameXY(c1.xy, c2.xy) && sameID(c1.id, c2.id);
}

/* --------------------------------------------------------- fleet routines */

/** True if there are no ships in `sh`. */
export function noShips(sh: ShipArray): boolean {
  for (let shI = fgt; shI <= trn; shI++) if (sh[shI] !== 0) return false;
  return true;
}

/** Maximum fuel that can be loaded on the given ship distribution. */
export function fuelCapacity(sh: ShipArray): number {
  let temp1 = 1;
  for (let shpI = fgt; shpI <= trn; shpI++) temp1 += (FuelCap[shpI] / 100) * sh[shpI];
  return temp1;
}

/** Units of fuel that the fleet uses per year. */
export function fuelConsumption(sh: ShipArray, cr: CargoArray): number {
  let temp1 = 1;
  for (let thgI = fgt; thgI <= trn; thgI++) temp1 += (FuelCons[thgI] / 1000) * sh[thgI];
  for (let thgI = men; thgI <= tri; thgI++) temp1 += (FuelCons[thgI] / 1000) * cr[thgI];
  return temp1;
}

/**
 * Free cargo space left in the fleet in units of transports. A fleet need not
 * be balanced: this returns a negative number if necessary.
 */
export function fleetCargoSpace(sh: ShipArray, cr: CargoArray): number {
  let freeSpace = sh[trn] + sh[jtn] * TrnAdj[jtn];
  for (let thgI = men; thgI <= tri; thgI++) freeSpace -= cr[thgI] / CargoSpace[thgI];
  return round(freeSpace);
}

/* ------------------------------------------------------ industry routines */

/** The type of ship industry that dominates this industrial array. */
export function shipYardInd(ind: IndusArray): IndusTypes {
  let temp: IndusTypes = SYGInd;
  let greatestInd = ind[SYGInd];
  for (let indI = SYGInd; indI <= SYTInd; indI++) {
    if (ind[indI] > greatestInd) {
      temp = indI;
      greatestInd = ind[indI];
    }
  }
  return temp;
}

/** Total Industrial Production (TIP) of a world given population and tech level. */
export function totalProd(pop: number, tech: TechLevel): number {
  if (pop <= 0) pop = 1;
  let temp1 = (K1 * expnt(pop + K2, K3) * TechAdj[tech]) / 100;
  if (temp1 > 999) temp1 = 999;
  else if (temp1 < 0) temp1 = 0;
  return round(temp1);
}

/* ------------------------------------------------ ships and cargo routines */

/** Adds sh2/cr2 into sh/cr (in place). sh2 and cr2 are unchanged. */
export function addThings(sh: ShipArray, cr: CargoArray, sh2: ShipArray, cr2: CargoArray): void {
  for (let a = fgt; a <= trn; a++) sh[a] = thgLmt(sh[a] + sh2[a]);
  for (let a = men; a <= tri; a++) cr[a] = thgLmt(cr[a] + cr2[a]);
}

/** Subtracts sh2/cr2 from sh/cr (in place). sh2 and cr2 are unchanged. */
export function subThings(sh: ShipArray, cr: CargoArray, sh2: ShipArray, cr2: CargoArray): void {
  for (let a = fgt; a <= trn; a++) sh[a] = thgLmt(sh[a] - sh2[a]);
  for (let a = men; a <= tri; a++) cr[a] = thgLmt(cr[a] - cr2[a]);
}

/**
 * Pascal MoveThings(NoOfThg, VAR Source, VAR Dest): moves `noOfThg` things
 * from source to dest; if there are not enough at source, moves only as many
 * as there are. Returns the new [source, dest].
 */
export function moveThings(noOfThg: number, source: number, dest: number): [source: number, dest: number] {
  if (source > noOfThg) return [thgLmt(source - noOfThg), thgLmt(dest + noOfThg)];
  return [0, thgLmt(dest + source)];
}
