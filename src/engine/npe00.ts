/**
 * Higher-level behaviours of the "kingdom" computer empires: news review,
 * defense, expansion, war, supply, probing.
 *
 * Translated from NPE00.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * In every routine here `rCap` is an input (never modified), and `fleetData`,
 * `persona`, `state` are the live records of G.npeData[emp].data, mutated in
 * place where noted. The {$IFDEF Debug} WriteLn's are not ported.
 */
import {
  CargoArray, Empire, Empire1, Empire8, IDNumber, Index, Indep, MaxNoOfFleets, NoOfFleetsPerEmpire, PlanetSet,
  Base, BseTyp, CapTyp, EmptyQuadrant, Flt, Gate, LAM, Pln, fgt, jtn, men, met, nnj, tri,
  id, newResArray, xy,
} from './types';
import { G } from './state';
import { diff, div, greaterInt, iSqrt, lesserInt, randomReal, rnd, rndVar, round } from './int';
import { FuelPerTon, MPower } from './datacnst';
import { distance, fleetCargoSpace, fuelCapacity, inGalaxy, militaryPower, noShips, sameID, sameXY } from './misc';
import {
  empireActive, getCapital, getCargo, getCoord, getDefns, getProbe, getShips, getStatus, getType,
  launchProbe, putDefns, scouted,
} from './primintr';
import { designateWorld } from './intrface';
import {
  NewsRecord, BattleL, BattleW1, BattleW2, ConDs, GteDs, LAMDm, LAMDs, LAMDef, NoFuel, IndLack, DestDetail,
  getNewsList,
} from './news';
import { abortFleet, deployFleet, destroyFleet } from './fleet';
import { AttackResultTypes, AttDestroyedART, CaptTrnAIT, DefConqueredART, lamAttack } from './attack';
import { npeAttack } from './attnpe';
import {
  FleetDataArray, NPECharacterRecord, StateDeptArray,
  NeutralPLT, HarassPLT, PreemptPLT, ConflictPLT, WarPLT,
  ReturnMSN, StackMSN, GuardMSN, ConquerMSN, JumpAttackMSN, RefuelMSN, RaidTrnMSN, SupplyMSN, SupplyTrnMSN,
} from './npetypes';
import {
  RegionCapitalArray, MaxNoOfGuards, MaxNoOfRaiders, MaxNoOfRegions,
  alreadyTargetted, averageMilitaryPower, deployBattleFleet, deployCargoFleet, deployHKRaiders,
  deployJumpAttack, deploySlowAttack, getBestPlanetToProtect, getBestTarget, getFleetComposition,
  getNewDesignation, getPotentialRes, getRegionalCapital, minimumDefense,
} from './npeintr';

/** A world lacks industry: ship it 1000 metals. */
function rnIndustryLack(emp: Empire, idn: IDNumber, rCap: RegionCapitalArray, fleetData: FleetDataArray): void {
  const cr = newResArray();
  cr[met] = 1000;
  cargoSupplyFleet(emp, idn, cr, rCap, fleetData);
}

/* ------------------------------------------------- ReviewNews and its locals */

/**
 * RespondToEnemyAttack: if an enemy has attacked, then increase the level of
 * aggression. `state` is mutated in place.
 */
function respondToEnemyAttack(
  emp: Empire,
  attEmp: Empire,
  severity: Index,
  persona: NPECharacterRecord,
  state: StateDeptArray,
): void {
  void emp;
  const st = state[attEmp];
  switch (st.policy) {
    case NeutralPLT:
      if (severity > 50 && rnd(1, 100) < persona.provoke) st.policy = PreemptPLT;
      else st.policy = HarassPLT;
      break;
    case HarassPLT:
      if (severity > 50 && rnd(1, 100) < persona.provoke) st.policy = ConflictPLT;
      else if (rnd(1, 100) < persona.provoke) st.policy = PreemptPLT;
      break;
    case PreemptPLT:
      if (severity > 35 && rnd(1, 100) <= persona.provoke) st.policy = ConflictPLT;
      break;
    case ConflictPLT:
      if (severity > 75 && rnd(1, 100) <= div(persona.provoke, 2)) st.policy = WarPLT;
      break;
    default:
      break;
  }

  const aggInc = 10 + round(severity / 5);
  if (st.aggressiveness + aggInc > 100) st.aggressiveness = 100;
  else if (aggInc > 0 && st.aggressiveness + aggInc < 35) st.aggressiveness = 35;
  else st.aggressiveness += aggInc;
}

/**
 * Pascal: FUNCTION AttackSeverity(News: NewsRecordPtr; BasePower: LongInt): Index;
 * `list[n]` is the attack item; the DestDetail items that follow it are summed.
 */
function attackSeverity(list: NewsRecord[], n: number, basePower: number): Index {
  n++;
  let total = 1;
  while (n < list.length && list[n].headline === DestDetail) {
    // PORT-GUARD: MPower is declared [LAM..trn] but is indexed with an AttackTypes value
    // (NoRes..nnj). For men/nnj the Pascal reads the bytes just past the table (the all-zero
    // first row of CombatTable); the port uses 0 for anything outside the table.
    total = total + list[n].parm1 * (MPower[list[n].parm2] ?? 0);
    n++;
  }

  if (basePower === 0) basePower = 1;
  return lesserInt(100, 10 + round((50 * total) / basePower));
}

/** A fleet of the empire is out of fuel: send a tanker fleet from its regional capital. */
function sendRescueFleet(emp: Empire, fltID: IDNumber, rCap: RegionCapitalArray, fleetData: FleetDataArray): void {
  const baseID = getRegionalCapital(fltID, rCap);
  let sh = getShips(fltID);
  const fuelNeeded = 1 + round(fuelCapacity(sh) / FuelPerTon);
  const jtnNeeded = 1 + round(fuelNeeded / 10);

  sh = getShips(baseID);
  let cr = getCargo(baseID);
  if (sh[jtn] > jtnNeeded && cr[tri] > fuelNeeded) {
    cr = newResArray();
    cr[tri] = fuelNeeded;
    deployCargoFleet(emp, fleetData, baseID, cr, true, RefuelMSN, fltID);
  }
}

/**
 * Pascal: PROCEDURE ReviewNews(Emp: Empire; VAR FleetData: FleetDataArray;
 *                              VAR RCap: RegionCapitalArray;
 *                              VAR Persona: NPECharacterRecord;
 *                              VAR State: StateDeptArray);
 *
 * Walks the empire's news list (G.news[emp], in order): reacts to attacks
 * (policy/aggressiveness/balance towards the attacker), sends rescue tankers
 * to fleets out of fuel and metals to worlds lacking industry.
 * `fleetData` and `state` mutated in place; `rCap`, `persona` inputs only.
 */
export function reviewNews(
  emp: Empire,
  fleetData: FleetDataArray,
  rCap: RegionCapitalArray,
  persona: NPECharacterRecord,
  state: StateDeptArray,
): void {
  const basePower = averageMilitaryPower(rCap);
  // Live list, walked by index: items appended while we walk are visited too, as with the
  // Pascal linked list.
  const list = getNewsList(emp);
  for (let n = 0; n < list.length; n++) {
    const item = list[n];
    switch (item.headline) {
      case BattleL:
      case BattleW1:
      case BattleW2:
      case ConDs:
      case GteDs:
      case LAMDm:
      case LAMDs:
      case LAMDef: {
        const attEmp: Empire = item.parm1;
        const objTyp = item.loc1.id.objTyp;
        if (item.headline === BattleL && (objTyp === Pln || objTyp === Base || objTyp === Gate)) {
          state[attEmp].balance--;
        } else if (rnd(1, 100) < 25) {
          state[attEmp].balance--;
        }

        const severity = attackSeverity(list, n, basePower);
        respondToEnemyAttack(emp, attEmp, severity, persona, state);
        break;
      }
      case NoFuel:
        sendRescueFleet(emp, item.loc1.id, rCap, fleetData);
        break;
      case IndLack:
        rnIndustryLack(emp, item.loc1.id, rCap, fleetData);
        break;
      default:
        break;
    }
  }
}

/* ----------------------------------------------- DefendEmpire and its locals */

/** Attacks (with LAMs from `baseID` and with ships from world `idn`) the scouted enemy fleets over world `idn`. */
function attackEnemyFleets(emp: Empire, idn: IDNumber, baseID: IDNumber): void {
  const xyc = getCoord(idn);
  const baseXY = getCoord(baseID);
  const enemyFleets = diff(G.setOfActiveFleets, G.setOfFleetsOf[emp]);

  for (let fi = 1; fi <= MaxNoOfFleets; fi++) {
    const fltID = id(Flt, fi);
    if (enemyFleets.has(fi) && scouted(emp, fltID)) {
      const fltXY = getCoord(fltID);
      if (sameXY(fltXY, xyc)) {
        let nullDf = newResArray();
        let fltSh = getShips(fltID);
        const mPow = militaryPower(fltSh, nullDf);

        // Launch LAMs against fleet
        if (mPow > 30000 && distance(baseXY, xyc) <= 5) {
          let df = getDefns(baseID);
          if (df[LAM] > 500 && rnd(1, 100) < 50) {
            // The Pascal passes FltSh / NullDf as the output sinks of LAMAttack.
            const dest = lamAttack(emp, df[LAM], fltID);
            fltSh = dest.shipsDest;
            nullDf = dest.defnsDest;
            df = getDefns(baseID);
            df[LAM] = 0;
            putDefns(baseID, df);
          }
        }
        void fltSh;

        if (G.setOfActiveFleets.has(fi)) {
          // ASSERT: Enemy fleet not destroyed by LAMs
          const df = getDefns(baseID);
          nullDf = newResArray();

          // PASCAL-BUG (kept): the ships come from world `idn` (GetFleetComposition overwrites
          // the Sh just read from BaseID) but the defenses compared below are those of `baseID`.
          const { ships: sh, cargo: cr } = getFleetComposition(idn, mPow * 2, 0, JumpAttackMSN);

          if (!noShips(sh) && (militaryPower(sh, df) < mPow || militaryPower(sh, nullDf) > mPow)) {
            // ASSERT: There are ships on the planet and good idea to attack.
            const battleID = deployFleet(emp, idn, sh, cr, xyc);
            if (!sameID(battleID, EmptyQuadrant)) {
              const result = npeAttack(battleID, fltID, CaptTrnAIT, 0);
              if (result !== AttDestroyedART) {
                abortFleet(battleID, idn, true);
                destroyFleet(battleID);
              }
            }
          }
        }
      }
    }
  }
}

function noOfGuardsAtBase(emp: Empire, baseID: IDNumber, fleetData: FleetDataArray): number {
  void emp;
  let noOfGuards = 0;
  const baseXY = getCoord(baseID);

  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    const fd = fleetData[i];
    if (G.setOfActiveFleets.has(fd.index) && fd.mission === GuardMSN) {
      const fltXY = getCoord(id(Flt, fd.index));
      if (sameXY(fltXY, baseXY)) noOfGuards++;
    }
  }

  return noOfGuards;
}

/** The regional capital (other than `fromID`) with the fewest guard fleets; EmptyQuadrant if all are full. */
function getBestBaseToProtect(
  emp: Empire,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
  fromID: IDNumber,
): IDNumber {
  let lowestNo = MaxNoOfGuards;
  let bestBaseID: IDNumber = EmptyQuadrant;
  for (let i = 1; i <= MaxNoOfRegions; i++) {
    if (!sameID(rCap[i], EmptyQuadrant) && !sameID(rCap[i], fromID)) {
      const guards = noOfGuardsAtBase(emp, rCap[i], fleetData);
      if (guards < lowestNo) {
        lowestNo = guards;
        bestBaseID = rCap[i];
      }
    }
  }
  return bestBaseID;
}

/**
 * Pascal: PROCEDURE DefendEmpire(Emp: Empire; VAR RCap: RegionCapitalArray;
 *                                VAR FleetData: FleetDataArray;
 *                                VAR Persona: NPECharacterRecord);
 *
 * Makes sure all worlds are adequately defended for the empire's character:
 * reinforces weak worlds from their regional capital, sends surplus to the
 * capitals, attacks enemy fleets over its worlds. Missions: GuardMSN,
 * ReturnMSN, StackMSN.
 * `rCap`, `persona` inputs; `fleetData` mutated in place.
 *
 * Immediate threat is not assessed, only general defense.
 */
export function defendEmpire(
  emp: Empire,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
  persona: NPECharacterRecord,
): void {
  for (let pi = 1; pi <= G.noOfPlanets; pi++) {
    if (G.setOfPlanetsOf[emp].has(pi)) {
      const idn = id(Pln, pi);
      const typ = getType(idn);
      if (!(typ === BseTyp || typ === CapTyp)) {
        // ASSERT: World is not a base
        const { ships, cargo } = getPotentialRes(idn, fleetData);
        let defns = getDefns(idn);
        const powerAvail = militaryPower(ships, defns);
        defns = newResArray();
        const shipPower = militaryPower(ships, defns);
        const optimumPower = minimumDefense(idn, persona);
        const optimumGAT = div(optimumPower, 20);
        const gatPower = cargo[men] + 3 * cargo[nnj];
        const baseID = getRegionalCapital(idn, rCap);

        attackEnemyFleets(emp, idn, baseID);

        const powerDiff = optimumPower - powerAvail;
        let gatDiff = optimumGAT - gatPower;
        if (lesserInt(shipPower, Math.abs(powerDiff)) > 10000) {
          if (powerAvail < optimumPower) {
            // ASSERT: World needs more defenses
            const baseCargo = getCargo(baseID);
            // PASCAL-OVERFLOW: men+3*nnj is computed in 16-bit Integer here (no LongInt cast as
            // in GATPower above) and wraps negative above 32767 (→ MaxBaseGAT 0). Not emulated.
            const maxBaseGAT = greaterInt(0, baseCargo[men] + 3 * baseCargo[nnj] - 3000);
            gatDiff = lesserInt(maxBaseGAT, greaterInt(0, gatDiff));
            deployBattleFleet(emp, fleetData, baseID, powerDiff, gatDiff, ReturnMSN, idn);
          } else if (noOfGuardsAtBase(emp, baseID, fleetData) < MaxNoOfGuards) {
            // ASSERT: World has more than enough defenses and room for more guards.
            gatDiff = greaterInt(0, -gatDiff);
            deployBattleFleet(emp, fleetData, idn, -powerDiff, gatDiff, StackMSN, baseID);
          }
        }
      } else {
        // ASSERT: World is a base
        attackEnemyFleets(emp, idn, idn);
        if (noOfGuardsAtBase(emp, idn, fleetData) === MaxNoOfGuards) {
          // ASSERT: Base has an excess of ships
          const worldID = getBestPlanetToProtect(idn);
          if (!sameID(worldID, EmptyQuadrant)) {
            deployBattleFleet(emp, fleetData, idn, 9000 * MPower[fgt], 0, ReturnMSN, worldID);
          }

          const baseID = getBestBaseToProtect(emp, rCap, fleetData, idn);
          if (!sameID(baseID, EmptyQuadrant)) {
            deployBattleFleet(emp, fleetData, idn, 150000, 0, StackMSN, baseID);
          }
        }
      }
    }
  }
}

/* ------------------------------------------ ImperialExpansion and its locals */

/** Pascal VAR outputs FleetPower, FleetGAT → returned. Draws one Random. */
function getPowerToUse(
  persona: NPECharacterRecord,
  targetDefense: number,
  targetMen: number,
): { fleetPower: number; fleetGAT: number } {
  void persona;
  const fleetPower = round((1.5 + randomReal()) * targetDefense);
  const fleetGAT = round(1.5 * targetMen);
  return { fleetPower, fleetGAT };
}

/** Lets persona.imperialist drift towards impGene. `persona` is mutated in place. */
function modifyPersona(persona: NPECharacterRecord): void {
  if (rnd(1, 100) <= persona.randomGene) {
    // Two draws, left operand first.
    const first = rndVar(persona.impGene, persona.factorGene);
    const second = rndVar(persona.imperialist, persona.factorGene);
    const delta = first - second;
    const temp = persona.imperialist + round((delta / 12) * persona.factorGene);

    if (temp > 100) persona.imperialist = 100;
    else if (temp < 0) persona.imperialist = 0;
    else persona.imperialist = temp;
  }
}

/** The independent worlds within reach of their nearest regional capital. Possibilities output → returned. */
function getPossibilities(emp: Empire, rCap: RegionCapitalArray, persona: NPECharacterRecord): PlanetSet {
  void emp;
  // PASCAL-BUG (kept): NPETYPES documents SphereX as "100 = expand from capital out", but
  // here a HIGH SphereX gives a SMALLER reach (threshold 2..12 sectors from a regional capital).
  const threshold = 2 + 10 - div(persona.sphereX, 10);
  const possibilities: PlanetSet = new Set<number>();
  for (let i = 1; i <= G.noOfPlanets; i++) {
    const worldID = id(Pln, i);
    if (getStatus(worldID) === Indep) {
      const worldXY = getCoord(worldID);
      const baseID = getRegionalCapital(worldID, rCap);
      const baseXY = getCoord(baseID);
      if (distance(worldXY, baseXY) <= threshold) possibilities.add(i);
    }
  }
  return possibilities;
}

/**
 * Pascal: PROCEDURE ImperialExpansion(Emp: Empire; VAR RCap: RegionCapitalArray;
 *                                     VAR FleetData: FleetDataArray;
 *                                     VAR Persona: NPECharacterRecord);
 *
 * With a chance of persona.imperialist %, sends one ConquerMSN fleet at the
 * best independent world near a regional capital; then lets the persona's
 * imperialism drift (ModifyPersona).
 * `rCap` input; `fleetData` AND `persona` mutated in place.
 *
 * Other empire worlds and worlds that would require more than one fleet are
 * not considered.
 */
export function imperialExpansion(
  emp: Empire,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
  persona: NPECharacterRecord,
): void {
  if (rnd(1, 100) <= persona.imperialist) {
    // ASSERT: Empire will expand
    const basePower = averageMilitaryPower(rCap); // average military power of bases
    const possibilities = getPossibilities(emp, rCap, persona);
    const { targetID, targetDefense, targetMen } = getBestTarget(emp, possibilities, basePower, persona, fleetData);
    if (!sameID(targetID, EmptyQuadrant)) {
      const { fleetPower, fleetGAT } = getPowerToUse(persona, targetDefense, targetMen);
      const baseID = getRegionalCapital(targetID, rCap);
      const shipsAvail = getShips(baseID);
      const df = newResArray();
      if (militaryPower(shipsAvail, df) > targetDefense) {
        deployBattleFleet(emp, fleetData, baseID, fleetPower, fleetGAT, ConquerMSN, targetID);
      }
    }
  }
  modifyPersona(persona);
}

/* ---------------------------------------------------------------- WarCabinet */

/**
 * Pascal: PROCEDURE WarCabinet(Emp: Empire; VAR RCap: RegionCapitalArray;
 *                              VAR FleetData: FleetDataArray;
 *                              VAR Persona: NPECharacterRecord;
 *                              VAR State: StateDeptArray);
 *
 * Carries out war maneuvers against every active empire according to the
 * policy towards it: HK raiders, jump attacks, slow attacks, probes at the
 * enemy capital.
 * `fleetData` mutated in place; `rCap`, `persona`, `state` inputs only.
 */
export function warCabinet(
  emp: Empire,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
  persona: NPECharacterRecord,
  state: StateDeptArray,
): void {
  const getNoOfRaidersOut = (): number => {
    let count = 0;
    for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
      if (fleetData[i].index > 0 && fleetData[i].mission === RaidTrnMSN) count++;
    }
    return count;
  };

  // PASCAL-BUG (kept): there is no EnemyEmp<>Emp test, so the empire also runs this against
  // itself with whatever State[Emp] holds (it may send raiders at its own worlds and probes
  // at its own capital).
  for (let enemyEmp = Empire1; enemyEmp <= Empire8; enemyEmp++) {
    if (empireActive(enemyEmp)) {
      const st = state[enemyEmp];
      const noOfRaidersOut = getNoOfRaidersOut();

      // Deploy hk raiding fleets
      if (
        noOfRaidersOut < MaxNoOfRaiders &&
        (st.balance < 0 || (st.policy >= HarassPLT && rnd(1, 100) <= st.attackChance))
      ) {
        deployHKRaiders(emp, enemyEmp, rCap, fleetData);
      }

      // Deploy main battle fleets
      if ((st.balance < 0 && rnd(1, 2) === 1) || rnd(1, 100) <= st.attackChance) {
        switch (st.policy) {
          case HarassPLT:
            if (noOfRaidersOut < MaxNoOfRaiders) deployHKRaiders(emp, enemyEmp, rCap, fleetData);
            break;
          case PreemptPLT:
            if (rnd(1, 100) <= 50) {
              if (noOfRaidersOut < MaxNoOfRaiders) deployHKRaiders(emp, enemyEmp, rCap, fleetData);
            } else {
              deployJumpAttack(emp, enemyEmp, rCap, persona, fleetData);
            }
            break;
          case ConflictPLT:
            if (rnd(1, 100) <= 75) deployJumpAttack(emp, enemyEmp, rCap, persona, fleetData);
            else deploySlowAttack(emp, enemyEmp, rCap, persona, fleetData);
            break;
          case WarPLT:
            if (rnd(1, 100) <= 50) deployJumpAttack(emp, enemyEmp, rCap, persona, fleetData);
            else deploySlowAttack(emp, enemyEmp, rCap, persona, fleetData);
            break;
          default:
            break;
        }
      }

      // probe enemy capital
      if (rnd(1, 100) <= st.aggressiveness) {
        const capID = getCapital(enemyEmp);
        const capXY = getCoord(capID);
        const noOfProbes = rnd(1, 4);
        for (let i = 1; i <= noOfProbes; i++) {
          const x = rnd(capXY.x - 4, capXY.x + 4);
          const y = rnd(capXY.y - 4, capXY.y + 4);
          if (inGalaxy(x, y)) {
            const pNum = getProbe(emp);
            if (pNum !== 0) launchProbe(emp, pNum, xy(x, y));
          }
        }
      }
    }
  }
}

/* ------------------------------------------------------------------- supply */

/** Returns the closest world of `emp` to `worldID` with at least the required `cr` (EmptyQuadrant if none). */
function getClosestCargoWorld(emp: Empire, worldID: IDNumber, cr: CargoArray): IDNumber {
  const xyc = getCoord(worldID);
  let closestDist = 99;
  let closestID: IDNumber = EmptyQuadrant;

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const objID = id(Pln, i);
      const objXY = getCoord(objID);
      if (distance(objXY, xyc) < closestDist) {
        const objCr = getCargo(objID);
        let resI = men;
        while (resI < tri + 1 && objCr[resI] >= cr[resI]) resI++;

        if (resI === tri + 1) {
          closestID = objID;
          closestDist = distance(objXY, xyc);
        }
      }
    }
  }

  return closestID;
}

/**
 * Pascal: PROCEDURE CargoSupplyFleet(Emp: Empire; WorldID: IDNumber; VAR Cr: CargoArray;
 *                                    VAR RCap: RegionCapitalArray;
 *                                    VAR FleetData: FleetDataArray);
 *
 * Arranges for cargo `cr` to be shipped to `worldID` from the closest world of
 * the empire that has it (or first sends transports to that world).
 *
 * VAR mapping: `cr` is read and then MUTATED IN PLACE (it is handed to
 * DeployCargoFleet, which clamps/zeroes/balances it) — pass a scratch array;
 * `rCap` input; `fleetData` mutated in place.
 */
export function cargoSupplyFleet(
  emp: Empire,
  worldID: IDNumber,
  cr: CargoArray,
  rCap: RegionCapitalArray,
  fleetData: FleetDataArray,
): void {
  const cargoID = getClosestCargoWorld(emp, worldID, cr);
  if (!sameID(cargoID, EmptyQuadrant)) {
    const sh = getShips(cargoID);
    if (fleetCargoSpace(sh, cr) > 0) {
      // ASSERT: Enough transports on cargo world.
      if (!alreadyTargetted(emp, worldID, SupplyMSN, fleetData)) {
        deployCargoFleet(emp, fleetData, cargoID, cr, true, SupplyMSN, worldID);
      }
    } else {
      if (!alreadyTargetted(emp, cargoID, SupplyTrnMSN, fleetData)) {
        const baseID = getRegionalCapital(cargoID, rCap);
        deployCargoFleet(emp, fleetData, baseID, cr, false, SupplyTrnMSN, cargoID);
      }
    }
  }
}

/**
 * Pascal: PROCEDURE NPEConquest(Emp: Empire; WorldID: IDNumber; Result: AttackResultTypes;
 *                               VAR RCap: RegionCapitalArray;
 *                               VAR Persona: NPECharacterRecord);
 *
 * After a successful conquest (result = DefConqueredART and the world is now
 * `emp`'s) gives the world a new designation. `rCap`, `persona` inputs only.
 */
export function npeConquest(
  emp: Empire,
  worldID: IDNumber,
  result: AttackResultTypes,
  rCap: RegionCapitalArray,
  persona: NPECharacterRecord,
): void {
  if (result === DefConqueredART && emp === getStatus(worldID)) {
    const newTyp = getNewDesignation(worldID, persona, rCap);
    if (newTyp !== getType(worldID)) designateWorld(worldID, newTyp);

    // The Pascal ends by fetching the coordinates of the world and of its regional capital
    // and does nothing with them (side-effect free; not ported).
  }
}

/**
 * Pascal: PROCEDURE ExplorationAndProbing(Emp: Empire; VAR RCap: RegionCapitalArray;
 *                                         VAR Persona: NPECharacterRecord);
 *
 * Launches ALL remaining probes from the regional capitals to random sectors
 * within a distance set by persona.sphereX. Call after other probe launches.
 * `rCap`, `persona` are inputs only.
 *
 * PORT-GUARDs: returns at once when there is no regional capital, and the
 * outer REPEAT is capped at 1000 passes (see body).
 */
export function explorationAndProbing(emp: Empire, rCap: RegionCapitalArray, persona: NPECharacterRecord): void {
  // PASCAL-BUG (kept): the original comment says the distance is proportional to SphereX,
  // but the formula makes it SHRINK as SphereX grows (24 at 0 down to 4 at 100).
  const maxProbeDist = 24 - 2 * iSqrt(persona.sphereX);

  // PORT-GUARD: with no regional capital the Pascal REPEAT never sets NoMoreProbes and
  // loops forever (without drawing any random number).
  let anyCapital = false;
  for (let i = 1; i <= MaxNoOfRegions; i++) {
    if (!sameID(rCap[i], EmptyQuadrant)) anyCapital = true;
  }
  if (!anyCapital) return;

  let noMoreProbes = false;
  // PORT-GUARD: the Pascal REPEAT also never ends if no drawn target ever falls inside the
  // galaxy (tiny galaxy / capitals far outside reach); capped at a generous 1000 passes.
  let passes = 0;
  do {
    for (let i = 1; i <= MaxNoOfRegions; i++) {
      if (!sameID(rCap[i], EmptyQuadrant)) {
        const baseXY = getCoord(rCap[i]);
        const x = rnd(baseXY.x - maxProbeDist, baseXY.x + maxProbeDist);
        const y = rnd(baseXY.y - maxProbeDist, baseXY.y + maxProbeDist);
        if (inGalaxy(x, y)) {
          const pNum = getProbe(emp);
          if (pNum !== 0) launchProbe(emp, pNum, xy(x, y));
          else noMoreProbes = true;
        }
      }
    }
    passes++;
  } while (!noMoreProbes && passes < 1000);
}
