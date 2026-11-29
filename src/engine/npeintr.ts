/**
 * Building blocks shared by all computer-empire (NPE) personalities:
 * fleet deployment, mission implementation, target selection, diplomacy.
 *
 * Translated from NPEINTR.PAS.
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
  CargoArray, DefenseRecord, DefnsArray, Empire, IDNumber, PlanetSet, ShipArray, WorldTypes, XYCoord,
  DpSpc, EmptyQuadrant, Grnd, MaxNoOfConstrSites, MaxNoOfFleets, MaxNoOfStargates, NoOfFleetsPerEmpire,
  Empire1, Empire8, Indep, Con, Flt, Gate, Pln,
  LAM, def, GDM, ion, fgt, hkr, jmp, jtn, pen, ssp, trn, men, nnj, tri,
  AgrTyp, AmbTyp, BseTyp, CapTyp, CheTyp, IndTyp, JmpTyp, MinTyp, RawTyp, StrTyp, TriTyp,
  AmbCls, ParCls, BioInd, CheInd, MinInd, SupInd, TriInd, BioTchLvl,
  id as mkID, newResArray,
} from './types';
import { G, clone } from './state';
import { diff, div, greaterInt, inter, lesserInt, randomReal, rnd, round, sqr, trunc } from './int';
import {
  addThings, distance, fleetCargoSpace, fuelCapacity, militaryPower, moveThings, sameID, sameXY, thgLmt,
} from './misc';
import { CargoSpace, ClassIndAdj, FuelPerTon, InitDefenseRecord, MinTechForType, MPower, TrnAdj } from './datacnst';
import {
  FleetDataArray, MissionTypes, NPECharacterRecord, StateDeptArray,
  BSRKAttackMSN, ConquerMSN, GuardMSN, JumpAttackMSN, RaidTrnMSN, ReturnMSN, SlowAttackMSN, StackMSN,
  ConflictPLT, HarassPLT, NeutralPLT, PreemptPLT,
} from './npetypes';
import {
  empireActive, getCapital, getCargo, getClass, getCoord, getDefns, getFleetFuel, getFleets, getObject,
  getPopulation, getProbe, getShips, getStatus, getTech, getTrillum, getType, known, launchProbe,
  npeDataIndex, putCargo, putDefns, putShips, scouted, setDefenseSettings, setNPEDataIndex, setStatus, setType,
} from './primintr';
import { balanceFleet, designateWorld, estimatedDateOfArrival, estimatedRange, getEmpireStatus } from './intrface';
import {
  abortFleet, changeCompositionOfFleet, deployFleet, destroyFleet, refuelFleet, setFleetDestination,
} from './fleet';
import {
  AttackResultTypes, lamAttack,
  AttRetreatsART, CaptTrnAIT, ConquerAIT, DefConqueredART, DestTrnAIT, NoART,
} from './attack';
import { npeAttack } from './attnpe';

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

/* --------------------------------------------------- implementation constants */

/** ARRAY [WorldTypes] OF Index */
const NPETypeDefault: number[] = [
  /* AgrTyp  */ 10,
  /* AmbTyp  */ 0,
  /* BseTyp  */ 75,
  /* BseSTyp */ 0,
  /* CapTyp  */ 0,
  /* CheTyp  */ 30,
  /* IndTyp  */ 0,
  /* JmpTyp  */ 100,
  /* JmpSTyp */ 0,
  /* MinTyp  */ 50,
  /* NnjTyp  */ 0,
  /* OutTyp  */ 0,
  /* RawTyp  */ 50,
  /* RawSTyp */ 0,
  /* StrTyp  */ 100,
  /* StrSTyp */ 0,
  /* TrnTyp  */ 20,
  /* TrnSTyp */ 0,
  /* RsrTyp  */ 50,
  /* TerTyp  */ 0,
  /* TriTyp  */ 40,
];

/** ARRAY [WorldTypes] OF Index */
const NPETypeValue: number[] = [
  /* AgrTyp  */ 30,
  /* AmbTyp  */ 100,
  /* BseTyp  */ 10,
  /* BseSTyp */ 0,
  /* CapTyp  */ 100,
  /* CheTyp  */ 50,
  /* IndTyp  */ 25,
  /* JmpTyp  */ 25,
  /* JmpSTyp */ 0,
  /* MinTyp  */ 50,
  /* NnjTyp  */ 100,
  /* OutTyp  */ 100,
  /* RawTyp  */ 50,
  /* RawSTyp */ 0,
  /* StrTyp  */ 25,
  /* StrSTyp */ 0,
  /* TrnTyp  */ 60,
  /* TrnSTyp */ 0,
  /* RsrTyp  */ 50,
  /* TerTyp  */ 0,
  /* TriTyp  */ 50,
];

/** ARRAY [WorldClass] OF Index */
const NPEClassValue: number[] = [
  /* AmbCls */ 100,
  /* ArdCls */ 35,
  /* ArtCls */ 100,
  /* BarCls */ 50,
  /* ClsJ   */ 65,
  /* ClsK   */ 65,
  /* ClsL   */ 65,
  /* ClsM   */ 65,
  /* DrtCls */ 50,
  /* EthCls */ 65,
  /* FstCls */ 75,
  /* GsGCls */ 60,
  /* HLfCls */ 80,
  /* IceCls */ 25,
  /* JngCls */ 75,
  /* OcnCls */ 50,
  /* ParCls */ 100,
  /* PsnCls */ 50,
  /* RnsCls */ 100,
  /* UndCls */ 60,
  /* TerCls */ 90,
  /* VlcCls */ 75,
];

const MaxLongInt = 2147483647;

/** True while the fleet exists (FltID.Index IN SetOfActiveFleets). */
function fleetIsActive(fltID: IDNumber): boolean {
  return G.setOfActiveFleets.has(fltID.index);
}

/* --------------------------------------------------------------- procedures */

/**
 * Pascal: FUNCTION NextFleetDataSlot(VAR FleetData: FleetDataArray): Word;
 *
 * Highest-numbered fleet-data slot whose fleet is not active; 0 if none.
 * `fleetData` is input only.
 */
export function nextFleetDataSlot(fleetData: FleetDataArray): number {
  let i = NoOfFleetsPerEmpire;
  while (i > 0 && G.setOfActiveFleets.has(fleetData[i].index)) i--;
  return i;
}

/* GetFleetComposition: SequenceArray = ARRAY [1..5] OF ShipTypes (index 0 unused). */
const JSeq: number[] = [0, jmp, hkr, pen, ssp, fgt];
const ASeq: number[] = [0, pen, hkr, ssp, fgt, jmp];
// SSeq ( hkr,pen,jmp,ssp,fgt ) is declared in the Pascal but never used.
const ESeq: number[] = [0, jmp, hkr, hkr, hkr, hkr];
const RSeq: number[] = [0, hkr, hkr, hkr, hkr, hkr];
const LSeq: number[] = [0, fgt, jmp, pen, hkr, ssp];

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
  let sequence: number[];
  switch (mission) {
    case ReturnMSN: sequence = LSeq; break;
    case ConquerMSN: sequence = JSeq; break;
    case StackMSN: sequence = ASeq; break;
    case JumpAttackMSN: sequence = ESeq; break;
    case RaidTrnMSN: sequence = RSeq; break;
    default: sequence = JSeq;
  }

  const ships: ShipArray = newResArray();
  const cargo: CargoArray = newResArray();
  const shpAtBase = getShips(objID);
  const carAtBase = getCargo(objID);
  let i = 1;
  while (power > 0 && i <= 5) {
    const shI = sequence[i];
    // Note: ESeq/RSeq repeat hkr; each pass re-assigns (does not add to) Ships[hkr].
    ships[shI] = lesserInt(shpAtBase[shI], round(power / MPower[shI]) + 1);
    power -= ships[shI] * MPower[shI];
    i++;
  }

  if (gat > 0) {
    // Calculate how many men and nnj needed for given troop strength
    const nnjToTake = lesserInt(div(gat, 3), carAtBase[nnj]);
    gat = gat - 3 * nnjToTake;
    const menToTake = lesserInt(gat, greaterInt(0, carAtBase[men] - 500));
    gat = gat - menToTake;

    // Calculate ships needed to carry troops
    let cargoSpaceNeeded = round((menToTake + nnjToTake) / CargoSpace[men]);
    ships[jtn] = lesserInt(shpAtBase[jtn], round(cargoSpaceNeeded / TrnAdj[jtn]));
    cargoSpaceNeeded = cargoSpaceNeeded - round(ships[jtn] * TrnAdj[jtn]);
    ships[trn] = lesserInt(shpAtBase[trn], round(cargoSpaceNeeded / TrnAdj[trn]));
    cargoSpaceNeeded = cargoSpaceNeeded - round(ships[trn] * TrnAdj[trn]);
    let totalCargoSpace = round(ships[jtn] * TrnAdj[jtn] + ships[trn] * TrnAdj[trn]);

    // Bring troops, taking into account number of ships available
    cargo[nnj] = lesserInt(nnjToTake, round(totalCargoSpace * CargoSpace[nnj]));
    // PASCAL-BUG: the space used by the ninjas is computed as nnj*CargoSpace
    // instead of nnj/CargoSpace, so it usually exceeds the total.
    // PASCAL-OVERFLOW: TotalCargoSpace is a Word; the negative result wraps to
    // a huge positive number (so all of MenToTake is then taken). The wrap IS
    // emulated here, because without it Cargo[men] would become negative.
    totalCargoSpace = (totalCargoSpace - round(cargo[nnj] * CargoSpace[nnj])) & 0xffff;
    cargo[men] = lesserInt(menToTake, round(totalCargoSpace * CargoSpace[men]));
  }

  // If mission calls for extra transports, take all of them
  if (mission === BSRKAttackMSN) {
    ships[trn] = shpAtBase[trn];
    ships[jtn] = shpAtBase[jtn];
  }

  if (ships[hkr] + ships[jmp] + ships[jtn] + ships[pen] + ships[ssp] + ships[trn] === 0) {
    // ASSERT: Only fighters in the fleet
    cargo[tri] = 10;
  }
  return { ships, cargo };
}

/**
 * Pascal: FUNCTION AlreadyTargetted(Emp: Empire; ID: IDNumber; M: MissionTypes;
 *                                   VAR FleetData: FleetDataArray): Boolean;
 *
 * True if an active fleet with mission `m` has already been deployed to `id`.
 * `fleetData` is input only.
 */
export function alreadyTargetted(emp: Empire, id: IDNumber, m: MissionTypes, fleetData: FleetDataArray): boolean {
  void emp;
  let i = 1;
  while (
    i <= NoOfFleetsPerEmpire &&
    (!G.setOfActiveFleets.has(fleetData[i].index) ||
      m !== fleetData[i].mission ||
      !sameID(fleetData[i].targetID, id))
  ) {
    i++;
  }
  return !(i > NoOfFleetsPerEmpire);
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
  const ships = getShips(id);
  const cargo = getCargo(id);

  // PASCAL-BUG: fleet-data record i is paired with the empire's i-th fleet
  // number instead of with FleetData[i].Index (records are not stored in
  // fleet order), so the wrong fleets may be counted.
  let fltIndex = NoOfFleetsPerEmpire * getStatus(id) + 1;
  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    const fd = fleetData[i];
    if (G.setOfActiveFleets.has(fltIndex) && fd.mission === ReturnMSN && sameID(id, fd.targetID)) {
      const fltID = mkID(Flt, fltIndex);
      const sh = getShips(fltID);
      const cr = getCargo(fltID);
      addThings(ships, cargo, sh, cr);
    }
    fltIndex++;
  }
  return { ships, cargo };
}

/**
 * Pascal: FUNCTION MinimumDefense(ID: IDNumber; VAR Persona: NPECharacterRecord): LongInt;
 *
 * The MilitaryPower this empire thinks sufficient to defend `id` (no threat
 * estimate). `persona` is input only.
 */
export function minimumDefense(id: IDNumber, persona: NPECharacterRecord): number {
  let baseValue: number = NPETypeValue[getType(id)];

  // Adjust for population
  baseValue = round(baseValue * (0.5 + getPopulation(id) / 2500));

  // Adjust for empire character
  baseValue = baseValue * persona.defensive * 50;

  // Adjust if enemy worlds within 5 sectors
  // PASCAL-OVERFLOW: BaseValue is a LongInt and is tripled (or x6) for every
  // foreign world nearby; with many such worlds it overflows. Not emulated.
  const worldXY = getCoord(id);
  const emp = getStatus(id);
  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (!G.setOfPlanetsOf[emp].has(i)) {
      const objID = mkID(Pln, i);
      if (getStatus(objID) !== Indep) {
        const xy = getCoord(objID);
        if (distance(xy, worldXY) <= 5) {
          baseValue = baseValue * 3;
          if (getType(objID) === BseTyp) baseValue = baseValue * 2;
          else if (getType(objID) === CapTyp) baseValue = baseValue * 2;
        }
      }
    }
  }

  return baseValue;
}

/**
 * Pascal: FUNCTION AverageMilitaryPower(VAR RCap: RegionCapitalArray): LongInt;
 *
 * Average MilitaryPower of the ships at the regional capitals (0 if none).
 * `rCap` is input only.
 */
export function averageMilitaryPower(rCap: RegionCapitalArray): number {
  let noOfBases = 0;
  let totalPower = 0;
  const df: DefnsArray = newResArray();

  for (let i = 1; i <= MaxNoOfRegions; i++) {
    if (!sameID(rCap[i], EmptyQuadrant)) {
      noOfBases++;
      const sh = getShips(rCap[i]);
      totalPower = totalPower + militaryPower(sh, df);
    }
  }

  if (noOfBases > 0) return round(totalPower / noOfBases);
  return 0;
}

/**
 * GetBestBase: the nearest world to targetID that has enough ships and men to
 * deploy a fleet of the given size; EmptyQuadrant if none.
 * VAR WorldID is output only → return value.
 */
function getBestBase(emp: Empire, targetID: IDNumber, fleetPower: number, fleetGAT: number): IDNumber {
  const qualifies = (testID: IDNumber): boolean => {
    const ships = getShips(testID);
    const cargo = getCargo(testID);
    const defns: DefnsArray = newResArray();
    return militaryPower(ships, defns) > div(fleetPower, 2) && cargo[men] + 5 * cargo[nnj] > fleetGAT;
  };

  let bestWorldID: IDNumber = EmptyQuadrant;
  let bestDistance = 15;

  const targetXY = getCoord(targetID);

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const testID = mkID(Pln, i);
      const testXY = getCoord(testID);
      if (distance(testXY, targetXY) < bestDistance && qualifies(testID)) {
        bestWorldID = testID;
        bestDistance = distance(testXY, targetXY);
      }
    }
  }

  return bestWorldID;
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
  const { ships, cargo } = getFleetComposition(fromID, power, gat, newMission);
  const destXY = getCoord(toID);
  const fltID = deployFleet(emp, fromID, ships, cargo, destXY);

  if (!sameID(fltID, EmptyQuadrant)) {
    const slot = nextFleetDataSlot(fleetData);
    if (slot === 0 || estimatedDateOfArrival(fltID) > estimatedRange(fltID)) {
      abortFleet(fltID, fromID, true);
      destroyFleet(fltID);
    } else {
      setNPEDataIndex(fltID, slot);
      const fd = fleetData[slot];
      fd.mission = newMission;
      fd.homeBaseID = fromID;
      fd.targetID = toID;
      fd.waiting = 0;
      fd.index = fltID.index;

      // launch probes to area
      if (getStatus(toID) !== emp && getStatus(toID) !== Indep) {
        const n = rnd(1, 4);
        for (let i = 1; i <= n; i++) {
          const pNum = getProbe(emp);
          if (pNum !== 0) launchProbe(emp, pNum, destXY);
        }
      }
    }
  }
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
  const sh: ShipArray = newResArray();
  const ships = getShips(fromID);

  // (the Pascal local is called CargoSpace and shadows the constant table)
  const cargoSpc = -fleetCargoSpace(sh, cr);
  sh[jtn] = lesserInt(ships[jtn], 1 + round(cargoSpc / TrnAdj[jtn]));
  sh[trn] = lesserInt(ships[trn], 1 + cargoSpc);
  const jtnCargo = round(sh[jtn] * TrnAdj[jtn]);
  if (jtnCargo < cargoSpc && jtnCargo < sh[trn]) {
    // ASSERT: Not enough jtn to carry all, more cargo space in trn
    sh[jtn] = 0;
  } else {
    // ASSERT: Jtns can carry all
    sh[trn] = 0;
  }

  if (carryCargo) {
    const groundCr = getCargo(fromID);
    for (let carI = men; carI <= tri; carI++) cr[carI] = lesserInt(cr[carI], groundCr[carI]);
  } else {
    cr.fill(0);
  }

  balanceFleet(sh, cr);

  const destXY = getCoord(toID);
  const fltID = deployFleet(emp, fromID, sh, cr, destXY);

  if (!sameID(fltID, EmptyQuadrant)) {
    const slot = nextFleetDataSlot(fleetData);
    if (slot === 0 || estimatedDateOfArrival(fltID) > estimatedRange(fltID)) {
      abortFleet(fltID, fromID, true);
      destroyFleet(fltID);
    } else {
      setNPEDataIndex(fltID, slot);
      const fd = fleetData[slot];
      fd.mission = newMission;
      fd.homeBaseID = fromID;
      fd.targetID = toID;
      fd.waiting = 0;
      fd.index = fltID.index;
    }
  }
}

/**
 * Body of GetBestPlanetToProtect for a base of `emp` at `baseXY` (split out so
 * that ImplementStackMSN can use it for a fleet that no longer exists).
 */
function bestPlanetToProtectAt(emp: Empire, baseXY: XYCoord): IDNumber {
  let lowestDefenses = MaxLongInt;
  // Default planet = capital
  let bestWorldID = getCapital(emp);

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const objID = mkID(Pln, i);
      const xy = getCoord(objID);
      const typ = getType(objID);
      if (distance(xy, baseXY) <= 5 && !(typ === BseTyp || typ === CapTyp)) {
        // ASSERT: Consider non-base planets within 5 sectors.
        const sh = getShips(objID);
        const df = getDefns(objID);
        const power = militaryPower(sh, df);
        if (power < lowestDefenses) {
          bestWorldID = objID;
          lowestDefenses = power;
        }
      }
    }
  }
  return bestWorldID;
}

/**
 * Pascal: PROCEDURE GetBestPlanetToProtect(BaseID: IDNumber; VAR BestWorldID: IDNumber);
 *
 * The least-defended non-base planet of the same empire within 5 sectors of
 * `baseID`; defaults to the empire's capital.
 * VAR mapping: BestWorldID is output only → RETURN VALUE.
 */
export function getBestPlanetToProtect(baseID: IDNumber): IDNumber {
  const emp = getStatus(baseID);
  const baseXY = getCoord(baseID);
  return bestPlanetToProtectAt(emp, baseXY);
}

/** GetBestRaiderTarget. VAR TargetID is output only → return value (EmptyQuadrant if none). */
function getBestRaiderTarget(emp: Empire, enemyEmp: Empire): IDNumber {
  let bestTarget: IDNumber = EmptyQuadrant;

  // ASSERT: Look for gate targets.
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) {
      const objID = mkID(Gate, i);
      if (rnd(1, 100) < 50 && known(emp, objID) && getStatus(objID) === enemyEmp) bestTarget = objID;
    }
  }

  // ASSERT: Look for construction targets
  if (sameID(bestTarget, EmptyQuadrant)) {
    for (let i = 1; i <= MaxNoOfConstrSites; i++) {
      if (G.setOfConstructionSitesOf[enemyEmp].has(i)) {
        const objID = mkID(Con, i);
        if (rnd(1, 100) < 50 && known(emp, objID)) bestTarget = objID;
      }
    }
  }

  // ASSERT: Look for planet targets
  if (sameID(bestTarget, EmptyQuadrant)) {
    for (let i = 1; i <= G.noOfPlanets; i++) {
      if (G.setOfPlanetsOf[enemyEmp].has(i)) {
        const objID = mkID(Pln, i);
        if (rnd(1, 100) < 25 && known(emp, objID)) bestTarget = objID;
      }
    }
  }

  return bestTarget;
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
  let targetDefense = 0;
  let targetMen = 0;
  let targetValue = 0;
  let targetID: IDNumber = EmptyQuadrant;

  const factor = (1.5 + randomReal()) * (persona.worldPower / 20);

  for (let i = 1; i <= G.noOfPlanets; i++) {
    const id = mkID(Pln, i);
    if (setOfPossibilities.has(i) && known(emp, id) && !alreadyTargetted(emp, id, ConquerMSN, fleetData)) {
      const sh = getShips(id);
      const cr = getCargo(id);
      const df = getDefns(id);

      // value of world dependent on tech and class
      let calcValue = factor * (getTech(id) + 1) * NPEClassValue[getClass(id)];

      calcValue = calcValue * (getPopulation(id) / 1000);

      // adjust for defenses on world
      const defense = militaryPower(sh, df);
      // PASCAL-OVERFLOW: 4*Cr[nnj] is a 16-bit Integer product and wraps when
      // a world holds more than 8191 ninjas. Not emulated.
      const troops = cr[men] + 4 * cr[nnj] + 10;
      const defValue = 100 + round((defense + troops) / 1000);
      calcValue = calcValue / defValue;

      if (calcValue > targetValue && defense < basePower) {
        targetValue = calcValue;
        targetDefense = defense;
        targetMen = troops;
        targetID = id;
      }
    }
  }

  return { targetID, targetDefense, targetMen };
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
  const basePower = averageMilitaryPower(rCap);
  const { targetID, targetDefense, targetMen } = getBestTarget(
    emp, G.setOfPlanetsOf[enemyEmp], basePower, persona, fleetData,
  );
  if (!sameID(targetID, EmptyQuadrant)) {
    // GetPowerToUse (Random is drawn before Rnd: left operand first)
    const r = randomReal();
    const k = rnd(2, 5);
    const fleetPower = 30000 + round((r + k) * targetDefense);
    const fleetGAT = round(2.0 * targetMen);

    let baseID = getRegionalCapital(targetID, rCap);
    const shipsAvail = getShips(baseID);
    const df: DefnsArray = newResArray();
    if (militaryPower(shipsAvail, df) > div(fleetPower, 2)) {
      deployBattleFleet(emp, fleetData, baseID, fleetPower, fleetGAT, JumpAttackMSN, targetID);
    } else {
      // ASSERT: Nearest base does not have enough ships. Look at other worlds
      baseID = getBestBase(emp, targetID, fleetPower, fleetGAT);
      if (!sameID(baseID, EmptyQuadrant)) {
        deployBattleFleet(emp, fleetData, baseID, fleetPower, fleetGAT, JumpAttackMSN, targetID);
      }
    }
  }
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
  const targetID = getBestRaiderTarget(emp, enemyEmp);
  if (!sameID(targetID, EmptyQuadrant)) {
    const baseID = getRegionalCapital(targetID, rCap);
    const fleetPower = MPower[hkr] * rnd(100, 5000);
    deployBattleFleet(emp, fleetData, baseID, fleetPower, 0, RaidTrnMSN, targetID);
  }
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
  const basePower = averageMilitaryPower(rCap);
  const { targetID, targetDefense, targetMen } = getBestTarget(
    emp, G.setOfPlanetsOf[enemyEmp], basePower, persona, fleetData,
  );
  if (!sameID(targetID, EmptyQuadrant)) {
    // GetPowerToUse (Random is drawn before Rnd: left operand first)
    const r = randomReal();
    const k = rnd(2, 5);
    const fleetPower = 50000 + round((r + k) * targetDefense);
    const fleetGAT = round(2.0 * targetMen);

    let baseID = getRegionalCapital(targetID, rCap);
    const shipsAvail = getShips(baseID);
    const df: DefnsArray = newResArray();
    if (militaryPower(shipsAvail, df) > div(fleetPower, 2)) {
      deployBattleFleet(emp, fleetData, baseID, fleetPower, fleetGAT, SlowAttackMSN, targetID);
    } else {
      // ASSERT: Nearest base does not have enough ships, look at other worlds
      baseID = getBestBase(emp, targetID, fleetPower, fleetGAT);
      if (!sameID(baseID, EmptyQuadrant)) {
        // PASCAL-BUG: the fallback deploys with JumpAttackMSN, not SlowAttackMSN
        // (copied from DeployJumpAttack); the fleet composition and mission
        // are therefore those of a jump attack.
        deployBattleFleet(emp, fleetData, baseID, fleetPower, fleetGAT, JumpAttackMSN, targetID);
      }
    }
  }
}

/**
 * Pascal: PROCEDURE GetRegionalCapital(ID: IDNumber; VAR RCap: RegionCapitalArray;
 *                                      VAR BaseID: IDNumber);
 *
 * The regional capital nearest to object `id` (any object with coordinates:
 * planet or fleet).
 * VAR mapping: `rCap` input; BaseID output only → RETURN VALUE.
 * PASCAL-BUG: with an empty `rCap` (or if every capital is 100 or more sectors
 * away) the Pascal returns an uninitialised ID; the port returns EmptyQuadrant.
 */
export function getRegionalCapital(id: IDNumber, rCap: RegionCapitalArray): IDNumber {
  const xy = getCoord(id);
  let bestDist = 100;
  let closestID: IDNumber = EmptyQuadrant;
  let i = 1;
  while (i <= MaxNoOfRegions && !sameID(rCap[i], EmptyQuadrant)) {
    const baseXY = getCoord(rCap[i]);
    const dist = distance(xy, baseXY);
    if (dist < bestDist) {
      bestDist = dist;
      closestID = rCap[i];
    }
    i++;
  }
  return closestID;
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
  void persona;
  const chance: number[] = new Array<number>(TriTyp + 1).fill(0);
  const clssAdj: number[] = new Array<number>(TriInd + 1).fill(0);
  let newType: WorldTypes;

  const tech = getTech(worldID);
  const pop = getPopulation(worldID);

  for (let indI = BioInd; indI <= TriInd; indI++) clssAdj[indI] = sqr(ClassIndAdj[getClass(worldID)][indI] / 100);

  // Set default chance
  for (let typI = AgrTyp; typI <= TriTyp; typI++) {
    if (tech < MinTechForType[typI]) chance[typI] = 0;
    else chance[typI] = NPETypeDefault[typI];
  }

  chance[getType(worldID)] = chance[getType(worldID)] * 20;

  // Adjust for class
  chance[RawTyp] = chance[RawTyp] * clssAdj[MinInd] * clssAdj[CheInd] * clssAdj[TriInd];
  chance[MinTyp] = chance[MinTyp] * clssAdj[MinInd];
  chance[CheTyp] = chance[CheTyp] * clssAdj[CheInd];
  chance[TriTyp] = chance[TriTyp] * clssAdj[TriInd];
  chance[AgrTyp] = chance[AgrTyp] * clssAdj[SupInd];
  chance[JmpTyp] = chance[JmpTyp] * clssAdj[CheInd] * clssAdj[MinInd] * clssAdj[SupInd];
  chance[StrTyp] = chance[StrTyp] * clssAdj[MinInd] * clssAdj[SupInd];
  chance[BseTyp] = chance[BseTyp] * clssAdj[MinInd] * clssAdj[SupInd];

  // adjust for population
  if (pop > 2000) {
    chance[BseTyp] = chance[BseTyp] * 25;
    chance[StrTyp] = chance[StrTyp] * 28;
    chance[JmpTyp] = chance[JmpTyp] * 30;
  } else if (pop > 1000) {
    chance[BseTyp] = chance[BseTyp] * 12;
    chance[StrTyp] = chance[StrTyp] * 6;
    chance[JmpTyp] = chance[JmpTyp] * 12;
  }

  // adjust for base planet
  const baseID = getRegionalCapital(worldID, rCap);
  const baseXY = getCoord(baseID);
  const worldXY = getCoord(worldID);
  if (distance(baseXY, worldXY) < 5 && distance(baseXY, worldXY) > 0) chance[BseTyp] = chance[BseTyp] * 0.01;

  // adjust for distance to enemy
  // (the loop includes the world's own empire, so a world near its own
  // capital gets the bonus too, as in the Pascal)
  const emp = getStatus(worldID);
  let empI: Empire = Empire1;
  let closeToACapital = false;
  while (empI !== Indep && !closeToACapital) {
    if (empireActive(empI)) {
      const capID = getCapital(empI);
      if (known(emp, capID)) {
        const capXY = getCoord(capID);
        if (distance(worldXY, capXY) <= 5) {
          chance[BseTyp] = chance[BseTyp] * 30;
          closeToACapital = true;
        }
      }
    }
    empI++;
  }

  // adjust for ambrosia world
  const cls = getClass(worldID);
  if ((cls === AmbCls || cls === ParCls) && tech >= BioTchLvl) {
    newType = AmbTyp;
  } else {
    // roll chances
    let total = 0;
    for (let typI = AgrTyp; typI <= TriTyp; typI++) {
      chance[typI] = round(chance[typI]);
      total = total + round(chance[typI]);
    }

    if (total < 100) {
      newType = IndTyp;
    } else {
      let roll = trunc(randomReal() * total) + 1;
      newType = AgrTyp;
      while ((roll > chance[newType] || round(chance[newType]) === 0) && newType !== TriTyp) {
        roll = roll - round(chance[newType]);
        newType++;
      }

      if (newType === TriTyp && chance[TriTyp] === 0) newType = IndTyp;
    }
  }
  return newType;
}

/**
 * Pascal: PROCEDURE ReDesignateEmpire(Emp: Empire; VAR RCap: RegionCapitalArray;
 *                                     VAR Persona: NPECharacterRecord);
 *
 * Re-rolls the designation of most non-base, non-capital planets of `emp`.
 * `rCap`, `persona` are inputs only.
 */
export function reDesignateEmpire(emp: Empire, rCap: RegionCapitalArray, persona: NPECharacterRecord): void {
  const capID = getCapital(emp);
  for (let index = 1; index <= G.noOfPlanets; index++) {
    if (!G.setOfPlanetsOf[emp].has(index)) continue;
    const worldID = mkID(Pln, index);
    const typ = getType(worldID);
    if (
      !(typ === JmpTyp || typ === StrTyp || typ === BseTyp || rnd(1, 100) < 10) &&
      !sameID(capID, worldID)
    ) {
      const newType = getNewDesignation(worldID, persona, rCap);
      if (newType !== getType(worldID)) designateWorld(worldID, newType);
    }
  }
}

/* ------------------------------------------------ Fleet Mission Implementations */

/**
 * SetFleetReturn with the fleet-data slot already known. The mission
 * implementations fetch the slot BEFORE an attack or transfer that may destroy
 * the fleet: the Pascal then still updates the dead fleet's data record
 * (through the stale fleet pointer), and so does the port.
 */
function setFleetReturnSlot(slot: number, fltID: IDNumber, baseID: IDNumber, fleetData: FleetDataArray): void {
  const baseXY = getCoord(baseID);
  const fd = fleetData[slot];
  fd.mission = ReturnMSN;
  fd.targetID = baseID;
  // PORT-GUARD: the Pascal calls SetFleetDestination on a disposed fleet
  // record if the fleet has just been destroyed; skipped here.
  if (fleetIsActive(fltID)) setFleetDestination(fltID, baseXY);
}

/**
 * Pascal: PROCEDURE SetFleetReturn(Emp: Empire; FltID,BaseID: IDNumber;
 *                                  VAR FleetData: FleetDataArray);
 *
 * Gives the fleet a ReturnMSN to `baseID` and sets its destination.
 * PRE: `fltID` is an active fleet of the empire. `fleetData` mutated in place.
 */
export function setFleetReturn(emp: Empire, fltID: IDNumber, baseID: IDNumber, fleetData: FleetDataArray): void {
  void emp;
  // PORT-GUARD: precondition violated (fleet destroyed); the Pascal would
  // read a disposed fleet record. Do nothing.
  if (!fleetIsActive(fltID)) return;
  setFleetReturnSlot(npeDataIndex(fltID), fltID, baseID, fleetData);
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
  // PORT-GUARD: the fleet may have been destroyed in the battle that preceded
  // this call (ImplementJumpAttackMSN returns NoART then). The Pascal carries
  // on with the disposed fleet record (and still draws its random numbers);
  // that cannot be reproduced, so nothing is done here.
  if (!fleetIsActive(fltID)) return;

  const enemyEmp = getStatus(targetID);
  const sh = getShips(fltID);
  const df: DefnsArray = newResArray();
  const fleetPower = militaryPower(sh, df);

  if (rnd(1, 100) <= persona.offensive && enemyEmp !== emp) {
    // ASSERT: Choose a new target
    const { targetID: newTargetID } = getBestTarget(emp, G.setOfPlanetsOf[enemyEmp], fleetPower, persona, fleetData);
    if (!sameID(newTargetID, EmptyQuadrant)) {
      // ASSERT: New target found
      const targetXY = getCoord(newTargetID);
      setFleetDestination(fltID, targetXY);
      const fd = fleetData[npeDataIndex(fltID)];
      fd.mission = JumpAttackMSN;
      fd.targetID = newTargetID;
    } else {
      // ASSERT: No new targets found; returning to base
      setFleetReturn(emp, fltID, baseID, fleetData);
    }
  } else {
    setFleetReturn(emp, fltID, baseID, fleetData);
  }
}

/**
 * DestroyAllFleetsInSector: attacks every scouted foreign fleet in the fleet's
 * sector that it is strong enough for.
 * VAR AllFleetsDestroyed is output only → return value.
 */
function destroyAllFleetsInSector(emp: Empire, fltID: IDNumber, fleetPower: number): boolean {
  const enemyDf: DefnsArray = newResArray();
  const fltXY = getCoord(fltID);

  let allFleetsDestroyed = true;
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    // (the global set is tested live: fleets destroyed by an earlier attack are skipped)
    if (G.setOfActiveFleets.has(i)) {
      // INVARIANT: AllFleetsDestroyed=True if all fleets in sector <i destroyed.
      const enemyID = mkID(Flt, i);
      const enemyXY = getCoord(enemyID);
      if (sameXY(fltXY, enemyXY) && getStatus(enemyID) !== emp && scouted(emp, enemyID)) {
        // PORT-GUARD: if the attacking fleet was itself destroyed by an
        // earlier attack of this loop, the Pascal goes on attacking with the
        // disposed fleet record. The port stops attacking instead.
        if (!fleetIsActive(fltID)) {
          allFleetsDestroyed = false;
          break;
        }
        const enemySh = getShips(enemyID);
        if (fleetPower > div(militaryPower(enemySh, enemyDf), 2)) {
          const result = npeAttack(fltID, enemyID, CaptTrnAIT, 0);
          if (result !== DefConqueredART) allFleetsDestroyed = false;
        } else {
          allFleetsDestroyed = false;
        }
      }
    }
  }
  return allFleetsDestroyed;
}

/**
 * Pascal: PROCEDURE ImplementReturnMSN(FltID,TargetID: IDNumber);
 *
 * A returning fleet lands on `targetID` and is disbanded.
 */
export function implementReturnMSN(fltID: IDNumber, targetID: IDNumber): void {
  abortFleet(fltID, targetID, true);
  destroyFleet(fltID);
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
  void emp;
  const slot = npeDataIndex(fltID);
  const fltSh = getShips(fltID);
  const fltCr = getCargo(fltID);
  const targSh = getShips(targetID);
  const targCr = getCargo(targetID);

  for (let carI = men; carI <= tri; carI++) {
    [fltCr[carI], targCr[carI]] = moveThings(fltCr[carI], fltCr[carI], targCr[carI]);
  }

  changeCompositionOfFleet(fltID, targetID, fltSh, fltCr, targSh, targCr);

  setFleetReturnSlot(slot, fltID, baseID, fleetData);
}

/**
 * Pascal: PROCEDURE ImplementRefuelMSN(FltID,TargetID: IDNumber);
 *
 * A tanker fleet merges into the stranded fleet `targetID` and refuels it
 * from the trillum now aboard.
 */
export function implementRefuelMSN(fltID: IDNumber, targetID: IDNumber): void {
  abortFleet(fltID, targetID, true);
  destroyFleet(fltID);

  const tonsOnGround = getTrillum(targetID);
  const sh = getShips(targetID);
  const fltFuel = getFleetFuel(targetID);
  const maxFuel = fuelCapacity(sh);
  const tonsNeeded = trunc((maxFuel - fltFuel) / FuelPerTon) + 1;
  const maxTri = lesserInt(tonsNeeded, tonsOnGround);

  refuelFleet(targetID, targetID, maxTri);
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
  void emp;
  let result: AttackResultTypes;
  const slot = npeDataIndex(fltID);
  const targetXY = getCoord(targetID);
  const fleetsAtTarget = diff(getFleets(targetXY), G.setOfFleetsOf[getStatus(fltID)]);

  let ret = false;
  if (fleetsAtTarget.size === 0 && getStatus(targetID) === Indep) {
    result = npeAttack(fltID, targetID, ConquerAIT, 0);
    ret = true;
  } else {
    if (rnd(1, 4) === 1) ret = true;
    result = AttRetreatsART;
  }

  if (ret) setFleetReturnSlot(slot, fltID, baseID, fleetData);
  return result;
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
  const slot = npeDataIndex(fltID);
  // (the Pascal reads the fleet's position after the fleet battle; it cannot
  // have changed, and the fleet may be gone by then)
  const targetXY = getCoord(fltID);

  let sh = getShips(fltID);
  const df: DefnsArray = newResArray();
  const fleetPower = militaryPower(sh, df);

  const allFleetsDestroyed = destroyAllFleetsInSector(emp, fltID, fleetPower);

  targetID = getObject(targetXY);
  if (allFleetsDestroyed && (targetID.objTyp === Con || targetID.objTyp === Gate)) {
    npeAttack(fltID, targetID, DestTrnAIT, 0);
  }

  const fd = fleetData[slot];
  if (fd.waiting === 5) setFleetReturnSlot(slot, fltID, baseID, fleetData);
  else fd.waiting++;

  // PORT-GUARD: the fleet may have been destroyed in the attacks above; the
  // Pascal then writes to the disposed fleet record.
  if (!fleetIsActive(fltID)) return;

  // destroy booty
  sh = getShips(fltID);
  sh[fgt] = 0; sh[jmp] = 0; sh[jtn] = 0; sh[pen] = 0; sh[ssp] = 0; sh[trn] = 0;
  putShips(fltID, sh);
  const cr: CargoArray = newResArray();
  putCargo(fltID, cr);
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
  void fleetData;
  let result: AttackResultTypes = AttRetreatsART;
  let df: DefnsArray = newResArray();
  let sh = getShips(fltID);
  const fleetPower = militaryPower(sh, df);

  const allFleetsDestroyed = destroyAllFleetsInSector(emp, fltID, fleetPower);

  // (if the fleet itself was destroyed, allFleetsDestroyed is false)
  if (allFleetsDestroyed && getStatus(targetID) !== emp) {
    // ASSERT: All defensive fleets destroyed; ready to attack world.
    const targetXY = getCoord(targetID);
    const baseXY = getCoord(baseID);
    let enemySh = getShips(targetID);
    let enemyDf = getDefns(targetID);
    sh = getShips(fltID);
    df = getDefns(baseID);

    // launch LAMs
    if (df[LAM] > 500 && distance(targetXY, baseXY) <= 5) {
      // PASCAL-OVERFLOW: the sum is 16-bit Integer arithmetic and wraps above
      // 32767 (def and ion near 9999 plus many GDMs). Not emulated.
      const lamsToUse = lesserInt(df[LAM], 2 * enemyDf[def] + enemyDf[ion] + div(enemyDf[GDM], 2));
      // PASCAL-BUG: LAMAttack's output parameters (ships and defenses
      // DESTROYED) are written into EnemySh/EnemyDf. EnemyDf is re-read below
      // but EnemySh is not, so the strength test that follows uses the ships
      // destroyed by the LAMs instead of the ships left on the world.
      const lamResult = lamAttack(emp, lamsToUse, targetID);
      enemySh = lamResult.shipsDest;
      enemyDf = lamResult.defnsDest;
      df[LAM] -= lamsToUse;
      putDefns(baseID, df);
    }

    enemyDf = getDefns(targetID);
    df = newResArray();
    if (militaryPower(sh, df) > div(militaryPower(enemySh, enemyDf), 2)) {
      // ASSERT: Attack world
      result = npeAttack(fltID, targetID, ConquerAIT, 0);
    } else {
      // ASSERT: World too powerful; chose new target
      result = NoART;
    }
  } else {
    // ASSERT: Defensive fleets too powerful; chose new target
    result = NoART;
  }
  return result;
}

/**
 * Pascal: PROCEDURE ImplementStackMSN(FltID: IDNumber; VAR FleetData: FleetDataArray);
 *
 * A fleet arriving over a base merges into the guard fleets there; if there is
 * room it becomes a guard itself, otherwise it lands on a poorly defended
 * planet nearby. `fleetData` is mutated in place.
 */
export function implementStackMSN(fltID: IDNumber, fleetData: FleetDataArray): void {
  const dumpStuff = (guardID: IDNumber): void => {
    const fltSh = getShips(fltID);
    const grdSh = getShips(guardID);
    const fltCr = getCargo(fltID);
    const grdCr = getCargo(guardID);

    for (let shpI = fgt; shpI <= trn; shpI++) {
      let trans: number;
      if (fltSh[shpI] + grdSh[shpI] < 9999) trans = fltSh[shpI];
      else trans = 9999 - grdSh[shpI];

      fltSh[shpI] -= trans;
      grdSh[shpI] += trans;

      if (shpI === jtn) {
        let gatTrn = lesserInt(trans, fltCr[men]);
        fltCr[men] -= gatTrn;
        grdCr[men] = lesserInt(9999, grdCr[men] + gatTrn);
        trans = trans - gatTrn;

        gatTrn = lesserInt(trans, fltCr[nnj]);
        fltCr[nnj] -= gatTrn;
        grdCr[nnj] = lesserInt(9999, grdCr[nnj] + gatTrn);
      } else if (shpI === trn) {
        // PASCAL-BUG: GATTrn may be up to CargoSpace[men] times the men aboard,
        // so FltCr[men] can go negative (Resources is stored as a signed
        // Integer and there is no range check; the negative value is passed on
        // to ChangeCompositionOfFleet as is).
        // PASCAL-OVERFLOW: CargoSpace[men]*FltCr[men] is a 16-bit product and
        // wraps when the fleet carries more than 6553 men. Not emulated.
        let gatTrn = lesserInt(trans, CargoSpace[men] * fltCr[men]);
        fltCr[men] -= gatTrn;
        grdCr[men] = lesserInt(9999, grdCr[men] + gatTrn);
        trans = greaterInt(0, trans - div(gatTrn, CargoSpace[men]));

        gatTrn = lesserInt(trans, fltCr[nnj]);
        fltCr[nnj] -= gatTrn;
        grdCr[nnj] = lesserInt(9999, grdCr[nnj] + gatTrn);
      }
    }

    changeCompositionOfFleet(fltID, guardID, fltSh, fltCr, grdSh, grdCr);
  };

  const emp = getStatus(fltID);
  const xy = getCoord(fltID);
  const slot = npeDataIndex(fltID);
  const activeFleets = inter(getFleets(xy), G.setOfFleetsOf[emp]);
  activeFleets.delete(fltID.index);

  let noOfGuards = 0;
  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    const fd = fleetData[i];
    if (activeFleets.has(fd.index) && fd.mission === GuardMSN) {
      const objID = mkID(Flt, fd.index);
      noOfGuards++;
      // PORT-GUARD: once the fleet has been emptied into a guard it is
      // destroyed (ChangeCompositionOfFleet); the Pascal keeps calling
      // DumpStuff with the disposed fleet record. Skipped here.
      if (fleetIsActive(fltID)) dumpStuff(objID);
    }
  }

  if (fleetIsActive(fltID) && noOfGuards < MaxNoOfGuards) {
    fleetData[slot].mission = GuardMSN;
  } else {
    // ASSERT: Too many guards, land on some poor unprotected planet
    // PASCAL-BUG: this branch is also taken when the fleet no longer exists
    // (completely merged into the guards); the Pascal then reads the disposed
    // fleet record for owner, position and data slot and still rewrites that
    // slot. The port uses the values fetched before the merge.
    const newWorldID = bestPlanetToProtectAt(emp, xy);
    setFleetReturnSlot(slot, fltID, newWorldID, fleetData);
  }
}

/**
 * Pascal: PROCEDURE ImplementGuardMSN(FltID,BaseID: IDNumber);
 *
 * A guard fleet tops up the base below it: moves ships down until the base
 * holds 9000 of each type.
 */
export function implementGuardMSN(fltID: IDNumber, baseID: IDNumber): void {
  const fltSh = getShips(fltID);
  const baseSh = getShips(baseID);
  const fltCr = getCargo(fltID);
  const baseCr = getCargo(baseID);

  for (let shpI = fgt; shpI <= trn; shpI++) {
    let trans: number;
    if (baseSh[shpI] + fltSh[shpI] <= 9000) trans = fltSh[shpI];
    else trans = 9000 - baseSh[shpI]; // negative if the base holds more than 9000: ships move up

    if (fltSh[shpI] - trans > 9999) trans = fltSh[shpI] - 9999;

    baseSh[shpI] = thgLmt(baseSh[shpI] + trans);
    fltSh[shpI] = thgLmt(fltSh[shpI] - trans);
  }

  changeCompositionOfFleet(fltID, baseID, fltSh, fltCr, baseSh, baseCr);
}

/* ---------------------------------------------------------------------------- */

/**
 * Pascal: PROCEDURE StateDepartment(Emp: Empire; VAR Persona: NPECharacterRecord;
 *                                   VAR State: StateDeptArray);
 *
 * Starts and ends wars: revises the policy towards every other active empire
 * and lets aggressiveness decay. `persona` input only; `state` mutated in place.
 */
export function stateDepartment(emp: Empire, persona: NPECharacterRecord, state: StateDeptArray): void {
  let usefulPower: number;
  if (state[emp].worlds === 0) usefulPower = state[emp].totalMilitary;
  else usefulPower = state[emp].totalMilitary / state[emp].worlds;

  for (let enemyEmp = Empire1; enemyEmp <= Empire8; enemyEmp++) {
    if (empireActive(enemyEmp) && enemyEmp !== emp) {
      const st = state[enemyEmp];
      let enemyPower: number;
      if (st.worlds === 0) enemyPower = st.totalMilitary;
      else enemyPower = st.totalMilitary / st.worlds;
      let newPolicy = st.policy;

      if (st.balance < -1) {
        newPolicy = ConflictPLT;
      } else if (st.balance < 0) {
        newPolicy = PreemptPLT;
      } else {
        switch (st.policy) {
          case NeutralPLT:
            if (usefulPower > enemyPower && usefulPower > 10
              && st.threatAssess > 50 && rnd(1, 100) < persona.offensive) {
              newPolicy = HarassPLT;
            } else if (usefulPower > 3 * enemyPower && usefulPower > 30
              && st.threatAssess > 75
              && rnd(1, 100) < div(persona.offensive, 2)) {
              newPolicy = PreemptPLT;
            }
            break;
          case HarassPLT:
            if (usefulPower > enemyPower && usefulPower > 30
              && st.threatAssess > 50 && rnd(1, 100) < persona.offensive) {
              newPolicy = PreemptPLT;
            } else if (usefulPower > 3 * enemyPower && usefulPower > 30
              && st.threatAssess > 75 && rnd(1, 100) < persona.offensive) {
              newPolicy = PreemptPLT;
            } else if (st.aggressiveness < 10 && rnd(1, 100) > persona.offensive) {
              newPolicy = NeutralPLT;
            } else if (usefulPower < 5) {
              newPolicy = NeutralPLT;
            }
            break;
          case PreemptPLT:
            if (usefulPower > enemyPower
              && st.threatAssess > 50 && rnd(1, 100) < persona.offensive) {
              newPolicy = ConflictPLT;
            } else if (usefulPower > 4 * enemyPower
              && st.threatAssess > 50 && rnd(1, 100) < persona.offensive) {
              newPolicy = ConflictPLT;
            } else if (st.aggressiveness < 15 && st.threatAssess < 50
              && rnd(1, 100) > persona.offensive) {
              newPolicy = NeutralPLT;
            } else if (usefulPower < 10) {
              newPolicy = HarassPLT;
            }
            break;
          case ConflictPLT:
            if (st.aggressiveness < 20 && st.threatAssess < 50
              && rnd(1, 100) > persona.offensive) {
              newPolicy = NeutralPLT;
            } else if (st.aggressiveness > 80 && enemyPower > 2 * usefulPower) {
              newPolicy = NeutralPLT;
            }
            break;
          default:
            // NoPLT, DefendPLT, WarPLT: no change
            break;
        }
      }

      st.policy = newPolicy;
      // PASCAL-OVERFLOW: Aggressiveness is an Index (0..100, stored as a Byte)
      // and is decremented without a lower bound; in normal play it drops
      // below 0 and wraps to 255/254 (range checking is off). The wrap IS
      // emulated, because the comparisons above and in NPE00 depend on it.
      st.aggressiveness = (st.aggressiveness - rnd(1, 2)) & 0xff;
    }
  }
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
  const fd = fleetData[npeDataIndex(fltID)];
  if (fd.mission === ReturnMSN && getStatus(fd.targetID) !== emp) {
    // ASSERT: TargetID taken over by hostile forces. Retreat to nearest base.
    const baseID = getRegionalCapital(fltID, rCap);
    const baseXY = getCoord(baseID);
    setFleetDestination(fltID, baseXY);
    fd.targetID = baseID;
  }
}

/**
 * Pascal: PROCEDURE StateDeptReport(Emp: Empire; VAR State: StateDeptArray);
 *
 * Updates totalMilitary, worlds and threatAssess for `emp` itself and for
 * every other active empire. `state` is mutated in place.
 *
 *   TotalMilitary:    Sum of MilitaryPower of empire divided by 1000
 *   ThreatAssess:     <50 lower threat. >50 higher threat.
 *   Worlds:           Number of worlds in the empire.
 */
export function stateDeptReport(emp: Empire, state: StateDeptArray): void {
  // Calculate empire military strength
  const own = getEmpireStatus(emp);
  const empireSInd = own.sInd;
  let empireMilitary = 1;
  for (let shpI = fgt; shpI <= trn; shpI++) empireMilitary += round(own.totalShips[shpI] / 1000) * MPower[shpI];

  state[emp].totalMilitary = empireMilitary;
  state[emp].worlds = own.planets;

  // Get tech of empire
  let capID = getCapital(emp);
  const empireTech = getTech(capID);

  // calculate TotalMilitary and ThreatAssess for all other empires
  for (let enemyEmp = Empire1; enemyEmp <= Empire8; enemyEmp++) {
    if (empireActive(enemyEmp) && enemyEmp !== emp) {
      const st = state[enemyEmp];
      const enemy = getEmpireStatus(enemyEmp);
      st.worlds = enemy.planets;
      const sInd = enemy.sInd;
      st.totalMilitary = 1;
      for (let shpI = fgt; shpI <= trn; shpI++) st.totalMilitary += round(enemy.totalShips[shpI] / 1000) * MPower[shpI];

      // PASCAL-BUG: GetCapital(Emp) instead of GetCapital(EnemyEmp): Tech is
      // always this empire's own tech, so the tech adjustment never applies.
      capID = getCapital(emp);
      const tech = getTech(capID);

      // Threat assessment
      let threat = 50;

      // empire of higher tech are a threat
      if (tech > empireTech) threat = threat * 1.5;
      else if (tech < empireTech) threat = threat * 0.75;

      // empires with higher SInd are a threat
      // PASCAL-OVERFLOW: SInd and EmpireSInd are Words, so the difference is
      // computed in unsigned 16-bit arithmetic: when the enemy has LESS ship
      // yard industry the difference wraps to 65536-n and the threat becomes
      // enormous (ThreatAssess = 100). The wrap IS emulated, since it decides
      // the result in normal play (without it Threat could go negative).
      threat = threat * (1 + ((sInd - empireSInd) & 0xffff) / 5);

      // empires with greater military are a threat
      threat = threat * (st.totalMilitary / empireMilitary);

      if (threat > 100) st.threatAssess = 100;
      else st.threatAssess = round(threat);
    }
  }
}

/**
 * Pascal: PROCEDURE CreateRegionArray(Emp: Empire; VAR Region: RegionCapitalArray);
 *
 * Lists all regional capitals (base planets and the capital) of `emp`, in
 * planet-index order, at most MaxNoOfRegions.
 * VAR mapping: Region is output only (FillChar'd first) → returned as a fresh array.
 */
export function createRegionArray(emp: Empire): RegionCapitalArray {
  const region = newRegionCapitalArray();
  let nextRegion = 1;

  let index = 1;
  while (index <= G.noOfPlanets && nextRegion <= MaxNoOfRegions) {
    if (G.setOfPlanetsOf[emp].has(index)) {
      const id = mkID(Pln, index);
      const typ = getType(id);
      if (typ === BseTyp || typ === CapTyp) {
        region[nextRegion] = id;
        nextRegion++;
      }
    }
    index++;
  }
  return region;
}

/**
 * Pascal: PROCEDURE EnforceNPEDataLinks(Emp: Empire; VAR FleetData: FleetDataArray);
 *
 * Clears (index := 0) every fleet-data record that no active fleet of `emp`
 * points to. `fleetData` is mutated in place.
 */
export function enforceNPEDataLinks(emp: Empire, fleetData: FleetDataArray): void {
  const activeFleets = inter(G.setOfActiveFleets, G.setOfFleetsOf[emp]);
  const activeDataRecords = new Set<number>();
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    // PORT-GUARD: the Pascal calls NPEDataIndex for every fleet number, also
    // for fleets that do not exist (nil pointer); here only for active ones.
    if (activeFleets.has(i)) {
      const rec = npeDataIndex(mkID(Flt, i));
      if (rec !== 0) activeDataRecords.add(rec);
    }
  }

  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    if (!activeDataRecords.has(i)) fleetData[i].index = 0;
  }
}

/**
 * Pascal: PROCEDURE SetEmpireDefenses(Emp: Empire);
 *
 * Randomly picks one of InitDefenseRecord / Defense1 / Defense2 / Defense3 as
 * the empire's defense settings.
 */
export function setEmpireDefenses(emp: Empire): void {
  // PASCAL-BUG: Defense1..Defense3 only list ShellDefDist; their
  // StarbaseDefDist is all zero, so three times out of four the empire's
  // starbase defense distribution is wiped.
  // (shared constants are cloned before being handed over)
  const roll = rnd(1, 100);
  if (roll >= 1 && roll <= 25) setDefenseSettings(emp, clone(InitDefenseRecord));
  else if (roll >= 26 && roll <= 75) setDefenseSettings(emp, clone(Defense1));
  else if (roll >= 76 && roll <= 85) setDefenseSettings(emp, clone(Defense3));
  else if (roll >= 86 && roll <= 100) setDefenseSettings(emp, clone(Defense2));
}

/**
 * Pascal: PROCEDURE PlunderWorld(Emp: Empire; FltID, TargetID: IDNumber);
 *
 * If `emp` owns `targetID`: the fleet takes all its ships and cargo and the
 * world is left empty and independent.
 */
export function plunderWorld(emp: Empire, fltID: IDNumber, targetID: IDNumber): void {
  if (emp === getStatus(targetID)) {
    // Steal all resources from conquered world
    const fltSh = getShips(fltID);
    let targetSh = getShips(targetID);
    const fltCr = getCargo(fltID);
    let targetCr = getCargo(targetID);
    addThings(fltSh, fltCr, targetSh, targetCr);
    balanceFleet(fltSh, fltCr);
    putShips(fltID, fltSh);
    putCargo(fltID, fltCr);

    // Leave nothing behind
    targetSh = newResArray();
    targetCr = newResArray();
    putShips(targetID, targetSh);
    putCargo(targetID, targetCr);

    // Set world to independent
    setType(targetID, IndTyp);
    setStatus(targetID, Indep);
  }
}
