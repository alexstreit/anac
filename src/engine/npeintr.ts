/**
 * Building blocks shared by all computer-empire (NPE) personalities:
 * fleet deployment, mission implementation, target selection, diplomacy.
 *
 * Translated from NPEINTR.PAS. API STUB: signatures are final, bodies are not yet translated.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Conventions used throughout this unit's API:
 *  - `fleetData: FleetDataArray`, `state: StateDeptArray`,
 *    `persona: NPECharacterRecord` are the live records inside
 *    `G.npeData[emp].data`; where the Pascal writes them they are mutated in
 *    place, otherwise they are plain inputs (Pascal passes them VAR for speed).
 *  - `rCap: RegionCapitalArray` is never modified by any routine here except
 *    by its constructor createRegionArray.
 */
import {
  CargoArray, DefenseRecord, Empire, IDNumber, PlanetSet, ShipArray, WorldTypes,
  DpSpc, EmptyQuadrant, Grnd, fgt, newResArray,
} from './types';
import { FleetDataArray, MissionTypes, NPECharacterRecord, StateDeptArray } from './npetypes';
import { AttackResultTypes } from './attack';

/* ---------------------------------------------------------------- constants */

export const MaxNoOfRegions = 20;

/**
 * The maximum number of fleets that will stay over a base planet. This number
 * can be decreased to 0 or increased to MaxNoOfFleets. In general, the more
 * guards over a base planet, the more ships an empire will have to attack
 * with. Past a certain point, however, the number of guards will reach the
 * MaxNoOfFleets, and the empire will stagnate and decay.
 */
export const MaxNoOfGuards = 3;
export const MaxNoOfRaiders = 3;

/**
 * Builds a DefenseRecord from the five ShellDefDist rows given in the Pascal
 * typed constants (each row lists fgt hkr jmp jtn pen ssp trn). As in the
 * Pascal constants, StarbaseDefDist is not listed and is therefore all zero.
 */
function defenseRecord(shell: number[][]): DefenseRecord {
  const dist = (rows: number[][] | null): number[][] => {
    const a: number[][] = [];
    for (let pos = DpSpc; pos <= Grnd; pos++) {
      const row = newResArray();
      if (rows) for (let i = 0; i < rows[pos].length; i++) row[fgt + i] = rows[pos][i];
      a.push(row);
    }
    return a;
  };
  return { shellDefDist: dist(shell), starbaseDefDist: dist(null) };
}

/**
 * NPE defense settings. Shared constants: copy (`clone`) before storing them
 * anywhere that may be modified (SetDefenseSettings copies in Pascal).
 */
export const Defense1: DefenseRecord = defenseRecord([
  // fgt hkr jmp jtn pen ssp trn
  [0, 0, 0, 0, 0, 0, 0], // deep space
  [0, 0, 0, 0, 100, 100, 0], // high orbit
  [50, 100, 100, 0, 0, 0, 0], // orbit
  [0, 0, 0, 0, 0, 0, 0], // sub-orbit
  [50, 0, 0, 100, 0, 0, 100], // ground
]);

export const Defense2: DefenseRecord = defenseRecord([
  // fgt hkr jmp jtn pen ssp trn
  [0, 0, 0, 0, 0, 0, 0], // deep space
  [0, 0, 0, 0, 0, 0, 0], // high orbit
  [100, 100, 100, 0, 100, 100, 0], // orbit
  [0, 0, 0, 0, 0, 0, 0], // sub-orbit
  [0, 0, 0, 100, 0, 0, 100], // ground
]);

export const Defense3: DefenseRecord = defenseRecord([
  // fgt hkr jmp jtn pen ssp trn
  [0, 0, 0, 0, 0, 0, 0], // deep space
  [0, 25, 50, 0, 75, 75, 0], // high orbit
  [0, 75, 50, 0, 25, 25, 0], // orbit
  [0, 0, 0, 0, 0, 0, 0], // sub-orbit
  [100, 0, 0, 100, 0, 0, 100], // ground
]);

/* -------------------------------------------------------------------- types */

/**
 * ARRAY [1..MaxNoOfRegions] OF IDNumber (index 0 unused but present).
 * Unused slots hold EmptyQuadrant; the used slots are contiguous from 1.
 */
export type RegionCapitalArray = IDNumber[];

/** A RegionCapitalArray with every slot EmptyQuadrant (Pascal FillChar 0). */
export function newRegionCapitalArray(): RegionCapitalArray {
  return new Array<IDNumber>(MaxNoOfRegions + 1).fill(EmptyQuadrant);
}

/* --------------------------------------------------------------- procedures */

/**
 * Pascal: FUNCTION AlreadyTargetted(Emp: Empire; ID: IDNumber; M: MissionTypes;
 *                                   VAR FleetData: FleetDataArray): Boolean;
 *
 * True if an active fleet with mission `m` has already been deployed to `id`.
 * `fleetData` is input only.
 */
export function alreadyTargetted(emp: Empire, id: IDNumber, m: MissionTypes, fleetData: FleetDataArray): boolean {
  void emp; void id; void m; void fleetData;
  throw new Error('not implemented: alreadyTargetted');
}

/**
 * Pascal: FUNCTION AverageMilitaryPower(VAR RCap: RegionCapitalArray): LongInt;
 *
 * Average MilitaryPower of the ships at the regional capitals (0 if none).
 * `rCap` is input only.
 */
export function averageMilitaryPower(rCap: RegionCapitalArray): number {
  void rCap;
  throw new Error('not implemented: averageMilitaryPower');
}

/**
 * Pascal: PROCEDURE CreateRegionArray(Emp: Empire; VAR Region: RegionCapitalArray);
 *
 * Lists all regional capitals (base planets and the capital) of `emp`, in
 * planet-index order, at most MaxNoOfRegions.
 * VAR mapping: Region is output only (FillChar'd first) → returned as a fresh array.
 */
export function createRegionArray(emp: Empire): RegionCapitalArray {
  void emp;
  throw new Error('not implemented: createRegionArray');
}

/**
 * Pascal: PROCEDURE DeployBattleFleet(Emp: Empire; VAR FleetData: FleetDataArray;
 *                                     FromID: IDNumber; Power: LongInt; GAT: LongInt;
 *                                     NewMission: MissionTypes; ToID: IDNumber);
 *
 * Launches a battle fleet of roughly the given military power and ground
 * assault strength from `fromID` towards `toID`, records it in a free
 * fleet-data slot, and launches probes at hostile destinations. The fleet is
 * recalled at once if no slot is free or the target is out of range.
 * `fleetData` is mutated in place.
 */
export function deployBattleFleet(
  emp: Empire,
  fleetData: FleetDataArray,
  fromID: IDNumber,
  power: number,
  gat: number,
  newMission: MissionTypes,
  toID: IDNumber,
): void {
  void emp; void fleetData; void fromID; void power; void gat; void newMission; void toID;
  throw new Error('not implemented: deployBattleFleet');
}

/**
 * Pascal: PROCEDURE DeployCargoFleet(Emp: Empire; VAR FleetData: FleetDataArray;
 *                                    FromID: IDNumber; VAR Cr: CargoArray;
 *                                    CarryCargo: Boolean; NewMission: MissionTypes;
 *                                    ToID: IDNumber);
 *
 * Launches a transport fleet from `fromID` to `toID` big enough for `cr`
 * (carrying it if `carryCargo`, else empty).
 *
 * VAR mapping:
 *  - `fleetData` mutated in place.
 *  - `cr` is read AND MUTATED IN PLACE, exactly as the Pascal VAR: it is
 *    clamped to what is on the ground (or zeroed if !carryCargo) and then
 *    balanced against the ships chosen. Callers pass a scratch array.
 */
export function deployCargoFleet(
  emp: Empire,
  fleetData: FleetDataArray,
  fromID: IDNumber,
  cr: CargoArray,
  carryCargo: boolean,
  newMission: MissionTypes,
  toID: IDNumber,
): void {
  void emp; void fleetData; void fromID; void cr; void carryCargo; void newMission; void toID;
  throw new Error('not implemented: deployCargoFleet');
}

/**
 * Pascal: PROCEDURE DeployHarassFleet(Emp,EnemyEmp: Empire; VAR RCap: RegionCapitalArray;
 *                                     VAR Persona: NPECharacterRecord;
 *                                     VAR FleetData: FleetDataArray);
 *
 * Empty in the original (BEGIN END): does nothing. Kept for completeness.
 */
export function deployHarassFleet(
  emp: Empire,
  enemyEmp: Empire,
  rCap: RegionCapitalArray,
  persona: NPECharacterRecord,
  fleetData: FleetDataArray,
): void {
  void emp; void enemyEmp; void rCap; void persona; void fleetData;
  throw new Error('not implemented: deployHarassFleet');
}

/**
 * Pascal: PROCEDURE DeployHKRaiders(Emp,EnemyEmp: Empire; VAR RCap: RegionCapitalArray;
 *                                   VAR FleetData: FleetDataArray);
 *
 * Picks a raiding target (gate, construction site or planet of `enemyEmp`) and
 * sends a hunter-killer fleet with RaidTrnMSN from the nearest regional capital.
 * `rCap` input; `fleetData` mutated in place.
 */
export function deployHKRaiders(
  emp: Empire,
  enemyEmp: Empire,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
): void {
  void emp; void enemyEmp; void rCap; void fleetData;
  throw new Error('not implemented: deployHKRaiders');
}

/**
 * Pascal: PROCEDURE DeployJumpAttack(Emp,EnemyEmp: Empire; VAR RCap: RegionCapitalArray;
 *                                    VAR Persona: NPECharacterRecord;
 *                                    VAR FleetData: FleetDataArray);
 *
 * Finds the best target among `enemyEmp`'s planets and deploys a
 * JumpAttackMSN battle fleet from the nearest base able to supply it.
 * `rCap`, `persona` input; `fleetData` mutated in place.
 */
export function deployJumpAttack(
  emp: Empire,
  enemyEmp: Empire,
  rCap: RegionCapitalArray,
  persona: NPECharacterRecord,
  fleetData: FleetDataArray,
): void {
  void emp; void enemyEmp; void rCap; void persona; void fleetData;
  throw new Error('not implemented: deployJumpAttack');
}

/**
 * Pascal: PROCEDURE DeploySlowAttack(Emp,EnemyEmp: Empire; VAR RCap: RegionCapitalArray;
 *                                    VAR Persona: NPECharacterRecord;
 *                                    VAR FleetData: FleetDataArray);
 *
 * As DeployJumpAttack but with a heavier fleet and SlowAttackMSN.
 * `rCap`, `persona` input; `fleetData` mutated in place.
 */
export function deploySlowAttack(
  emp: Empire,
  enemyEmp: Empire,
  rCap: RegionCapitalArray,
  persona: NPECharacterRecord,
  fleetData: FleetDataArray,
): void {
  void emp; void enemyEmp; void rCap; void persona; void fleetData;
  throw new Error('not implemented: deploySlowAttack');
}

/**
 * Pascal: PROCEDURE EnforceNPEDataLinks(Emp: Empire; VAR FleetData: FleetDataArray);
 *
 * Clears (index := 0) every fleet-data record that no active fleet of `emp`
 * points to. `fleetData` is mutated in place.
 */
export function enforceNPEDataLinks(emp: Empire, fleetData: FleetDataArray): void {
  void emp; void fleetData;
  throw new Error('not implemented: enforceNPEDataLinks');
}

/**
 * Pascal: PROCEDURE GetBestPlanetToProtect(BaseID: IDNumber; VAR BestWorldID: IDNumber);
 *
 * The least-defended non-base planet of the same empire within 5 sectors of
 * `baseID`; defaults to the empire's capital.
 * VAR mapping: BestWorldID is output only → RETURN VALUE.
 */
export function getBestPlanetToProtect(baseID: IDNumber): IDNumber {
  void baseID;
  throw new Error('not implemented: getBestPlanetToProtect');
}

/**
 * Pascal: PROCEDURE GetBestTarget(Emp: Empire; VAR SetOfPossibilities: PlanetSet;
 *                                 BasePower: LongInt; VAR Persona: NPECharacterRecord;
 *                                 VAR FleetData: FleetDataArray; VAR TargetID: IDNumber;
 *                                 VAR TargetDefense: LongInt; VAR TargetMen: LongInt);
 *
 * Chooses the most valuable known planet in `setOfPossibilities` that is not
 * already the target of a ConquerMSN fleet and whose defense is below
 * `basePower`. Draws one Random first.
 *
 * VAR mapping:
 *  - `setOfPossibilities`, `persona`, `fleetData`: inputs only (callers pass
 *    G.setOfPlanetsOf[enemy] directly; it is not modified).
 *  - TargetID, TargetDefense, TargetMen: outputs → returned object.
 *    targetID is EmptyQuadrant (and the numbers 0) if nothing qualifies.
 */
export function getBestTarget(
  emp: Empire,
  setOfPossibilities: PlanetSet,
  basePower: number,
  persona: NPECharacterRecord,
  fleetData: FleetDataArray,
): { targetID: IDNumber; targetDefense: number; targetMen: number } {
  void emp; void setOfPossibilities; void basePower; void persona; void fleetData;
  throw new Error('not implemented: getBestTarget');
}

/**
 * Pascal: PROCEDURE GetFleetComposition(ObjID: IDNumber; Power,GAT: LongInt;
 *                                       Mission: MissionTypes;
 *                                       VAR Ships: ShipArray; VAR Cargo: CargoArray);
 *
 * Decides which of the ships and troops on world `objID` to send for a fleet
 * of the given power / ground-assault strength and mission. Does not remove
 * anything from the world.
 * VAR mapping: Ships and Cargo are outputs (FillChar'd first) → returned
 * object { ships, cargo } (fresh arrays).
 */
export function getFleetComposition(
  objID: IDNumber,
  power: number,
  gat: number,
  mission: MissionTypes,
): { ships: ShipArray; cargo: CargoArray } {
  void objID; void power; void gat; void mission;
  throw new Error('not implemented: getFleetComposition');
}

/**
 * Pascal: PROCEDURE GetNewDesignation(WorldID: IDNumber; VAR Persona: NPECharacterRecord;
 *                                     VAR RCap: RegionCapitalArray; VAR NewType: WorldTypes);
 *
 * Rolls a new world designation for `worldID` weighted by class, tech,
 * population, nearby bases and enemy capitals.
 * VAR mapping: `persona`, `rCap` inputs; NewType output only → RETURN VALUE.
 */
export function getNewDesignation(worldID: IDNumber, persona: NPECharacterRecord, rCap: RegionCapitalArray): WorldTypes {
  void worldID; void persona; void rCap;
  throw new Error('not implemented: getNewDesignation');
}

/**
 * Pascal: PROCEDURE GetPotentialRes(ID: IDNumber; VAR Ships: ShipArray; VAR Cargo: CargoArray;
 *                                   VAR FleetData: FleetDataArray);
 *
 * The ships and cargo on planet `id` plus those of all the owner's fleets
 * returning (ReturnMSN) to it.
 * VAR mapping: Ships and Cargo are outputs → returned object { ships, cargo }
 * (fresh arrays); `fleetData` input only.
 */
export function getPotentialRes(id: IDNumber, fleetData: FleetDataArray): { ships: ShipArray; cargo: CargoArray } {
  void id; void fleetData;
  throw new Error('not implemented: getPotentialRes');
}

/**
 * Pascal: PROCEDURE GetRegionalCapital(ID: IDNumber; VAR RCap: RegionCapitalArray;
 *                                      VAR BaseID: IDNumber);
 *
 * The regional capital nearest to object `id` (any object with coordinates:
 * planet or fleet).
 * VAR mapping: `rCap` input; BaseID output only → RETURN VALUE.
 * PASCAL-BUG: with an empty `rCap` the Pascal returns an uninitialised ID; the
 * port returns EmptyQuadrant.
 */
export function getRegionalCapital(id: IDNumber, rCap: RegionCapitalArray): IDNumber {
  void id; void rCap;
  throw new Error('not implemented: getRegionalCapital');
}

/**
 * Pascal: PROCEDURE ImplementConquerMSN(Emp: Empire; FltID,TargetID: IDNumber; BaseID: IDNumber;
 *                                       VAR FleetData: FleetDataArray;
 *                                       VAR Result: AttackResultTypes);
 *
 * A ConquerMSN fleet has arrived: attack the (independent, unguarded) world,
 * or give up (AttRetreatsART), then usually head home to `baseID`.
 * VAR mapping: `fleetData` mutated in place; Result output only (assigned on
 * every path) → RETURN VALUE.
 */
export function implementConquerMSN(
  emp: Empire,
  fltID: IDNumber,
  targetID: IDNumber,
  baseID: IDNumber,
  fleetData: FleetDataArray,
): AttackResultTypes {
  void emp; void fltID; void targetID; void baseID; void fleetData;
  throw new Error('not implemented: implementConquerMSN');
}

/**
 * Pascal: PROCEDURE ImplementGuardMSN(FltID,BaseID: IDNumber);
 *
 * A guard fleet tops up the base below it: moves ships down until the base
 * holds 9000 of each type.
 */
export function implementGuardMSN(fltID: IDNumber, baseID: IDNumber): void {
  void fltID; void baseID;
  throw new Error('not implemented: implementGuardMSN');
}

/**
 * Pascal: PROCEDURE ImplementJumpAttackMSN(Emp: Empire; FltID,TargetID: IDNumber; BaseID: IDNumber;
 *                                          VAR FleetData: FleetDataArray;
 *                                          VAR Result: AttackResultTypes);
 *
 * An attack fleet has arrived: destroy the fleets in the sector, soften the
 * world with LAMs from `baseID` if near, then attack it if strong enough.
 * Returns NoART when the fleet should pick a new target instead.
 * VAR mapping: `fleetData` is not touched by the body (kept for shape);
 * Result output only → RETURN VALUE.
 */
export function implementJumpAttackMSN(
  emp: Empire,
  fltID: IDNumber,
  targetID: IDNumber,
  baseID: IDNumber,
  fleetData: FleetDataArray,
): AttackResultTypes {
  void emp; void fltID; void targetID; void baseID; void fleetData;
  throw new Error('not implemented: implementJumpAttackMSN');
}

/**
 * Pascal: PROCEDURE ImplementRaidTrnMSN(Emp: Empire; FltID,TargetID,BaseID: IDNumber;
 *                                       VAR FleetData: FleetDataArray);
 *
 * A raiding fleet attacks the fleets in its sector and any construction site
 * or gate there, waits up to 5 turns, then returns to `baseID`; booty is
 * destroyed. `fleetData` is mutated in place. (`targetID` is by value and is
 * overwritten locally by the body.)
 */
export function implementRaidTrnMSN(
  emp: Empire,
  fltID: IDNumber,
  targetID: IDNumber,
  baseID: IDNumber,
  fleetData: FleetDataArray,
): void {
  void emp; void fltID; void targetID; void baseID; void fleetData;
  throw new Error('not implemented: implementRaidTrnMSN');
}

/**
 * Pascal: PROCEDURE ImplementRefuelMSN(FltID,TargetID: IDNumber);
 *
 * A tanker fleet merges into the stranded fleet `targetID` and refuels it
 * from the trillum now aboard.
 */
export function implementRefuelMSN(fltID: IDNumber, targetID: IDNumber): void {
  void fltID; void targetID;
  throw new Error('not implemented: implementRefuelMSN');
}

/**
 * Pascal: PROCEDURE ImplementReturnMSN(FltID,TargetID: IDNumber);
 *
 * A returning fleet lands on `targetID` and is disbanded.
 */
export function implementReturnMSN(fltID: IDNumber, targetID: IDNumber): void {
  void fltID; void targetID;
  throw new Error('not implemented: implementReturnMSN');
}

/**
 * Pascal: PROCEDURE ImplementStackMSN(FltID: IDNumber; VAR FleetData: FleetDataArray);
 *
 * A fleet arriving over a base merges into the guard fleets there; if there is
 * room it becomes a guard itself, otherwise it lands on a poorly defended
 * planet nearby. `fleetData` is mutated in place.
 */
export function implementStackMSN(fltID: IDNumber, fleetData: FleetDataArray): void {
  void fltID; void fleetData;
  throw new Error('not implemented: implementStackMSN');
}

/**
 * Pascal: PROCEDURE ImplementSupplyMSN(Emp: Empire; FltID,TargetID,BaseID: IDNumber;
 *                                      VAR FleetData: FleetDataArray);
 *
 * A supply fleet unloads all its cargo on `targetID` and returns to `baseID`.
 * `fleetData` is mutated in place.
 */
export function implementSupplyMSN(
  emp: Empire,
  fltID: IDNumber,
  targetID: IDNumber,
  baseID: IDNumber,
  fleetData: FleetDataArray,
): void {
  void emp; void fltID; void targetID; void baseID; void fleetData;
  throw new Error('not implemented: implementSupplyMSN');
}

/**
 * Pascal: PROCEDURE MidCourseCorrection(Emp: Empire; FltID: IDNumber;
 *                                       VAR RCap: RegionCapitalArray;
 *                                       VAR FleetData: FleetDataArray);
 *
 * If a returning fleet's destination has fallen into other hands, redirect it
 * to the nearest regional capital. `rCap` input; `fleetData` mutated in place.
 */
export function midCourseCorrection(
  emp: Empire,
  fltID: IDNumber,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
): void {
  void emp; void fltID; void rCap; void fleetData;
  throw new Error('not implemented: midCourseCorrection');
}

/**
 * Pascal: FUNCTION MinimumDefense(ID: IDNumber; VAR Persona: NPECharacterRecord): LongInt;
 *
 * The MilitaryPower this empire thinks sufficient to defend `id` (no threat
 * estimate). `persona` is input only.
 */
export function minimumDefense(id: IDNumber, persona: NPECharacterRecord): number {
  void id; void persona;
  throw new Error('not implemented: minimumDefense');
}

/**
 * Pascal: FUNCTION NextFleetDataSlot(VAR FleetData: FleetDataArray): Word;
 *
 * Highest-numbered fleet-data slot whose fleet is not active; 0 if none.
 * `fleetData` is input only.
 */
export function nextFleetDataSlot(fleetData: FleetDataArray): number {
  void fleetData;
  throw new Error('not implemented: nextFleetDataSlot');
}

/**
 * Pascal: PROCEDURE PlunderWorld(Emp: Empire; FltID, TargetID: IDNumber);
 *
 * If `emp` owns `targetID`: the fleet takes all its ships and cargo and the
 * world is left empty and independent.
 */
export function plunderWorld(emp: Empire, fltID: IDNumber, targetID: IDNumber): void {
  void emp; void fltID; void targetID;
  throw new Error('not implemented: plunderWorld');
}

/**
 * Pascal: PROCEDURE ReDesignateEmpire(Emp: Empire; VAR RCap: RegionCapitalArray;
 *                                     VAR Persona: NPECharacterRecord);
 *
 * Re-rolls the designation of most non-base, non-capital planets of `emp`.
 * `rCap`, `persona` are inputs only.
 */
export function reDesignateEmpire(emp: Empire, rCap: RegionCapitalArray, persona: NPECharacterRecord): void {
  void emp; void rCap; void persona;
  throw new Error('not implemented: reDesignateEmpire');
}

/**
 * Pascal: PROCEDURE SetEmpireDefenses(Emp: Empire);
 *
 * Randomly picks one of InitDefenseRecord / Defense1 / Defense2 / Defense3 as
 * the empire's defense settings.
 */
export function setEmpireDefenses(emp: Empire): void {
  void emp;
  throw new Error('not implemented: setEmpireDefenses');
}

/**
 * Pascal: PROCEDURE SetFleetReturn(Emp: Empire; FltID,BaseID: IDNumber;
 *                                  VAR FleetData: FleetDataArray);
 *
 * Gives the fleet a ReturnMSN to `baseID` and sets its destination.
 * PRE: `fltID` is an active fleet of the empire. `fleetData` mutated in place.
 */
export function setFleetReturn(emp: Empire, fltID: IDNumber, baseID: IDNumber, fleetData: FleetDataArray): void {
  void emp; void fltID; void baseID; void fleetData;
  throw new Error('not implemented: setFleetReturn');
}

/**
 * Pascal: PROCEDURE SetRaidingFleetNewTarget(Emp: Empire; FltID,TargetID,BaseID: IDNumber;
 *                                            VAR FleetData: FleetDataArray;
 *                                            VAR Persona: NPECharacterRecord);
 *
 * After an attack: depending on persona.offensive either pick another target
 * of the same enemy (JumpAttackMSN) or return to `baseID`.
 * `fleetData` mutated in place; `persona` input only.
 */
export function setRaidingFleetNewTarget(
  emp: Empire,
  fltID: IDNumber,
  targetID: IDNumber,
  baseID: IDNumber,
  fleetData: FleetDataArray,
  persona: NPECharacterRecord,
): void {
  void emp; void fltID; void targetID; void baseID; void fleetData; void persona;
  throw new Error('not implemented: setRaidingFleetNewTarget');
}

/**
 * Pascal: PROCEDURE StateDepartment(Emp: Empire; VAR Persona: NPECharacterRecord;
 *                                   VAR State: StateDeptArray);
 *
 * Starts and ends wars: revises the policy towards every other active empire
 * and lets aggressiveness decay. `persona` input only; `state` mutated in place.
 */
export function stateDepartment(emp: Empire, persona: NPECharacterRecord, state: StateDeptArray): void {
  void emp; void persona; void state;
  throw new Error('not implemented: stateDepartment');
}

/**
 * Pascal: PROCEDURE StateDeptReport(Emp: Empire; VAR State: StateDeptArray);
 *
 * Updates totalMilitary, worlds and threatAssess for `emp` itself and for
 * every other active empire. `state` is mutated in place.
 */
export function stateDeptReport(emp: Empire, state: StateDeptArray): void {
  void emp; void state;
  throw new Error('not implemented: stateDeptReport');
}
