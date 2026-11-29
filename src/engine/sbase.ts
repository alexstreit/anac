/**
 * Starbases: self-destruction and movement.
 *
 * Translated from SBASE.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import {
  Directions, Empire, IDNumber, Location, Resources, XYCoord,
  Base, DenseNebula, Empire1, Empire8, EmptyQuadrant, Flt, FReady, Limbo, MaxNoOfFleets, MaxNoOfStarbases,
  No, NoDir, Nw, Void,
  cmm, fgt, frt, trn,
  id, loc, xy,
} from './types';
import { G } from './state';
import { sgn } from './int';
import { DirX, DirY } from './datacnst';
import { sameXY } from './misc';
import {
  empireActive, getBaseType, getCoord, getFleets, getNebula, getObject, getShips, getStatus, getTrillum,
  putTrillum, scouted, setFleetStatus,
} from './primintr';
import { addNews, BseBlocked, BseFuel, BseSD, DestDetail, FltSD } from './news';
import { destroyFleet, fleetNameDestruction, getFleetDestination, getNewPos } from './fleet';

/**
 * `PROCEDURE SelfDestructObject(ObjID: IDNumber)` — destroys a starbase or stargate together with
 * every fleet in its sector (news to the other empires that had scouted it and to the owners of
 * the destroyed fleets), then removes the object from its sector and from the active sets.
 */
export function selfDestructObject(objID: IDNumber): void {
  const xyc = getCoord(objID);
  const setOfFleets = getFleets(xyc);
  const emp = getStatus(objID);

  for (let otherEmp: Empire = Empire1; otherEmp <= Empire8; otherEmp++) {
    if (empireActive(otherEmp) && otherEmp !== emp && scouted(otherEmp, objID)) {
      addNews(otherEmp, BseSD, loc(Limbo, objID), emp, 0, 0);
    }
  }

  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (setOfFleets.has(i)) {
      const fltID = id(Flt, i);
      const otherEmp = getStatus(fltID);
      const ships = getShips(fltID);

      if (otherEmp !== emp) {
        const locn: Location = fleetNameDestruction(otherEmp, fltID);
        addNews(otherEmp, FltSD, locn, 0, 0, 0);
        for (let shpI = fgt; shpI <= trn; shpI++) {
          if (ships[shpI] > 0) addNews(otherEmp, DestDetail, locn, ships[shpI], shpI, 0);
        }
      }

      destroyFleet(fltID);
    }
  }

  if (objID.objTyp === Base) {
    G.setOfStarbasesOf[emp].delete(objID.index);
    G.setOfActiveStarbases.delete(objID.index);
  } else {
    G.setOfActiveGates.delete(objID.index);
  }

  G.sector[xyc.x][xyc.y].obj = EmptyQuadrant;
}

function xy2Dir(pos: XYCoord, dest: XYCoord): Directions {
  const dx = sgn(dest.x - pos.x);
  const dy = sgn(dest.y - pos.y);
  let dir: Directions = Nw;
  while (dir !== NoDir && (dx !== DirX[dir] || dy !== DirY[dir])) dir--;

  return dir;
}

/**
 * GetNewBasePos.TentativeMove — VAR NewPos is IN/OUT → passed in and returned: one step toward
 * dest, Limbo if that sector is a dense nebula or holds an object.
 */
function tentativeMove(newPos: XYCoord, dest: XYCoord): XYCoord {
  newPos = getNewPos(newPos, dest);
  if (!sameXY(newPos, Limbo)) {
    const objID = getObject(newPos);
    if (objID.objTyp !== Void) newPos = Limbo;
  }
  return newPos;
}

/**
 * GetNewBasePos.<side step test> (the original repeats this code for both sides): the sector next
 * to `pos` in direction dirTest, or Limbo when the base cannot go there (dense nebula or object
 * there, or the following step toward dest from there is blocked).
 */
function sideStep(pos: XYCoord, dest: XYCoord, dirTest: Directions): XYCoord {
  let posTest = xy(pos.x + DirX[dirTest], pos.y + DirY[dirTest]);
  let posTest2 = posTest;
  posTest2 = tentativeMove(posTest2, dest);
  if (getNebula(posTest) === DenseNebula) {
    posTest = Limbo;
  } else if (posTest.x > G.sizeOfGalaxy || posTest.y > G.sizeOfGalaxy) {
    // PORT-GUARD: a base on the last row/column would test a sector beyond the sector grid (the
    // Pascal reads through an unallocated row pointer / past the row); treated as blocked.
    // PASCAL-BUG (kept): row/column 0 exists in the grid and is always empty, so a base on the
    // first row/column can side-step OUT of the galaxy into x=0 or y=0.
    posTest = Limbo;
  } else {
    const obj = getObject(posTest);
    if (obj.objTyp !== Void) posTest = Limbo;
  }

  if (!sameXY(posTest, Limbo) && !sameXY(posTest2, Limbo)) return posTest;
  return Limbo;
}

/**
 * `PROCEDURE GetNewBasePos(VAR Pos: XYCoord; Dest: XYCoord)` — VAR Pos is IN/OUT → passed in and
 * returned: the next position of a base moving toward dest (trying to go around an obstacle on
 * either side), or Limbo when blocked.
 */
function getNewBasePos(pos: XYCoord, dest: XYCoord): XYCoord {
  const dir = xy2Dir(pos, dest);
  let posTest = tentativeMove(pos, dest);

  // ASSERT: Initial move not blocked
  if (!sameXY(posTest, Limbo)) return posTest;

  // ASSERT: Initial move blocked
  let dirTest: Directions;
  if (dir === Nw) dirTest = No;
  else dirTest = dir + 1;

  posTest = sideStep(pos, dest, dirTest);
  if (!sameXY(posTest, Limbo)) return posTest;

  if (dir === No) dirTest = Nw;
  else dirTest = dir - 1;

  posTest = sideStep(pos, dest, dirTest);
  if (!sameXY(posTest, Limbo)) return posTest;

  // both sides blocked
  return Limbo;
}

function moveBase(baseID: IDNumber, newPos: XYCoord): void {
  const b = G.universe.starbase[baseID.index];
  G.sector[b.xy.x][b.xy.y].obj = EmptyQuadrant;
  G.sector[newPos.x][newPos.y].obj = baseID;
  b.xy = newPos;
}

/**
 * `PROCEDURE MovePlayerStarbases(Emp: Empire)` — moves each of emp's command bases and fortresses
 * one sector toward its destination (100 trillum per move; BseBlocked / BseFuel news).
 */
export function movePlayerStarbases(emp: Empire): void {
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const baseID = id(Base, i);
      const locn = loc(Limbo, baseID);
      const sTyp = getBaseType(baseID);

      if (sTyp === cmm || sTyp === frt) {
        const oldPos = getCoord(baseID);
        const dest = getFleetDestination(baseID);

        if (!sameXY(dest, oldPos)) {
          let triLeft: Resources = getTrillum(baseID);
          const fuelCon: Resources = 100;
          if (triLeft >= fuelCon) {
            let newPos = getNewBasePos(oldPos, dest);
            if (sameXY(newPos, Limbo)) {
              newPos = oldPos;
              addNews(emp, BseBlocked, locn, 0, 0, 0);
            }
            // check for black holes, gates, etc.

            // (a blocked base still "moves" to its own sector and still pays the fuel)
            moveBase(baseID, newPos);

            triLeft = triLeft - fuelCon;
            putTrillum(baseID, triLeft);

            if (sameXY(dest, newPos)) setFleetStatus(baseID, FReady);
          } else {
            // base is out of fuel
            addNews(emp, BseFuel, locn, 0, 0, 0);
          }
        }
      }
    }
  }
}
