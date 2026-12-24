/**
 * End-of-year update of the whole universe.
 *
 * Translated from UPDATE.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Notes:
 *  - The unit-level `NewTotalRevIndex: ARRAY [Empire] OF Integer` is zeroed at
 *    the start of every UpdateUniverse and only used inside it: it is
 *    transient working state and is module-local (not in G.ext).
 *  - The progress window ('World #n', 'Starbase #n', 'Construction #n',
 *    'Updating Empires...') becomes `hooks.status(...)` calls.
 *  - UpdateWorld works inside `WITH Universe^.Planet[..]` / `Starbase[..]` and
 *    passes record fields as VAR parameters to its nested procedures while those
 *    same procedures also reach the record through the PRIMINTR accessors. To
 *    keep that aliasing exact, the nested procedures here receive the live
 *    record and read/write its fields directly (never cached copies), and never
 *    hold on to the record's arrays across an accessor call.
 */
import { G, hooks } from './state';
import {
  CargoArray, CargoTypes, ConstrTypes, Empire, FleetSet, IDNumber, Index, IndusArray, IndusDistArray,
  Location, PlanetRecord, Population, ResourceSet, Resources, StarbaseRecord, StarbaseTypes,
  StargateTypes, TechLevel, TechnologySet, TechnologyTypes, TotalCargoArray, WorldClass, WorldTypes,
  XYCoord,
  Empire1, Empire8, Indep,
  No, Nw,
  LAM, def, ion, fgt, trn, men, nnj, amb, che, met, sup, tri,
  SRM, cmm, frt, cmp, out, gte, dis, ter,
  PreTchLvl, GteTchLvl,
  AmbCls, ArdCls, ArtCls, BarCls, DrtCls, HLfCls, IceCls, OcnCls, ParCls, PsnCls, RnsCls, UndCls, TerCls,
  AgrTyp, AmbTyp, BseTyp, CapTyp, CheTyp, IndTyp, MinTyp, NnjTyp, OutTyp, RawTyp, RsrTyp, TriTyp,
  BioInd, CheInd, SYTInd, TriInd,
  AmbAddict,
  Con, Pln, Base, Gate, Flt,
  EmptyQuadrant, Limbo, MaxNoOfConstrSites, MaxNoOfFleets, MaxNoOfStarbases, MaxResources,
  NoRes, id, loc, newResArray, xy,
} from './types';
import { div, greaterInt, inter, lesserInt, rnd, rndVar, round, setEq, sqr, trunc } from './int';
import { inGalaxy, moveThings, thgLmt, totalProd } from './misc';
import {
  AddictDeathCoeff, AddictEffCoeff, AddictRevICoeff, AmbrosiaAdj, BasePop, ChanceToAddict, ClassIndAdj,
  ConsCargoNeeded, DefAdj, DefBuildRate, DirX, DirY, DrugsPerBillion, K4, K6, NewIndRawN, OptMilitary,
  RawM, SuppliesPerBillion, TechAdj2, TechDev, TechIncCap, TechIncRns, TechIncUnv, TechIncUnvRns,
  TechLvlInc, ThgAdj,
} from './datacnst';
import {
  NewsTypes, addGlobalNews, addNews,
  AddictDie, ConsDone, ConsLack, DefLack, GLBRev, HLJoin, HLMenKill, HLPopKill, IndDs, IndLack, Lack,
  MilitRev, NCapLvl, NCapTech, NoTriRes, NTech, Rebel, RebelW1, RebelW2, RebelW3, RebelW4, RevControl,
  RiotsDie, RTech, Starv, TerChaos, TerSuccess, TriResWarn1, TriResWarn2, UAddict, URebel, WAddict,
} from './news';
import {
  addName, changeRevIndex, deleteName, empireActive, getBaseType, getCapital, getCargo, getClass,
  getCoord, getDefinedName, getEfficiency, getEmpireTechnology, getFleets, getObject, getPopulation,
  getRevIndex, getStatus, getTech, getTerraformTarget, getType, initializeISSP, location2Index,
  putCargo, putIndus, putMine, putTrillumReserves, setClass, setEfficiency, setEmpireTechnology,
  setPopulation, setStatus, setTech, setTotalRevIndex, setType, totalRevIndex, trillumReserves,
  troopStrength,
} from './primintr';
import {
  createStarbase, createStargate, getIndustrialDistribution, getOptimumIndus, nextStarbaseSlot,
  nextStargateSlot,
} from './intrface';
import { deleteReadMessages } from './mess';

/** Pascal unit-level VAR NewTotalRevIndex: ARRAY [Empire] OF Integer (transient; see header). */
let NewTotalRevIndex: number[] = new Array<number>(Indep + 1).fill(0);

/**
 * PORT (not in the original): true while forecastWorld runs UpdateWorld on a scratch copy of one
 * world. The steps that reach beyond the world's own record are left out then.
 */
let forecasting = false;
/** PORT: while forecasting, what the world produced of each cargo and what was lost over the storage limit. */
let tally: { made: number[]; lost: number[] } | null = null;

/** The record a `WITH Universe^.Planet[..]` / `Starbase[..]` block works on. */
type WorldRecord = PlanetRecord | StarbaseRecord;

/**
 * Pascal: PROCEDURE ReportPlanetLack(Sta; ID; Headline; P1,P2,P3; VAR OtherReports: ResourceSet).
 * VAR OtherReports is mutated in place.
 */
function reportPlanetLack(
  sta: Empire, idn: IDNumber, headline: NewsTypes, p1: number, p2: number, p3: number,
  otherReports: ResourceSet,
): void {
  if (!otherReports.has(p1 as TechnologyTypes) && sta !== Indep) {
    const locn = loc(Limbo, idn);

    addNews(sta, headline, locn, p1, p2, p3);
    otherReports.add(p1 as TechnologyTypes);
    changeRevIndex(idn, 1);
  }
}

/**
 * Pascal: PROCEDURE ConstructStarbase(Emp; STyp; XY; VAR ID: IDNumber).
 * VAR ID is output only → returned (index 0 when no slot is free).
 */
function constructStarbase(emp: Empire, sTyp: StarbaseTypes, xyc: XYCoord): IDNumber {
  const idn = id(Base, nextStarbaseSlot());
  if (idn.index > 0) {
    createStarbase(idn, emp, xyc, sTyp);
    setEfficiency(idn, rnd(10, 20));
    const { tech: empTech } = getEmpireTechnology(emp);
    setTech(idn, empTech);

    if (sTyp === out) {
      setPopulation(idn, 1);
      setType(idn, OutTyp);
    } else if (sTyp === cmp) {
      setPopulation(idn, rnd(400, 700));
      setType(idn, BseTyp);
      const indus = getOptimumIndus(idn);
      putIndus(idn, indus);
    } else {
      setPopulation(idn, rnd(10, 20));
      setType(idn, BseTyp);
    }
  }
  return idn;
}

/**
 * Pascal: PROCEDURE ConstructStargate(Emp; GTyp; XY; VAR ID: IDNumber).
 * VAR ID is output only → returned (index 0 when no slot is free).
 */
function constructStargate(emp: Empire, gTyp: StargateTypes, xyc: XYCoord): IDNumber {
  const idn = id(Gate, nextStargateSlot());
  if (idn.index > 0) createStargate(idn, emp, gTyp, xyc);
  return idn;
}

/* ---------------------------------------------------------- MAIN PROCEDURES */

function updateConstruction(i: number): void {
  /** VAR EnoughRawMaterial is output only → returned. */
  function useUpRawMaterial(typ: ConstrTypes, sta: Empire, conID: IDNumber, constrFleets: FleetSet): boolean {
    const cargo: CargoArray[] = [];
    for (let k = 1; k <= MaxNoOfFleets; k++) {
      if (constrFleets.has(k)) cargo[k] = getCargo(id(Flt, k));
    }

    for (let thgI = amb; thgI <= tri; thgI++) {
      let rawNeeded: number = ConsCargoNeeded[typ][thgI];
      for (let k = 1; k <= MaxNoOfFleets; k++) {
        if (constrFleets.has(k)) {
          const cargoToUse = lesserInt(rawNeeded, cargo[k][thgI]);
          cargo[k][thgI] = cargo[k][thgI] - cargoToUse;
          rawNeeded = rawNeeded - cargoToUse;
        }
      }

      if (rawNeeded > 0) {
        // not enough material to build
        addNews(sta, ConsLack, loc(Limbo, conID), thgI, 0, 0);
        return false;
      }
    }

    // if loop finishes, then enough material.  Update fleet cargo.
    for (let k = 1; k <= MaxNoOfFleets; k++) {
      if (constrFleets.has(k)) putCargo(id(Flt, k), cargo[k]);
    }
    return true;
  }

  // WITH Universe^.Constr[i]
  const c = G.universe.constr[i];
  const constrFleets = inter(getFleets(c.xy), G.setOfFleetsOf[c.emp]);
  const idn = id(Con, i);
  const enoughRawMaterial = useUpRawMaterial(c.cTyp, c.emp, idn, constrFleets);
  if (enoughRawMaterial) {
    c.timeToCompletion = c.timeToCompletion - 1;
    if (c.timeToCompletion === 0) {
      G.setOfActiveConstructionSites.delete(i);
      G.setOfConstructionSitesOf[c.emp].delete(i);

      let conName: string;
      const conNamePtr = location2Index(c.emp, loc(Limbo, idn));
      if (conNamePtr !== null) {
        conName = getDefinedName(c.emp, conNamePtr).defName;
        deleteName(c.emp, conName);
      } else {
        conName = '';
      }

      G.sector[c.xy.x][c.xy.y].obj = EmptyQuadrant;

      if (c.cTyp === SRM) {
        putMine(c.xy, c.emp);
      } else if (c.cTyp >= cmm && c.cTyp <= out) {
        const newID = constructStarbase(c.emp, c.cTyp, c.xy);
        // (AddName's Name parameter is a String8: the String16 is truncated.)
        if (conName !== '') addName(c.emp, loc(Limbo, newID), conName.substring(0, 8));
      } else if (c.cTyp >= gte && c.cTyp <= dis) {
        const newID = constructStargate(c.emp, c.cTyp, c.xy);
        if (conName !== '') addName(c.emp, loc(Limbo, newID), conName.substring(0, 8));
      }

      addNews(c.emp, ConsDone, loc(c.xy, EmptyQuadrant), c.cTyp, 0, 0);
    }
  }
}

function updateEmpire(emp: Empire): void {
  function newTechLevel(emp: Empire): void {
    /**
     * Returns the per cent chance that the capital will gain a new technology
     * (or increase in level) this year.  University, ruins, etc. are taken into
     * account.  Out of all the places that research is possible, it chooses a
     * random place to be the lab at which the technology was discovered.
     * Both VARs are outputs → returned.
     */
    function getChanceForNewTech(emp: Empire, empTech: TechLevel): { totalChance: number; labID: IDNumber } {
      const lab: { worldID: IDNumber; chance: number }[] = [];
      // get labs
      let noOfLabs = 0;

      for (let i = 1; i <= G.noOfPlanets; i++) {
        if (G.setOfPlanetsOf[emp].has(i)) {
          if (noOfLabs < 20) {
            const idn = id(Pln, i);
            const typ = getType(idn);
            const cls = getClass(idn);
            const eff = getEfficiency(idn);
            const tch = getTech(idn);
            if (typ === CapTyp) {
              noOfLabs = noOfLabs + 1;
              lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncCap * eff) / 100) };
            } else if (typ === RsrTyp && tch === empTech) {
              noOfLabs = noOfLabs + 1;
              if (cls === RnsCls) {
                lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncUnvRns * eff) / 100) };
              } else {
                lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncUnv * eff) / 100) };
              }
            } else if (tch > empTech) {
              noOfLabs++;
              lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncUnv * eff) / 100) };
            } else if (cls === RnsCls) {
              noOfLabs = noOfLabs + 1;
              lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncRns * eff) / 100) };
            }
          }
        }
      }

      for (let i = 1; i <= MaxNoOfStarbases; i++) {
        if (G.setOfStarbasesOf[emp].has(i)) {
          if (noOfLabs < 20) {
            const idn = id(Base, i);
            const typ = getType(idn);
            const eff = getEfficiency(idn);
            const tch = getTech(idn);
            if (typ === CapTyp) {
              noOfLabs = noOfLabs + 1;
              lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncCap * eff) / 100) };
            } else if (typ === RsrTyp && tch === empTech) {
              noOfLabs = noOfLabs + 1;
              lab[noOfLabs] = { worldID: idn, chance: trunc((TechIncUnv * eff) / 100) };
            }
          }
        }
      }

      // get total chance
      let totalChance = 0;
      for (let i = 1; i <= noOfLabs; i++) totalChance = totalChance + lab[i].chance;

      // get lab
      let roll = rnd(1, totalChance);
      for (let i = 1; i <= noOfLabs; i++) {
        if (roll <= lab[i].chance) {
          return { totalChance, labID: lab[i].worldID };
        } else {
          roll = roll - lab[i].chance;
        }
      }

      // loop should never exit here, but nothing bad happens if it does.
      return { totalChance, labID: getCapital(emp) };
    }

    /**
     * Returns a technology that is in PossibleTechSet but not in TechSet.
     * VAR NewTech is output only → returned.
     */
    function getNewTech(techSet: TechnologySet, possibleTechSet: TechnologySet): TechnologyTypes {
      const tech: TechnologyTypes[] = [];
      let techNumber = 0;
      for (let tchI = LAM; tchI <= ter; tchI++) {
        if (possibleTechSet.has(tchI) && !techSet.has(tchI)) {
          techNumber = techNumber + 1;
          tech[techNumber] = tchI;
        }
      }

      // PASCAL-BUG: when the empire's technology is a strict superset of TechDev[level] (it holds
      // a technology from a higher level) nothing is left to discover: TechNumber is 0, Rnd(1,0)
      // returns 1 without drawing and the Pascal reads the uninitialised Tech[1] (stack garbage).
      // PORT-GUARD: the garbage value cannot be reproduced; NoRes is returned in its place.
      if (techNumber === 0) return NoRes;
      return tech[rnd(1, techNumber)];
    }

    // NewTechLevel: MAIN PROCEDURE
    let { tech, techSet } = getEmpireTechnology(emp);
    if (!setEq(techSet, TechDev[GteTchLvl])) {
      if (!setEq(techSet, TechDev[tech])) {
        // new technology
        const { totalChance: chance, labID } = getChanceForNewTech(emp, tech);
        if (rnd(1, 100) <= chance) {
          const newTech = getNewTech(techSet, TechDev[tech]);
          techSet = new Set(techSet);
          techSet.add(newTech);
          setEmpireTechnology(emp, tech, techSet);

          addNews(emp, NCapTech, loc(Limbo, labID), newTech, 0, 0);
        }
      } else {
        // new tech level
        const { totalChance: chance, labID } = getChanceForNewTech(emp, tech);
        if (rnd(1, 100) <= chance) {
          tech = tech + 1;
          setEmpireTechnology(emp, tech, techSet);
          setTech(labID, tech);

          // Make all other university worlds go up also.
          for (let i = 1; i <= G.noOfPlanets; i++) {
            if (G.setOfPlanetsOf[emp].has(i)) {
              const idn = id(Pln, i);
              const typ = getType(idn);
              if ((typ === RsrTyp || typ === CapTyp) && getTech(idn) === tech - 1) setTech(idn, tech);
            }
          }

          addNews(emp, NCapLvl, loc(Limbo, labID), tech, 0, 0);
        }
      }
    }
  }

  // UpdateEmpire: MAIN PROCEDURE
  setTotalRevIndex(emp, NewTotalRevIndex[emp]);
  newTechLevel(emp);
}

/** Pascal: PROCEDURE GetTotalCargo(WorldID; VAR Cargo: TotalCargoArray). VAR output → returned as a NEW array. */
function getTotalCargo(worldID: IDNumber): TotalCargoArray {
  const cargo: TotalCargoArray = newResArray();
  const cr = getCargo(worldID);
  for (let carI = men; carI <= tri; carI++) cargo[carI] = cr[carI];
  return cargo;
}

/** Pascal: PROCEDURE PutTotalCargo(WorldID; VAR Cargo: TotalCargoArray). `cargo` is an input only. */
function putTotalCargo(worldID: IDNumber, cargo: TotalCargoArray): void {
  const cr: CargoArray = newResArray();
  for (let carI = men; carI <= tri; carI++) {
    cr[carI] = thgLmt(cargo[carI]);
    if (tally) tally.lost[carI] += cargo[carI] - cr[carI];
  }
  putCargo(worldID, cr);
}

/**
 * Implements the special characteristics of hostile life worlds.  It should
 * only be called for worlds of class hostile life.
 */
/**
 * Population at which a world of each class stops growing (UpdatePopulation's local MaxPop table).
 * ARRAY [WorldClass] OF Integer
 */
export const MaxPopByClass: number[] = [
  4830, // AmbCls
  4100, // ArdCls
  3100, // ArtCls
  2340, // BarCls
  4610, // ClsJ
  4600, // ClsK
  4220, // ClsL
  4800, // ClsM
  3580, // DrtCls
  4500, // EthCls
  4710, // FstCls
  2010, // GsGCls
  4010, // HLfCls
  1920, // IceCls
  4720, // JngCls
  3520, // OcnCls
  5000, // ParCls
  2100, // PsnCls
  4590, // RnsCls
  4500, // UndCls
  100, // TerCls
  3950, // VlcCls
];

function hostileLife(worldID: IDNumber): void {
  const eff = getEfficiency(worldID);
  let pop = getPopulation(worldID);
  const cargo = getCargo(worldID);
  // PASCAL-OVERFLOW: Cargo[men]+5*Cargo[nnj] is 16-bit Integer arithmetic in the original and
  // wraps when it exceeds 32767 (e.g. more than ~6500 ninjas); not emulated.
  const menAdj = (eff + 50) * ((cargo[men] + 5 * cargo[nnj]) / 100);
  const chanceOfAttack = greaterInt(0, 25 - round((menAdj - 2000) / 100));
  const emp = getStatus(worldID);
  const locn = loc(Limbo, worldID);

  // Aliens attack
  if (rnd(1, 100) <= chanceOfAttack) {
    if (rnd(1, 100) <= 25) {
      // ASSERT: Population killed.
      const popKilled = lesserInt(pop, rnd(10, 50));
      pop = pop - popKilled;
      changeRevIndex(worldID, rnd(5, 15));
      setPopulation(worldID, pop);
      addNews(emp, HLPopKill, locn, popKilled, 0, 0);
    } else {
      // ASSERT: Troops killed.
      const menKilled = lesserInt(cargo[men], rnd(200, 300));
      const nnjKilled = lesserInt(cargo[nnj], rnd(20, 50));
      cargo[men] -= menKilled;
      cargo[nnj] -= nnjKilled;
      putCargo(worldID, cargo);
      addNews(emp, HLMenKill, locn, menKilled, nnjKilled, 0);
    }
  } else if (emp !== Indep && rnd(1, 100) <= 20) {
    // ASSERT: Aliens join world
    const aliens = rnd(50, 150);
    cargo[nnj] = cargo[nnj] + aliens; // (not clamped in the original)
    putCargo(worldID, cargo);
    addNews(emp, HLJoin, locn, aliens, 0, 0);
  }
}

/**
 * Takes raw materials and supplies from any worlds that are nearby.
 * VAR TempCargo is mutated in place.
 */
function supplyLink(baseID: IDNumber, tempCargo: TotalCargoArray): void {
  const baseXY = getCoord(baseID);
  const emp = getStatus(baseID);
  for (let dir = No; dir <= Nw; dir++) {
    const x = baseXY.x + DirX[dir];
    const y = baseXY.y + DirY[dir];
    if (inGalaxy(x, y)) {
      const rawMineID = getObject(xy(x, y));
      if (rawMineID.objTyp === Pln && getStatus(rawMineID) === emp && isRawMaterialWorld(getType(rawMineID))) {
        const cargo = getCargo(rawMineID);
        for (let rawI = che; rawI <= tri; rawI++) {
          let cargoTrans: number;
          if (cargo[rawI] > 250) cargoTrans = cargo[rawI] - rnd(200, 250);
          else cargoTrans = 0;

          cargo[rawI] = cargo[rawI] - cargoTrans;
          tempCargo[rawI] = tempCargo[rawI] + cargoTrans;
        }

        putCargo(rawMineID, cargo);
      }
    }
  }
}

/** Pascal: Typ IN [AgrTyp,CheTyp,MinTyp,RawTyp,TriTyp] (SupplyLink / SurplusLink). */
function isRawMaterialWorld(typ: WorldTypes): boolean {
  return typ === AgrTyp || typ === CheTyp || typ === MinTyp || typ === RawTyp || typ === TriTyp;
}

/**
 * Returns raw materials and supplies from a base to any raw material worlds
 * nearby.  VAR TempCargo is mutated in place.
 */
function surplusLink(baseID: IDNumber, tempCargo: TotalCargoArray): void {
  const baseXY = getCoord(baseID);
  const emp = getStatus(baseID);
  for (let dir = No; dir <= Nw; dir++) {
    const x = baseXY.x + DirX[dir];
    const y = baseXY.y + DirY[dir];
    if (inGalaxy(x, y)) {
      const rawMineID = getObject(xy(x, y));
      if (rawMineID.objTyp === Pln && getStatus(rawMineID) === emp && isRawMaterialWorld(getType(rawMineID))) {
        const cargo = getCargo(rawMineID);
        for (let rawI = che; rawI <= tri; rawI++) {
          if (tempCargo[rawI] > MaxResources) {
            const cargoTrans = lesserInt(MaxResources - cargo[rawI], tempCargo[rawI] - MaxResources);

            cargo[rawI] = cargo[rawI] + cargoTrans;
            tempCargo[rawI] = tempCargo[rawI] - cargoTrans;
          }
        }

        putCargo(rawMineID, cargo);
      }
    }
  }
}

/**
 * Pascal: PROCEDURE UpdateMilitary(WorldID; Typ; Pop; VAR MPop: Resources).
 * VAR MPop is in/out → passed in and returned. Draws one RndVar.
 */
function updateMilitary(worldID: IDNumber, typ: WorldTypes, pop: Population, mPop: Resources): Resources {
  const optimumMilitary = thgLmt(rndVar(round((pop / 150) * OptMilitary[typ]), 10));
  if (optimumMilitary > mPop) mPop = thgLmt(mPop + (pop / 10) * (OptMilitary[typ] / 100));
  return mPop;
}

function rebellion(worldID: IDNumber, revIndex: Index, military: Resources): void {
  let pop = getPopulation(worldID);
  let eff = getEfficiency(worldID);
  const emp = getStatus(worldID);
  const cargo = getCargo(worldID);
  const locn = loc(Limbo, worldID);

  const rebels = greaterInt(1, thgLmt(Math.sqrt(pop) * 65));
  let menLost = div(rebels, 5);
  const chanceToEndRebel = (military / Math.sqrt(rebels)) * 1.414213;

  // Military men lost
  let lost = lesserInt(cargo[men], menLost);
  cargo[men] -= lost;
  menLost -= lost;
  lost = lesserInt(cargo[nnj], div(menLost, 5));
  cargo[nnj] -= lost;

  if (rnd(1, 100) < chanceToEndRebel) {
    // ASSERT: Empire puts down rebellion
    changeRevIndex(worldID, rnd(-15, 5));
    // PASCAL-BUG: MenLost has already been reduced by the men actually killed, so the news reports
    // the losses that could NOT be taken from the garrison (usually 0), not the men killed.
    addNews(emp, URebel, locn, menLost, 0, 0);
    NewTotalRevIndex[emp] = NewTotalRevIndex[emp] - rnd(1, 5);
  } else {
    // ASSERT: World rebels
    setStatus(worldID, Indep);
    setType(worldID, IndTyp);
    initializeISSP(worldID);
    changeRevIndex(worldID, -rnd(40, 50));
    addGlobalNews(new Set<Empire>([emp]), worldID, GLBRev, locn, emp, 0, 0);
    addNews(emp, Rebel, locn, 0, 0, 0);

    cargo[men] = thgLmt(rebels);

    NewTotalRevIndex[emp] = NewTotalRevIndex[emp] + rnd(5, 10);
  }

  putCargo(worldID, cargo);
  pop = thgLmt(pop - military / 1000);
  setPopulation(worldID, pop);
  eff = greaterInt(0, eff - rnd(5, 15));
  setEfficiency(worldID, eff);
}

function updateRevolution(worldID: IDNumber): void {
  const emp = getStatus(worldID);
  const pop = getPopulation(worldID);
  const typ = getType(worldID);

  // Decrease revolution index
  const empRevAdj = rndVar(totalRevIndex(emp), 50);
  if (typ === CapTyp) changeRevIndex(worldID, -rnd(20, 30));
  else changeRevIndex(worldID, empRevAdj + rnd(-5, 2));

  if (emp !== Indep) {
    // ASSERT: World is not independent, chance of rebellion exists.
    let revIndex = getRevIndex(worldID);
    const cargo = getCargo(worldID);
    const locn = loc(Limbo, worldID);

    // Military presence affects revolution
    const optimumMilitary = thgLmt(rndVar(round((pop / 150) * OptMilitary[typ]), 10));
    const military = thgLmt(cargo[men] + 5.0 * cargo[nnj]);
    if (military > optimumMilitary) {
      // ASSERT: Too many troops
      if (revIndex > 30) {
        // ASSERT: Troops calm rebellion
        const factor = rnd(1, div(military - optimumMilitary, 100));
        changeRevIndex(worldID, -factor);
        if (factor > 5) addNews(emp, RevControl, locn, 0, 0, 0);
      } else if (typ !== CapTyp && typ !== BseTyp) {
        // ASSERT: Too many troops cause resentment
        if (rnd(1, 5) === 1) {
          changeRevIndex(worldID, rnd(5, 15));
          addNews(emp, MilitRev, locn, 0, 0, 0);
        }
      }
    }

    revIndex = getRevIndex(worldID);

    if (revIndex > 75) {
      if (rnd(1, 100) < revIndex && typ !== CapTyp) rebellion(worldID, revIndex, military);
      else addNews(emp, RebelW4, locn, 0, 0, 0);
    } else if (revIndex > 70) addNews(emp, RebelW4, locn, 0, 0, 0);
    else if (revIndex > 66) addNews(emp, RebelW3, locn, 0, 0, 0);
    else if (revIndex > 43) addNews(emp, RebelW2, locn, 0, 0, 0);
    else if (revIndex > 30) addNews(emp, RebelW1, locn, 0, 0, 0);
  }
}

/**
 * Decrements the trillum reserves on the world by the amount indicated by
 * TriProd. If trillum reserves are low, the procedure will decrease the amount
 * produced and send out warnings.
 * Pascal: PROCEDURE ProduceTrillum(WorldID; VAR TriProd: Resources; TriAvail: LongInt).
 * VAR TriProd is in/out → passed in and returned.
 */
function produceTrillum(worldID: IDNumber, triProd: Resources, triAvail: number): Resources {
  let triReserves = trillumReserves(worldID);
  const locn = loc(Limbo, worldID);
  const emp = getStatus(worldID);

  triAvail = lesserInt(triAvail, MaxResources);
  triProd = lesserInt(triProd, MaxResources - triAvail);

  if (triReserves === 0) {
    triProd = 0;
    addNews(emp, NoTriRes, locn, 0, 0, 0);
    changeRevIndex(worldID, rnd(10, 20));
  } else if (triReserves * 20 < triProd) {
    addNews(emp, TriResWarn1, locn, 0, 0, 0);
    changeRevIndex(worldID, rnd(5, 10));
  } else if (triReserves * 10 < triProd && rnd(1, 2) === 1) {
    addNews(emp, TriResWarn2, locn, 0, 0, 0);
    changeRevIndex(worldID, rnd(3, 5));
  }

  triReserves = greaterInt(0, triReserves - round(triProd / 100));
  putTrillumReserves(worldID, triReserves);
  return triProd;
}

/**
 * Given the industrial array of a world, this procedure will produce chem,
 * metals, etc.  TempCargo is updated (VAR, mutated in place). `indus` is read only.
 */
function produceRawMaterial(
  objID: IDNumber, indus: IndusArray, technology: TechnologySet, ip: number, tempCargo: TotalCargoArray,
): void {
  for (let indI = CheInd; indI <= TriInd; indI++) {
    if (indus[indI] > 0) {
      const prodAdj = ip * sqr(indus[indI] + K4);
      for (let thgI = che; thgI <= tri; thgI++) {
        if (ThgAdj[indI][thgI] !== 0 && technology.has(thgI)) {
          // Prod = no of things produced
          let prod = greaterInt(1, thgLmt(prodAdj * ThgAdj[indI][thgI]));

          if (thgI === tri) prod = produceTrillum(objID, prod, tempCargo[tri]);

          // add new production
          tempCargo[thgI] += prod;
          if (tally) tally.made[thgI] += prod;
        }
      }
    }
  }
}

function updateWorld(world: IDNumber): void {
  /**
   * Given the industrial array of a world, this procedure will produce ships,
   * metals, etc.  Ships and Cargo are updated.  Raw materials are used up.
   * VAR Ships is the record's own ship array (`r.ships`); VAR Cargo (`cargo`) and
   * VAR OtherReports are mutated in place. `indus` is read only.
   */
  function production(
    idn: IDNumber, typ: WorldTypes, indus: IndusArray, technology: TechnologySet, ip: number,
    r: WorldRecord, cargo: TotalCargoArray, otherReports: ResourceSet,
  ): void {
    const rawNeeded: number[] = newResArray();

    for (let indI = BioInd; indI <= SYTInd; indI++) {
      if (indus[indI] > 0) {
        const prodAdj = ip * sqr(indus[indI] + K4);
        for (let thgI = fgt; thgI <= amb; thgI++) {
          if (ThgAdj[indI][thgI] !== 0 && technology.has(thgI)) {
            const isShip = thgI >= fgt && thgI <= trn;

            // Prod = no of things produced
            let prod = thgLmt(prodAdj * ThgAdj[indI][thgI]);

            if (thgI === nnj && typ !== NnjTyp) {
              // Only ninja type worlds make ninjas
              prod = 0;
            } else if (thgI === amb && typ !== AmbTyp) {
              // Only ambrosia type worlds make ambrosia
              prod = 0;
            } else if (thgI === amb && !isAmbOrParCls(getClass(idn))) {
              // Only ambrosia and paradise class worlds make ambrosia
              prod = 0;
            } else if (prod <= 0) {
              prod = 1;
            }

            // do not produce if already at MaxResources
            if (isShip) prod = lesserInt(prod, MaxResources - r.ships[thgI]);
            else prod = lesserInt(prod, MaxResources - lesserInt(cargo[thgI], MaxResources));

            // adjust Prod if not enough raw material
            for (let rawI: CargoTypes = amb; rawI <= tri; rawI++) {
              if (RawM[thgI][rawI] > 0) {
                rawNeeded[rawI] = thgLmt(prod * (RawM[thgI][rawI] / 100));
                if (rawNeeded[rawI] > cargo[rawI]) {
                  prod = thgLmt((cargo[rawI] / RawM[thgI][rawI]) * 100);
                  rawNeeded[rawI] = thgLmt(prod * (RawM[thgI][rawI] / 100));
                  if (idn.objTyp !== Base) reportPlanetLack(getStatus(idn), idn, Lack, rawI, 0, 0, otherReports);
                }
              } else {
                rawNeeded[rawI] = 0;
              }
            }

            // subtract raw material
            // PASCAL-BUG: the loop starts at che, so the ambrosia that ninja production requires
            // (RawM[nnj][amb]) limits production above but is never actually consumed.
            for (let rawI: CargoTypes = che; rawI <= tri; rawI++) {
              rawNeeded[rawI] = lesserInt(cargo[rawI], rawNeeded[rawI]);
              cargo[rawI] -= rawNeeded[rawI];
            }

            // add new production
            if (isShip) r.ships[thgI] = lesserInt(MaxResources, r.ships[thgI] + prod);
            else {
              cargo[thgI] += prod;
              if (tally) tally.made[thgI] += prod;
            }
          }
        }
      }
    }
  }

  /** Pascal: Cls IN [AmbCls,ParCls]. */
  function isAmbOrParCls(cls: WorldClass): boolean {
    return cls === AmbCls || cls === ParCls;
  }

  function updateTerraforming(idn: IDNumber): void {
    // Class index order: Amb Ard Art Bar J K L M Drt Eth Fst GsG HLf Ice Jng Ocn Par Psn Rns Und Ter Vlc

    /** This is the yearly likelihood that the terraforming will be completed. ARRAY [WorldClass] OF Word */
    const ProbabilityOfChange: number[] = [
      14, 20, 0, 20, 17, 17, 17, 16, 13, 20, 21, 13, 0, 22, 21, 18, 10, 16, 0, 22, 0, 17,
    ];

    /** This is the yearly likelihood that the disaster will result. ARRAY [WorldClass] OF Word */
    const ProbabilityOfChaos: number[] = [
      3, 1, 100, 1, 1, 1, 1, 1, 2, 2, 3, 1, 100, 1, 3, 3, 4, 3, 100, 2, 100, 4,
    ];

    /** This is the class the planet will become in case of disaster. ARRAY [WorldClass] OF WorldClass */
    const TargetOfChaos: WorldClass[] = [
      /* AmbCls */ ArdCls,
      /* ArdCls */ BarCls,
      /* ArtCls */ BarCls,
      /* BarCls */ IceCls,
      /* ClsJ   */ ArdCls,
      /* ClsK   */ IceCls,
      /* ClsL   */ ArdCls,
      /* ClsM   */ DrtCls,
      /* DrtCls */ IceCls,
      /* EthCls */ IceCls,
      /* FstCls */ DrtCls,
      /* GsGCls */ IceCls,
      /* HLfCls */ IceCls,
      /* IceCls */ UndCls,
      /* JngCls */ PsnCls,
      /* OcnCls */ IceCls,
      /* ParCls */ OcnCls,
      /* PsnCls */ BarCls,
      /* RnsCls */ IceCls,
      /* UndCls */ BarCls,
      /* TerCls */ IceCls,
      /* VlcCls */ BarCls,
    ];

    const cls = getClass(idn);
    if (cls === TerCls) {
      const locn: Location = loc(getCoord(idn), idn);
      const targetClass = getTerraformTarget(idn);
      // PASCAL-BUG: both news items go to the global `Player` (ENVIRON: whichever empire's turn it
      // last was), not to the owner of the world.
      if (rnd(1, 100) <= ProbabilityOfChaos[targetClass]) {
        // The terraforming fails
        setType(idn, IndTyp);
        setClass(idn, TargetOfChaos[targetClass]);
        addNews(G.player, TerChaos, locn, 0, 0, 0);
      } else if (rnd(1, 100) <= ProbabilityOfChange[targetClass]) {
        // Terraforming succeeds
        setType(idn, IndTyp);
        setClass(idn, targetClass);
        addNews(G.player, TerSuccess, locn, 0, 0, 0);
      } else {
        // Terraforming continues: drop pop by 1-3%
        setPopulation(idn, round((getPopulation(idn) / 100) * rnd(97, 99)));
      }
    }
  }

  /**
   * VAR Indus is the record's own industry array (`r.indus`); VAR Cargo (`cargo`)
   * and VAR OtherReports are mutated in place; VAR IndDist is read only.
   */
  function updateIndustry(
    idn: IDNumber, cls: WorldClass, tech: TechLevel, eff: Index, pop: Population, ambAddict: boolean,
    indDist: IndusDistArray, r: WorldRecord, cargo: TotalCargoArray, otherReports: ResourceSet,
  ): void {
    let tip = totalProd(pop, tech);
    if (ambAddict) tip = round(tip * AmbrosiaAdj);
    if (tip > 999) tip = 999;

    const temp = tip / 10000;
    for (let indI = BioInd; indI <= TriInd; indI++) {
      let consRate: number;
      let rawNeeded: number;
      let optimumLevel = round(temp * indDist[indI] * ClassIndAdj[cls][indI]);
      if (indDist[indI] > 0 && optimumLevel === 0) optimumLevel = 1;
      if (r.indus[indI] < optimumLevel) {
        consRate = round(optimumLevel * (eff / 500));
        if (consRate < 1) consRate = 1;
        consRate = lesserInt(consRate, optimumLevel - r.indus[indI]);
        rawNeeded = thgLmt((consRate / 100) * NewIndRawN[indI]);
        if (rawNeeded > cargo[met]) {
          consRate = trunc(100 * (cargo[met] / NewIndRawN[indI]));
          rawNeeded = cargo[met];
          reportPlanetLack(getStatus(idn), idn, IndLack, met, 0, 0, otherReports);
        }
      } else if (r.indus[indI] > optimumLevel) {
        consRate = -round(eff / 2);
        if (consRate > -1) consRate = -1;
        if (r.indus[indI] + consRate < optimumLevel) consRate = optimumLevel - r.indus[indI];
        rawNeeded = 0;
      } else {
        consRate = 0;
        rawNeeded = 0;
      }

      if (r.indus[indI] + consRate > 999) {
        consRate = 999 - r.indus[indI];
        rawNeeded = thgLmt((consRate / 100) * NewIndRawN[indI]);
      } else if (r.indus[indI] + consRate < 0) {
        consRate = -r.indus[indI];
        rawNeeded = 0;
      }

      r.indus[indI] = r.indus[indI] + consRate;

      rawNeeded = lesserInt(cargo[met], rawNeeded);
      cargo[met] -= rawNeeded;
    }
  }

  /** VAR Eff is the record's own field (`r.eff`). */
  function updateEfficiency(emp: Empire, r: WorldRecord): void {
    let inc: number;
    const eff = r.eff;

    if (emp === Indep) {
      inc = rnd(0, 1);
    } else {
      if (eff >= 0 && eff <= 25) inc = rnd(5, 12);
      else if (eff >= 26 && eff <= 50) inc = rnd(3, 8);
      else if (eff >= 51 && eff <= 75) inc = rnd(2, 5);
      else if (eff >= 76 && eff <= 90) inc = rnd(0, 3);
      else if (eff >= 91 && eff <= 99) inc = rnd(0, 1);
      else inc = 0;
    }

    r.eff = lesserInt(100, r.eff + inc);
  }

  /** VAR Tech is the record's own field (`r.tech`). */
  function updateTechLevel(idn: IDNumber, emp: Empire, r: WorldRecord): void {
    if (r.tech !== GteTchLvl) {
      if (emp === Indep) {
        if (rnd(1, 50) === 1) r.tech = r.tech + 1;
      } else {
        const capitalID = getCapital(emp);
        const capitalTech = getTech(capitalID);

        if (capitalTech > r.tech) {
          if (rnd(1, 100) <= TechLvlInc) {
            r.tech = r.tech + 1;
            addNews(emp, NTech, loc(Limbo, idn), r.tech, 0, 0);
          }
        } else if (capitalTech < r.tech) {
          if (rnd(1, 15) === 1) {
            r.tech = r.tech - 1;
            addNews(emp, RTech, loc(Limbo, idn), r.tech, 0, 0);
          }
        }
      }
    }
  }

  /** VAR Pop is the record's own field (`r.pop`). */
  function updatePopulation(cls: WorldClass, tech: TechLevel, r: WorldRecord): void {
    const MaxPop = MaxPopByClass;

    let increase: number;
    const pop = r.pop;

    if (pop >= MaxPop[cls]) increase = rnd(-10, 10);
    else if (pop < 75) increase = rnd(2, 5);
    else if (pop > BasePop[tech]) {
      // linear growth
      increase = BasePop[tech] / 100;
    } else {
      // exponential growth
      increase = (128.0 * pop) / MaxPop[cls];
    }

    r.pop = pop + round(increase);
  }

  /** VAR Pop is `r.pop`, VAR Food is `r.cargo[sup]` (the record's own fields). */
  function useUpFood(worldID: IDNumber, r: WorldRecord): void {
    // This array adjusts for tech level when increasing revolution index.  Low tech level planets
    // will be used to starving and will not revolt as quickly as high level planets.  The constant
    // is in units of index points per 100 million people starved.
    // (Procedure-local table: shadows DATACNST's TechAdj.)  ARRAY [TechLevel] OF Integer
    const TechAdj: number[] = [
      // pt   p  pa   a  pw   w   j   b   s  pg   g
      100, 100, 30, 20, 15, 13, 12, 13, 14, 14, 15,
    ];

    const foodNeeded = thgLmt((r.pop / 100) * SuppliesPerBillion);
    if (foodNeeded > r.cargo[sup]) {
      const lack = foodNeeded - r.cargo[sup];
      r.cargo[sup] = 0;
      let starve = div(lack, 6);
      if (starve > div(r.pop, 10)) starve = div(r.pop, 10);

      r.pop = r.pop - starve;

      if (starve > 0) {
        const tech = getTech(worldID);
        addNews(getStatus(worldID), Starv, loc(Limbo, worldID), starve, 0, 0);
        const revInc = lesserInt(trunc(TechAdj[tech] * (starve / 10)), 45);
        changeRevIndex(worldID, revInc);
      }
    } else {
      r.cargo[sup] = r.cargo[sup] - foodNeeded;
    }
  }

  /**
   * VAR Special, Pop, Eff, Tech, Indus and Ambrosia are the record's own fields:
   * `r.special`, `r.pop`, `r.eff`, `r.tech`, `r.indus`, `r.cargo[amb]`.
   */
  function useUpAmbrosia(worldID: IDNumber, emp: Empire, r: WorldRecord): void {
    let ambNeeded = thgLmt((r.pop / 100) * DrugsPerBillion);
    const locn = loc(Limbo, worldID);

    if (r.special.has(AmbAddict)) {
      if (ambNeeded <= r.cargo[amb]) {
        r.cargo[amb] = r.cargo[amb] - ambNeeded;
      } else {
        // ASSERT: not enough ambrosia
        const lack = ambNeeded - r.cargo[amb];
        r.cargo[amb] = 0;

        // PEOPLE DIE
        let die = thgLmt(AddictDeathCoeff * lack);
        if (die > div(r.pop, 7)) die = div(r.pop, 7);

        r.pop = r.pop - die;

        if (die > 0) addNews(emp, AddictDie, locn, die, 0, 0);

        // EFFICIENCY DECREASES
        let effChange = trunc(AddictEffCoeff * die);
        effChange = lesserInt(effChange, r.eff);
        r.eff = r.eff - effChange;

        // REV INDEX INCREASES
        changeRevIndex(worldID, trunc(AddictRevICoeff * die));

        // RANDOM EFFECTS
        const roll = rnd(1, 10);
        if (roll >= 1 && roll <= 4) {
          // nothing
        } else if (roll >= 5 && roll <= 7) {
          die = thgLmt((rnd(50, 120) / 100) * die);
          if (die > 0) {
            r.pop = r.pop - die;
            addNews(emp, RiotsDie, locn, die, 0, 0);
          }
        } else if (roll >= 8 && roll <= 9) {
          for (let indI = BioInd; indI <= TriInd; indI++) {
            const indDest = trunc((r.indus[indI] * rnd(0, 20)) / 100);
            r.indus[indI] = r.indus[indI] - indDest;
            if (indDest > 0) addNews(emp, IndDs, locn, indDest, indI, 0);
          }
        } else if (roll === 10) {
          if (r.tech > PreTchLvl) r.tech = r.tech - 1;

          addNews(emp, RTech, locn, r.tech, 0, 0);
        }

        // UN-ADDICT
        if (rnd(1, 100) <= ChanceToAddict) {
          r.special.delete(AmbAddict);
          addNews(emp, UAddict, locn, 0, 0, 0);
        }
      }
    } else {
      // ASSERT: world not addicted.
      if (r.cargo[amb] > 0) {
        if (ambNeeded <= r.cargo[amb]) {
          if (rnd(1, 100) < ChanceToAddict) {
            r.special.add(AmbAddict);
            addNews(emp, WAddict, locn, 0, 0, 0);
          }
        }

        ambNeeded = div(ambNeeded, 2);
        if (ambNeeded <= r.cargo[amb]) r.cargo[amb] = r.cargo[amb] - ambNeeded;
        else r.cargo[amb] = 0;
      }
    }
  }

  /**
   * VAR Defns and VAR Cargo are the record's own arrays (`r.defns`, `r.cargo`);
   * VAR OtherReports is mutated in place.
   */
  function updateDefenses(
    worldID: IDNumber, pop: Population, tech: TechLevel, typ: WorldTypes, eff: Index,
    technology: TechnologySet, r: WorldRecord, otherReports: ResourceSet,
  ): void {
    const mPop = troopStrength(worldID);
    let buildRate = (mPop / 2000) * (1 + (eff - 50) / 100);
    let optimum = mPop / 100;
    let bTyp: StarbaseTypes = NoRes; // (uninitialised for planets in the original; only read for bases)

    if (worldID.objTyp === Pln) {
      buildRate = buildRate * (pop / 2000);
    } else if (worldID.objTyp === Base) {
      bTyp = getBaseType(worldID);
      if (bTyp === out) {
        optimum = optimum / 4;
      } else if (bTyp === cmm || bTyp === frt) {
        optimum = optimum * 4;
        buildRate = buildRate * 4;
      }
    }

    for (let defI = LAM; defI <= ion; defI++) {
      if (technology.has(defI)) {
        let optimumDef = thgLmt(optimum * DefAdj[defI]);
        if (worldID.objTyp === Base && bTyp === out && defI === def) optimumDef = 0;

        if (defI === LAM && !(typ === BseTyp || typ === CapTyp)) optimumDef = 0;

        if (r.defns[defI] < optimumDef) {
          const maxBuild = greaterInt(thgLmt(buildRate * DefBuildRate[defI]), 1);
          let build = lesserInt(optimumDef - r.defns[defI], maxBuild);

          for (let car = che; car <= tri; car++) {
            const rawNeeded = thgLmt((RawM[defI][car] / 100) * build);
            if (rawNeeded > r.cargo[car]) {
              build = thgLmt((r.cargo[car] / RawM[defI][car]) * 100);
              reportPlanetLack(getStatus(worldID), worldID, DefLack, car, 0, 0, otherReports);
            }
          }

          for (let car = che; car <= tri; car++) {
            const rawNeeded = thgLmt(build * (RawM[defI][car] / 100));
            // MoveThings(RawNeeded,Cargo[Car],UsedUp) with UsedUp=0: only the source matters.
            r.cargo[car] = moveThings(rawNeeded, r.cargo[car], 0)[0];
          }

          // MoveThings(Build,InfiniteSource,Defns[DefI]) with InfiniteSource=MaxResources.
          r.defns[defI] = moveThings(build, MaxResources, r.defns[defI])[1];
        }
      }
    }
  }

  // UpdateWorld: MAIN PROCEDURE
  if (world.objTyp === Pln) {
    // WITH Universe^.Planet[World.Index]
    const p = G.universe.planet[world.index];
    const otherReports: ResourceSet = new Set();
    let technology: TechnologySet;
    if (p.emp === Indep) {
      if (p.tech > PreTchLvl) technology = TechDev[p.tech - 1];
      else technology = TechDev[p.tech];
    } else {
      technology = inter(getEmpireTechnology(p.emp).techSet, TechDev[p.tech]);
    }

    // Update terraforming status
    if (!forecasting) updateTerraforming(world);

    // Calculate Industrial Production
    const ip = ((TechAdj2[p.tech] / 100) * ((p.eff + 250) / 100)) / K6;

    const tempCargo = getTotalCargo(world);
    produceRawMaterial(world, p.indus, technology, ip, tempCargo);
    const indDist = getIndustrialDistribution(world);
    updateIndustry(world, p.cls, p.tech, p.eff, p.pop, p.special.has(AmbAddict), indDist, p, tempCargo, otherReports);
    production(world, p.typ, p.indus, technology, ip, p, tempCargo, otherReports);
    putTotalCargo(world, tempCargo);

    if (p.cls !== TerCls) updateEfficiency(p.emp, p);
    if (!forecasting) updateTechLevel(world, p.emp, p);
    updatePopulation(p.cls, p.tech, p);
    useUpFood(world, p);
    useUpAmbrosia(world, p.emp, p);
    p.cargo[men] = updateMilitary(world, p.typ, p.pop, p.cargo[men]);
    updateDefenses(world, p.pop, p.tech, p.typ, p.eff, technology, p, otherReports);
    if (!forecasting) {
      updateRevolution(world);
      if (p.cls === HLfCls) hostileLife(world);
    }
  } else if (world.objTyp === Base) {
    // WITH Universe^.Starbase[World.Index]
    const b = G.universe.starbase[world.index];
    const otherReports: ResourceSet = new Set();
    let technology: TechnologySet;
    if (b.emp === Indep) {
      // PASCAL-BUG: no check for Tech=PreTchLvl here (the planet branch has one); Pred(PreTchLvl)
      // reads before the start of the TechDev table.
      // PORT-GUARD: an empty technology set is used for that (practically unreachable) case.
      technology = b.tech > PreTchLvl ? TechDev[b.tech - 1] : new Set<TechnologyTypes>();
    } else {
      technology = inter(getEmpireTechnology(b.emp).techSet, TechDev[b.tech]);
    }

    if (b.sTyp === cmp) {
      const ip = ((TechAdj2[b.tech] / 100) * ((b.eff + 250) / 100)) / K6;

      const tempCargo = getTotalCargo(world);
      if (!forecasting) supplyLink(world, tempCargo);
      produceRawMaterial(world, b.indus, technology, ip, tempCargo);
      const indDist = getIndustrialDistribution(world);
      updateIndustry(world, ArtCls, b.tech, b.eff, b.pop, b.special.has(AmbAddict), indDist, b, tempCargo, otherReports);
      production(world, b.typ, b.indus, technology, ip, b, tempCargo, otherReports);
      if (!forecasting) surplusLink(world, tempCargo);
      putTotalCargo(world, tempCargo);
    }

    updateEfficiency(b.emp, b);
    if (!forecasting) updateTechLevel(world, b.emp, b);

    if (b.sTyp === cmp) {
      updatePopulation(ArtCls, b.tech, b);
      useUpFood(world, b);
      useUpAmbrosia(world, b.emp, b);
      b.cargo[men] = updateMilitary(world, b.typ, b.pop, b.cargo[men]);
      if (!forecasting) updateRevolution(world);
    }

    updateDefenses(world, b.pop, b.tech, b.typ, b.eff, technology, b, otherReports);
  }
}

/** PORT: stock a forecast "with plenty" starts from, so that no shortage holds anything back. */
export const ForecastPlenty = 5000;

export interface WorldForecast {
  ships: number[];
  cargo: number[];
  defns: number[];
  pop: number;
  revIndex: number;
  /** cargo the forecast started from (the world's own, or raised to ForecastPlenty) */
  start: number[];
  /** cargo produced during the year, by ResourceTypes */
  made: number[];
  /** cargo used up during the year: start + made - end, less what was lost over the storage limit */
  used: number[];
  /** industry levels after the year */
  indus: number[];
}

/**
 * PORT: the industry levels a world is building towards (UpdateIndustry's OptimumLevel) with its
 * present population, technology and self-sufficiency settings.
 */
function optimumIndustry(world: IDNumber, r: WorldRecord, cls: WorldClass): number[] {
  let tip = totalProd(r.pop, r.tech);
  if (r.special.has(AmbAddict)) tip = round(tip * AmbrosiaAdj);
  if (tip > 999) tip = 999;
  const indDist = getIndustrialDistribution(world);
  const levels: number[] = r.indus.slice();
  for (let indI = BioInd; indI <= TriInd; indI++) {
    let optimumLevel = round((tip / 10000) * indDist[indI] * ClassIndAdj[cls][indI]);
    if (indDist[indI] > 0 && optimumLevel === 0) optimumLevel = 1;
    levels[indI] = lesserInt(999, greaterInt(0, optimumLevel));
  }
  return levels;
}

/**
 * PORT (not in the original): what a planet or starbase will hold after the coming yearly update
 * if nothing is moved in or out before then. The real UpdateWorld is run on a copy of the world's
 * record, and the record, the news lists and the random seed are put back afterwards, so the game
 * is left exactly as it was. Left out: revolts, terraforming, technology changes, hostile life and
 * the cargo a base complex exchanges with neighbouring raw-material worlds.
 *
 * `plenty`: start with at least ForecastPlenty of every raw material, to see what the world would
 * use if nothing ran short. `settled`: start with industry already at the levels the world is
 * building towards, to see where a change of self-sufficiency settings leads.
 */
export function forecastWorld(world: IDNumber, opts: { plenty?: boolean; settled?: boolean } = {}): WorldForecast | null {
  const u = G.universe;
  const list: WorldRecord[] | null = world.objTyp === Pln ? u.planet : world.objTyp === Base ? u.starbase : null;
  if (!list || forecasting) return null;
  const original = list[world.index];
  if (!original) return null;

  const seed = G.randSeed;
  const newsLengths = G.news.map((n) => (n ? n.length : 0));
  forecasting = true;
  tally = { made: newResArray(), lost: newResArray() };
  try {
    const copy = structuredClone(original);
    list[world.index] = copy;
    if (opts.plenty) {
      for (let carI = che; carI <= tri; carI++) copy.cargo[carI] = greaterInt(copy.cargo[carI], ForecastPlenty);
      // (Only addicts need ambrosia; giving it to anyone else would start them on it.)
      if (copy.special.has(AmbAddict)) copy.cargo[amb] = greaterInt(copy.cargo[amb], ForecastPlenty);
    }
    if (opts.settled && (world.objTyp === Pln || (copy as StarbaseRecord).sTyp === cmp)) {
      copy.indus = optimumIndustry(world, copy, world.objTyp === Pln ? (copy as PlanetRecord).cls : ArtCls);
    }
    const start = copy.cargo.slice();
    updateWorld(world);
    const r = list[world.index];
    const used: number[] = newResArray();
    for (let carI = men; carI <= tri; carI++) used[carI] = greaterInt(0, start[carI] + tally.made[carI] - tally.lost[carI] - r.cargo[carI]);
    // (revIndex: after the rises that shortages, starvation and the like cause; the yearly drift
    // and the garrison's effect belong to UpdateRevolution, which is not run.)
    return {
      ships: r.ships.slice(), cargo: r.cargo.slice(), defns: r.defns.slice(), pop: r.pop, revIndex: r.revIndex,
      start, made: tally.made, used, indus: r.indus.slice(),
    };
  } catch {
    return null;
  } finally {
    list[world.index] = original;
    G.news.forEach((n, i) => { if (n && n.length > newsLengths[i]) n.length = newsLengths[i]; });
    G.randSeed = seed;
    forecasting = false;
    tally = null;
  }
}

/**
 * Pascal: PROCEDURE UpdateUniverse;
 *
 * Advances the game one year: G.year += 1, then updates every planet
 * (1..G.noOfPlanets), every active starbase, every active construction site,
 * every active empire (Empire1..Empire8), and finally deletes read messages.
 * No parameters; operates on `G`. Screen output dropped (hooks.status).
 */
export function updateUniverse(): void {
  NewTotalRevIndex = new Array<number>(Indep + 1).fill(0);

  G.year = G.year + 1;

  // update planets
  for (let i = 1; i <= G.noOfPlanets; i++) {
    hooks.status('World #' + i);
    updateWorld(id(Pln, i));
  }

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    hooks.status('Starbase #' + i);
    if (G.setOfActiveStarbases.has(i)) updateWorld(id(Base, i));
  }

  // update construction
  for (let i = 1; i <= MaxNoOfConstrSites; i++) {
    hooks.status('Construction #' + i);
    if (G.setOfActiveConstructionSites.has(i)) updateConstruction(i);
  }

  hooks.status('Updating Empires...');
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp)) updateEmpire(emp);
  }

  deleteReadMessages();
}
