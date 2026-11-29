/**
 * Pirate empires.
 *
 * Translated from NPE01.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Mapping of the Pascal `DataPtr: Pointer`: the per-empire record lives in
 * `G.npeData[emp].data` (npetypes.ts) and is passed here already typed as
 * `PirateDataRecord`; NPE.PAS (npe.ts) does the dispatch on `G.npeData[emp].typ`.
 *
 * Not ported: LoadPirateNPE / SavePirateNPE (`VAR GameFile: FILE` block I/O;
 * saving a game is serialising G).
 */
import { G } from './state';
import { div, greaterInt, lesserInt, rnd, rndVar, round } from './int';
import {
  CargoArray, Empire, EmptyQuadrant, IDNumber, MaxNoOfFleets, NoOfFleetsPerEmpire, ShipArray, XYCoord,
  AtomicLvl, FReady, Flt, Indep, Pln, Void,
  GDM, che, def, fgt, hkr, ion, jmp, jtn, men, met, nnj, pen, ssp, sup, tri, trn,
  id, newResArray, xy,
} from './types';
import {
  HuntingGroundArray, PirateDataRecord,
  AttackTrnMSN, AttackWrldMSN, ReturnMSN, WaitForTrnMSN,
  newFleetDataArray, newHuntingGroundArray,
} from './npetypes';
import { distance, noShips, sameXY } from './misc';
import {
  disposeIDList, getCargo, getCoord, getDefns, getFleetStatus, getFleets, getObject, getShips, getTech,
  npeDataIndex, putCargo, putShips, setNPEDataIndex,
} from './primintr';
import { balanceFleet, getNearestWorlds } from './intrface';
import { enforceNPEDataLinks, implementReturnMSN, nextFleetDataSlot, plunderWorld, setEmpireDefenses } from './npeintr';
import { FltBlocked, NoFuel, getNewsList } from './news';
import { deployFleet, destroyFleet, getFleetDestination, getNewPos, setFleetDestination } from './fleet';
import { AttackResultTypes, CaptTrnAIT, DefConqueredART } from './attack';
import { npeAttack } from './attnpe';

/**
 * Pascal `Inc/Dec(HuntingGround[bx,by], n)` on an ARRAY OF Byte.
 * PASCAL-OVERFLOW: the original is compiled without range checks, so a block
 * that drops below 0 wraps to 251.. and one that rises above 255 wraps to
 * 0... This happens in normal play (25 start, -5 per fruitless patrol, +15
 * per sighting) and getPatrolDestination's weighted pick only works with
 * non-negative weights, so the Byte wrap IS emulated here.
 */
function addHuntingGround(huntingGround: HuntingGroundArray, bx: number, by: number, delta: number): void {
  huntingGround[bx][by] = (huntingGround[bx][by] + delta) & 0xff;
}

/**
 * Pascal: PROCEDURE FindTarget(Emp: Empire; FltID: IDNumber; VAR TargetID: IDNumber);
 * VAR TargetID is output only → returned (EmptyQuadrant when no target found).
 */
function findTarget(emp: Empire, fltID: IDNumber): IDNumber {
  // SetOfTargetFleets:=SetOfActiveFleets - SetOfFleetsOf[Emp]
  const fltXY = getCoord(fltID);
  const fltSh = getShips(fltID);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfActiveFleets.has(i) && !G.setOfFleetsOf[emp].has(i)) {
      const targetID = id(Flt, i);
      const targetXY = getCoord(targetID);
      if (distance(targetXY, fltXY) <= 5) {
        const sh = getShips(targetID);
        if (sh[jtn] + sh[trn] > 0 && sh[jmp] + sh[hkr] <= fltSh[jmp] + fltSh[hkr]
          && sh[pen] + sh[ssp] <= div(fltSh[hkr], 2)) {
          return targetID;
        }
      }
    }
  }

  // No target found
  return EmptyQuadrant;
}

/**
 * Pascal: PROCEDURE FindNearestBase(Emp: Empire; XY: XYCoord; VAR BaseXY: XYCoord);
 * VAR BaseXY is output only → returned.
 */
function findNearestBase(emp: Empire, xyc: XYCoord): XYCoord {
  const nearBase = getNearestWorlds(xyc, 1, G.setOfPlanetsOf[emp]);
  // PORT-GUARD: a pirate empire with no planets left makes the Pascal dereference a nil
  // list (garbage coordinates). The port keeps the fleet where it is; as a ReturnMSN
  // fleet it is then disbanded on the spot next turn.
  if (nearBase.length === 0) return xyc;
  const baseXY = getCoord(nearBase[0]);
  disposeIDList(nearBase);
  return baseXY;
}

function updateFleets(emp: Empire, data: PirateDataRecord): void {
  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    const fd = data.fleetData[i];
    if (G.setOfActiveFleets.has(fd.index)) {
      const fltID = id(Flt, fd.index);
      if (getFleetStatus(fltID) === FReady) {
        // ASSERT: Fleet is at destination
        const fltXY = getCoord(fltID);
        switch (fd.mission) {
          case ReturnMSN: {
            const groundID = getObject(fltXY);
            implementReturnMSN(fltID, groundID);
            break;
          }
          case WaitForTrnMSN: {
            fd.targetID = findTarget(emp, fltID);
            if (fd.targetID.objTyp === Void) {
              // ASSERT: No target found
              if (fd.waiting === 0) {
                const baseXY = findNearestBase(emp, fltXY);
                setFleetDestination(fltID, baseXY);
                fd.mission = ReturnMSN;
                addHuntingGround(data.huntingGround, fd.blockX, fd.blockY, -5);
              } else {
                fd.waiting--;
              }
            } else {
              // ASSERT: TargetID is a transport fleet in range.
              let targetXY = getCoord(fd.targetID);
              const targetDestXY = getFleetDestination(fd.targetID);
              targetXY = getNewPos(targetXY, targetDestXY);
              setFleetDestination(fltID, targetXY);
              fd.waiting = rnd(1, 2);
              fd.mission = AttackTrnMSN;
              addHuntingGround(data.huntingGround, fd.blockX, fd.blockY, 15);
            }
            break;
          }
          case AttackTrnMSN: {
            // PORT-GUARD: the Pascal calls GetCoord on the target before testing that it is
            // still active (nil dereference for a destroyed fleet; the garbage is then
            // discarded by the AND). The port tests activity first; the outcome is the same.
            if (G.setOfActiveFleets.has(fd.targetID.index) && sameXY(getCoord(fd.targetID), fltXY)) {
              fd.mission = ReturnMSN;
              fd.waiting = 0;
              const baseXY = findNearestBase(emp, fltXY);
              setFleetDestination(fltID, baseXY);
              npeAttack(fltID, fd.targetID, CaptTrnAIT, 0);
              // PORT-GUARD: the attacking fleet may have been destroyed by the attack; the
              // Pascal then reads and writes through a nil fleet pointer.
              if (G.setOfActiveFleets.has(fltID.index)) {
                const sh = getShips(fltID);
                const cr = getCargo(fltID);
                sh[fgt] = 0;
                sh[trn] = 0;
                balanceFleet(sh, cr);
                putShips(fltID, sh);
                putCargo(fltID, cr);
              }
            } else {
              if (fd.waiting === 0) {
                fd.mission = ReturnMSN;
                const baseXY = findNearestBase(emp, fltXY);
                setFleetDestination(fltID, baseXY);
              } else {
                fd.waiting--;
              }
            }
            break;
          }
          case AttackWrldMSN: {
            const targetXY = getCoord(fd.targetID);
            const fleetsAtTarget = getFleets(targetXY);
            for (const f of G.setOfFleetsOf[emp]) fleetsAtTarget.delete(f);
            let abortMission = false;
            if (fleetsAtTarget.size !== 0) {
              for (let j = 1; j <= MaxNoOfFleets; j++) {
                if (fleetsAtTarget.has(j) && !abortMission) {
                  const secTargID = id(Flt, j);
                  const result: AttackResultTypes = npeAttack(fltID, secTargID, CaptTrnAIT, 0);
                  if (result !== DefConqueredART) abortMission = true;
                }
              }
            }

            fd.mission = ReturnMSN;
            fd.waiting = 0;
            const baseXY = findNearestBase(emp, fltXY);
            // PORT-GUARD: the fleet may have been destroyed attacking the fleets at the
            // target (the Pascal then writes through a nil fleet pointer).
            if (G.setOfActiveFleets.has(fltID.index)) setFleetDestination(fltID, baseXY);

            if (!abortMission) {
              const result: AttackResultTypes = npeAttack(fltID, fd.targetID, CaptTrnAIT, 0);
              if (result === DefConqueredART) plunderWorld(emp, fltID, fd.targetID);
            }
            break;
          }
          default:
            break;
        } // case
      }
    }
  }
}

/**
 * Pascal: PROCEDURE GetPatrolDestination(VAR HuntingGround: HuntingGroundArray;
 *                                        VAR BX,BY: Word; VAR XY: XYCoord);
 * HuntingGround is input only; BX, BY, XY are outputs → returned.
 */
function getPatrolDestination(huntingGround: HuntingGroundArray): { bx: number; by: number; xy: XYCoord } {
  const maxBX = div(G.sizeOfGalaxy, 5);
  const maxBY = div(G.sizeOfGalaxy, 5);
  let total = 0;

  for (let x = 1; x <= maxBX; x++) {
    for (let y = 1; y <= maxBY; y++) total += huntingGround[x][y];
  }

  let rn = rnd(1, total);
  for (let x = 1; x <= maxBX; x++) {
    for (let y = 1; y <= maxBY; y++) {
      if (rn <= huntingGround[x][y]) {
        const px = rnd(1 + (x - 1) * 5, x * 5);
        const py = rnd(1 + (y - 1) * 5, y * 5);
        return { bx: x, by: y, xy: xy(px, py) };
      } else {
        rn -= huntingGround[x][y];
      }
    }
  }

  // PORT-GUARD: reached only when every block weighs 0 (or the galaxy is smaller than one
  // block). The Pascal then leaves BX, BY and XY unassigned (stack garbage); the port
  // falls back to block (1,1), sector (1,1).
  return { bx: 1, by: 1, xy: xy(1, 1) };
}

function deployRaiders(emp: Empire, data: PirateDataRecord): void {
  /**
   * Pascal (nested): PROCEDURE GetTarget(VAR TargetID: IDNumber; VAR FltSh: ShipArray; GAT: Word);
   * TargetID is output only → returned; FltSh is input only.
   */
  function getTarget(fltSh: ShipArray, gat: number): IDNumber {
    let targetID: IDNumber = EmptyQuadrant;
    // GoodTargets:=[1..NoOfPlanets]-SetOfPlanetsOf[Emp]
    const possible = new Array<number>(G.noOfPlanets + 1).fill(0);
    const fltPower = greaterInt(1, fltSh[jmp] + 2 * fltSh[hkr]);

    for (let i = 1; i <= G.noOfPlanets; i++) {
      if (!G.setOfPlanetsOf[emp].has(i)) {
        const testID = id(Pln, i);
        if (getTech(testID) >= AtomicLvl) {
          const sh = getShips(testID);
          const cr = getCargo(testID);
          const df = getDefns(testID);
          const gain = cr[che] + cr[met] + 5 * cr[tri] + div(cr[sup], 2);
          const protect = 10 * df[def] + df[GDM] + 5 * df[ion] + 2 * sh[hkr] + sh[jmp] + 4 * sh[pen] + 10 * sh[ssp];
          if (protect < fltPower && gat > cr[men] + 2 * cr[nnj]) {
            possible[i] = round((1 - protect / fltPower) * div(gain, 10));
          }
        }
      }
    }

    let bestTarget = 0;
    let bestValue = 0;
    for (let i = 1; i <= G.noOfPlanets; i++) {
      if (rndVar(possible[i], 25) > bestValue) {
        bestTarget = i;
        bestValue = possible[i];
      }
    }

    if (bestTarget !== 0) targetID = id(Pln, bestTarget);
    return targetID;
  }

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const baseID = id(Pln, i);
      const ships = getShips(baseID);
      const cargo = getCargo(baseID);
      const fltSh: ShipArray = newResArray();
      const fltCr: CargoArray = newResArray();
      if (ships[hkr] > 1500 && ships[jmp] > 2500 && ships[jtn] > 4000) {
        fltSh[hkr] = lesserInt(rnd(1500, 5000), ships[hkr]);
        fltSh[jmp] = lesserInt(rnd(2500, 9500), ships[jmp]);
        fltSh[jtn] = lesserInt(rnd(4000, 9500), ships[jtn]);
        fltCr[men] = lesserInt(div(ships[jtn], 2), cargo[men]);

        const targID = getTarget(fltSh, fltCr[men]);
        if (targID.objTyp !== Void) {
          const destXY = getCoord(targID);
          const slot = nextFleetDataSlot(data.fleetData);
          if (slot !== 0) {
            const fltID = deployFleet(emp, baseID, fltSh, fltCr, destXY);
            // PORT-GUARD: DeployFleet yields EmptyQuadrant when no fleet slot is free; the
            // Pascal then writes NPEDataIndex through a nil fleet pointer.
            if (fltID.objTyp !== Void) setNPEDataIndex(fltID, slot);
            const fd = data.fleetData[slot];
            fd.mission = AttackWrldMSN;
            fd.waiting = 1;
            fd.targetID = targID;
            fd.index = fltID.index;
          }
        }
      }
    }
  }
}

function deployNewFleets(emp: Empire, data: PirateDataRecord): void {
  /** Pascal (nested): PROCEDURE GetFleetComposition(VAR FltSh,Ships: ShipArray); fltSh is mutated in place. */
  function getFleetComposition(fltSh: ShipArray, ships: ShipArray): void {
    if (ships[jtn] > 4000 && ships[jmp] > 2000) {
      fltSh[hkr] = lesserInt(rnd(1000, 5000), ships[hkr]);
      fltSh[jmp] = lesserInt(rnd(1900, 9200), ships[jmp]);
      fltSh[jtn] = lesserInt(rnd(3900, 9200), ships[jtn]);
    } else if (ships[jtn] > 1000 && ships[jmp] > 1000 && rnd(1, 100) <= 75) {
      fltSh[jmp] = lesserInt(rnd(900, 3100), ships[jmp]);
      fltSh[jtn] = lesserInt(rnd(1900, 2100), ships[jtn]);
    } else if (ships[hkr] > 250) {
      fltSh[hkr] = lesserInt(rnd(400, 2500), ships[hkr]);
    }
  }

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const pirateBaseID = id(Pln, i);
      const ships = getShips(pirateBaseID);
      const fltSh: ShipArray = newResArray();
      const fltCr: CargoArray = newResArray();
      getFleetComposition(fltSh, ships);
      if (!noShips(fltSh)) {
        const { bx, by, xy: destXY } = getPatrolDestination(data.huntingGround);
        const slot = nextFleetDataSlot(data.fleetData);
        if (slot !== 0) {
          const fltID = deployFleet(emp, pirateBaseID, fltSh, fltCr, destXY);
          // PORT-GUARD: see deployRaiders (no free fleet slot → nil fleet pointer in the Pascal).
          if (fltID.objTyp !== Void) setNPEDataIndex(fltID, slot);
          const fd = data.fleetData[slot];
          fd.mission = WaitForTrnMSN;
          fd.waiting = rnd(2, 5);
          fd.blockX = bx;
          fd.blockY = by;
          fd.index = fltID.index;
        }
      }
    }
  }
}

function reviewNews(emp: Empire, data: PirateDataRecord): void {
  const news = getNewsList(emp);
  // The list is live (as the Pascal linked list is): items appended while reviewing are visited too.
  for (let k = 0; k < news.length; k++) {
    const item = news[k];
    switch (item.headline) {
      case FltBlocked: {
        const fltID = item.loc1.id;
        const { bx, by, xy: newXY } = getPatrolDestination(data.huntingGround);
        // PORT-GUARD: the blocked fleet may have been destroyed since the item was posted
        // (e.g. by a NoFuel item reviewed earlier); the Pascal then reads NPEDataIndex
        // through a nil fleet pointer. The random draws above are kept.
        if (fltID.objTyp === Flt && G.setOfActiveFleets.has(fltID.index)) {
          setFleetDestination(fltID, newXY);
          const fd = data.fleetData[npeDataIndex(fltID)];
          fd.blockX = bx;
          fd.blockY = by;
        }
        break;
      }
      case NoFuel:
        destroyFleet(item.loc1.id);
        break;
      default:
        break;
    } // case
  }
}

/**
 * Pascal: PROCEDURE CleanUpPirateNPE(VAR DataPtr: Pointer);
 *
 * Pascal only Dispose()s the record. Nothing to free in the port: a no-op,
 * kept so npe.ts mirrors NPE.PAS. (cleanUpNPE in npe.ts drops the reference.)
 */
export function cleanUpPirateNPE(data: PirateDataRecord | null): void {
  void data;
}

/**
 * Pascal: PROCEDURE InitializePirateNPE(Emp: Empire; VAR DataPtr: Pointer);
 *
 * Allocates and initialises the pirate data (fleetData zeroed, huntingGround
 * filled with byte 25, sheep left as allocated → zero in the port) and picks
 * the empire's defense settings (SetEmpireDefenses: one random draw).
 * VAR mapping: DataPtr is output only → the new record is the RETURN VALUE;
 * the caller (initializeNPE) stores it in G.npeData[emp].data.
 */
export function initializePirateNPE(emp: Empire): PirateDataRecord {
  const huntingGround = newHuntingGroundArray();
  // FillChar(HuntingGround,SizeOf(HuntingGround),25); row/column 0 do not exist in the Pascal.
  for (let x = 1; x < huntingGround.length; x++) {
    for (let y = 1; y < huntingGround[x].length; y++) huntingGround[x][y] = 25;
  }
  const data: PirateDataRecord = {
    fleetData: newFleetDataArray(),
    huntingGround,
    sheep: new Array<number>(Indep + 1).fill(0),
  };

  setEmpireDefenses(emp);
  return data;
}

/**
 * Pascal: PROCEDURE ImplementPirateNPE(Emp: Empire; DataPtr: Pointer);
 *
 * Plays one turn for pirate empire `emp`: enforce data links, review news,
 * deploy raiders and new fleets, update fleets. `data` is mutated in place.
 */
export function implementPirateNPE(emp: Empire, data: PirateDataRecord): void {
  enforceNPEDataLinks(emp, data.fleetData);
  reviewNews(emp, data);
  deployRaiders(emp, data);
  deployNewFleets(emp, data);
  updateFleets(emp, data);
}
