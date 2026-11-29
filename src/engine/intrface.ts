/**
 * Higher-level interface between the game data base (G) and the rest of the program:
 * scouting, world/base/gate/construction creation, status lines, probes, empire statistics.
 *
 * Translated from INTRFACE.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Conventions: see the header of primintr.ts (getters return fresh copies; Pascal
 * parameters XY / ID / Loc are named `xyc` / `idn` / `locn`; IDPtr lists are `IDNumber[]`).
 * The Pascal unit lists EIO in its USES clause but no screen type appears in its interface.
 */
import {
  CargoArray, ConstrTypes, Empire, FleetStatus, FleetTypes, IDNumber, IndusArray, IndusDistArray, IndusRArray,
  NewsRecord, PlanetSet, ShipArray, StarbaseTypes, StargateTypes, TotalShipArray, WorldClass, WorldTypes,
  XYCoord,
  id, xy, loc, newIndusArray, newResArray,
  EmptyQuadrant, Limbo, Indep,
  MaxNoOfConstrSites, MaxNoOfFleets, MaxNoOfStarbases, MaxNoOfStargates, NoOfProbesPerEmpire,
  NoDir, Nw,
  Void, Con, Pln, Base, Gate, Flt,
  DarkNebula, NoNeb,
  HKFleet, Penetrator,
  FReady, FInTrans,
  PReady, PInTrans, PAtDest,
  LAM, ion, fgt, jtn, trn, men, nnj, amb, che, met, sup, tri, cmp, frt, gte, lnk,
  BioInd, CheInd, MinInd, SYGInd, SYTInd, SupInd, TriInd,
  AgrTyp, BseTyp, CapTyp, CheTyp, IndTyp, MinTyp, RawTyp, RawSTyp, RsrTyp, TerTyp, TriTyp,
  TerCls,
  AmbAddict,
} from './types';
import { G } from './state';
import { div, greaterInt, inter, iSqrt, mod, random, randomReal, rnd, round, sqr, tbl, trunc } from './int';
import { distance, fleetCargoSpace, fuelConsumption, hiLo, inGalaxy, sameID, sameXY, totalProd, yesNo } from './misc';
import {
  AmbrosiaAdj, CargoSpace, ClassIndAdj, ClassStr, DefaultISSP, DirX, DirY, FltMovementRate, IndusNames, ISSP,
  K4, K6, NormalISSP, PrincipalIndustry, SafetyAdj, SuppliesPerBillion, TechAdj2, TechDev, TechN,
  TechnologyName, TechStr, ThgAdj, ThingNames, TypeData, TypeStr, YearsToBuild,
} from './datacnst';
import {
  addNews, eraseNews, getNewsItem,
  Lack, Starv, NTech, RTech, ConsLack, ConsDone, Rebel, URebel,
  RebelW1, RebelW2, RebelW3, RebelW4, POk, NCapTech, NCapLvl,
  BattleL, BattleW1, BattleW2, WAddict, UAddict, AddictDie, RiotsDie, IndDs,
  DInd, Join, NewCap, EndEmp, NoFuel, FltDet, Mines, MinesDm, MinesDs,
  ConDs, GteDs, LAMDm, LAMDs, TrnsShp, Trns2, NSellTech, GInd, NewPlEmp,
  DefLack, IndLack, PCap, PDest, MessR, MessI, ConDsUNK, GteDsUNK,
  BattleW2UNK, BattleLUNK, HLPopKill, HLMenKill, HLJoin, LAMDef, DestDetail,
  BseFuel, BseBlocked, FltBlocked, NebGate, SRMClear, BseSD, FltSD, WHolo,
  DthHolo, Disrupt, NoTriRes, TriResWarn1, TriResWarn2, MilitRev, RevControl,
  GLBDest, GLBConq, GLBCapConq, GLBLAMStrk, GLBRev, OutProbe,
  OrdersSRMClear, OrdersNoSRMs, OrdersNoSSP, TerChaos, TerSuccess,
} from './news';
import {
  LongFormat, ShortFormat,
  addIDCell, changeTotalRevIndex, deleteAllNames, disposeIDList, empireName, empirePlayer,
  getBaseType, getCapital, getCargo, getClass, getCoord, getCoordName, getDefns, getEfficiency,
  getFleetFuel, getFleets, getGateType, getIndus, getISSP, getName, getNebula, getObject,
  getPopulation, getRevIndex, getShips, getShipsKnown, getSpecial, getStatus, getTech, getType,
  getWarpLinkFreq, initializeISSP, known, objectName, putIndus, scouted, scoutObject, setCapital,
  setClass, setEfficiency, setEmpireTechnology, setStatus, setTerraformTarget, setType, typeOfFleet,
} from './primintr';
import { abortFleet, destroyFleet } from './fleet';
import { fleetNextStatement } from './orders';
import { cleanUpNPE } from './npe';

/* ------------------------------------------------- string helpers (STRG.PAS) */

/** Pascal `Str(n:width, s)`: right-justified integer (never truncated). */
function strInt(n: number, width: number): string {
  return String(n).padStart(width, ' ');
}

/** Pascal `Str(x:width:decimals, s)`: fixed-point, rounded half away from zero, right-justified. */
function strReal(x: number, width: number, decimals: number): string {
  const scale = Math.pow(10, decimals);
  // toPrecision removes binary noise (e.g. 12.35*10 = 123.49999...) the way the decimal
  // conversion of Turbo Pascal's Real does before it rounds.
  const scaled = round(Number((Math.abs(x) * scale).toPrecision(11)));
  let digits = String(scaled).padStart(decimals + 1, '0');
  if (decimals > 0) digits = digits.slice(0, digits.length - decimals) + '.' + digits.slice(digits.length - decimals);
  if (x < 0 && scaled !== 0) digits = '-' + digits;
  return digits.padStart(width, ' ');
}

/** STRG.PAS AdjustString: truncate or pad with spaces at the end to exactly `len` characters. */
function adjustString(word: string, len: number): string {
  return word.slice(0, len).padEnd(len, ' ');
}

/** Assignment to a String8 / String16 / LineStr variable (truncates). */
function str8(s: string): string {
  return s.slice(0, 8);
}
function str16(s: string): string {
  return s.slice(0, 16);
}
function lineStr(s: string): string {
  return s.slice(0, 80);
}

/**
 * STRG.PAS `PROCEDURE StringReplace(VAR Line: STRING; Find,Replace: STRING)` — returns the new line.
 */
function stringReplace(line: string, find: string, replace: string): string {
  if (find.length === 0) return line;
  if (replace.includes(find)) {
    // PORT-GUARD: the Pascal loop never terminates when the replacement itself contains the
    // search text (e.g. a player-defined name containing '*'); replace each occurrence once.
    return line.split(find).join(replace);
  }
  // PASCAL-BUG: sp1 (the length of the line) is taken once, before the loop, so from the second
  // replacement on the tail copied after the match is too short (or empty) whenever the
  // replacement is longer than the search text. No news line contains two '*' or two '@', so it
  // only shows if a name itself contains the other marker. Ported as written.
  const sp1 = line.length;
  const sp2 = find.length;
  for (;;) {
    const sp4 = line.indexOf(find) + 1;
    if (sp4 === 0) break;
    const sp5 = sp1 - (sp4 + sp2) + 1;
    const atemp = line.slice(0, sp4 - 1);
    const btemp = sp5 > 0 ? line.slice(sp4 + sp2 - 1, sp4 + sp2 - 1 + sp5) : '';
    line = (atemp + replace + btemp).slice(0, 255);
  }
  return line;
}

/* ------------------------------------------------------- private constants */

/** GetIndustrialDistribution: `Gamma: ARRAY [IndusTypes,IndusTypes] OF Real` */
const Gamma: number[][] = [
  //            Bio  Che  Min      SYG      SYJ      SYS      SYT  Sup  Tri
  /* Bio */ [      0,   0,   0,       0,       0,       0,       0,   0,   0],
  /* Che */ [1.12857,   0,   0, 0.19143, 0.50000, 0.36714, 0.25286,   0,   0],
  /* Min */ [0.10000,   0,   0, 0.30514, 0.27286, 0.53714, 0.83571,   0,   0],
  /* SYG */ [      0,   0,   0,       0,       0,       0,       0,   0,   0],
  /* SYJ */ [      0,   0,   0,       0,       0,       0,       0,   0,   0],
  /* SYS */ [      0,   0,   0,       0,       0,       0,       0,   0,   0],
  /* SYT */ [      0,   0,   0,       0,       0,       0,       0,   0,   0],
  /* Sup */ [      0,   0,   0,       0,       0,       0,       0,   0,   0],
  /* Tri */ [0.10000,   0,   0, 0.07627, 0.20400, 0.16667, 0.08000,   0,   0],
];

/** BalanceFleet: `CargoPriority: ARRAY [1..7] OF CargoTypes` (1-based). */
const CargoPriority: number[] = [0, che, sup, met, men, nnj, tri, amb];

/** GetWorldStatus.GetImportExportStr: `IndN: ARRAY [IndusTypes] OF Char` */
const IndN = 'BCM----ST';

/** GetFleetPositionStatus: `FltStatusName: ARRAY [FleetStatus] OF STRING [18]` */
const FltStatusName: string[] = [
  'at destination    ',
  'In transit (?)    ',
  'out of trillum    ',
  'lost              ',
];

/** GetNewsLine: `ThgN: ARRAY [CargoTypes] OF String16` (men..tri) */
const ThgN: string[] = tbl(men, ['', '', 'ambrosia', 'chemicals', 'metals', 'supplies', 'trillum']);

/* ------------------------------------------------------------------ scouting */

/**
 * `PROCEDURE Scout(Emp: Empire; XY: XYCoord)` — emp scouts the sector and its 8 neighbours
 * (stops at a dark nebula); sends POk news for newly discovered foreign objects.
 */
export function scout(emp: Empire, xyc: XYCoord): void {
  if (!sameXY(xyc, Limbo)) {
    for (let dir = NoDir; dir <= Nw; dir++) {
      const x = xyc.x + DirX[dir];
      const y = xyc.y + DirY[dir];
      if (inGalaxy(x, y)) {
        const tempLoc = xy(x, y);
        const obj = getObject(tempLoc);
        const otherEmp = getStatus(obj);

        if (!scouted(emp, obj) && obj.objTyp !== Void) {
          // send news to empire
          if (!known(emp, obj) && otherEmp !== emp) {
            addNews(emp, POk, loc(Limbo, obj), 0, 0, 0);
          }
          scoutObject(emp, obj);
        }

        if (getNebula(tempLoc) === DarkNebula) return;
      }
    }
  }
}

/** `PROCEDURE ScoutFleets(PlayerEmp: Empire)` — determines which fleets playerEmp can see (updates fleets' scoutedBy/knownBy). */
export function scoutFleets(playerEmp: Empire): void {
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (!G.setOfActiveFleets.has(i)) continue;
    const f = G.universe.fleet[i];
    if (f === null) continue; // PORT-GUARD: an active fleet always has a record in the original
    const fltID = id(Flt, i);
    const fTyp = typeOfFleet(fltID);
    f.scoutedBy.delete(playerEmp);
    f.knownBy.delete(playerEmp);

    // All player fleets are scouted.
    if (f.emp === playerEmp) {
      f.scoutedBy.add(playerEmp);
      f.knownBy.add(playerEmp);
      continue;
    }

    let nextFleet = false;
    if (fTyp !== HKFleet) {
      // check to see if next to a player world (or fleet)
      for (let dir = NoDir; dir <= Nw; dir++) {
        const x = f.xy.x + DirX[dir];
        const y = f.xy.y + DirY[dir];
        if (inGalaxy(x, y)) {
          const sec = G.sector[x][y];
          if (getStatus(sec.obj) === playerEmp || sec.flts.has(playerEmp)) {
            f.scoutedBy.add(playerEmp);
            f.knownBy.add(playerEmp);
            let newsLoc = loc(Limbo, sec.obj);
            if (getStatus(sec.obj) !== playerEmp) {
              // report the highest-numbered player fleet in that sector (index 0 if none found)
              let j = MaxNoOfFleets;
              const fleets = inter(getFleets(xy(x, y)), G.setOfFleetsOf[playerEmp]);
              while (!fleets.has(j) && j > 0) j--;
              newsLoc = loc(Limbo, id(Flt, j));
            }
            addNews(playerEmp, FltDet, newsLoc, f.emp, 0, 0);
            nextFleet = true;
            break;
          }
        }
      }
    }
    if (nextFleet) continue;

    // check to see if within base scan
    if (inRangeOfStarbase(playerEmp, f.xy)) {
      f.scoutedBy.add(playerEmp);
      f.knownBy.add(playerEmp);
      continue;
    }

    // check to see if the fleet is detected but not scanned.
    if (inRangeOfPlanet(playerEmp, fTyp, f.xy)) {
      f.knownBy.add(playerEmp);
    }
  }
}

/** `PROCEDURE ScoutObjects(Emp: Empire)` — scouts around all of emp's worlds, bases and fleets. */
export function scoutObjects(emp: Empire): void {
  // Scout sectors around empire territory.
  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      scout(emp, getCoord(id(Pln, i)));
    }
  }

  // Scout sectors around empire fleets.
  const activeEmpireFleets = inter(G.setOfFleetsOf[emp], G.setOfActiveFleets);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (activeEmpireFleets.has(i)) {
      scout(emp, getCoord(id(Flt, i)));
    }
  }

  // see if any objs are within scanning range
  for (let i = 1; i <= G.noOfPlanets; i++) {
    determineIfScouted(emp, id(Pln, i));
  }

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfActiveStarbases.has(i)) determineIfScouted(emp, id(Base, i));
  }

  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) determineIfScouted(emp, id(Gate, i));
  }
}

/** `PROCEDURE ClearScoutSet(Emp: Empire)` — removes emp from scoutedBy of all planets and active bases/gates/construction sites. */
export function clearScoutSet(emp: Empire): void {
  const u = G.universe;
  for (let i = 1; i <= G.noOfPlanets; i++) u.planet[i].scoutedBy.delete(emp);

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfActiveStarbases.has(i)) u.starbase[i].scoutedBy.delete(emp);
  }

  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) u.stargate[i].scoutedBy.delete(emp);
  }

  for (let i = 1; i <= MaxNoOfConstrSites; i++) {
    if (G.setOfActiveConstructionSites.has(i)) u.constr[i].scoutedBy.delete(emp);
  }
}

/** `PROCEDURE ClearKnownSet(Emp: Empire)` — removes emp from knownBy of all planets and active bases/gates/construction sites. */
export function clearKnownSet(emp: Empire): void {
  const u = G.universe;
  for (let i = 1; i <= G.noOfPlanets; i++) u.planet[i].knownBy.delete(emp);

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfActiveStarbases.has(i)) u.starbase[i].knownBy.delete(emp);
  }

  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) u.stargate[i].knownBy.delete(emp);
  }

  for (let i = 1; i <= MaxNoOfConstrSites; i++) {
    if (G.setOfActiveConstructionSites.has(i)) u.constr[i].knownBy.delete(emp);
  }
}

/**
 * `PROCEDURE DesignateWorld(World: IDNumber; NewType: WorldTypes)` — changes the designation of a
 * world (efficiency drops; moving the capital also changes empire technology and revolution index).
 * Draws random numbers.
 */
export function designateWorld(world: IDNumber, newType: WorldTypes): void {
  let eff: number;
  if (newType === CapTyp) {
    const emp = getStatus(world);
    const capID = getCapital(emp);
    const oldTech = getTech(capID);
    const newTech = getTech(world);
    if (oldTech > newTech) setEmpireTechnology(emp, newTech, TechDev[newTech]);
    else if (oldTech < newTech) setEmpireTechnology(emp, newTech, TechDev[newTech - 1]);

    setCapital(emp, world);
    setType(capID, BseTyp);

    // change efficiency
    eff = getEfficiency(capID);
    setEfficiency(capID, eff - round(eff / (1.5 + randomReal())));

    changeTotalRevIndex(emp, rnd(35, 45));
  }

  // change efficiency
  eff = getEfficiency(world);
  setEfficiency(world, eff - round(eff / (1.5 + randomReal())));

  setType(world, newType);
}

/** `PROCEDURE TerraformWorld(World: IDNumber; NewClass: WorldClass)` — changes the class of a world. */
export function terraformWorld(world: IDNumber, newClass: WorldClass): void {
  const oldIndustry = getIndus(world);
  const newIndustry = newIndusArray();
  setClass(world, TerCls);
  setType(world, TerTyp);
  setTerraformTarget(world, newClass);
  for (let indusI = BioInd; indusI <= TriInd; indusI++) {
    newIndustry[indusI] = round(oldIndustry[indusI] / 2);
  }
  putIndus(world, newIndustry);
  setEfficiency(world, round((getEfficiency(world) / 100) * rnd(30, 60)));
}

/**
 * `PROCEDURE GetIndustrialDistribution(Obj: IDNumber; VAR IndDist: IndusDistArray)` — optimum
 * industrial distribution (percentages, REAL-valued in Pascal: IndusDistArray is an array of Real)
 * for a world given its vital statistics.
 * VAR IndDist is output only (zero-filled first) → returned as a NEW array indexed by IndusTypes.
 */
export function getIndustrialDistribution(obj: IDNumber): IndusDistArray {
  const tech = getTech(obj);
  const cls = getClass(obj);
  const pop = getPopulation(obj);
  const typ = getType(obj);
  const eff = getEfficiency(obj);
  const special = getSpecial(obj);
  const ambAdd = special.has(AmbAddict);

  // initialize arrays
  const indDist: IndusDistArray = newIndusArray();

  // Alpha = T2(tech)(Eff+250)/K6
  const alpha = ((TechAdj2[tech] / 100) * (eff + 250)) / K6;
  // TIP = Total Industrial Production
  let tip: number = totalProd(pop, tech);
  if (ambAdd) tip = tip * AmbrosiaAdj;
  if (tip > 999) tip = 999;

  // Calculate Beta array:   Beta[IndI] = TIP * ClassIndAdj[Cls,IndI]/10000
  const beta: IndusRArray = newIndusArray();
  const temp = tip / 10000;
  for (let indI = BioInd; indI <= TriInd; indI++) {
    beta[indI] = temp * ClassIndAdj[cls][indI];
    if (beta[indI] === 0) beta[indI] = 1;
  }

  // calculate sup industry
  let i =
    (Math.sqrt(
      (SafetyAdj * ISSP[getISSP(obj, SupInd)] * (SuppliesPerBillion / 100) * pop) /
        ((ThgAdj[SupInd][sup] / 100) * alpha),
    ) -
      K4) /
    beta[SupInd];
  if (i > 95 || i < 0 || typ === AgrTyp) i = 95;
  indDist[SupInd] = i;

  if (
    typ === AgrTyp || typ === CheTyp || typ === MinTyp || typ === RawTyp || typ === RawSTyp ||
    (typ >= RsrTyp && typ <= TriTyp)
  ) {
    // ASSERT: all values of PI = 0
    i = 100 - indDist[SupInd];
    indDist[CheInd] = i * (TypeData[typ][CheInd] / 100);
    indDist[MinInd] = i * (TypeData[typ][MinInd] / 100);
    indDist[TriInd] = i * (TypeData[typ][TriInd] / 100);
  } else {
    // ASSERT: at least one value of PI is >0
    // get main PI
    const mainInd = PrincipalIndustry[typ];

    // calculate temporaries
    const a = -K4 * (1 / beta[CheInd] + 1 / beta[MinInd] + 1 / beta[TriInd]);
    const b =
      Math.sqrt(SafetyAdj * ISSP[getISSP(obj, CheInd)] * Gamma[CheInd][mainInd]) / beta[CheInd] +
      Math.sqrt(SafetyAdj * ISSP[getISSP(obj, MinInd)] * Gamma[MinInd][mainInd]) / beta[MinInd] +
      Math.sqrt(SafetyAdj * ISSP[getISSP(obj, TriInd)] * Gamma[TriInd][mainInd]) / beta[TriInd];

    // calculate I(MainInd)
    i = (100 - (indDist[SupInd] + a + K4 * b)) / (1 + beta[mainInd] * b);
    if (i > TypeData[typ][mainInd]) i = TypeData[typ][mainInd];

    indDist[mainInd] = i;

    // calculate RI industries
    i =
      ((indDist[mainInd] * beta[mainInd] + K4) *
        Math.sqrt(SafetyAdj * ISSP[getISSP(obj, CheInd)] * Gamma[CheInd][mainInd]) -
        K4) /
      beta[CheInd];
    if (i < 0) i = 1;
    indDist[CheInd] = i;

    i =
      ((indDist[mainInd] * beta[mainInd] + K4) *
        Math.sqrt(SafetyAdj * ISSP[getISSP(obj, MinInd)] * Gamma[MinInd][mainInd]) -
        K4) /
      beta[MinInd];
    if (i < 0) i = 1;
    indDist[MinInd] = i;

    i =
      ((indDist[mainInd] * beta[mainInd] + K4) *
        Math.sqrt(SafetyAdj * ISSP[getISSP(obj, TriInd)] * Gamma[TriInd][mainInd]) -
        K4) /
      beta[TriInd];
    if (i < 0) i = 1;
    indDist[TriInd] = i;
  }
  return indDist;
}

/** `PROCEDURE CreatePlanet(ID: IDNumber; NewXY: XYCoord)` — places planet idn in the sector, sets its xy and default ISSP. */
export function createPlanet(idn: IDNumber, newXY: XYCoord): void {
  G.sector[newXY.x][newXY.y].obj = idn;

  const p = G.universe.planet[idn.index];
  p.xy = newXY;
  p.impExp = DefaultISSP;
}

/** `PROCEDURE CreateStarbase(ID: IDNumber; NewEmp: Empire; NewXY: XYCoord; NewTyp: StarbaseTypes)` — initialises starbase slot idn.index and activates it. */
export function createStarbase(idn: IDNumber, newEmp: Empire, newXY: XYCoord, newTyp: StarbaseTypes): void {
  G.sector[newXY.x][newXY.y].obj = idn;

  const b = G.universe.starbase[idn.index];
  b.xy = newXY;
  b.sTyp = newTyp;
  b.dest = b.xy;
  b.status = FReady;
  b.emp = newEmp;
  b.scoutedBy = new Set([newEmp]);
  b.knownBy = new Set([newEmp]);
  b.revIndex = 0;

  b.ships = newResArray();
  b.cargo = newResArray();
  b.indus = newIndusArray();
  b.defns = newResArray();

  G.setOfActiveStarbases.add(idn.index);
  G.setOfStarbasesOf[newEmp].add(idn.index);
}

/** `FUNCTION NextStarbaseSlot: Word` — highest free starbase slot; 0 if none. */
export function nextStarbaseSlot(): number {
  let slot = MaxNoOfStarbases;
  while (slot > 0 && G.setOfActiveStarbases.has(slot)) slot--;
  return slot;
}

/* --------------------------------------------------------- FLEET procedures */

/** `FUNCTION EstimatedDateOfArrival(ID: IDNumber): Integer` — years until a fleet/base reaches its destination. */
export function estimatedDateOfArrival(idn: IDNumber): number {
  // The Pascal leaves the result undefined for anything but a fleet or a base; the port returns 0.
  let eda = 0;
  switch (idn.objTyp) {
    case Flt: {
      const f = G.universe.fleet[idn.index];
      if (f === null) break; // PORT-GUARD: nil fleet pointer
      if (passingThroughGate(idn, f.xy, f.dest)) {
        eda = 1;
      } else {
        let dist = greaterInt(Math.abs(f.xy.x - f.dest.x), Math.abs(f.xy.y - f.dest.y));
        if (passingThroughFortress(f.xy)) dist = greaterInt(dist - 4, 1);

        const quadsPerYear = FltMovementRate[typeOfFleet(idn)];
        eda = div(dist, quadsPerYear);
        if (mod(dist, quadsPerYear) > 0) eda = eda + 1;
      }
      break;
    }
    case Base: {
      const b = G.universe.starbase[idn.index];
      eda = greaterInt(Math.abs(b.xy.x - b.dest.x), Math.abs(b.xy.y - b.dest.y));
      break;
    }
  }
  return eda;
}

/** `FUNCTION EstimatedRange(ID: IDNumber): Integer` — years of fuel left for a fleet/base. */
export function estimatedRange(idn: IDNumber): number {
  const ships = getShips(idn);
  const cargo = getCargo(idn);
  switch (idn.objTyp) {
    case Flt: {
      const fltFuel = getFleetFuel(idn);
      return trunc(fltFuel / fuelConsumption(ships, cargo));
    }
    case Base:
      return div(cargo[tri], 100);
  }
  // The Pascal leaves the result undefined for other object types; the port returns 0.
  return 0;
}

/**
 * `PROCEDURE BalanceFleet(var Sh: ShipArray; var Cr: CargoArray)` — makes sure the cargo fits in the
 * transports by deleting cargo in priority order.
 * VAR Sh is an input only (never written). VAR Cr is MUTATED IN PLACE.
 */
export function balanceFleet(sh: ShipArray, cr: CargoArray): void {
  let cargoToRemove = 1;
  let thgI = CargoPriority[cargoToRemove];
  let spaceLeft = fleetCargoSpace(sh, cr);
  while (spaceLeft < 0) {
    cr[thgI] = 0;
    const newSpaceLeft = fleetCargoSpace(sh, cr);
    if (newSpaceLeft < 0) {
      spaceLeft = newSpaceLeft;
      cargoToRemove++;
      // PORT-GUARD: cannot happen (an empty hold never has negative space), but never index past the table.
      if (cargoToRemove > 7) break;
      thgI = CargoPriority[cargoToRemove];
    } else {
      cr[thgI] = newSpaceLeft * CargoSpace[thgI];
      spaceLeft = 0;
    }
  }
}

/** `FUNCTION PassingThroughFortress(FltXY: XYCoord): Boolean` — true if there is a fortress at fltXY. */
export function passingThroughFortress(fltXY: XYCoord): boolean {
  const baseObj = getObject(fltXY);
  return baseObj.objTyp === Base && getBaseType(baseObj) === frt;
}

/** `FUNCTION PassingThroughGate(FltID: IDNumber; FltXY,DestXY: XYCoord): Boolean` — true if the fleet at fltXY going to destXY can use a stargate or link there. */
export function passingThroughGate(fltID: IDNumber, fltXY: XYCoord, destXY: XYCoord): boolean {
  let tempResult = false;
  const gateObj = getObject(fltXY);
  if (
    gateObj.objTyp === Gate &&
    getWarpLinkFreq(getStatus(fltID), gateObj) === getWarpLinkFreq(getStatus(gateObj), gateObj)
  ) {
    const gateType = getGateType(gateObj);
    if (gateType === gte) {
      tempResult = true;
    } else if (gateType === lnk) {
      const destObj = getObject(destXY);
      // PASCAL-BUG: the test on the destination gate is `<>`, i.e. a link only works towards a
      // gate/link whose owner frequency the fleet's empire does NOT match (almost certainly `=`
      // was intended, as for the departure gate). Ported as written.
      if (
        destObj.objTyp === Gate &&
        (getGateType(destObj) === lnk || getGateType(destObj) === gte) &&
        getWarpLinkFreq(getStatus(fltID), destObj) !== getWarpLinkFreq(getStatus(destObj), destObj)
      ) {
        tempResult = true;
      }
    }
  }
  return tempResult;
}

/* ---------------------------------------------------------- GATE procedures */

/** `PROCEDURE CreateStargate(ID: IDNumber; NewEmp: Empire; GateType: StargateTypes; Pos: XYCoord)` — initialises and activates gate idn.index. Draws ONE random number (Random(9999)) for the owner's warp link frequency. */
export function createStargate(idn: IDNumber, newEmp: Empire, gateType: StargateTypes, pos: XYCoord): void {
  G.setOfActiveGates.add(idn.index);
  const g = G.universe.stargate[idn.index];
  g.xy = pos;
  g.emp = newEmp;
  g.scoutedBy = new Set([newEmp]);
  g.knownBy = new Set([newEmp]);
  g.gTyp = gateType;
  g.dest = Limbo;
  g.wlf = new Array<number>(Indep + 1).fill(0);
  g.wlf[g.emp] = random(9999);

  G.sector[pos.x][pos.y].obj = idn;
}

/** `PROCEDURE DestroyStargate(GteID: IDNumber)` — removes the gate from its sector and from G.setOfActiveGates. */
export function destroyStargate(gteID: IDNumber): void {
  const g = G.universe.stargate[gteID.index];
  G.sector[g.xy.x][g.xy.y].obj = EmptyQuadrant;

  G.setOfActiveGates.delete(gteID.index);
}

/** `FUNCTION NextStargateSlot: Word` — highest free stargate slot; 0 if none. */
export function nextStargateSlot(): number {
  let slot = MaxNoOfStargates;
  while (slot > 0 && G.setOfActiveGates.has(slot)) slot--;
  return slot;
}

/** `FUNCTION CanUseGate(Emp: Empire; GateID: IDNumber): Boolean` — emp's warp link frequency equals the gate owner's. */
export function canUseGate(emp: Empire, gateID: IDNumber): boolean {
  return getWarpLinkFreq(emp, gateID) === getWarpLinkFreq(getStatus(gateID), gateID);
}

/* -------------------------------------------------- CONSTRUCTION procedures */

/**
 * `PROCEDURE Construction(Empr: Empire; ConsType: ConstrTypes; Loc: XYCoord; VAR ConID: IDNumber)` —
 * starts a construction site of empr at locn in the highest free slot.
 * VAR ConID is output only → returned. When no slot is free the Pascal leaves ConID untouched
 * (callers pass an uninitialised variable); the port returns EmptyQuadrant in that case.
 */
export function construction(empr: Empire, consType: ConstrTypes, locn: XYCoord): IDNumber {
  // GetConstructionSlot
  let i = MaxNoOfConstrSites;
  while (i > 0 && G.setOfActiveConstructionSites.has(i)) i--;

  if (i !== 0) {
    const conID = id(Con, i);

    const c = G.universe.constr[i];
    c.xy = locn;
    c.emp = empr;
    c.cTyp = consType;
    c.scoutedBy = new Set([empr]);
    c.knownBy = new Set([empr]);
    c.timeToCompletion = YearsToBuild[consType];

    G.setOfActiveConstructionSites.add(i);
    G.setOfConstructionSitesOf[empr].add(i);
    G.sector[locn.x][locn.y].obj = conID;
    return conID;
  }
  return EmptyQuadrant;
}

/** `PROCEDURE DestroyConstruction(ConID: IDNumber)` — removes the site from its sector and from the active/owner sets. */
export function destroyConstruction(conID: IDNumber): void {
  const c = G.universe.constr[conID.index];
  const oldEmp = c.emp;
  G.sector[c.xy.x][c.xy.y].obj = EmptyQuadrant;

  G.setOfActiveConstructionSites.delete(conID.index);
  G.setOfConstructionSitesOf[oldEmp].delete(conID.index);
}

/* ------------------------------------------------- STATUS WINDOW procedures */

/** GetWorldStatus.GetImportExportStr: imports, a blank, exports (4 characters each). */
function getImportExportStr(idn: IDNumber): string {
  let tempE = '';
  let tempI = '';
  for (let ind = CheInd; ind <= TriInd; ind++) {
    if (ind === CheInd || ind === MinInd || ind === SupInd || ind === TriInd) {
      const i = getISSP(idn, ind);
      if (i === NormalISSP) {
        tempE = tempE + '-';
        tempI = tempI + '-';
      } else if (i > NormalISSP) {
        tempE = tempE + IndN[ind];
        tempI = tempI + '-';
      } else {
        tempE = tempE + '-';
        tempI = tempI + IndN[ind];
      }
    }
  }

  return tempI + ' ' + tempE;
}

/**
 * `PROCEDURE GetWorldStatus(Emp: Empire; WorldID: IDNumber; VAR Line: LineStr)` — one status line for
 * a world as seen from emp. VAR Line is output only → returned (at most 80 characters).
 */
export function getWorldStatus(emp: Empire, worldID: IDNumber): string {
  const nameStr = adjustString(str16(objectName(emp, worldID, ShortFormat)), 8);

  // get data
  const cls = getClass(worldID);
  const typ = getType(worldID);
  const tech = getTech(worldID);
  const sta = getStatus(worldID);
  const eff = getEfficiency(worldID);
  const revI = getRevIndex(worldID);
  const pop = getPopulation(worldID);
  const shp = getShipsKnown(emp, worldID);
  const car = getCargo(worldID);
  const special = getSpecial(worldID);

  const empNameStr = adjustString(str16(empireName(sta)), 3);
  let line = nameStr + ' ' + empNameStr + ' ';
  line += ClassStr[cls] + ' ';
  line += TypeStr[typ] + ' ';
  line += TechStr[tech] + ' ';

  let temp1: string;
  if (pop > 9) temp1 = strReal(pop / 100, 4, 1);
  else temp1 = '<0.1';
  line += temp1 + ' ';
  line += strInt(eff, 3) + ' ';

  if (special.has(AmbAddict)) line += 'y ';
  else line += '- ';

  line += getImportExportStr(worldID) + ' ';

  line += hiLo(revI);

  if (emp === sta) {
    line += strInt(shp[jtn], 5);
    line += strInt(shp[trn], 5);

    for (let thgI = amb; thgI <= tri; thgI++) line += strInt(car[thgI], 5);
  } else {
    line += yesNo(shp[jtn]) + yesNo(shp[trn]) + '  --   --   --   --   --  ';
  }
  return lineStr(line);
}

/** `PROCEDURE GetEmpireStatusLine(Emp: Empire; Full: Boolean; VAR Line: LineStr)` — VAR Line is output only → returned. */
export function getEmpireStatusLine(emp: Empire, full: boolean): string {
  const capitalID = G.universe.empireData[emp].capital;
  const capTech = getTech(capitalID);

  let line = adjustString(empireName(emp), 12);
  line += ' ' + TechStr[capTech] + ' ';

  const { planets, totalPop, sInd, totalShips } = getEmpireStatus(emp);

  // `temp` is a String8 in the Pascal: longer numbers are cut off.
  line += str8(strInt(planets, 3)) + ' ';
  line += str8(strReal(sInd / 10, 4, 1)) + ' ';
  line += str8(strReal(totalPop / 100, 5, 1)) + ' ';
  if (full) {
    for (let shpI = fgt; shpI <= trn; shpI++) line += str8(strInt(totalShips[shpI], 6)) + ' ';
  } else {
    line += ' ----   ----   ----   ----   ----   ----   ----  ';
  }
  return lineStr(line);
}

/** `PROCEDURE GetMilitaryStatus(Emp: Empire; WorldID: IDNumber; var Line: LineStr)` — VAR Line is output only → returned. */
export function getMilitaryStatus(emp: Empire, worldID: IDNumber): string {
  const nameStr = adjustString(str16(objectName(emp, worldID, ShortFormat)), 8);

  // get data
  const sta = getStatus(worldID);
  const car = getCargo(worldID);
  const defns = getDefns(worldID);

  const empNameStr = adjustString(str16(empireName(sta)), 3);
  let line = nameStr + ' ' + empNameStr + ' ';

  if (emp === sta) {
    const shp = getShips(worldID);
    line += strInt(car[men], 5);
    line += strInt(car[nnj], 5);

    for (let b = fgt; b <= trn; b++) line += strInt(shp[b], 5);

    for (let c = LAM; c <= ion; c++) line += strInt(defns[c], 5);
  } else {
    const shp = getShipsKnown(emp, worldID);
    line += yesNo(car[men]) + yesNo(car[nnj]);

    for (let b = fgt; b <= trn; b++) line += yesNo(shp[b]);

    for (let c = LAM; c <= ion; c++) line += yesNo(defns[c]);
  }
  return lineStr(line);
}

/** `PROCEDURE GetFleetPositionStatus(Emp: Empire; ID: IDNumber; var Line: LineStr)` — VAR Line is output only → returned. */
export function getFleetPositionStatus(emp: Empire, idn: IDNumber): string {
  // The Pascal leaves these undefined when idn is neither a fleet nor a base.
  let location: XYCoord = Limbo;
  let destination: XYCoord = Limbo;
  let fltSta: FleetStatus = FReady;
  let fltEmp: Empire = Indep;

  switch (idn.objTyp) {
    case Flt: {
      const f = G.universe.fleet[idn.index];
      if (f !== null) { // PORT-GUARD: nil fleet pointer
        location = f.xy;
        destination = f.dest;
        fltSta = f.status;
        fltEmp = f.emp;
      }
      break;
    }
    case Base: {
      const b = G.universe.starbase[idn.index];
      location = b.xy;
      destination = b.dest;
      fltSta = b.status;
      fltEmp = b.emp;
      break;
    }
  }

  let posName: string;
  let desName: string;
  if (idn.objTyp === Flt) {
    posName = str16(getName(emp, loc(location, EmptyQuadrant), ShortFormat));
    desName = str16(getName(emp, loc(destination, EmptyQuadrant), ShortFormat));
  } else {
    posName = str16(getCoordName(location));
    desName = str16(getCoordName(destination));
  }

  posName = adjustString(posName, 8);
  desName = adjustString(desName, 8);

  const eda = estimatedDateOfArrival(idn);
  const range = estimatedRange(idn);

  const fltName = adjustString(str16(objectName(emp, idn, ShortFormat)), 8);

  let line: string;
  let staName: string;
  if (fltEmp === emp) {
    line = '     ' + fltName + '   ';
    line += posName + '   ';
    line += desName + '   ';

    if (fltSta === FInTrans) staName = 'In transit (' + String(eda) + ')';
    else staName = FltStatusName[fltSta];

    staName = adjustString(staName, 18);
    line += staName + '   ';

    line += strInt(range, 3);
    if (idn.objTyp === Flt && fleetNextStatement(idn) !== 0) line += '       (orders)';
  } else {
    line = adjustString(empireName(fltEmp), 3);
    line += '  ' + fltName + '   ';
    line += posName + '   ';
    // NOTE: `Player` here is the ENVIRON global (the current player), not the `Emp` parameter.
    if (fltSta === FReady && scouted(G.player, idn)) line += posName + '   ';
    else line += '(unknown)  ';

    if (scouted(G.player, idn)) staName = FltStatusName[fltSta];
    else staName = '(out of range)';

    staName = adjustString(staName, 18);
    line += staName + '      ';
  }
  return lineStr(line);
}

/** `PROCEDURE GetFleetStatusLine(Emp: Empire; ID: IDNumber; var Line: LineStr)` — VAR Line is output only → returned. */
export function getFleetStatusLine(emp: Empire, idn: IDNumber): string {
  const nameStr = adjustString(str16(objectName(emp, idn, ShortFormat)), 8);

  const sta = getStatus(idn);
  const shp = getShips(idn);
  const car = getCargo(idn);

  let line = nameStr;
  // NOTE: `Player` is the ENVIRON global (the current player), not the `Emp` parameter.
  if (sta === G.player) {
    for (let thgI = fgt; thgI <= trn; thgI++) line += strInt(shp[thgI], 5);
    for (let thgI = men; thgI <= tri; thgI++) line += strInt(car[thgI], 5);
  } else if (scouted(G.player, idn)) {
    for (let thgI = fgt; thgI <= trn; thgI++) line += yesNo(shp[thgI]);
    line += '  --   --   --   --   --   --   -- ';
  } else {
    line += ' (out of range)';
  }
  return lineStr(line);
}

/**
 * `PROCEDURE GetNewsLine(Player: Empire; Item: NewsRecordPtr; VAR Line: LineStr)` — the text of a news
 * item as read by player. `item` is a single news record (must not be null); VAR Line is output
 * only → returned. NOTE: for `Lack` items the original draws ONE random number (Rnd(1,5)) to vary
 * the wording, so calling this advances the RNG.
 */
export function getNewsLine(player: Empire, item: NewsRecord): string {
  const { head: headline, loc: newsLoc, p1: parm1, p2: parm2 } = getNewsItem(item);
  const locN = getName(player, newsLoc, LongFormat);
  // EmpN is a String16; it is left uninitialised by the Pascal when parm1 is not an empire.
  let empN = '';
  if (parm1 <= 8 && parm1 >= 0) empN = str16(empireName(parm1 as Empire));
  const parm1N = String(parm1);
  const parm2N = String(parm2);
  let deathN: string;
  if (parm1 < 100) deathN = String(parm1 * 10) + ' million';
  else deathN = strReal(parm1 / 100, 4, 1) + ' billion';

  const thgN = (thg: number): string => ThgN[thg] ?? ''; // PORT-GUARD: out-of-range parameter
  const lackArticle = (): string => {
    let verb = '';
    switch (rnd(1, 5)) {
      case 1: verb = ' needs more '; break;
      case 2: verb = ' lacks '; break;
      case 3: verb = ' has run out of '; break;
      case 4: verb = ' requires more '; break;
      case 5: verb = ' has used up all its '; break;
    }
    return locN + verb + thgN(parm1) + '.';
  };

  // The Pascal leaves Line untouched for a headline that is not listed; the port starts from ''.
  let line = '';
  switch (headline) {
    case Lack: line = lackArticle(); break;
    case DefLack: line = '* needs ' + thgN(parm1) + ' to build defenses.'; break;
    case IndLack: line = '* cannot build up its industry due to a lack of metals.'; break;
    case Starv: line = deathN + ' people have died of starvation on *.'; break;
    case NTech: line = '* has advanced to ' + TechN[parm1] + ' level technology.'; break;
    case RTech: line = '* has regressed to ' + TechN[parm1] + ' level technology.'; break;
    case ConsLack: line = lackArticle(); break;
    case ConsDone: line = 'Construction at * has been completed.'; break;
    case RebelW1: line = 'The people of * are dissatisfied with the empire.'; break;
    case RebelW2: line = 'Riots and demonstrations are widespread on *.'; break;
    case RebelW3: line = 'Some signs of organized rebellion detected on *.'; break;
    case RebelW4: line = 'Rebel forces on * are well organized and plan an attack.'; break;
    case Rebel: line = 'Rebel forces on * have succeeded in taking over.'; break;
    case URebel: line = 'Imperial troops ended a rebellion on *.  ' + parm1N + ' legions lost.'; break;
    case POk: line = 'Imperial probe has scouted *.'; break;
    case NCapTech: line = '* has developed ' + TechnologyName[parm1] + ' technology.'; break;
    case NCapLvl: line = '* has developed ' + TechN[parm1] + ' level technology.'; break;

    case BattleW1: line = '* was attacked by @.  Attack force destroyed.'; break;
    case BattleW2: line = '* was attacked by @.  Attack force retreated.'; break;
    case BattleL: line = '* has been conquered by the empire of @.'; break;
    case WAddict: line = 'The people of * are now addicted to ambrosia.'; break;
    case UAddict: line = '* is no longer addicted to ambrosia.'; break;
    case AddictDie: line = deathN + ' people have died on * of ambrosia withdrawal.'; break;
    case RiotsDie: line = deathN + ' people have died in large-scale riots on *.'; break;
    case IndDs: line = '   ' + parm1N + ' ' + IndusNames[parm2] + ' have been destroyed on *.'; break;
    case DInd: line = '* has declared independence.'; break;
    case Join: line = '* has joined the empire of @.'; break;
    case NewCap: line = '* has become the temporary capital of the empire.'; break;
    case EndEmp: line = 'The empire has been conquered.'; break;
    case NoFuel: line = '* is out of fuel.'; break;
    case FltDet: line = '@ fleet has been scanned near *.'; break;
    case MinesDm: line = '* suffered damage from @ SRM field.'; break;
    case MinesDs: line = '* was destroyed in @ SRM field.'; break;
    case Mines: line = '@ fleet damaged in SRM field at *.'; break;
    case ConDs: line = '@ has attacked and destroyed construction at *.'; break;
    case GteDs: line = 'Stargate at * has been destroyed by @.'; break;
    case LAMDm: line = '* was damaged by @ LAMs.'; break;
    case LAMDs: line = '* has been destroyed by a @ LAM attack.'; break;
    case LAMDef: line = '* has been hit by @ LAMs.'; break;
    case DestDetail: line = '   ' + parm1N + ' ' + ThingNames[parm2] + ' destroyed.'; break;
    case TrnsShp: line = '* has received the following resources from @:'; break;
    case Trns2: line = '   ' + parm1N + ' ' + ThingNames[parm2]; break;
    case NSellTech: line = '@ has given the empire ' + TechnologyName[parm2] + ' technology.'; break;
    case GInd: line = '@ has granted this empire the rights to *.'; break;
    case NewPlEmp: line = 'The empire of @ has been formed on *.'; break;
    case PCap: line = 'Enemy probe from @ destroyed at *.'; break;
    case PDest: line = 'Lost contact with probe at *.'; break;
    case MessR: line = 'Message received from @.'; break;
    case MessI: line = '* has intercepted a message from @.'; break;
    case ConDsUNK: line = 'Construction at * has been destroyed by unknown force.'; break;
    case GteDsUNK: line = 'Unknown forces have destroyed stargate at *.'; break;
    case BattleW2UNK: line = '* has been attacked by unknown forces.'; break;
    case BattleLUNK: line = 'Lost contact with *.  Presume destroyed.'; break;
    case HLPopKill: line = 'Native alien life-forms have killed ' + deathN + ' on *.'; break;
    case HLMenKill: line = 'Aliens on * attack.  Casualties: ' + parm1N + ' men, ' + parm2N + ' ninja.'; break;
    case HLJoin: line = parm1N + ' alien legions have joined imperial forces on *.'; break;
    case BseFuel: line = '* is out of trillum.'; break;
    case BseBlocked: line = '* blocked in transit.'; break;
    case SRMClear: line = 'SRMs at * have been cleared by @.'; break;
    case OrdersSRMClear: line = '* sweeped SRMs as ordered.'; break;
    case OrdersNoSRMs: line = 'SRM sweep by * failed - no SRMs found.'; break;
    case OrdersNoSSP: line = 'SRM sweep by * failed - not enough starships.'; break;
    case FltBlocked: line = '* blocked by dense nebula.'; break;
    case NebGate: line = '* unable to gate to inpenetrable nebula.'; break;
    case BseSD: line = '@ has destroyed *.'; break;
    case FltSD: line = '* destroyed by explosion.'; break;
    case WHolo: line = 'Population centers on * have been bombarded by @.'; break;
    case DthHolo: line = '   ' + deathN + ' people were killed in the attack.'; break;
    case Disrupt: line = '* has been stopped by @ disrupter.'; break;
    case NoTriRes: line = 'All trillum deposits on * have been exhausted.'; break;
    case TriResWarn1: line = 'Trillum deposits on * are nearly depleted.'; break;
    case TriResWarn2: line = 'Trillum deposits on * are very low.'; break;
    case MilitRev: line = 'Demonstrations on * call for removal of imperial troops.'; break;
    case RevControl: line = 'Imperial troops on * disband angry rioters.'; break;
    case GLBDest: line = '@ has attacked * (' + empireName(parm2 as Empire) + '). Attack Failed.'; break;
    case GLBConq: line = '@ has conquered * (' + empireName(parm2 as Empire) + ').'; break;
    case GLBCapConq: line = '@ has attacked and conquered the ' + empireName(parm2 as Empire) + ' capital.'; break;
    case GLBLAMStrk: line = '@ has hit * (' + empireName(parm2 as Empire) + ') with LAMs.'; break;
    case GLBRev: line = '* has declared independence from @.'; break;
    case OutProbe: line = '* has been scouted by outpost scanners.'; break;
    case TerChaos: line = 'Terraforming on * catastrophically failed.'; break;
    case TerSuccess: line = 'Terraforming on * has been completed successfully.'; break;
  }

  line = stringReplace(line, '*', locN);
  line = stringReplace(line, '@', empN);
  // PASCAL-BUG: Line is a LineStr (80 characters) but StringReplace writes it as a 255-character
  // STRING, so a long news line overruns the caller's buffer instead of being cut at 80. The
  // port returns the full text.
  return line;
}

/* ------------------------------------------------- MISCELLANEOUS procedures */

/** `FUNCTION InRangeOfStarbase(Emp: Empire; ObjXY: XYCoord): Boolean` — within 5 sectors of one of emp's bases that is not an industrial complex. */
function inRangeOfStarbase(emp: Empire, objXY: XYCoord): boolean {
  let result = false;

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const baseID = id(Base, i);
      const baseXY = getCoord(baseID);
      if (distance(baseXY, objXY) < 6) {
        if (getBaseType(baseID) !== cmp) result = true;
      }
    }
  }
  return result;
}

/** `FUNCTION InRangeOfPlanet(Emp: Empire; FTyp: FleetTypes; ObjXY: XYCoord): Boolean` */
function inRangeOfPlanet(emp: Empire, fTyp: FleetTypes, objXY: XYCoord): boolean {
  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const baseXY = getCoord(id(Pln, i));
      if (
        distance(baseXY, objXY) <= 5 &&
        !(fTyp === HKFleet || fTyp === Penetrator) &&
        getNebula(objXY) === NoNeb
      ) {
        return true;
      }
    }
  }
  return false;
}

/** `PROCEDURE DetermineIfScouted(Emp: Empire; Obj: IDNumber)` — draws ONE random number (Rnd(1,2)) when obj is not known by emp. */
function determineIfScouted(emp: Empire, obj: IDNumber): void {
  const objXY = getCoord(obj);
  if (known(emp, obj)) {
    if (!scouted(emp, obj)) {
      const capID = getCapital(emp);
      const capXY = getCoord(capID);
      if (getStatus(obj) === emp) scoutObject(emp, obj);
      else if (distance(capXY, objXY) < 6) scoutObject(emp, obj);
      else if (inRangeOfStarbase(emp, objXY)) scoutObject(emp, obj);
    }
  } else {
    // i.e. unknown
    if (rnd(1, 2) === 1 && inRangeOfStarbase(emp, objXY)) {
      addNews(emp, OutProbe, loc(Limbo, obj), 0, 0, 0);
      scoutObject(emp, obj);
    }
  }
}


/**
 * `PROCEDURE DestroyEmpire(Emp: Empire)` — deletes an empire: worlds and bases become independent,
 * fleets are aborted/destroyed, news and names erased, NPE data cleaned up, inUse := false.
 */
export function destroyEmpire(emp: Empire): void {
  // All worlds are independent
  for (let i = 1; i <= G.noOfPlanets; i++) {
    const pID = id(Pln, i);
    if (getStatus(pID) === emp) {
      setStatus(pID, Indep);
      setType(pID, IndTyp);
      initializeISSP(pID);
    }
  }

  // All starbases are independent
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) setStatus(id(Base, i), Indep);
  }

  // Abort all fleets
  const setOfFleets = inter(G.setOfFleetsOf[emp], G.setOfActiveFleets);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (setOfFleets.has(i)) {
      const fID = id(Flt, i);
      const fXY = getCoord(fID);
      const ground = getObject(fXY);
      if (!sameID(ground, EmptyQuadrant)) abortFleet(fID, ground, true);
      destroyFleet(fID);
    }
  }

  eraseNews(emp);
  deleteAllNames(emp);
  if (!empirePlayer(emp)) cleanUpNPE(emp);

  G.universe.empireData[emp].inUse = false;
}

/**
 * `PROCEDURE ProbeScout(Emp: Empire; XY: XYCoord)` — like scout, but the probe may be destroyed by
 * a defended world (draws random numbers; sends PDest/PCap/POk news).
 */
export function probeScout(emp: Empire, xyc: XYCoord): void {
  if (!sameXY(xyc, Limbo)) {
    for (let dir = NoDir; dir <= Nw; dir++) {
      const x = xyc.x + DirX[dir];
      const y = xyc.y + DirY[dir];
      if (inGalaxy(x, y)) {
        const tempLoc = xy(x, y);
        const obj = getObject(tempLoc);
        const otherEmp = getStatus(obj);

        if (!scouted(emp, obj) && obj.objTyp !== Void) {
          const newsLoc = loc(Limbo, obj);
          const cargo = getCargo(obj);
          const chanceToDestroy = iSqrt(cargo[men]);
          if (otherEmp !== Indep && rnd(1, 100) < chanceToDestroy) {
            // ASSERT: Probe is destroyed
            addNews(emp, PDest, newsLoc, 0, 0, 0);
            addNews(otherEmp, PCap, newsLoc, emp, 0, 0);
            return;
          }

          // send news to empire
          if (!known(emp, obj) && otherEmp !== emp) addNews(emp, POk, newsLoc, 0, 0, 0);

          scoutObject(emp, obj);
        }

        if (getNebula(tempLoc) === DarkNebula) return;
      }
    }
  }
}

/** `PROCEDURE UpdateProbes(Emp: Empire)` — every probe in transit scouts its destination and becomes ready. */
export function updateProbes(emp: Empire): void {
  for (let i = 1; i <= NoOfProbesPerEmpire; i++) {
    const p = G.universe.empireData[emp].probe[i];
    if (p.status === PInTrans) {
      probeScout(emp, p.dest);
      p.status = PReady;
    }
  }
}

/** `PROCEDURE ProbesReturn(Emp: Empire)` — probes at their destination become ready again. */
export function probesReturn(emp: Empire): void {
  for (let i = 1; i <= NoOfProbesPerEmpire; i++) {
    const p = G.universe.empireData[emp].probe[i];
    if (p.status === PAtDest) p.status = PReady;
  }
}

/**
 * `PROCEDURE GetEmpireStatus(Emp: Empire; VAR Planets: Word; VAR TotalPop: LongInt; VAR SInd: Word;
 *  VAR TotalShips: TotalShipArray)` — vital statistics of an empire.
 * All four VARs are outputs → returned as an object:
 *   planets    number of planets + starbases,
 *   totalPop   population (10 millions),
 *   sInd       ship yard industry (Round'ed),
 *   totalShips NEW array indexed by ship type (fgt..trn), planets + bases + active fleets.
 */
export function getEmpireStatus(emp: Empire): {
  planets: number;
  totalPop: number;
  sInd: number;
  totalShips: TotalShipArray;
} {
  let planets = 0;
  let totalPop = 0;
  let shipInd = 0;
  const totalShips: TotalShipArray = newResArray();

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[emp].has(i)) {
      const p = G.universe.planet[i];
      planets++;
      totalPop += p.pop;
      const ip = ((TechAdj2[p.tech] / 100) * ((p.eff + 250) / 100)) / K6;
      for (let indI = SYGInd; indI <= SYTInd; indI++) shipInd = shipInd + ip * sqr(p.indus[indI] + K4);
      for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] = totalShips[shpI] + p.ships[shpI];
    }
  }

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[emp].has(i)) {
      const b = G.universe.starbase[i];
      planets++;
      totalPop += b.pop;
      for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] = totalShips[shpI] + b.ships[shpI];
      if (b.sTyp === cmp) {
        const ip = ((TechAdj2[b.tech] / 100) * ((b.eff + 250) / 100)) / K6;
        for (let indI = SYGInd; indI <= SYTInd; indI++) shipInd = shipInd + ip * sqr(b.indus[indI] + K4);
      }
    }
  }

  const activeEmpireFleets = inter(G.setOfFleetsOf[emp], G.setOfActiveFleets);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (activeEmpireFleets.has(i)) {
      const f = G.universe.fleet[i];
      if (f === null) continue; // PORT-GUARD: nil fleet pointer
      for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] = totalShips[shpI] + f.ships[shpI];
    }
  }

  return { planets, totalPop, sInd: round(shipInd), totalShips };
}

/**
 * `PROCEDURE GetNearestWorlds(XY: XYCoord; N: Integer; SetToConsider: PlanetSet; VAR NearWorld: IDPtr)`
 * — up to n planets of `setToConsider`, nearest to xyc first (a planet AT xyc comes first; ties in
 * ascending planet index, exactly the order a Pascal traversal from NearWorld would visit).
 * VAR NearWorld: the Pascal APPENDS to a list the caller must have initialised to nil (the only
 * caller does) → treated as output only and returned as a NEW array. `setToConsider` is not modified.
 */
export function getNearestWorlds(xyc: XYCoord, n: number, setToConsider: PlanetSet): IDNumber[] {
  const nearWorld: IDNumber[] = [];
  const bucket: IDNumber[][] = [];
  for (let i = 0; i <= G.sizeOfGalaxy; i++) bucket.push([]);

  // sort all planets into buckets by distance
  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (setToConsider.has(i)) {
      const plnID = id(Pln, i);
      const plnXY = getCoord(plnID);
      const dist = distance(plnXY, xyc);
      if (dist <= G.sizeOfGalaxy) addIDCell(bucket[dist], plnID);
    }
  }

  // merge all buckets into NearWorld and dispose of Bucket array.
  let noSoFar = 0;
  for (let i = 0; i <= G.sizeOfGalaxy; i++) {
    const b = bucket[i];
    let next = 0;
    while (next < b.length && noSoFar < n) {
      addIDCell(nearWorld, b[next]);
      next++;
      noSoFar++;
    }

    disposeIDList(b);
  }
  return nearWorld;
}

/**
 * `PROCEDURE GetOptimumIndus(Obj: IDNumber; VAR Indus: IndusArray)` — the industry levels the world
 * would have at its optimum distribution. VAR Indus is output only (all of BioInd..TriInd are
 * written) → returned as a NEW array indexed by IndusTypes.
 */
export function getOptimumIndus(obj: IDNumber): IndusArray {
  const indusDist = getIndustrialDistribution(obj);
  const pop = getPopulation(obj);
  const cls = getClass(obj);
  const tech = getTech(obj);
  const special = getSpecial(obj);

  let tip = totalProd(pop, tech);
  if (special.has(AmbAddict)) tip = round(tip * AmbrosiaAdj);

  const indus: IndusArray = newIndusArray();
  for (let indI = BioInd; indI <= TriInd; indI++) {
    indus[indI] = round(tip * (indusDist[indI] / 100) * (ClassIndAdj[cls][indI] / 100));
  }
  return indus;
}
