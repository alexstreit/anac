/**
 * Fleets: deployment, composition, movement, orders execution and yearly update.
 *
 * Translated from FLEET.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Conventions: see the header of primintr.ts. A fleet slot is
 * `G.universe.fleet[i]` (null when free); its compiled orders are
 * `G.universe.fleet[i].orders` (see orders.ts for the sharing rules).
 */
import {
  CargoArray, CommandRecord, Empire, FleetRecord, FleetSet, IDNumber, Location, Resources, ResourceTypes, ShipArray, XYCoord,
  AdvWrpFleet, Base, DenseNebula, DestCOM, DestFlt, EmptyQuadrant, FInactive, FInTrans, Flt, FReady, Gate,
  HKFleet, Indep, JumpFleet, Limbo, MaxNoOfFleets, MaxNoOfStargates, MaxResources, Penetrator, Pln,
  RepeatCOM, Standard, SweepCOM, TransCOM, Void, WaitCOM,
  dis, fgt, hkr, jtn, men, ssp, tri, trn,
  id, loc, newFleetRecord, xy,
} from './types';
import { G } from './state';
import { greaterInt, inter, lesserInt, rnd, round, sgn } from './int';
import { CargoSpace, FltMovementRate, FuelPerTon, ProtecNeeded } from './datacnst';
import { clrMineScout, setMineScout } from './galaxy';
import {
  addThings, distance, fleetCargoSpace, fuelCapacity, fuelConsumption, noShips, sameID, sameXY, subThings, thgLmt,
} from './misc';
import {
  ShortFormat,
  addName, deleteName, enemyMine, getCargo, getCoord, getDefinedName, getFleetFuel, getFleets, getFleetStatus,
  getGateType, getNebula, getObject, getShips, getStatus, getTrillum, getWarpLinkFreq, location2Index,
  objectName, putCargo, putMine, putShips, putTrillum, setFleetFuel, setFleetStatus, typeOfFleet,
} from './primintr';
import {
  disposeOrders, fleetNextStatement, getCommandRecord, getFleetCode, numberOfCommands, setFleetCode,
  setFleetNextStatement,
} from './orders';
import {
  addNews, getNewsList,
  DestDetail, Disrupt, FltBlocked, Mines, MinesDm, MinesDs, NebGate, NoFuel, OrdersNoSRMs, OrdersNoSSP,
  OrdersSRMClear, SRMClear, Trns2, TrnsShp,
} from './news';
import { balanceFleet, passingThroughFortress, passingThroughGate } from './intrface';

/** `Universe^.Fleet[Index]^` — the (active) fleet record. */
function fleetRec(index: number): FleetRecord {
  return G.universe.fleet[index]!;
}

/**
 * `PROCEDURE FleetNameDestruction(Emp: Empire; FltID: IDNumber; VAR NewLoc: Location)` — call before
 * a fleet is destroyed: if emp has named the fleet, the name is re-attached to a DestFlt location
 * and emp's earlier news items about the fleet are redirected to it.
 * VAR NewLoc is output only → returned: the Location to use in news about the fleet
 * (loc(Limbo, fltID), or the renamed DestFlt location).
 */
export function fleetNameDestruction(emp: Empire, fltID: IDNumber): Location {
  let newLoc: Location = loc(Limbo, fltID);
  if (fltID.objTyp === Flt) {
    const namePtr = location2Index(emp, newLoc);
    if (namePtr !== null) {
      const def = getDefinedName(emp, namePtr);
      const fltName = def.defName;
      newLoc = def.defCoord;
      deleteName(emp, fltName);
      newLoc = loc(newLoc.xy, id(DestFlt, newLoc.id.index));
      // AddName's Loc is a VAR parameter (unchanged for a DestFlt); its Error result is ignored.
      newLoc = addName(emp, newLoc, fltName).loc;

      // change all previous news references
      const newsList = getNewsList(emp);
      for (let i = 0; i < newsList.length; i++) {
        if (sameID(newsList[i].loc1.id, fltID)) newsList[i].loc1 = newLoc;
      }
    }
  }
  return newLoc;
}

/**
 * `PROCEDURE GetFleetDestination(FltID: IDNumber; VAR D: XYCoord)` — destination of a fleet or
 * starbase; Limbo otherwise. VAR D is output only → returned.
 */
export function getFleetDestination(fltID: IDNumber): XYCoord {
  switch (fltID.objTyp) {
    case Flt: return fleetRec(fltID.index).dest;
    case Base: return G.universe.starbase[fltID.index].dest;
    default: return Limbo;
  }
}

/** `PROCEDURE SetFleetDestination(FltID: IDNumber; NewDest: XYCoord)` — sets the destination of a fleet/starbase and its status (FReady if already there, else FInTrans). */
export function setFleetDestination(fltID: IDNumber, newDest: XYCoord): void {
  switch (fltID.objTyp) {
    case Flt: fleetRec(fltID.index).dest = newDest; break;
    case Base: G.universe.starbase[fltID.index].dest = newDest; break;
    default: break;
  }

  const fltXY = getCoord(fltID);
  if (sameXY(fltXY, newDest)) setFleetStatus(fltID, FReady);
  else setFleetStatus(fltID, FInTrans);
}

/** NoOtherFleetsInSect: true if there are no fleets of `emp` at `xyc` (other than fltID). */
function noOtherFleetsInSect(fltID: IDNumber, emp: Empire, xyc: XYCoord): boolean {
  const setOfFleetsOfEmpAtXY: FleetSet = inter(getFleets(xyc), G.setOfFleetsOf[emp]);
  setOfFleetsOfEmpAtXY.delete(fltID.index);
  return setOfFleetsOfEmpAtXY.size === 0;
}

/** `PROCEDURE MoveFleet(FltID: IDNumber; NewCoord: XYCoord)` — moves a fleet to the new coordinate and maintains the sectors' fleet flags. */
export function moveFleet(fltID: IDNumber, newCoord: XYCoord): void {
  const f = fleetRec(fltID.index);
  const oldCoord = f.xy;
  f.xy = newCoord;

  // clear fleet flag
  if (noOtherFleetsInSect(fltID, f.emp, oldCoord)) G.sector[oldCoord.x][oldCoord.y].flts.delete(f.emp);

  // set fleet flag in new quad
  G.sector[newCoord.x][newCoord.y].flts.add(f.emp);
}

/**
 * `PROCEDURE AbortFleet(Flt1: IDNumber; GroundID: IDNumber; Report: Boolean)` — transfers all ships
 * and cargo of fleet flt1 to groundID (fuel becomes trillum, or fuel if the ground is a fleet),
 * reports the transfer to a foreign owner when `report`, and deletes the fleet's name.
 * Must be followed by destroyFleet(flt1) to completely abort the fleet.
 */
export function abortFleet(flt1: IDNumber, groundID: IDNumber, report: boolean): void {
  // PORT-GUARD: a fleet deployed with no ships is destroyed by changeCompositionOfFleet
  // before the caller (e.g. the AI recalling it) aborts it. The Pascal then read through a
  // nil pointer; here there is simply nothing to abort.
  if (!G.universe.fleet[flt1.index]) return;
  const fuelLeft = getFleetFuel(flt1);
  const f = fleetRec(flt1.index);
  const sh2: ShipArray = f.ships.slice();
  const cr2: CargoArray = f.cargo.slice();

  if (groundID.objTyp !== Flt) {
    cr2[tri] = thgLmt(cr2[tri] + thgLmt(fuelLeft / FuelPerTon));
  } else {
    let fuelOnFlt = getFleetFuel(groundID);
    fuelOnFlt = fuelOnFlt + fuelLeft;
    setFleetFuel(groundID, fuelOnFlt);
  }

  // if ground does not belong to empire, report it.
  const otherEmp = getStatus(groundID);
  const emp = getStatus(flt1);
  const locn = loc(Limbo, groundID);
  if (otherEmp !== emp && report) {
    addNews(otherEmp, TrnsShp, locn, emp, 0, 0);
    for (let resI: ResourceTypes = fgt; resI <= trn; resI++) {
      if (sh2[resI] !== 0) addNews(otherEmp, Trns2, locn, sh2[resI], resI, 0);
    }
    for (let resI: ResourceTypes = men; resI <= tri; resI++) {
      if (cr2[resI] !== 0) addNews(otherEmp, Trns2, locn, cr2[resI], resI, 0);
    }
  }

  const sh = getShips(groundID);
  const cr = getCargo(groundID);
  addThings(sh, cr, sh2, cr2);
  putShips(groundID, sh);
  putCargo(groundID, cr);

  deleteName(emp, objectName(emp, flt1, ShortFormat));
}

/**
 * `PROCEDURE DestroyFleet(FltID: IDNumber)` — removes an active fleet: disposes its orders, frees the
 * slot (`G.universe.fleet[i] = null`), updates the fleet sets and the sector's fleet flag.
 * No-op when the fleet is not active.
 */
export function destroyFleet(fltID: IDNumber): void {
  if (G.setOfActiveFleets.has(fltID.index)) {
    const f = fleetRec(fltID.index);
    const fltPos = f.xy;
    const fltSta = f.emp;

    if (fleetNextStatement(fltID) > 0) {
      const code = getFleetCode(fltID);
      disposeOrders(code);
    }

    G.universe.fleet[fltID.index] = null;

    G.setOfActiveFleets.delete(fltID.index);
    G.setOfFleetsOf[fltSta].delete(fltID.index);

    if (noOtherFleetsInSect(fltID, fltSta, fltPos)) {
      G.sector[fltPos.x][fltPos.y].flts.delete(fltSta);
    }
  }
}

/**
 * `PROCEDURE GetNextFleet(NewEmp: Empire; VAR FltID: IDNumber)` — allocates the highest free fleet
 * slot for newEmp. VAR FltID is output only → returned (EmptyQuadrant when no slot is free).
 */
function getNextFleet(newEmp: Empire): IDNumber {
  let nextSlot = 0;
  let i = MaxNoOfFleets;
  while (i > 0 && nextSlot === 0) {
    if (!G.setOfActiveFleets.has(i)) nextSlot = i;
    i--;
  }

  if (nextSlot === 0) return EmptyQuadrant;

  const fltID = id(Flt, nextSlot);
  const f = newFleetRecord();
  G.universe.fleet[nextSlot] = f;
  f.emp = newEmp;
  f.nextOrder = 0;
  G.setOfFleetsOf[newEmp].add(nextSlot);
  G.setOfActiveFleets.add(nextSlot);
  return fltID;
}

/**
 * `PROCEDURE ChangeCompositionOfFleet(FltID: IDNumber; GroundID: IDNumber; NewFSh: ShipArray;
 *  NewFCr: CargoArray; NewGSh: ShipArray; NewGCr: CargoArray)` — sets the new ships/cargo of the
 * fleet and of the ground (planet, base or another fleet), moving fuel accordingly; an emptied
 * fleet is aborted and destroyed.
 * The four arrays are by-value inputs: they are neither modified nor retained (copies are stored).
 */
export function changeCompositionOfFleet(
  fltID: IDNumber, groundID: IDNumber,
  newFSh: ShipArray, newFCr: CargoArray,
  newGSh: ShipArray, newGCr: CargoArray,
): void {
  const oldFSh = getShips(fltID);
  // (OldGSh and the ground's fuel capacities are computed by the original but never used.)

  if (noShips(newFSh)) {
    abortFleet(fltID, groundID, true);
    destroyFleet(fltID);
  } else if (noShips(newGSh) && groundID.objTyp === Flt) {
    abortFleet(groundID, fltID, true);
    destroyFleet(groundID);
  } else {
    if (groundID.objTyp === Flt) {
      // ASSERT: ground is a fleet
      let fltFuel = getFleetFuel(fltID);
      let grdFuel = getFleetFuel(groundID);

      // fleet fuel capacity
      const oldFuCap = fuelCapacity(oldFSh);
      const newFuCap = fuelCapacity(newFSh);

      let fuelChange = (fltFuel * newFuCap / oldFuCap) - fltFuel;
      if (fuelChange > grdFuel) fuelChange = grdFuel;

      grdFuel = grdFuel - fuelChange;
      fltFuel = fltFuel + fuelChange;

      setFleetFuel(fltID, fltFuel);
      setFleetFuel(groundID, grdFuel);

      // set ground and fleet ships and cargo
      putShips(fltID, newFSh); putCargo(fltID, newFCr);
      putShips(groundID, newGSh); putCargo(groundID, newGCr);
    } else {
      // ASSERT: ground is not a fleet
      let fltFuel = getFleetFuel(fltID);

      // fleet fuel capacity (OldFuCap is computed by the original, never used here)
      const newFuCap = fuelCapacity(newFSh);

      // set new ground ships and cargo
      putShips(groundID, newGSh);
      putCargo(groundID, newGCr);

      let fuelChange = newFuCap - fltFuel;

      // PASCAL-OVERFLOW: TonsNeeded is a 16-bit Integer; not reachable with <= 9999 ships per type
      // in practice (max. capacity / FuelPerTon stays far below MaxInt).
      const tonsNeeded = round(fuelChange / FuelPerTon);
      // ASSERT: if fuel moves from ground to fleet then tonsNeeded is positive, else negative.

      let tonsOnGround: Resources = getTrillum(groundID);
      if (tonsOnGround >= tonsNeeded) {
        tonsOnGround = thgLmt(tonsOnGround - tonsNeeded);
        putTrillum(groundID, tonsOnGround);
      } else {
        putTrillum(groundID, 0);
        fuelChange = 1.0 * tonsOnGround * FuelPerTon;
      }

      fltFuel = fltFuel + fuelChange;
      // ASSERT: fltFuel = new fuel for fleet.

      setFleetFuel(fltID, fltFuel);

      // set fleet ships and cargo
      putShips(fltID, newFSh);
      putCargo(fltID, newFCr);
    }
  }
}

/**
 * `PROCEDURE DeployFleet(Emp: Empire; LaunchID: IDNumber; VAR Sh: ShipArray; VAR Cr: CargoArray;
 *  DestXY: XYCoord; VAR FltID: IDNumber)` — creates a new fleet of emp at launchID's position with
 * the given ships and cargo (taken from launchID, which may be a planet, base or fleet) and sends
 * it to destXY.
 * VAR Sh / VAR Cr are inputs only (VAR for speed; never written, not retained).
 * VAR FltID is output only → returned: the new fleet's ID, or EmptyQuadrant when no fleet slot is free.
 */
export function deployFleet(emp: Empire, launchID: IDNumber, sh: ShipArray, cr: CargoArray, destXY: XYCoord): IDNumber {
  const fltID = getNextFleet(emp);
  if (fltID.objTyp !== Void) {
    const launchXY = getCoord(launchID);
    const f = fleetRec(fltID.index);
    f.xy = Limbo;
    f.scoutedBy = new Set([emp]);
    f.knownBy = new Set([emp]);
    f.ships.fill(0);
    f.cargo.fill(0);

    setFleetFuel(fltID, 0);
    G.setOfActiveFleets.add(fltID.index);
    moveFleet(fltID, launchXY);
    setFleetDestination(fltID, destXY);

    const lauSh = getShips(launchID);
    const lauCr = getCargo(launchID);
    subThings(lauSh, lauCr, sh, cr);

    // The reverse order for changeCompositionOfFleet when the ground is a fleet is necessary
    // so that the routines that transfer fuel work correctly.
    if (launchID.objTyp === Flt) changeCompositionOfFleet(launchID, fltID, lauSh, lauCr, sh, cr);
    else changeCompositionOfFleet(fltID, launchID, sh, cr, lauSh, lauCr);

    if (getFleetFuel(fltID) === 0) setFleetFuel(fltID, 10);
  }
  return fltID;
}

/**
 * `PROCEDURE GetNewPos(VAR Pos: XYCoord; Dest: XYCoord)` — one step from pos toward dest.
 * VAR Pos is IN/OUT (immutable value) → passed in and the new position is returned;
 * Limbo is returned when the step would enter a dense nebula.
 */
export function getNewPos(pos: XYCoord, dest: XYCoord): XYCoord {
  const newPos = xy(pos.x + sgn(dest.x - pos.x), pos.y + sgn(dest.y - pos.y));

  if (getNebula(newPos) === DenseNebula) return Limbo;
  return newPos;
}

/**
 * `PROCEDURE RefuelFleet(FltID,GroundID: IDNumber; Trillum: Resources)` — takes `trillum` tons from
 * groundID to refuel the fleet (assumes there is enough).
 */
export function refuelFleet(fltID: IDNumber, groundID: IDNumber, trillum: Resources): void {
  const fltSh = getShips(fltID);
  const fltCr = getCargo(fltID);
  let fltFuel = getFleetFuel(fltID);
  const maxFuel = fuelCapacity(fltSh);
  let tonsOnGround: Resources = getTrillum(groundID);

  tonsOnGround = tonsOnGround - trillum;
  fltFuel = fltFuel + 1.0 * trillum * FuelPerTon;
  if (fltFuel > maxFuel) fltFuel = maxFuel;

  putTrillum(groundID, tonsOnGround);
  setFleetFuel(fltID, fltFuel);

  // (fltCr was read before the trillum was removed, as in the original.)
  const fuelCons = fuelConsumption(fltSh, fltCr);
  if (fltFuel > fuelCons) {
    // set fleet status
    const fPos = getCoord(fltID);
    const fDes = getFleetDestination(fltID);
    if (sameXY(fPos, fDes)) setFleetStatus(fltID, FReady);
    else setFleetStatus(fltID, FInTrans);
  }
}

function executeDestCOM(fltID: IDNumber, locn: Location): void {
  let destXY = locn.xy;
  if (sameXY(destXY, Limbo)) destXY = getCoord(locn.id);
  setFleetDestination(fltID, destXY);
}

function executeSweepCOM(fltID: IDNumber): void {
  const xyc = getCoord(fltID);

  const srmOwner = enemyMine(xyc);
  const player = getStatus(fltID);
  const srmLoc = loc(xyc, EmptyQuadrant);
  const fleetLoc = loc(Limbo, fltID);
  const shipsInFleet = getShips(fltID);
  if (shipsInFleet[ssp] < 100) {
    addNews(player, OrdersNoSSP, fleetLoc, 0, 0, 0);
  } else {
    if (srmOwner === Indep) addNews(player, OrdersNoSRMs, fleetLoc, 0, 0, 0);
    if (srmOwner !== Indep) {
      if (srmOwner !== player) addNews(srmOwner, SRMClear, srmLoc, player, 0, 0);
      putMine(xyc, Indep);
      clrMineScout(xyc);
      addNews(player, OrdersSRMClear, fleetLoc, 0, 0, 0);
    }
  }
}

function getResource(sh: ShipArray, cr: CargoArray, res: ResourceTypes): number {
  if (res > trn) return cr[res];
  return sh[res];
}

/** Writes into sh or cr in place. */
function putResource(sh: ShipArray, cr: CargoArray, res: ResourceTypes, val: number): void {
  if (res > trn) cr[res] = val;
  else sh[res] = val;
}

function executeTransCOM(fltID: IDNumber, res: ResourceTypes, trans: number): void {
  const fltXY = getCoord(fltID);
  const groundID = getObject(fltXY);
  if (!sameID(groundID, EmptyQuadrant) && getStatus(groundID) === getStatus(fltID)
    && (groundID.objTyp === Pln || groundID.objTyp === Base)) {
    // ASSERT: legal ground exists
    const grnSh = getShips(groundID);
    const grnCr = getCargo(groundID);
    const fltSh = getShips(fltID);
    const fltCr = getCargo(fltID);

    const fltRes = getResource(fltSh, fltCr, res);
    const grnRes = getResource(grnSh, grnCr, res);

    if (trans > 0) {
      // ASSERT: fleet is picking up stuff
      trans = lesserInt(trans, grnRes);
      trans = lesserInt(trans, MaxResources - fltRes);
      // PASCAL-BUG: if the fleet is over-loaded (negative cargo space) trans becomes negative here
      // and cargo is dropped without the limits of the "dropping off" branch.
      if (res >= men && res <= tri) trans = lesserInt(fleetCargoSpace(fltSh, fltCr) * CargoSpace[res], trans);
    } else {
      // ASSERT: fleet is dropping stuff off
      trans = -trans;
      trans = lesserInt(trans, fltRes);
      trans = lesserInt(trans, MaxResources - grnRes);
      trans = -trans;
    }

    putResource(fltSh, fltCr, res, fltRes + trans);
    putResource(grnSh, grnCr, res, grnRes - trans);

    balanceFleet(fltSh, fltCr);
    changeCompositionOfFleet(fltID, groundID, fltSh, fltCr, grnSh, grnCr);
  }
}

/**
 * ExecuteFleetOrders: should be called after a fleet has reached its destination but before a
 * player takes his/her turn. (`emp` is unused by the original.)
 */
function executeFleetOrders(_emp: Empire, fltID: IDNumber): void {
  let com = fleetNextStatement(fltID);
  let ignoreRepeat = false;
  let fleetDestroyed = false;
  if (com !== 0) {
    // ASSERT: Fleet has orders
    const code = getFleetCode(fltID);
    const lastCommand = numberOfCommands(code);
    let command: CommandRecord;
    do {
      command = getCommandRecord(code, com);
      switch (command.typ) {
        case DestCOM: executeDestCOM(fltID, command.loc); break;
        case TransCOM: executeTransCOM(fltID, command.res, command.trns); break;
        case SweepCOM: executeSweepCOM(fltID); break;
        default: break;
      }

      if (G.setOfActiveFleets.has(fltID.index)) {
        // ASSERT: Fleet still exists.
        if (command.typ === RepeatCOM && !ignoreRepeat) {
          com = 1;
          ignoreRepeat = true;
        } else {
          if (com < lastCommand) {
            com++;
          } else {
            com = 0;
            disposeOrders(code);
            setFleetCode(fltID, code);
          }
        }
      } else {
        fleetDestroyed = true;
      }
    } while (!(command.typ === DestCOM || command.typ === WaitCOM || com === 0 || fleetDestroyed));

    if (!fleetDestroyed) setFleetNextStatement(fltID, com);
  }
}

/**
 * `FUNCTION InRangeOfDisrupter(Emp: Empire; Pos: XYCoord; VAR DisruptBy: Empire): Boolean` — true if
 * pos is within 3 sectors of a disrupter whose frequency emp does NOT share.
 * VAR DisruptBy is output only (set only when the result is true) → returned (Indep when false).
 */
function inRangeOfDisrupter(emp: Empire, pos: XYCoord): { result: boolean; disruptBy: Empire } {
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) {
      const gteID = id(Gate, i);
      if (getGateType(gteID) === dis
        && getWarpLinkFreq(emp, gteID) !== getWarpLinkFreq(getStatus(gteID), gteID)) {
        const xyc = getCoord(gteID);
        if (distance(xyc, pos) <= 3) {
          return { result: true, disruptBy: getStatus(gteID) };
        }
      }
    }
  }

  return { result: false, disruptBy: Indep };
}

/** `FUNCTION InRangeOfMyDisrupter(Emp: Empire; Pos: XYCoord): Boolean` — true if pos is within 2 sectors of a disrupter whose frequency emp shares. */
export function inRangeOfMyDisrupter(emp: Empire, pos: XYCoord): boolean {
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) {
      const gteID = id(Gate, i);
      if (getGateType(gteID) === dis
        && getWarpLinkFreq(emp, gteID) === getWarpLinkFreq(getStatus(gteID), gteID)) {
        const xyc = getCoord(gteID);
        if (distance(xyc, pos) <= 2) return true;
      }
    }
  }

  return false;
}

/** UpdateFleet.UseUpFuel — VAR EnoughFuel is output only → returned. */
function useUpFuel(fltID: IDNumber): boolean {
  const sh = getShips(fltID);
  const cr = getCargo(fltID);
  const emp = getStatus(fltID);

  const fuelCon = fuelConsumption(sh, cr);
  let fuelLeft = getFleetFuel(fltID);

  if (fuelLeft >= fuelCon) {
    fuelLeft = fuelLeft - fuelCon;
    setFleetFuel(fltID, fuelLeft);
    return true;
  }

  if (cr[tri] === 0) {
    addNews(emp, NoFuel, loc(Limbo, fltID), 0, 0, 0);
    setFleetStatus(fltID, FInactive);
    return false;
  }

  // ASSERT: Refuel from cargo
  const triToUse = greaterInt(1, lesserInt(cr[tri], round(fuelCon / FuelPerTon)));
  refuelFleet(fltID, fltID, triToUse);

  // try again
  return useUpFuel(fltID);
}

/**
 * UpdateFleet.MineFieldDamage — VAR FltDestroyed is only ever set to True by the original →
 * returns true when the fleet was destroyed (the caller keeps its value otherwise).
 */
function mineFieldDamage(fltID: IDNumber, minedBy: Empire): boolean {
  const sh = getShips(fltID);
  const cr = getCargo(fltID);
  const emp = getStatus(fltID);
  const shipsDest: number[] = [];
  let fltDestroyed = false;

  for (let resI: ResourceTypes = hkr; resI <= jtn; resI++) {
    shipsDest[resI] = lesserInt(sh[resI], rnd(1, 100) + round(sh[resI] * ((ProtecNeeded[resI] + 20) / 100)));
    sh[resI] = sh[resI] - shipsDest[resI];
  }

  let locn: Location = loc(Limbo, fltID);
  if (noShips(sh)) {
    locn = fleetNameDestruction(emp, fltID);
    addNews(emp, MinesDs, locn, minedBy, 0, 0);
    destroyFleet(fltID);
    fltDestroyed = true;
  } else {
    addNews(emp, MinesDm, locn, minedBy, 0, 0);
    balanceFleet(sh, cr);
    putShips(fltID, sh);
    putCargo(fltID, cr);
  }

  for (let resI: ResourceTypes = hkr; resI <= jtn; resI++) {
    if (shipsDest[resI] !== 0) addNews(emp, DestDetail, locn, shipsDest[resI], resI, 0);
  }
  return fltDestroyed;
}

/** `PROCEDURE UpdateFleet(FltID: IDNumber)` — one year of movement, fuel use, mines, disrupters and order execution for a fleet. */
export function updateFleet(fltID: IDNumber): void {
  let fltXY = getCoord(fltID);
  getObject(fltXY); // ObjID: read by the original, never used
  const dest = getFleetDestination(fltID);
  const fltTyp = typeOfFleet(fltID);
  const emp = getStatus(fltID);
  let fltDestroyed = false;

  if (!sameXY(dest, fltXY)) {
    // ASSERT: Fleet not at destination
    let teleport = false;
    if (passingThroughGate(fltID, fltXY, dest)) {
      teleport = true;
    } else if (passingThroughFortress(fltXY)) {
      if (distance(fltXY, dest) <= 5) {
        teleport = true;
      } else {
        let j = 5;
        let newPos = fltXY;
        while (j > 0 && !sameXY(newPos, Limbo)) {
          fltXY = newPos;
          newPos = getNewPos(newPos, dest);
          j--;
        }

        moveFleet(fltID, fltXY);
      }
    }

    const enoughFuel = useUpFuel(fltID);
    if (enoughFuel) {
      if (teleport) {
        if (getNebula(dest) === DenseNebula) {
          addNews(emp, NebGate, loc(Limbo, fltID), 0, 0, 0);
        } else {
          moveFleet(fltID, dest);
          setFleetStatus(fltID, FReady);
        }
      } else {
        // ASSERT: Not passing through a gate
        let newPos = fltXY;
        let oldPos: XYCoord;

        // The move loop is exited early (Pascal GOTO ExitMoveLoop) if the fleet runs into a
        // problem such as a mine or dense nebula.
        const movementRate = FltMovementRate[fltTyp];
        moveLoop:
        for (let j = 1; j <= movementRate; j++) {
          oldPos = newPos;
          newPos = getNewPos(newPos, dest);

          // check for mines and disrupters
          // PASCAL-BUG: these checks are made before the dense-nebula test below, so newPos may be
          // Limbo (0,0) here; a hostile disrupter within 3 sectors of (0,0) then leaves the fleet
          // in sector 0,0.
          if (fltTyp === JumpFleet || fltTyp === HKFleet) {
            const minedBy = enemyMine(newPos);
            if (minedBy !== Indep && minedBy !== emp) {
              if (mineFieldDamage(fltID, minedBy)) fltDestroyed = true;
              addNews(minedBy, Mines, loc(newPos, EmptyQuadrant), emp, 0, 0);
              setMineScout(emp, newPos);
              break moveLoop;
            }

            const dr = inRangeOfDisrupter(emp, newPos);
            if (dr.result) {
              addNews(emp, Disrupt, loc(Limbo, fltID), dr.disruptBy, 0, 0);
              break moveLoop;
            }
          }

          // Check for disrupter for warp fleets: this lets these fleets travel at jump speed
          // while in range of the owner's disrupter.
          if (fltTyp === Standard || fltTyp === Penetrator || fltTyp === AdvWrpFleet) {
            if (inRangeOfMyDisrupter(emp, newPos)) {
              let disrupterCounter = 1;
              // Keep going until we reach our destination, or are out of range of a disrupter,
              // or have gone 10 sectors, or are blocked by a dense nebula.
              while (inRangeOfMyDisrupter(emp, newPos)
                && disrupterCounter <= 10
                && !sameXY(newPos, dest)
                && !sameXY(newPos, Limbo)) {
                oldPos = newPos;
                newPos = getNewPos(newPos, dest);
                disrupterCounter++;
              }
            }
          }

          if (sameXY(newPos, Limbo)) {
            fltDestroyed = false;
            newPos = oldPos;
            addNews(emp, FltBlocked, loc(Limbo, fltID), 0, 0, 0);
            break moveLoop;
          }
        }

        if (!fltDestroyed) {
          moveFleet(fltID, newPos);

          if (sameXY(dest, newPos)) setFleetStatus(fltID, FReady);
        }
      }
    }
  }

  if (!fltDestroyed && getFleetStatus(fltID) === FReady) {
    executeFleetOrders(emp, fltID);
  }
}

/**
 * `PROCEDURE UpdateAllFleets(Player,NextPlayer: Empire)` — updates player's jump/HK fleets not on a
 * gate, and nextPlayer's warp fleets and fleets passing through a gate (fleet index order 1..MaxNoOfFleets).
 */
export function updateAllFleets(player: Empire, nextPlayer: Empire): void {
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfActiveFleets.has(i)) {
      const fltID = id(Flt, i);
      const fltTyp = typeOfFleet(fltID);
      const fltXY = getCoord(fltID);
      const objID = getObject(fltXY);
      const emp = getStatus(fltID);

      if (emp === nextPlayer
        && (fltTyp === Standard || fltTyp === Penetrator || fltTyp === AdvWrpFleet || objID.objTyp === Gate)) {
        updateFleet(fltID);
      } else if (emp === player
        && (fltTyp === HKFleet || fltTyp === JumpFleet)
        && objID.objTyp !== Gate) {
        updateFleet(fltID);
      }
    }
  }
}
