/**
 * Kingdom empires (passive Kingdom1 and aggressive Kingdom2 share one data record and one implementation).
 *
 * Translated from NPE02.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Mapping of the Pascal `DataPtr: Pointer`: the per-empire record lives in
 * `G.npeData[emp].data` (npetypes.ts) and is passed here already typed as
 * `Kingdom1DataRecord`; NPE.PAS (npe.ts) does the dispatch on `G.npeData[emp].typ`.
 *
 * Not ported: LoadKingdom1NPE / SaveKingdom1NPE (`VAR GameFile: FILE` block I/O;
 * saving a game is serialising G).
 */
import { Empire, Empire1, Empire8, IDNumber, NoOfFleetsPerEmpire, FReady, Flt, id } from './types';
import { G } from './state';
import { mod, rnd } from './int';
import { getFleetStatus, getStatus } from './primintr';
import { abortFleet, destroyFleet } from './fleet';
import { AttackResultTypes, DefConqueredART, NoART } from './attack';
import {
  Kingdom1DataRecord, NPECharacterRecord, PolicyTypes, NeutralPLT, HarassPLT,
  ReturnMSN, RefuelMSN, GuardMSN, StackMSN, RaidTrnMSN, SupplyMSN, SupplyTrnMSN, ConquerMSN,
  SlowAttackMSN, JumpAttackMSN,
  newFleetDataArray, newNPECharacterRecord, newStateDeptArray,
} from './npetypes';
import {
  RegionCapitalArray, createRegionArray, enforceNPEDataLinks, getRegionalCapital,
  implementConquerMSN, implementGuardMSN, implementJumpAttackMSN, implementRaidTrnMSN,
  implementRefuelMSN, implementReturnMSN, implementStackMSN, implementSupplyMSN,
  midCourseCorrection, reDesignateEmpire, setEmpireDefenses, setFleetReturn,
  setRaidingFleetNewTarget, stateDepartment, stateDeptReport,
} from './npeintr';
import {
  defendEmpire, explorationAndProbing, imperialExpansion, npeConquest, reviewNews, warCabinet,
} from './npe00';

/**
 * Pascal: PROCEDURE CleanUpKingdomNPE(VAR DataPtr: Pointer);
 *
 * Pascal only Dispose()s the record. Nothing to free in the port: a no-op,
 * kept so npe.ts mirrors NPE.PAS.
 */
export function cleanUpKingdomNPE(data: Kingdom1DataRecord | null): void {
  void data;
}

/**
 * New(Data) + FillChar(FleetData,0) + the State loop shared by both initializers.
 * The Pascal leaves State[Indep] and the TotalMilitary / Worlds / ThreatAssess
 * fields of every State entry uninitialised (heap garbage); they are zero here.
 */
function newKingdomData(policy: PolicyTypes): Kingdom1DataRecord {
  const data: Kingdom1DataRecord = {
    fleetData: newFleetDataArray(),
    state: newStateDeptArray(),
    persona: newNPECharacterRecord(),
  };
  for (let empI = Empire1; empI <= Empire8; empI++) {
    const st = data.state[empI];
    st.policy = policy;
    st.attackChance = 50;
    st.aggressiveness = 0;
    st.balance = 0;
  }
  return data;
}

/**
 * Pascal: PROCEDURE InitializeKingdom1NPE(Emp: Empire; VAR DataPtr: Pointer);
 *
 * Allocates and initialises the data of a passive kingdom: fleetData zeroed,
 * state[Empire1..Empire8] neutral, persona rolled (random draws, in the
 * Pascal order), defense settings chosen.
 * VAR mapping: DataPtr is output only → the new record is the RETURN VALUE;
 * the caller (initializeNPE) stores it in G.npeData[emp].data.
 */
export function initializeKingdom1NPE(emp: Empire): Kingdom1DataRecord {
  const data = newKingdomData(NeutralPLT);

  const p = data.persona;
  p.impGene = rnd(1, 5);
  p.defGene = rnd(50, 75);
  p.offGene = rnd(1, 2);
  p.factorGene = 15;
  p.randomGene = 50;

  p.defensive = p.defGene;
  p.offensive = p.offGene;
  p.techno = 50;
  p.provoke = 75;
  p.imperialist = p.impGene;
  p.worldPower = rnd(25, 75);
  p.honorable = 50;
  p.sphereX = rnd(25, 75);

  p.clock = 0;
  p.offset = rnd(1, 10);

  setEmpireDefenses(emp);
  return data;
}

/**
 * Pascal: PROCEDURE InitializeKingdom2NPE(Emp: Empire; VAR DataPtr: Pointer);
 *
 * As InitializeKingdom1NPE but for an aggressive kingdom (policy HarassPLT,
 * imperialist/offensive persona).
 * VAR mapping: DataPtr output only → RETURN VALUE.
 */
export function initializeKingdom2NPE(emp: Empire): Kingdom1DataRecord {
  const data = newKingdomData(HarassPLT);

  const p = data.persona;
  p.impGene = rnd(50, 100);
  p.defGene = rnd(5, 10);
  p.offGene = rnd(50, 100);
  p.factorGene = 25;
  p.randomGene = 50;

  p.defensive = p.defGene;
  p.offensive = p.offGene;
  p.techno = 50;
  p.provoke = rnd(50, 100);
  p.imperialist = p.impGene;
  p.worldPower = rnd(25, 75);
  p.honorable = 50;
  p.sphereX = rnd(25, 100);

  p.clock = 0;
  p.offset = rnd(1, 10);

  setEmpireDefenses(emp);
  return data;
}

/** Carries on the mission of every fleet of the kingdom that is ready (has arrived). */
function updateFleets(emp: Empire, rCap: RegionCapitalArray, persona: NPECharacterRecord, data: Kingdom1DataRecord): void {
  const fleetData = data.fleetData;
  const state = data.state;
  for (let i = 1; i <= NoOfFleetsPerEmpire; i++) {
    const fltID: IDNumber = id(Flt, fleetData[i].index);
    if (fltID.index > 0 && G.setOfActiveFleets.has(fltID.index)) {
      midCourseCorrection(emp, fltID, rCap, fleetData);

      if (getFleetStatus(fltID) === FReady) {
        const baseID = getRegionalCapital(fltID, rCap);

        const currentMission = fleetData[i].mission;
        const targID = fleetData[i].targetID;

        switch (currentMission) {
          case ReturnMSN:
            implementReturnMSN(fltID, targID);
            break;
          case RefuelMSN:
            implementRefuelMSN(fltID, targID);
            break;
          case GuardMSN:
            implementGuardMSN(fltID, targID);
            break;
          case StackMSN:
            implementStackMSN(fltID, fleetData);
            break;
          case RaidTrnMSN:
            implementRaidTrnMSN(emp, fltID, targID, baseID, fleetData);
            break;
          case SupplyMSN:
            implementSupplyMSN(emp, fltID, targID, baseID, fleetData);
            break;
          case SupplyTrnMSN:
            implementReturnMSN(fltID, targID);
            break;
          case ConquerMSN: {
            const enemyEmp = getStatus(targID);
            const result: AttackResultTypes = implementConquerMSN(emp, fltID, targID, baseID, fleetData);
            if (result === DefConqueredART) {
              npeConquest(emp, targID, result, rCap, persona);
              state[enemyEmp].balance++;
            }
            break;
          }
          case SlowAttackMSN:
          case JumpAttackMSN: {
            const enemyEmp = getStatus(targID);
            const result: AttackResultTypes = implementJumpAttackMSN(emp, fltID, targID, baseID, fleetData);
            if (result === DefConqueredART) {
              npeConquest(emp, targID, result, rCap, persona);
              state[enemyEmp].balance++;

              // leave fleet as garrison
              abortFleet(fltID, targID, true);
              destroyFleet(fltID);
            } else if (result === NoART) {
              setRaidingFleetNewTarget(emp, fltID, targID, baseID, fleetData, persona);
            } else {
              setFleetReturn(emp, fltID, baseID, fleetData);
            }
            break;
          }
          default:
            destroyFleet(fltID);
            break;
        }
      }
    }
  }
}

/**
 * Pascal: PROCEDURE ImplementKingdom1NPE(Emp: Empire; DataPtr: Pointer);
 *
 * Plays one turn for kingdom `emp` (used for both Kingdom1NPE and
 * Kingdom2NPE): fleets, news, state department, war cabinet, defense,
 * expansion, probing, redesignation. `data` is mutated in place.
 */
export function implementKingdom1NPE(emp: Empire, data: Kingdom1DataRecord): void {
  const { fleetData, state, persona } = data;

  enforceNPEDataLinks(emp, fleetData);
  if (persona.clock === 0) {
    // Initialize things first year
    stateDeptReport(emp, state);
  }

  const rCap = createRegionArray(emp);

  updateFleets(emp, rCap, persona, data);
  reviewNews(emp, fleetData, rCap, persona, state);

  // Wars and foreign affairs
  stateDepartment(emp, persona, state);
  warCabinet(emp, rCap, fleetData, persona, state);

  // Internal Affairs
  defendEmpire(emp, rCap, fleetData, persona);
  imperialExpansion(emp, rCap, fleetData, persona);
  if (mod(persona.clock + persona.offset, 7) === 0) {
    stateDeptReport(emp, state);
    reDesignateEmpire(emp, rCap, persona);
  }
  explorationAndProbing(emp, rCap, persona);

  persona.clock++;
}
