/**
 * Resources unit: procedures and functions that affect resource arrays.
 *
 * Translated from RESOURCE.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 */
import { div, tbl } from './int';
import {
  CargoTypes, ResourceArray, FirstResource, LastResource,
  fgt, jtn, trn, men, nnj, amb, che, met, sup, tri,
} from './types';

/** [CargoTypes] */
const CargoSize: number[] = tbl(men,
  /* men nnj amb che met sup tri */
  [2, 2, 1, 10, 30, 50, 1]);

/** [ShipTypes] */
const TransCapacity: number[] = tbl(fgt,
  /* fgt hkr jmp jtn pen ssp trn */
  [0, 0, 0, 20, 0, 0, 100]);

/** [1..7] */
const CargoPriority: CargoTypes[] = tbl(1, [che, sup, met, men, nnj, tri, amb]);

/** Destroys cargo (in CargoPriority order) until what is left fits in the transports. Mutates in place. */
function balanceResources(resources: ResourceArray): void {
  let cargoToRemove = 1;
  let thgI = CargoPriority[cargoToRemove];
  let spaceLeft = cargoSpaceAvail(resources);
  while (spaceLeft < 0) {
    resources[thgI] = 0;
    const newSpaceLeft = cargoSpaceAvail(resources);
    if (newSpaceLeft < 0) {
      spaceLeft = newSpaceLeft;
      cargoToRemove++;
      // PORT-GUARD: unreachable when all cargo amounts are >= 0 (with no cargo left the space
      // cannot be negative); the Pascal would index CargoPriority[8] here.
      if (cargoToRemove > 7) break;
      thgI = CargoPriority[cargoToRemove];
    } else {
      resources[thgI] = div(newSpaceLeft, CargoSize[thgI]);
      spaceLeft = 0;
    }
  }
}

/**
 * `function CargoSpaceAvail (var Resources: ResourceArray): longint` — cargo space left in the
 * ships of `resources` (negative when overloaded). VAR Resources is an input only (VAR for speed).
 */
export function cargoSpaceAvail(resources: ResourceArray): number {
  let freeSpace = resources[trn] * TransCapacity[trn] + resources[jtn] * TransCapacity[jtn];

  for (let i = men; i <= tri; i++) freeSpace -= resources[i] * CargoSize[i];

  return freeSpace;
}

/**
 * `procedure SubtractCasualties (var Resources, Casualties: ResourceArray;
 *  DestroyCargoInTrans: boolean; var NoShipsLeft: boolean)` — subtracts the casualties from the
 * resources; when destroyCargoInTrans, cargo that no longer fits in the transports is destroyed.
 * Assumes casualties never exceed resources.
 * VAR Resources is MUTATED IN PLACE. VAR Casualties is an input only (never written).
 * VAR NoShipsLeft is output only → the return value (true when no ship fgt..trn is left).
 */
export function subtractCasualties(
  resources: ResourceArray, casualties: ResourceArray, destroyCargoInTrans: boolean,
): boolean {
  let noShipsLeft = true;
  for (let i = FirstResource; i <= LastResource; i++) {
    resources[i] -= casualties[i];
    if (i >= fgt && i <= trn && resources[i] > 0) noShipsLeft = false;
  }

  if (destroyCargoInTrans) balanceResources(resources);
  return noShipsLeft;
}
