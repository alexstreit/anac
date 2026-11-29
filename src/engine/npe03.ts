/**
 * Guardian empires.
 *
 * Translated from NPE03.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Mapping of the Pascal `DataPtr: Pointer`: the per-empire record lives in
 * `G.npeData[emp].data` (npetypes.ts) and is passed here already typed as
 * `GuardianDataRecord`; NPE.PAS (npe.ts) does the dispatch on `G.npeData[emp].typ`.
 *
 * Not ported: LoadGuardianNPE / SaveGuardianNPE (`VAR GameFile: FILE` block I/O;
 * saving a game is serialising G).
 */
import {
  Empire, IDNumber, MaxInt, MaxNoOfFleets, MaxNoOfStarbases, Base, Flt, LAM, Pln, id, newResArray,
} from './types';
import { G } from './state';
import { greaterInt, lesserInt, rnd, div } from './int';
import { distance, militaryPower } from './misc';
import { getCoord, getDefns, getShips, getStatus, known, putDefns } from './primintr';
import { lamAttack } from './attack';
import { GuardianDataRecord, newFleetDataArray } from './npetypes';
import { setEmpireDefenses } from './npeintr';

/** A guardian base fires its LAMs at every known foreign fleet within 5 sectors, strongest first. */
function grdnLAMAttack(emp: Empire, data: GuardianDataRecord, baseID: IDNumber): void {
  void data;
  const defns = getDefns(baseID);
  let noOfLAMs = defns[LAM];
  const baseXY = getCoord(baseID);

  // Fill priority array with targets
  const priority = new Array<number>(MaxNoOfFleets + 1).fill(0);
  const fltDf = newResArray();
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfActiveFleets.has(i)) {
      const fltID = id(Flt, i);
      const fltXY = getCoord(fltID);
      if (known(emp, fltID) && distance(fltXY, baseXY) <= 5 && getStatus(fltID) !== emp) {
        const fltSh = getShips(fltID);
        priority[i] = lesserInt(MaxInt, greaterInt(1, div(militaryPower(fltSh, fltDf), 1000)));
      }
    }
  }

  // Attack all fleets in range in order of priority
  let bestPriority: number;
  let bestTarget = 0;
  do {
    // Find best fleet to attack
    bestPriority = 0;
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (priority[i] > bestPriority) {
        bestPriority = priority[i];
        bestTarget = i;
      }
    }

    // Attack fleet
    if (bestPriority > 0) {
      const fltID = id(Flt, bestTarget);
      const lamsToUse = lesserInt(noOfLAMs, rnd(75, 150) * bestPriority);
      lamAttack(emp, lamsToUse, fltID); // DestSh / DestDf outputs are not used
      priority[bestTarget] = 0;
      noOfLAMs -= lamsToUse;
    }
  } while (!(bestPriority === 0 || noOfLAMs === 0));

  defns[LAM] = noOfLAMs;
  putDefns(baseID, defns);
}

function grdnUpdateBases(emp: Empire, data: GuardianDataRecord): void {
  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const baseID = id(Pln, i);
      const defns = getDefns(baseID);
      if (defns[LAM] > 0) grdnLAMAttack(emp, data, baseID);
    }
  }

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const baseID = id(Base, i);
      const defns = getDefns(baseID);
      if (defns[LAM] > 0) grdnLAMAttack(emp, data, baseID);
    }
  }
}

/**
 * Pascal: PROCEDURE CleanUpGuardianNPE(VAR DataPtr: Pointer);
 *
 * Pascal only Dispose()s the record. Nothing to free in the port: a no-op,
 * kept so npe.ts mirrors NPE.PAS.
 */
export function cleanUpGuardianNPE(data: GuardianDataRecord | null): void {
  void data;
}

/**
 * Pascal: PROCEDURE InitializeGuardianNPE(Emp: Empire; VAR DataPtr: Pointer);
 *
 * Allocates the guardian data (the Pascal does not initialise it at all; the
 * port returns a zeroed record) and picks the empire's defense settings.
 * VAR mapping: DataPtr is output only → the new record is the RETURN VALUE;
 * the caller (initializeNPE) stores it in G.npeData[emp].data.
 */
export function initializeGuardianNPE(emp: Empire): GuardianDataRecord {
  // PASCAL-BUG: New(Data) without any initialisation (heap garbage); zeroed here.
  const data: GuardianDataRecord = { fleetData: newFleetDataArray() };

  setEmpireDefenses(emp);
  return data;
}

/**
 * Pascal: PROCEDURE ImplementGuardianNPE(Emp: Empire; DataPtr: Pointer);
 *
 * Plays one turn for guardian empire `emp` (its bases fire LAMs at intruders).
 * `data` is mutated in place.
 */
export function implementGuardianNPE(emp: Empire, data: GuardianDataRecord): void {
  grdnUpdateBases(emp, data);
}
