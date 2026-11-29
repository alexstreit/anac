/**
 * Berserker empires.
 *
 * Translated from NPE04.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Mapping of the Pascal `DataPtr: Pointer`: the per-empire record lives in
 * `G.npeData[emp].data` (npetypes.ts) and is passed here already typed as
 * `BerserkerDataRecord`; NPE.PAS (npe.ts) does the dispatch on `G.npeData[emp].typ`.
 *
 * Not ported: LoadBerserkerNPE / SaveBerserkerNPE (`VAR GameFile: FILE` block I/O;
 * saving a game is serialising G).
 */
import { G } from './state';
import { div, greaterInt, lesserInt, randomReal, rnd, round } from './int';
import {
  DefnsArray, Empire, EmptyQuadrant, IDNumber, IndusTypes, Limbo, MaxNoOfStarbases, NoOfFleetsPerEmpire,
  TechLevel, XYCoord,
  Base, BioInd, FReady, Flt, LAM, Pln, TriInd,
  che, cmm, frt, men, met, nnj, tri,
  id, loc, newResArray, xy,
} from './types';
import {
  BaseDataArray, BerserkerDataRecord, FleetDataArray,
  AttackBMS, BSRKAttackMSN, BSRKReturnMSN, DefendBMS, FindHomeBMS, RefuelBMS, WaitForAttackBMS, WanderAroundBMS,
  newBaseDataArray, newFleetDataArray,
} from './npetypes';
import {
  MaxNoOfRegions, RegionCapitalArray,
  createRegionArray, deployBattleFleet, enforceNPEDataLinks, implementJumpAttackMSN, plunderWorld, setEmpireDefenses,
} from './npeintr';
import { distance, militaryPower, sameID } from './misc';
import {
  getBaseType, getCapital, getCargo, getCoord, getDefns, getFleetStatus, getIndus, getPopulation, getShips,
  getStatus, npeDataIndex, putIndus, setPopulation, setTech,
} from './primintr';
import { BseBlocked, DthHolo, IndDs, RTech, WHolo, addNews, getNewsList } from './news';
import { abortFleet, destroyFleet, setFleetDestination } from './fleet';
import { AttDestroyedART, AttackResultTypes, DefConqueredART } from './attack';

/** If base power is below this, need to resupply */
const MinBasePower = 100000;
/** Do not go home if not at least this close */
const MaxDistanceToHome = 10;

/**
 * Pascal: PROCEDURE GetNearestBSRKBase (Emp: Empire; FltID: IDNumber; VAR BaseID: IDNumber);
 * VAR BaseID is output only → returned. (Not called anywhere in the original either.)
 */
function getNearestBSRKBase(emp: Empire, fltID: IDNumber): IDNumber {
  let baseID: IDNumber = EmptyQuadrant;
  const fltXY = getCoord(fltID);
  let bestDistance = 1000;

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const testID = id(Base, i);
      const sTyp = getBaseType(testID);

      if (sTyp === cmm || sTyp === frt) {
        const testXY = getCoord(testID);
        if (distance(fltXY, testXY) < bestDistance) {
          bestDistance = distance(fltXY, testXY);
          baseID = testID;
        }
      }
    }
  }

  if (bestDistance === 1000) baseID = getCapital(emp);
  return baseID;
}
void getNearestBSRKBase;

/**
 * Pascal: PROCEDURE NewBSRKBaseTarget (Emp: Empire; BaseID: IDNumber; VAR BaseData: BaseDataArray);
 * `baseData` is mutated in place.
 */
function newBSRKBaseTarget(emp: Empire, baseID: IDNumber, baseData: BaseDataArray): void {
  let bestDistance = 1000;
  let bestTargetID: IDNumber = EmptyQuadrant;
  let bestTargetXY: XYCoord = Limbo;
  const baseXY = getCoord(baseID);
  const fltSh = getShips(baseID);
  const baseLAMs = getDefns(baseID)[LAM];
  // FillChar (FltDf, SizeOf(FltDf), 0): only the base's ships count.
  const basePower = militaryPower(fltSh, newResArray());

  if (basePower < MinBasePower) {
    baseData[baseID.index].mission = FindHomeBMS;
  } else {
    for (let i = 1; i <= G.noOfPlanets; i++) {
      const testID = id(Pln, i);
      if (getStatus(testID) !== emp) {
        const testCr = getCargo(testID);
        if (testCr[met] + testCr[che] > 2000 || testCr[tri] > 1000) {
          const testSh = getShips(testID);
          let testDf: DefnsArray;
          if (baseLAMs < 4000) testDf = getDefns(testID);
          else testDf = newResArray();

          if (basePower + round(basePower * randomReal()) > militaryPower(testSh, testDf)) {
            const testXY = getCoord(testID);
            if (distance(testXY, baseXY) < bestDistance) {
              bestDistance = distance(testXY, baseXY);
              bestTargetID = testID;
              bestTargetXY = testXY;
            }
          }
        }
      }
    }

    if (bestDistance < 1000) {
      baseData[baseID.index].mission = AttackBMS;
      baseData[baseID.index].targetID = bestTargetID;
      setFleetDestination(baseID, bestTargetXY);
    } else {
      // If no targets found, wander around randomly
      baseData[baseID.index].mission = WanderAroundBMS;
      baseData[baseID.index].count = 0;

      const tx = rnd(1, G.sizeOfGalaxy);
      const ty = rnd(1, G.sizeOfGalaxy);
      setFleetDestination(baseID, xy(tx, ty));
    }
  }
}

function bsrkDestroyWorld(emp: Empire, targetID: IDNumber): void {
  void emp;
  const owner = getStatus(targetID);
  const locn = loc(Limbo, targetID);
  addNews(owner, WHolo, locn, 0, 0, 0);

  // Kill population
  // (For a population below 10 `deaths` is negative; in the Pascal the Word wraps, and
  // Pop - Deaths comes out as 10 either way.)
  const pop = getPopulation(targetID);
  const deaths = lesserInt(pop - 10, greaterInt(div(pop, 2), 100 + rnd(1, 100)));
  setPopulation(targetID, pop - deaths);
  addNews(owner, DthHolo, locn, deaths, 0, 0);

  // Destroy industry
  const indus = getIndus(targetID);
  for (let ind: IndusTypes = BioInd; ind <= TriInd; ind++) {
    let indLost: number;
    if (rnd(1, 2) === 1) {
      // PASCAL-BUG: GreaterInt(Indus, Indus - Rnd(10,50)) is always Indus itself, so the
      // random loss is ignored and the whole industry is lost (it always drops to zero).
      // LesserInt / a plain Rnd(10,50) capped at Indus was presumably intended.
      indLost = greaterInt(indus[ind], indus[ind] - rnd(10, 50));
    } else {
      indLost = div(indus[ind], 2);
    }

    if (indLost > 0) {
      indus[ind] = indus[ind] - indLost;
      addNews(owner, IndDs, locn, indLost, ind, 0);
    }
  }
  putIndus(targetID, indus);

  // Revert technology
  const newTech: TechLevel = rnd(0, 2);
  setTech(targetID, newTech);
  addNews(owner, RTech, locn, newTech, 0, 0);
}

function bsrkCourseCorrection(emp: Empire, fltID: IDNumber, fleetData: FleetDataArray): void {
  void emp;
  const fd = fleetData[npeDataIndex(fltID)];
  if (fd.mission === BSRKReturnMSN) {
    // The home base roams: keep chasing it.
    const baseXY = getCoord(fd.targetID);
    setFleetDestination(fltID, baseXY);
  }
}

/**
 * Pascal: PROCEDURE GetPowerToUse(TargetID: IDNumber; VAR FleetPower,FleetGAT: LongInt);
 * Both VARs are outputs → returned.
 */
function getPowerToUse(targetID: IDNumber): { fleetPower: number; fleetGAT: number } {
  const ships = getShips(targetID);
  const cargo = getCargo(targetID);
  const defns = getDefns(targetID);

  const targetDefense = militaryPower(ships, defns);
  const targetMen = cargo[men] + 4 * cargo[nnj] + 10;

  // Two draws, left to right: Rnd(2,5) then Rnd(2,25).
  const r1 = rnd(2, 5);
  const r2 = rnd(2, 25);
  const fleetPower = 50000 + r1 * targetDefense + div(targetDefense, r2);
  const fleetGAT = 2 * targetMen;
  return { fleetPower, fleetGAT };
}

function deployBSRKAttackMSN(emp: Empire, baseID: IDNumber, targetID: IDNumber, fleetData: FleetDataArray): void {
  const { fleetPower, fleetGAT } = getPowerToUse(targetID);
  deployBattleFleet(emp, fleetData, baseID, fleetPower, fleetGAT, BSRKAttackMSN, targetID);
}

function implementBSRKReturnMSN(emp: Empire, fltID: IDNumber, baseID: IDNumber, data: BerserkerDataRecord): void {
  if (emp === getStatus(baseID)) {
    abortFleet(fltID, baseID, true);
    destroyFleet(fltID);

    newBSRKBaseTarget(emp, baseID, data.baseData);
  } else {
    destroyFleet(fltID);
  }
}

function implementBSRKAttackMSN(
  emp: Empire, fltID: IDNumber, baseID: IDNumber, targetID: IDNumber, data: BerserkerDataRecord,
): void {
  const result: AttackResultTypes = implementJumpAttackMSN(emp, fltID, targetID, baseID, data.fleetData);

  if (result === DefConqueredART) {
    plunderWorld(emp, fltID, targetID);
    if (rnd(1, 3) === 1) bsrkDestroyWorld(emp, targetID);
  }

  if (result === AttDestroyedART) {
    newBSRKBaseTarget(emp, baseID, data.baseData);
  } else {
    const baseXY = getCoord(baseID);
    // PORT-GUARD: if the fleet is gone although the result is not AttDestroyedART, the
    // Pascal would index FleetData through a nil fleet pointer.
    if (G.setOfActiveFleets.has(fltID.index)) {
      const fd = data.fleetData[npeDataIndex(fltID)];
      fd.mission = BSRKReturnMSN;
      fd.targetID = baseID; // (WITH scope: the record's TargetID, not the parameter)
      setFleetDestination(fltID, baseXY);
    }
  }
}

/** Pascal passes RCap by value and never uses it. */
function implementAttackBMS(emp: Empire, baseID: IDNumber, rCap: RegionCapitalArray, data: BerserkerDataRecord): void {
  void rCap;
  const bd = data.baseData[baseID.index];
  const sTyp = getBaseType(baseID);
  const baseXY = getCoord(baseID);
  const targetXY = getCoord(bd.targetID);
  const dist = distance(baseXY, targetXY);

  if ((sTyp === frt && dist <= 5) || dist === 1) {
    deployBSRKAttackMSN(emp, baseID, bd.targetID, data.fleetData);
    bd.mission = WaitForAttackBMS;
    bd.count = 0;
  }
}

/** PASCAL-BUG: an empty procedure in the original; a defending base does nothing at all. */
function implementDefendBMS(emp: Empire, baseID: IDNumber, rCap: RegionCapitalArray, baseData: BaseDataArray): void {
  void emp; void baseID; void rCap; void baseData;
}

function implementFindHomeBMS(emp: Empire, baseID: IDNumber, rCap: RegionCapitalArray, baseData: BaseDataArray): void {
  void emp;
  let bestDistance = 1000;
  let bestHomeID: IDNumber = EmptyQuadrant;
  const baseXY = getCoord(baseID);

  for (let i = 1; i <= MaxNoOfRegions; i++) {
    if (!sameID(rCap[i], EmptyQuadrant)) {
      const homeXY = getCoord(rCap[i]);
      if (distance(homeXY, baseXY) < bestDistance) {
        bestDistance = distance(homeXY, baseXY);
        bestHomeID = rCap[i];
      }
    }
  }

  if (bestDistance <= MaxDistanceToHome) {
    baseData[baseID.index].mission = RefuelBMS;
    baseData[baseID.index].targetID = bestHomeID;
    const testXY = getCoord(bestHomeID);
    setFleetDestination(baseID, testXY);
  } else {
    baseData[baseID.index].mission = WanderAroundBMS;
    baseData[baseID.index].count = 0;

    const tx = rnd(1, G.sizeOfGalaxy);
    const ty = rnd(1, G.sizeOfGalaxy);
    setFleetDestination(baseID, xy(tx, ty));
  }
}

function implementRefuelBMS(emp: Empire, baseID: IDNumber, rCap: RegionCapitalArray, data: BerserkerDataRecord): void {
  void rCap;
  const bd = data.baseData[baseID.index];
  const baseXY = getCoord(baseID);
  const targetXY = getCoord(bd.targetID);

  if (distance(baseXY, targetXY) < 5 && getStatus(bd.targetID) === emp) {
    // The home world sends everything it can spare to the base.
    deployBattleFleet(emp, data.fleetData, bd.targetID, 9000000, 9000000, BSRKReturnMSN, baseID);
    bd.mission = WaitForAttackBMS;
    bd.count = 0;
  }
}

function implementWaitForAttackBMS(
  emp: Empire, baseID: IDNumber, rCap: RegionCapitalArray, baseData: BaseDataArray,
): void {
  void rCap;
  const bd = baseData[baseID.index];
  if (bd.count > 10) {
    newBSRKBaseTarget(emp, baseID, baseData);
  } else if (bd.count === 3) {
    const baseXY = getCoord(baseID);
    setFleetDestination(baseID, baseXY);
    bd.count++;
  } else {
    bd.count++;
  }
}

function implementWanderAroundBMS(emp: Empire, baseID: IDNumber, baseData: BaseDataArray): void {
  const bd = baseData[baseID.index];
  if (bd.count > 10) {
    newBSRKBaseTarget(emp, baseID, baseData);
  } else {
    bd.count++;
  }
}

function bsrkReviewNews(emp: Empire, data: BerserkerDataRecord): void {
  function baseIsBlocked(baseID: IDNumber): void {
    const bd = data.baseData[baseID.index];
    const baseXY = getCoord(baseID);
    const targetXY = getCoord(bd.targetID);

    switch (bd.mission) {
      case AttackBMS: {
        if (distance(baseXY, targetXY) < 8) {
          deployBSRKAttackMSN(emp, baseID, bd.targetID, data.fleetData);
          bd.mission = WaitForAttackBMS;
          bd.count = 0;
        } else {
          bd.mission = WanderAroundBMS;
          bd.count = 0;

          const tx = rnd(1, G.sizeOfGalaxy);
          const ty = rnd(1, G.sizeOfGalaxy);
          setFleetDestination(baseID, xy(tx, ty));
        }
        break;
      }

      case DefendBMS:
        break;

      case RefuelBMS: {
        bd.mission = WanderAroundBMS;
        bd.count = 0;

        const tx = rnd(1, G.sizeOfGalaxy);
        const ty = rnd(1, G.sizeOfGalaxy);
        setFleetDestination(baseID, xy(tx, ty));
        break;
      }

      case WaitForAttackBMS:
        setFleetDestination(baseID, baseXY);
        break;

      case WanderAroundBMS: {
        const tx = rnd(1, G.sizeOfGalaxy);
        const ty = rnd(1, G.sizeOfGalaxy);
        setFleetDestination(baseID, xy(tx, ty));
        break;
      }

      default:
        break;
    } // case
  }

  const news = getNewsList(emp);
  // The list is live (as the Pascal linked list is): items appended while reviewing are visited too.
  for (let k = 0; k < news.length; k++) {
    const item = news[k];
    switch (item.headline) {
      case BseBlocked:
        baseIsBlocked(item.loc1.id);
        break;
      default:
        break;
    } // case
  }
}

function updateBases(emp: Empire, rCap: RegionCapitalArray, data: BerserkerDataRecord): void {
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const baseID = id(Base, i);
      const sTyp = getBaseType(baseID);
      if (sTyp === cmm || sTyp === frt) {
        switch (data.baseData[i].mission) {
          case AttackBMS: implementAttackBMS(emp, baseID, rCap, data); break;
          case DefendBMS: implementDefendBMS(emp, baseID, rCap, data.baseData); break;
          case FindHomeBMS: implementFindHomeBMS(emp, baseID, rCap, data.baseData); break;
          case RefuelBMS: implementRefuelBMS(emp, baseID, rCap, data); break;
          case WaitForAttackBMS: implementWaitForAttackBMS(emp, baseID, rCap, data.baseData); break;
          case WanderAroundBMS: implementWanderAroundBMS(emp, baseID, data.baseData); break;
          default:
            newBSRKBaseTarget(emp, baseID, data.baseData);
            break;
        } // case
      }
    }
  }
}

function updateFleets(emp: Empire, rCap: RegionCapitalArray, data: BerserkerDataRecord): void {
  void rCap;
  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    const fltID = id(Flt, data.fleetData[i].index);
    if (fltID.index > 0 && G.setOfActiveFleets.has(fltID.index)) {
      bsrkCourseCorrection(emp, fltID, data.fleetData);
      if (getFleetStatus(fltID) === FReady) {
        const fd = data.fleetData[i];
        switch (fd.mission) {
          case BSRKReturnMSN: implementBSRKReturnMSN(emp, fltID, fd.targetID, data); break;
          case BSRKAttackMSN: implementBSRKAttackMSN(emp, fltID, fd.homeBaseID, fd.targetID, data); break;
          default:
            destroyFleet(fltID);
            break;
        } // case
      }
    }
  }
}

/**
 * Pascal: PROCEDURE CleanUpBerserkerNPE(VAR DataPtr: Pointer);
 *
 * Pascal only Dispose()s the record. Nothing to free in the port: a no-op,
 * kept so npe.ts mirrors NPE.PAS.
 */
export function cleanUpBerserkerNPE(data: BerserkerDataRecord | null): void {
  void data;
}

/**
 * Pascal: PROCEDURE InitializeBerserkerNPE(Emp: Empire; VAR DataPtr: Pointer);
 *
 * Allocates and zeroes the berserker data, gives every command/fortress
 * starbase the empire already owns a first target, and picks the empire's
 * defense settings. (So the empire's starbases must exist before this is
 * called if they are to get targets.)
 * VAR mapping: DataPtr is output only → the new record is the RETURN VALUE;
 * the caller (initializeNPE) stores it in G.npeData[emp].data.
 */
export function initializeBerserkerNPE(emp: Empire): BerserkerDataRecord {
  const data: BerserkerDataRecord = {
    fleetData: newFleetDataArray(),
    baseData: newBaseDataArray(),
  };

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const baseID = id(Base, i);
      const sTyp = getBaseType(baseID);

      if (sTyp === cmm || sTyp === frt) newBSRKBaseTarget(emp, baseID, data.baseData);
    }
  }

  setEmpireDefenses(emp);
  return data;
}

/**
 * Pascal: PROCEDURE ImplementBerserkerNPE(Emp: Empire; DataPtr: Pointer);
 *
 * Plays one turn for berserker empire `emp`: enforce data links, review news,
 * update fleets and wandering bases. `data` is mutated in place.
 */
export function implementBerserkerNPE(emp: Empire, data: BerserkerDataRecord): void {
  enforceNPEDataLinks(emp, data.fleetData);
  const rCap = createRegionArray(emp);

  bsrkReviewNews(emp, data);
  updateFleets(emp, rCap, data);
  updateBases(emp, rCap, data);
}
