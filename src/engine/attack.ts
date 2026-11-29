/**
 * Combat resolution shared by player attacks and NPE attacks.
 *
 * Translated from ATTACK.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G } from './state';
import { div, greaterInt, intLmt, lesserInt, random, rnd, round, setOf, sqr, tbl, trunc } from './int';
import {
  AttackTypes, CargoArray, DefnsArray, Empire, IDNumber, Index, IndusArray, Location, ObjectTypes, PlanetSet,
  Population, Resources, ResourceTypes, ShellPos, ShipArray, ShipTypes, TechLevel,
  DpSpc, HiOrb, Orbit, SbOrb, Grnd, NoOfTechnologyTypes, NoRes, PreTchLvl, Void, newResArray,
  LAM, def, GDM, ion, fgt, hkr, jmp, jtn, pen, ssp, trn, men, nnj, cmm,
  Pln, Base, Flt, Con, Gate, Indep, HKFleet,
  AtomicLvl, PreWrpLvl, WrpTchLvl, JmpTchLvl, StrTchLvl,
  AmbCls, BioInd, TriInd,
  BseTyp, BseSTyp, CapTyp, IndTyp, JmpTyp, JmpSTyp, StrTyp, StrSTyp,
  EmptyQuadrant, Limbo, id, loc, newIndusArray,
} from './types';
import {
  CargoSpace, CombatTable, ProtecNeeded, ProtecOffered, ShipValue, TechDev, TrnAdj, WeapEff,
} from './datacnst';
import { distance, fleetCargoSpace, fuelCapacity, militaryPower, noShips, sameID, thgLmt } from './misc';
import {
  centralizedCapital, changeRevIndex, changeTotalRevIndex, empirePlayer, getBaseType, getCapital, getCargo,
  getClass, getCoord, getDefenseSettings, getDefns, getEfficiency, getEmpireTechnology, getFleetFuel, getIndus,
  getPopulation, getRevIndex, getShips, getStatus, getTech, getType, putCargo, putDefns, putIndus, putShips,
  scouted, setCapital, setEfficiency, setEmpireTechnology, setFleetFuel, setPopulation, setStatus, setTech,
  setType, typeOfFleet,
} from './primintr';
import { balanceFleet, destroyConstruction, destroyEmpire, destroyStargate, scout } from './intrface';
import {
  addGlobalNews, addNews,
  BattleL, BattleLUNK, BattleW1, BattleW2, BattleW2UNK, ConDs, ConDsUNK, DestDetail, DInd, DthHolo,
  GLBCapConq, GLBConq, GLBDest, GLBLAMStrk, GteDs, GteDsUNK, IndDs, Join, LAMDef, LAMDm, LAMDs, NewCap, WHolo,
} from './news';
import { abortFleet, destroyFleet, fleetNameDestruction } from './fleet';

/* ---------------------------------------------------------------- constants */

export const MaxNoOfGroups = 9;

/* -------------------------------------------------------------------- enums */

export enum AttackIntentionTypes {
  NoAIT,
  /** conquer world */
  ConquerAIT,
  /** destroy transports */
  DestTrnAIT,
  /** capture transports */
  CaptTrnAIT,
}
export const { NoAIT, ConquerAIT, DestTrnAIT, CaptTrnAIT } = AttackIntentionTypes;

export enum AttackResultTypes { NoART, AttDestroyedART, AttRetreatsART, DefConqueredART, DefCapturedART }
export const { NoART, AttDestroyedART, AttRetreatsART, DefConqueredART, DefCapturedART } = AttackResultTypes;

export enum HoloResultTypes { NoHRT, WorldSurrendersHRT, WorldDestroyedHRT }
export const { NoHRT, WorldSurrendersHRT, WorldDestroyedHRT } = HoloResultTypes;

export enum GroupStatus { GReady, GAdvc, GRtrt, GDst }
export const { GReady, GAdvc, GRtrt, GDst } = GroupStatus;

/* -------------------------------------------------------------------- types */

/**
 * ARRAY [AttackTypes] OF Resources. Indexed by TechnologyTypes ordinal; valid
 * range NoRes..nnj. Same physical shape as ShipArray (`newResArray()`,
 * length NoOfTechnologyTypes), so ship/defense/cargo arrays index identically.
 */
export type AttackArray = number[];

/**
 * ARRAY [1..MaxNoOfGroups] OF AttackArray (index 0 unused but present).
 * The enemy targetting array: for each attacking group, how many enemy units
 * of each AttackType are attacking that group.
 */
export type TargetArray = AttackArray[];

export interface CombatDataRecord {
  dTyp: ObjectTypes;
  dTech: TechLevel;
  aShipAdj: number;
  dShipAdj: number;
  dGrndAdj: number;
  maxGDM: number;
  revIndex: Index;
}

export interface GroupRecord {
  typ: AttackTypes;
  num: Resources;
  trg: AttackTypes;
  pos: ShellPos;
  sta: GroupStatus;
  /** no of Ground Assault Troops */
  gat: Resources;
  /** type of Ground Assault Troops */
  gatTyp: AttackTypes;
  /** temporary storage for transport type */
  trnTyp: ShipTypes;
  /** misc. flag */
  flg: boolean;
}

/** ARRAY [1..MaxNoOfGroups] OF GroupRecord (index 0 unused but present). */
export type GroupArray = GroupRecord[];
/** ARRAY [1..MaxNoOfGroups] OF Resources (index 0 unused but present). */
export type DestArray = number[];
/** SET OF 1..MaxNoOfGroups */
export type GroupSet = Set<number>;

/** ARRAY [ShellPos] OF AttackArray: en[pos][attackType]. */
export type EnemyArray = AttackArray[];

/** ARRAY [AttackTypes, 0..MaxNoOfGroups] OF Resources: details[attackType][group]. */
export type DetailArray = number[][];

/**
 * Military power of different weapons (for surrender algorithm); values are
 * from 1 to 100. Indexed by AttackTypes (NoRes..nnj).
 */
export const CombatPower: number[] = tbl(NoRes,
  // None LAM def GDM ion fgt hkr jmp jtn pen str trn men nnj
  [0, 80, 75, 20, 65, 2, 15, 10, 1, 20, 100, 1, 20, 100]);

/* --------------------------------------------------------- zero constructors */

/** A zeroed AttackArray (Pascal FillChar(a,SizeOf(a),0)). */
export function newAttackArray(): AttackArray {
  return newResArray();
}

export function newCombatDataRecord(): CombatDataRecord {
  return { dTyp: Void, dTech: PreTchLvl, aShipAdj: 0, dShipAdj: 0, dGrndAdj: 0, maxGDM: 0, revIndex: 0 };
}

export function newGroupRecord(): GroupRecord {
  return { typ: NoRes, num: 0, trg: NoRes, pos: DpSpc, sta: GReady, gat: 0, gatTyp: NoRes, trnTyp: NoRes, flg: false };
}

/** A zeroed GroupArray: indices 0..MaxNoOfGroups, each a distinct zero GroupRecord. */
export function newGroupArray(): GroupArray {
  const a: GroupArray = [];
  for (let i = 0; i <= MaxNoOfGroups; i++) a.push(newGroupRecord());
  return a;
}

/** A zeroed TargetArray: indices 0..MaxNoOfGroups. */
export function newTargetArray(): TargetArray {
  const a: TargetArray = [];
  for (let i = 0; i <= MaxNoOfGroups; i++) a.push(newAttackArray());
  return a;
}

/** A zeroed DestArray: indices 0..MaxNoOfGroups. */
export function newDestArray(): DestArray {
  return new Array<number>(MaxNoOfGroups + 1).fill(0);
}

/** A zeroed EnemyArray: en[DpSpc..Grnd][attackType]. */
export function newEnemyArray(): EnemyArray {
  const a: EnemyArray = [];
  for (let p = DpSpc; p <= Grnd; p++) a.push(newAttackArray());
  return a;
}

/** A zeroed DetailArray: details[attackType][0..MaxNoOfGroups]. */
export function newDetailArray(): DetailArray {
  const a: DetailArray = [];
  for (let t = 0; t < NoOfTechnologyTypes; t++) a.push(new Array<number>(MaxNoOfGroups + 1).fill(0));
  return a;
}

/* ------------------------------------------------- implementation constants */

/**
 * CombatTechAdj: ARRAY [TechLevel,TechLevel] OF Integer, [Attacker][Defender].
 * Adjustment of destructive power of AttTech vs DefTech. 100 means no
 * adjustment. >100 means defender at disadvantage. <100 means attacker at
 * disadvantage.
 */
const CombatTechAdj: number[][] = [
  // Defender:
  // pt    p   pa    a   pw    w    j    b    s   pg    g      Attacker:
  [100, 90, 50, 25, 10, 5, 3, 1, 1, 1, 1], // pt
  [120, 100, 80, 40, 25, 10, 5, 3, 1, 1, 1], // p
  [150, 110, 100, 60, 40, 25, 10, 5, 3, 1, 1], // pa
  [160, 140, 130, 100, 60, 40, 30, 20, 10, 5, 3], // a
  [200, 170, 145, 120, 100, 90, 85, 75, 70, 55, 45], // pw
  [250, 200, 175, 140, 110, 100, 95, 90, 85, 70, 55], // w
  [280, 210, 190, 175, 115, 110, 100, 97, 93, 80, 70], // j
  [320, 250, 210, 195, 120, 115, 105, 100, 95, 90, 80], // b
  [360, 320, 280, 220, 125, 120, 115, 110, 100, 97, 90], // s
  [500, 400, 300, 250, 130, 125, 120, 115, 110, 100, 95], // pg
  [530, 415, 310, 260, 135, 130, 125, 120, 115, 110, 100], // g
];

/** ARRAY [WorldClass] OF Integer */
const CombatClassAdj: number[] = tbl(AmbCls, [
  100, // AmbCls
  100, // ArdCls
  100, // ArtCls
  50, // BarCls
  100, // ClsJ
  100, // ClsK
  100, // ClsL
  100, // ClsM
  140, // DrtCls
  100, // EthCls
  140, // FstCls
  50, // GsGCls
  100, // HLfCls
  160, // IceCls
  150, // JngCls
  80, // OcnCls
  100, // ParCls
  60, // PsnCls
  100, // RnsCls
  130, // UndCls
  100, // TerCls
  120, // VlcCls
]);

/** ARRAY [StarbaseTypes] OF Integer */
const CombatBaseAdj: number[] = tbl(cmm, [150, 250, 100, 125]);

/** No of GDMs launched at one time per tech level. ARRAY [TechLevel] OF Resources */
const GDMLaunch: number[] =
  // pt  p pa   a   pw    w     j     b     s    pg     g
  [0, 0, 0, 20, 217, 662, 1013, 1261, 2163, 2644, 2759];

/** No of GDMs killed on approach by ships (per 10 ships). ARRAY [ShipTypes] OF Integer */
const GDMKill: number[] = tbl(fgt,
  // fgt hkr jmp jtn pen ssp trn
  [0, 3, 2, 1, 15, 20, 0]);

/** ARRAY [0..MaxNoOfGroups] OF Integer */
type PriorityTable1 = number[];
/** ARRAY [0..MaxNoOfGroups,AttackTypes] OF Integer */
type PriorityTable2 = number[][];

/* --------------------------------------------------------------- procedures */

/**
 * Pascal: PROCEDURE AdvanceGroups(NoOfGroups: Word; VAR Gp: GroupArray);
 *
 * Moves every advancing group one shell down and every retreating group one
 * shell up; transports reaching the ground turn into their ground troops.
 * `gp` is mutated in place.
 */
export function advanceGroups(noOfGroups: number, gp: GroupArray): void {
  for (let i = 1; i <= noOfGroups; i++) {
    const g = gp[i];
    if (g.sta === GAdvc) {
      g.pos = g.pos + 1;
      g.sta = GReady;
      if (g.pos === Grnd) {
        if (g.gat !== 0) {
          // if GATs in group, begin combat
          const temp = g.num;
          g.num = g.gat;
          g.gat = temp;
          g.trnTyp = g.typ;
          g.typ = g.gatTyp;
          g.trg = men;
        }
      }
    } else if (g.sta === GRtrt) {
      g.pos = g.pos - 1;
      g.sta = GReady;
    }
  }
}

/**
 * Pascal: FUNCTION AllGroupsDestroyed(NoOfGroups: Byte; VAR Gp: GroupArray): Boolean;
 *
 * True if every group 1..noOfGroups has sta = GDst. `gp` is input only.
 */
export function allGroupsDestroyed(noOfGroups: number, gp: GroupArray): boolean {
  let i = noOfGroups;
  while (i > 0 && gp[i].sta === GDst) i--;
  return i === 0;
}

/**
 * Pascal: FUNCTION EnemySurrenders(NoOfGroups: Byte; VAR Gp: GroupArray; VAR En: EnemyArray;
 *                                  VAR Casualties,Killed: AttackArray;
 *                                  CombatData: CombatDataRecord): Boolean;
 *
 * The surrender algorithm. All parameters are inputs (VAR only for speed);
 * nothing is modified.
 */
export function enemySurrenders(
  noOfGroups: number,
  gp: GroupArray,
  en: EnemyArray,
  casualties: AttackArray,
  killed: AttackArray,
  combatData: CombatDataRecord,
): boolean {
  /* GetForces (nested procedure; writes the enclosing variables) */
  let plGAT = 0; // attacking troops
  let plShPow = 0; // attacking forces
  let enMen = 0; // defending men
  let enShPow = 0; // defending forces
  let atShPow = 0; // defending forces (not counting transports)
  let attKilled = 0;
  let defKilled = 0;
  let attA: number;
  let defA: number;

  for (let i = 1; i <= noOfGroups; i++) {
    const g = gp[i];
    if (g.sta !== GDst) {
      if (g.typ === nnj) plGAT = plGAT + 5.0 * g.num;
      else if (g.typ === men) plGAT = plGAT + g.num;
      else if (g.typ === trn) plGAT = plGAT + g.num / 5;
      else if (g.typ === jtn) plGAT = plGAT + g.num / 2;
      else plShPow = plShPow + CombatPower[g.typ] * (g.num / 100);
    }
  }

  plGAT = (plGAT * combatData.aShipAdj) / 100;
  plShPow = (plShPow * combatData.aShipAdj) / 100;

  for (let posI = DpSpc; posI <= Grnd; posI++) {
    for (let shpI = LAM; shpI <= trn; shpI++) {
      const temp = CombatPower[shpI] * (en[posI][shpI] / 100);
      enShPow = enShPow + temp;
      // ShpI IN [LAM..jmp,pen,ssp,men,nnj]
      if ((shpI >= LAM && shpI <= jmp) || shpI === pen || shpI === ssp || shpI === men || shpI === nnj) {
        atShPow = atShPow + temp;
      }
    }
  }
  enMen = en[Grnd][men] + 5.0 * en[Grnd][nnj];

  enMen = (enMen * combatData.dGrndAdj) / 100;
  enShPow = (enShPow * combatData.dShipAdj) / 100;

  for (let shpI = LAM; shpI <= trn; shpI++) {
    attKilled = attKilled + (CombatPower[shpI] / 100) * casualties[shpI];
    defKilled = defKilled + (CombatPower[shpI] / 100) * killed[shpI];
  }

  if (plShPow > 0) attA = attKilled / plShPow;
  else attA = 0;

  if (enShPow > 0) defA = defKilled / enShPow;
  else defA = 0;

  /* EnemySurrenders: MAIN PROCEDURE */
  const dTech = combatData.dTech;
  if (combatData.dTyp === Flt) {
    if (defA > attA * 2 && enShPow < plShPow / 3) return true;
    else if (defA > 0 && attA === 0 && plShPow > atShPow) return true;
    else if (enShPow === 0) return true;
    else return false;
  } else {
    if (combatData.revIndex > 70 && plGAT > enMen && plShPow > atShPow) return true;
    else if (enMen === 0 && plGAT > 0) return true;
    else if (
      atShPow < plShPow / 2 &&
      enMen < plGAT / 2 &&
      defA > attA &&
      dTech >= AtomicLvl && dTech <= WrpTchLvl
    ) return true;
    else if (enMen < plGAT / 4 && dTech >= AtomicLvl && dTech <= WrpTchLvl) return true;
    else if (defA > attA * 2 && enMen < plGAT / 2 && dTech >= WrpTchLvl && dTech <= JmpTchLvl) return true;
    else return false;
  }
}

/**
 * Pascal: PROCEDURE CalculateCombatData(Attacker: Empire; FltID,TargetID: IDNumber;
 *                                       VAR CombatData: CombatDataRecord);
 *
 * Works out the tech/terrain adjustments for an attack by `attacker` on
 * `targetID`. `fltID` is unused by the body but kept.
 * VAR mapping: CombatData is output only (every field is assigned) → returned
 * as a fresh record.
 */
export function calculateCombatData(attacker: Empire, fltID: IDNumber, targetID: IDNumber): CombatDataRecord {
  void fltID;
  const combatData = newCombatDataRecord();
  combatData.dTyp = targetID.objTyp;

  const capID = getCapital(attacker);
  const aTech: TechLevel = getTech(capID);
  if (combatData.dTyp === Flt) combatData.dTech = getEmpireTechnology(getStatus(targetID)).tech;
  else combatData.dTech = getTech(targetID);

  // adjust for tech level
  combatData.aShipAdj = CombatTechAdj[aTech][combatData.dTech];
  combatData.dShipAdj = CombatTechAdj[combatData.dTech][aTech];
  combatData.dGrndAdj = combatData.dShipAdj;

  // adjust for class and base
  if (combatData.dTyp === Base) {
    combatData.dGrndAdj = round((combatData.dGrndAdj / 100) * CombatBaseAdj[getBaseType(targetID)]);
  } else if (combatData.dTyp === Flt) {
    combatData.dGrndAdj = 0;
  } else {
    combatData.dGrndAdj = round((combatData.dGrndAdj / 100) * CombatClassAdj[getClass(targetID)]);
  }

  combatData.maxGDM = GDMLaunch[combatData.dTech];

  if (combatData.dTyp === Pln) combatData.revIndex = getRevIndex(targetID);
  else combatData.revIndex = 0;

  return combatData;
}

// Pascal PROCEDURE AttackFleet(FltID,Target; Intention; VAR AttDest,DefDest; VAR Result) has an
// empty body and no caller: not ported.

/** GetConflict: returns the set of all (non-destroyed) groups in the orbit `curPos`. */
function getConflict(curPos: ShellPos, noOfGroups: number, gp: GroupArray): GroupSet {
  const attackingGroups: GroupSet = new Set<number>();
  for (let i = 1; i <= noOfGroups; i++) {
    if (gp[i].pos === curPos && gp[i].sta !== GDst) attackingGroups.add(i);
  }
  return attackingGroups;
}

/** TotalProtection: a value representing the total protection offered by the fleet. */
function totalProtection(noOfGroups: number, gp: GroupArray, attackingGroups: GroupSet): number {
  let temp = 0;
  for (let i = 1; i <= noOfGroups; i++) {
    if (attackingGroups.has(i)) {
      const g = gp[i];
      if (g.trg !== NoRes && g.typ !== men && g.typ !== nnj) {
        temp = temp + ProtecOffered[g.typ] * (g.num / 1);
      }
    }
  }
  return temp;
}

/**
 * ShipsDestroyed:
 * Given `numberAttacking` ships of type `attacker` all attacking ships of type
 * `defender`, returns the number of ships that the attacker destroyed. `adj`
 * is the DEFENDER adjustment for tech levels and terrain. The greater the adj,
 * the less effective the attack will be. Always draws exactly one Rnd(1,100).
 */
function shipsDestroyed(numberAttacking: Resources, attacker: AttackTypes, defender: AttackTypes, adj: number): Resources {
  // calculate standard combat resolution
  let temp = numberAttacking * (CombatTable[attacker][defender] / 100);

  // adjust for tech level, etc
  if (adj === 0) adj = 1;
  temp = 100 * (temp / adj);

  let temp3 = trunc(intLmt(temp));
  let temp2 = (temp - temp3) * 100; // get remainder

  if (temp2 > 100) temp2 = 0; // if temp3 is already max then don't add

  if (rnd(1, 100) < temp2) temp3 = temp3 + 1;

  return thgLmt(temp3);
}

/**
 * GetTargetArray: initializes the enemy targetting array. On entry,
 * attackingGroups is the set of groups attacking, and `en` is an array of
 * enemy ships in range to attack.
 *
 * VAR mapping: Targ is output only (FillChar'd first) → returned. `en` and
 * `killed` are mutated in place (LAMs and GDMs expended).
 */
function getTargetArray(
  curPos: ShellPos,
  noOfGroups: number,
  gp: GroupArray,
  attackingGroups: GroupSet,
  en: EnemyArray,
  killed: AttackArray,
  combatData: CombatDataRecord,
): TargetArray {
  const targ: TargetArray = newTargetArray();
  const priority1: PriorityTable1 = new Array<number>(MaxNoOfGroups + 1).fill(0);
  const priority2: PriorityTable2 = [];
  for (let i = 0; i <= MaxNoOfGroups; i++) priority2.push(newAttackArray());

  /*
   * BuildPriority1:
   * Creates a table with an entry for each group indicating how important it
   * is to attack it. The more powerful a group, the higher the entry in the
   * table. Also, because transports must be stopped before they reach the
   * ground, transport groups are given a higher priority if they are
   * approaching the surface.
   */
  {
    const cover = totalProtection(noOfGroups, gp, attackingGroups);
    let total = 0;

    for (let i = 1; i <= noOfGroups; i++) {
      if (attackingGroups.has(i)) {
        const g = gp[i];
        priority1[i] = round((ShipValue[g.typ] / 1000) * g.num) + 1;

        // adjust for transports
        if ((g.typ === trn || g.typ === jtn) && combatData.dTyp !== Flt) {
          priority1[i] = intLmt(priority1[i] * (1.0 + g.pos));
        } else if (g.typ === ssp) {
          // adjust for starships
          priority1[i] = intLmt(priority1[i] * (16.0 - 2 * g.pos));
        }

        // adjust for defended groups
        if (g.trg === NoRes && g.typ !== men && g.typ !== nnj) {
          let perCentCover: number;
          if (g.num === 0) {
            // PORT-GUARD: the Pascal divides by Num (runtime error 200 for an empty group); here an
            // empty group would give NaN (0/0) and poison every priority. Treat as fully covered.
            perCentCover = 100;
          } else {
            perCentCover = intLmt((cover / g.num / ProtecNeeded[g.typ]) * 100);
          }
          if (perCentCover > 100) perCentCover = 100;

          priority1[i] = round(priority1[i] * (1 - perCentCover / 100));
        }

        // adjust for hkr groups (cloaked until they attack)
        if (g.trg === NoRes && g.typ === hkr && g.flg === false) priority1[i] = 0;

        total = total + priority1[i];
      }
    }

    // scale priority table 1; avoid division by zero
    if (total === 0) total = 1;

    for (let i = 1; i <= noOfGroups; i++) priority1[i] = round((priority1[i] / total) * 1000);
  }

  /*
   * BuildPriority2:
   * Since some ships are more effective than others in combat, this constructs
   * a 2D matrix of groups vs AttackTypes so that each entry is a scaled
   * representation of how important it is for the given attack type to attack
   * the given group. The results of priority1 are included so that important
   * ships like starships and transports are attacked regardless of how hard
   * it is to destroy them.
   */
  {
    const total: number[] = newAttackArray();

    for (let i = 1; i <= noOfGroups; i++) {
      if (attackingGroups.has(i)) {
        const g = gp[i];
        for (let shpI = LAM; shpI <= nnj; shpI++) {
          priority2[i][shpI] = round(priority1[i] * (CombatTable[shpI][g.typ] / WeapEff[shpI]));
        }
      }
    }

    // scale priority table 2
    for (let shpI = LAM; shpI <= nnj; shpI++) {
      total[shpI] = 0;
      for (let i = 1; i <= noOfGroups; i++) total[shpI] = total[shpI] + priority2[i][shpI];

      if (total[shpI] === 0) total[shpI] = 1;
    }

    for (let shpI = LAM; shpI <= nnj; shpI++) {
      for (let i = 1; i <= noOfGroups; i++) {
        priority2[i][shpI] = round((priority2[i][shpI] / total[shpI]) * 1000);
      }
    }
  }

  /*
   * BuildTargetArray: uses Priority2 to form the final TargetArray.
   * (Reads Gp of the enclosing GetTargetArray.)
   */
  {
    for (let shpI = fgt; shpI <= trn; shpI++) {
      for (let i = 1; i <= noOfGroups; i++) {
        targ[i][shpI] = round((priority2[i][shpI] / 1000) * en[curPos][shpI]);
      }
    }

    // ground troops
    if (curPos === Grnd) {
      for (let i = 1; i <= noOfGroups; i++) {
        targ[i][men] = round((priority2[i][men] / 1000) * en[Grnd][men]);
        targ[i][nnj] = round((priority2[i][nnj] / 1000) * en[Grnd][nnj]);
      }
    }

    // defense satellites
    if (curPos === HiOrb || curPos === Orbit) {
      for (let i = 1; i <= noOfGroups; i++) {
        targ[i][def] = round((priority2[i][def] / 1000) * en[Orbit][def]);
      }
    }

    // ion cannons
    if (curPos === SbOrb) {
      for (let i = 1; i <= noOfGroups; i++) {
        targ[i][ion] = round((priority2[i][ion] / 1000) * en[SbOrb][ion]);
      }
    }

    // LAM (launched at groups in every shell, whatever curPos is)
    let noOfLAM = 0;
    for (let i = 1; i <= noOfGroups; i++) {
      if (priority2[i][LAM] !== 0) {
        const g = gp[i];
        noOfLAM = thgLmt(noOfLAM + g.num * ((100 + rnd(0, 100)) / CombatTable[LAM][g.typ]));
      }
    }
    noOfLAM = lesserInt(noOfLAM, en[SbOrb][LAM]);

    en[SbOrb][LAM] = en[SbOrb][LAM] - noOfLAM;
    killed[LAM] = killed[LAM] + noOfLAM;
    for (let i = 1; i <= noOfGroups; i++) {
      targ[i][LAM] = round((priority2[i][LAM] / 1000) * noOfLAM);
    }

    // GDMs
    if (curPos === Orbit) {
      let noOfGDM = 0;
      for (let i = 1; i <= noOfGroups; i++) {
        if (priority2[i][GDM] !== 0) {
          const g = gp[i];
          noOfGDM = thgLmt(noOfGDM + g.num * ((100 + rnd(0, 100)) / CombatTable[GDM][g.typ]));
        }
      }

      noOfGDM = lesserInt(noOfGDM, combatData.maxGDM + rnd(0, 10));
      noOfGDM = lesserInt(noOfGDM, en[SbOrb][GDM]);

      en[SbOrb][GDM] = en[SbOrb][GDM] - noOfGDM;
      killed[GDM] = killed[GDM] + noOfGDM;
      for (let i = 1; i <= noOfGroups; i++) {
        const g = gp[i];
        let gdmAtTarget = round((priority2[i][GDM] / 1000) * noOfGDM);

        // ships destroy GDMs from orbit
        // PASCAL-BUG: this loop runs over ALL groups, not only those in orbit, so for a landed group
        // (Typ = men/nnj) the Pascal indexes GDMKill [fgt..trn] out of range and reads whatever
        // follows it in the data segment. Such a group is never in AttackingGroups for this shell,
        // so its Targ entry is never used.
        // PORT-GUARD: out-of-range GDMKill reads count as 0.
        gdmAtTarget = gdmAtTarget - round(((GDMKill[g.typ] ?? 0) / 10) * g.num);
        if (gdmAtTarget < 0) gdmAtTarget = 0;

        targ[i][GDM] = gdmAtTarget;
      }
    }
  }

  return targ;
}

/**
 * InRangeOfDefense (nested in GroupAttack):
 * Returns false if the group at `attackingFrom` is too far to damage the given target.
 */
function inRangeOfDefense(attacker: AttackTypes, target: AttackTypes, attackingFrom: ShellPos): boolean {
  let temp = false;
  switch (target) {
    case GDM:
    case LAM:
      if (attackingFrom === SbOrb) temp = true;
      break;
    case ion:
      if (attackingFrom === SbOrb && attacker !== fgt) temp = true;
      else if (attackingFrom === Grnd) temp = true;
      break;
    case def:
      if (attackingFrom === Orbit) temp = true;
      break;
    case men:
    case nnj:
      if (attackingFrom === Grnd) temp = true;
      else if (attackingFrom === SbOrb && (attacker === pen || attacker === ssp)) temp = true;
      break;
    default:
      temp = true;
  }
  return temp;
}

/**
 * GroupAttack:
 * Resolves the attack turn of all groups in range to attack. `eShDest` is
 * updated (in place) to reflect the maximum number of ships that the groups
 * destroyed. `gp` is mutated (hkr cloak flag).
 */
function groupAttack(
  noOfGroups: number,
  gp: GroupArray,
  attackingGroups: GroupSet,
  eShDest: AttackArray,
  combatData: CombatDataRecord,
): void {
  for (let i = 1; i <= noOfGroups; i++) {
    if (attackingGroups.has(i)) {
      const g = gp[i];
      let temp: number;
      if (g.trg === men || g.trg === nnj) temp = shipsDestroyed(g.num, g.typ, g.trg, combatData.dGrndAdj);
      else temp = shipsDestroyed(g.num, g.typ, g.trg, combatData.dShipAdj);

      // if group advancing, increase casualties (Trg IN [ssp..trn,def])
      if (g.sta === GAdvc && (g.trg === ssp || g.trg === trn || g.trg === def)) temp = temp + div(temp, 2);

      // if attacking defenses out of range, no damage
      if (!inRangeOfDefense(g.typ, g.trg, g.pos)) temp = 0;

      eShDest[g.trg] = thgLmt(eShDest[g.trg] + temp);

      // if hkr attacking, cloak is off
      if (g.typ === hkr && g.trg !== NoRes) g.flg = true;
    }
  }
}

/** EnemyAttack: `gShDest` and `details` are updated in place. */
function enemyAttack(
  noOfGroups: number,
  gp: GroupArray,
  attackingGroups: GroupSet,
  gShDest: DestArray,
  targ: TargetArray,
  combatData: CombatDataRecord,
  details: DetailArray,
): void {
  for (let i = 1; i <= noOfGroups; i++) {
    if (attackingGroups.has(i)) {
      for (let shpI = LAM; shpI <= nnj; shpI++) {
        let temp = shipsDestroyed(targ[i][shpI], shpI, gp[i].typ, combatData.aShipAdj);

        // if groups advancing through the enemy, increase casualties. (ShpI in [ssp..trn])
        if (
          gp[i].sta === GAdvc &&
          (shpI === ssp || shpI === trn || (shpI === def && gp[i].pos === Orbit))
        ) temp = temp + div(temp, 2);

        gShDest[i] = thgLmt(gShDest[i] + temp);
        details[shpI][i] = lesserInt(thgLmt(details[shpI][i] + temp), gp[i].num);
        if (temp > 0) details[shpI][0] = 1;
      }
    }
  }
}

/** UpdateEnemyDestroyed: `en` and `killed` are updated in place. */
function updateEnemyDestroyed(curPos: ShellPos, en: EnemyArray, eShDest: AttackArray, killed: AttackArray): void {
  for (let shpI = LAM; shpI <= nnj; shpI++) {
    const destroyed = lesserInt(eShDest[shpI], en[curPos][shpI]);
    en[curPos][shpI] -= destroyed;
    killed[shpI] += destroyed;
  }
}

/**
 * UpdateGroupsDestroyed: `gp` and `casualties` are updated in place; returns
 * the set of groups destroyed (Pascal VAR GroupsDestroyed, output only).
 */
function updateGroupsDestroyed(
  noOfGroups: number,
  gp: GroupArray,
  attackingGroups: GroupSet,
  gShDest: DestArray,
  casualties: AttackArray,
): GroupSet {
  const groupsDestroyed: GroupSet = new Set<number>();
  for (let i = 1; i <= noOfGroups; i++) {
    if (attackingGroups.has(i)) {
      const g = gp[i];
      if (g.num - gShDest[i] <= 0) {
        // group destroyed
        casualties[g.typ] += g.num;
        g.num = 0;
        g.sta = GDst;

        if ((g.typ === jtn || g.typ === trn) && g.gat > 0) {
          casualties[g.gatTyp] += g.gat;
        }

        groupsDestroyed.add(i);
      } else {
        // some ships destroyed; take care of GATs
        if ((g.typ === jtn || g.typ === trn) && gShDest[i] > 0 && g.gat > 0) {
          const trnWithMen = g.gat / (CargoSpace[men] * TrnAdj[g.typ]);
          let menLost: Resources = thgLmt((gShDest[i] * trnWithMen) / g.num + 2);
          menLost = lesserInt(g.gat, menLost);
          g.gat = g.gat - menLost;
          casualties[g.gatTyp] += menLost;
        }

        g.num -= gShDest[i];
        casualties[g.typ] += gShDest[i];
      }
    }
  }
  return groupsDestroyed;
}

/**
 * Pascal: PROCEDURE Battle(NoOfGroups: Byte; VAR Gp: GroupArray;
 *                          VAR GroupsDestroyed: GroupSet; VAR En: EnemyArray;
 *                          CurPos: ShellPos; CombatData: CombatDataRecord;
 *                          VAR Details: DetailArray;
 *                          VAR Casualties,Killed: AttackArray);
 *
 * Resolves one round of combat in the shell `curPos`. Called once per shell
 * per round.
 *
 * VAR mapping (note: the GroupsDestroyed parameter is GONE from the list):
 *  - `gp`          mutated in place (numbers, status, GAT, hkr cloak flag).
 *  - GroupsDestroyed  output only → RETURN VALUE: a fresh set of the groups
 *                  destroyed in this call (empty if no group is in `curPos`).
 *  - `en`          mutated in place (enemy losses, LAM/GDM expended).
 *  - `combatData`  input (by value in Pascal, never modified).
 *  - `details`     mutated in place, ACCUMULATED (caller zeroes it when it wants).
 *  - `casualties`  mutated in place, accumulated (attacker losses).
 *  - `killed`      mutated in place, accumulated (defender losses).
 */
export function battle(
  noOfGroups: number,
  gp: GroupArray,
  en: EnemyArray,
  curPos: ShellPos,
  combatData: CombatDataRecord,
  details: DetailArray,
  casualties: AttackArray,
  killed: AttackArray,
): GroupSet {
  let groupsDestroyed: GroupSet = new Set<number>();
  const attackingGroups = getConflict(curPos, noOfGroups, gp);

  if (attackingGroups.size !== 0) {
    const eShDest: AttackArray = newAttackArray();
    const gShDest: DestArray = newDestArray();
    const targ = getTargetArray(curPos, noOfGroups, gp, attackingGroups, en, killed, combatData);

    groupAttack(noOfGroups, gp, attackingGroups, eShDest, combatData);
    enemyAttack(noOfGroups, gp, attackingGroups, gShDest, targ, combatData, details);

    groupsDestroyed = updateGroupsDestroyed(noOfGroups, gp, attackingGroups, gShDest, casualties);
    updateEnemyDestroyed(curPos, en, eShDest, killed);
  }
  return groupsDestroyed;
}

/**
 * Pascal: PROCEDURE ConquerWorld(WorldID: IDNumber; Emp: Empire);
 *
 * Hands `worldID` over to `emp`: changes status, lowers efficiency, adjusts
 * the revolution index, and scouts the sector for the new owner.
 *
 * Efficiency is decreased because of the administrative take-over, and the
 * revolution index is changed according to how satisfied the world was with
 * its previous empire/government. If the revolution index is low, then it will
 * rise because the people yearn for the old status quo. If it is high, then it
 * will be lowered because the people, tired of their old government, will be
 * ready for change. Of course, some random factors are thrown in.
 */
export function conquerWorld(worldID: IDNumber, emp: Empire): void {
  setStatus(worldID, emp);

  /* ChangeEfficiency */
  {
    const temp = rnd(10, 20);
    let newEfficiency: Index;
    if (getEfficiency(worldID) - temp < 0) newEfficiency = 0;
    else newEfficiency = getEfficiency(worldID) - temp;
    setEfficiency(worldID, newEfficiency);
  }

  /* ChangeRevolutionIndex */
  {
    const rev: Index = getRevIndex(worldID);
    if (rev >= 0 && rev <= 10) {
      changeRevIndex(worldID, rnd(10, 20));
    } else if (rev >= 11 && rev <= 30) {
      const r = rnd(1, 100);
      if (r >= 1 && r <= 20) changeRevIndex(worldID, -rnd(5, 15));
      else if (r >= 21 && r <= 50) changeRevIndex(worldID, -rnd(3, 10));
      else if (r >= 51 && r <= 90) changeRevIndex(worldID, rnd(10, 15));
      else if (r >= 91 && r <= 100) changeRevIndex(worldID, rnd(20, 30));
    } else if (rev >= 31 && rev <= 55) {
      const r = rnd(1, 100);
      if (r >= 1 && r <= 50) changeRevIndex(worldID, -rnd(10, 20));
      else if (r >= 51 && r <= 75) changeRevIndex(worldID, -rnd(5, 10));
      else if (r >= 76 && r <= 90) changeRevIndex(worldID, rnd(1, 5));
      else if (r >= 91 && r <= 100) changeRevIndex(worldID, rnd(5, 15));
    } else if (rev >= 56 && rev <= 75) {
      changeRevIndex(worldID, -rnd(40, 55));
    } else if (rev >= 76 && rev <= 90) {
      changeRevIndex(worldID, -rnd(50, 65));
    } else if (rev >= 91 && rev <= 100) {
      changeRevIndex(worldID, -rnd(30, 40));
    }
  }

  const xyc = getCoord(worldID);
  scout(emp, xyc);
}

/** WorldTypes IN [BseTyp,BseSTyp,JmpTyp,JmpSTyp,StrTyp,StrSTyp] */
function isBaseWorldType(typ: number): boolean {
  return typ === BseTyp || typ === BseSTyp || typ === JmpTyp || typ === JmpSTyp || typ === StrTyp || typ === StrSTyp;
}

/**
 * ConquerEmpire (private): PROCEDURE ConquerEmpire(Player,EnemyEmp: Empire; VAR Booty: PlanetSet);
 *
 * Implements the conquest of enemyEmp by player. All small (low population)
 * worlds far from the enemy capital will automatically become part of the
 * conquering empire. All large worlds will remain with the enemy empire if
 * their revolution index is not too high, else they will become independent.
 * If there is at least one large world that remains with the empire, then it
 * will become the new capital. All starbases and fleets will remain with the
 * enemy empire.
 *
 * VAR mapping: Booty is output only → returned (fresh set).
 */
function conquerEmpire(player: Empire, enemyEmp: Empire): PlanetSet {
  const enemyCapID = getCapital(enemyEmp);
  const playCapID = getCapital(player);
  const capXY = getCoord(enemyCapID);
  const conqXY = getCoord(playCapID);
  let newCapID: IDNumber = EmptyQuadrant;
  const booty: PlanetSet = new Set<number>();

  for (let i = 1; i <= G.noOfPlanets; i++) {
    // (the set shrinks while we loop, as in the Pascal: membership is tested live)
    if (G.setOfPlanetsOf[enemyEmp].has(i)) {
      const worldID = id(Pln, i);
      const locn: Location = loc(Limbo, worldID);
      const xyc = getCoord(worldID);

      const dist = distance(xyc, capXY);
      const distToConq = distance(xyc, conqXY);
      const pop: Population = getPopulation(worldID);
      const revI: Index = getRevIndex(worldID);

      if (dist > 10 && distToConq < 10 && pop < rnd(900, 1100)) {
        conquerWorld(worldID, player);
        addNews(enemyEmp, Join, locn, player, 0, 0);
        booty.add(i);
      } else if (pop > rnd(900, 1100) && revI > 50 && rnd(1, 100) < 75) {
        setStatus(worldID, Indep);
        setType(worldID, IndTyp);
        addNews(enemyEmp, DInd, locn, 0, 0, 0);
      } else if (distToConq < 10 && rnd(1, 100) < 60 && revI > 35) {
        conquerWorld(worldID, player);
        addNews(enemyEmp, Join, locn, player, 0, 0);
        booty.add(i);
      } else {
        // CHOOSE NEW CAPITAL
        if (sameID(newCapID, EmptyQuadrant)) {
          if (getTech(worldID) > JmpTchLvl) newCapID = worldID;
        } else {
          if (getTech(worldID) > getTech(newCapID)) {
            newCapID = worldID;
          } else if (getTech(worldID) === getTech(newCapID)) {
            // ASSERT: new world at least as advanced as NewCapID.
            if (!isBaseWorldType(getType(newCapID))) {
              // ASSERT: NewCapID not a base planet
              if (pop > getPopulation(newCapID) || isBaseWorldType(getType(worldID))) newCapID = worldID;
            } else {
              // ASSERT: NewCapID is a base planet
              if (isBaseWorldType(getType(worldID)) && pop > getPopulation(newCapID)) newCapID = worldID;
            }
          }
        }
      }
    }
  }

  if (centralizedCapital(enemyEmp) || sameID(newCapID, EmptyQuadrant)) {
    // ASSERT: enemy empire totally destroyed.
    if (empirePlayer(enemyEmp)) {
      // a human player's empire lingers with a Void "capital" naming its conqueror
      newCapID = id(Void, player);
      setCapital(enemyEmp, newCapID);
    } else {
      destroyEmpire(enemyEmp);
    }
  } else {
    /* NewCapital(EnemyEmp,NewCapID) */
    const oldTech = getEmpireTechnology(enemyEmp).tech;
    const newTech = getTech(newCapID);
    if (oldTech > newTech) setEmpireTechnology(enemyEmp, newTech, TechDev[newTech]);
    else if (oldTech < newTech) setEmpireTechnology(enemyEmp, newTech, TechDev[newTech - 1]);
    setCapital(enemyEmp, newCapID);
    setType(newCapID, CapTyp);
    changeRevIndex(newCapID, -rnd(30, 50));
    setEfficiency(newCapID, rnd(40, 60));

    addNews(enemyEmp, NewCap, loc(Limbo, newCapID), 0, 0, 0);
    // (Pascal: GetCoord(NewCapID,CapXY) — a dead store.)
  }
  return booty;
}

/**
 * Pascal: PROCEDURE RestoreCombatant(ObjID: IDNumber; VAR Casualties: AttackArray);
 *
 * Subtracts `casualties` from the ships, troops (men, nnj) and — for worlds —
 * defenses of `objID`; rebalances a fleet's cargo and caps its fuel.
 * `casualties` is input only.
 */
export function restoreCombatant(objID: IDNumber, casualties: AttackArray): void {
  const sh: ShipArray = getShips(objID);
  const cr: CargoArray = getCargo(objID);

  for (let thgI = fgt; thgI <= trn; thgI++) sh[thgI] = greaterInt(0, sh[thgI] - casualties[thgI]);
  for (let thgI = men; thgI <= nnj; thgI++) cr[thgI] = greaterInt(0, cr[thgI] - casualties[thgI]);

  switch (objID.objTyp) {
    case Pln:
    case Base: {
      const df: DefnsArray = getDefns(objID);
      for (let thgI = LAM; thgI <= ion; thgI++) df[thgI] = greaterInt(0, df[thgI] - casualties[thgI]);

      putShips(objID, sh);
      putCargo(objID, cr);
      putDefns(objID, df);
      break;
    }
    case Flt: {
      if (fleetCargoSpace(sh, cr) < 0) balanceFleet(sh, cr);

      putShips(objID, sh);
      putCargo(objID, cr);

      const fuelCap = fuelCapacity(sh);
      if (getFleetFuel(objID) > fuelCap) setFleetFuel(objID, fuelCap);
      break;
    }
    default:
      break;
  }
}

/** ReportLosses (nested in ResolveAttack). */
function reportLosses(emp: Empire, locn: Location, killed: AttackArray): void {
  for (let shpI = LAM; shpI <= nnj; shpI++) {
    if (killed[shpI] > 0) addNews(emp, DestDetail, locn, killed[shpI], shpI, 0);
  }
}

/**
 * Pascal: PROCEDURE ResolveAttack(Result: AttackResultTypes; FltID,Target: IDNumber;
 *                                 HKAttack,Capture: Boolean;
 *                                 VAR Casualties,Killed: AttackArray;
 *                                 VAR Booty: PlanetSet);
 *
 * Applies the political consequences of a finished attack: news, revolution
 * index changes, conquest of the world / destruction or capture of the fleet,
 * and (if a capital fell) conquest of the whole enemy empire.
 *
 * VAR mapping (note: the Booty parameter is GONE from the list):
 *  - `casualties`  input (never read or written by the body; kept for shape).
 *  - `killed`      mutated in place (when a fleet is conquered its remaining
 *                  ships are added to killed[fgt..trn]); also read.
 *  - Booty         output only → RETURN VALUE: set of planet indices that
 *                  joined the attacker when an empire was conquered (else empty).
 */
export function resolveAttack(
  result: AttackResultTypes,
  fltID: IDNumber,
  target: IDNumber,
  hkAttack: boolean,
  capture: boolean,
  casualties: AttackArray,
  killed: AttackArray,
): PlanetSet {
  void casualties;
  let locn: Location = loc(Limbo, target);
  const emp: Empire = getStatus(fltID);
  const enemyEmp: Empire = getStatus(target);
  let empireConquered = false;
  let booty: PlanetSet = new Set<number>();

  switch (result) {
    case AttDestroyedART: {
      if (enemyEmp === Indep) {
        changeTotalRevIndex(emp, rnd(1, 4));
      } else {
        changeTotalRevIndex(emp, rnd(2, 5));
        changeTotalRevIndex(enemyEmp, -rnd(3, 6));
        addNews(enemyEmp, BattleW1, locn, emp, 0, 0);
        reportLosses(enemyEmp, locn, killed);
        addGlobalNews(setOf(emp, enemyEmp), target, GLBDest, locn, emp, enemyEmp, 0);
      }
      // (Pascal: Loc.ID:=FltID first; FleetNameDestruction overwrites Loc anyway.)
      locn = fleetNameDestruction(emp, fltID);
      destroyFleet(fltID);
      break;
    }
    case AttRetreatsART: {
      if (enemyEmp === Indep) {
        // nothing
      } else {
        if (hkAttack) {
          addNews(enemyEmp, BattleW2UNK, locn, 0, 0, 0);
        } else {
          addNews(enemyEmp, BattleW2, locn, emp, 0, 0);
          addGlobalNews(setOf(emp, enemyEmp), target, GLBDest, locn, emp, enemyEmp, 0);
        }

        reportLosses(enemyEmp, locn, killed);
        changeTotalRevIndex(emp, rnd(1, 3));
        changeTotalRevIndex(enemyEmp, -rnd(1, 3));
      }
      break;
    }
    case DefConqueredART: {
      let revChange: number;
      if (target.objTyp === Pln || target.objTyp === Base) {
        conquerWorld(target, emp);
        if (getType(target) === CapTyp) {
          setType(target, IndTyp);
          empireConquered = true;
          revChange = rnd(25, 50);
          addGlobalNews(setOf(emp, enemyEmp), target, GLBCapConq, locn, emp, enemyEmp, 0);
        } else {
          revChange = rnd(5, 10);
          addGlobalNews(setOf(emp, enemyEmp), target, GLBConq, locn, emp, enemyEmp, 0);
        }
      } else {
        const sh: ShipArray = getShips(target);
        for (let shpI: ResourceTypes = fgt; shpI <= trn; shpI++) killed[shpI] = killed[shpI] + sh[shpI];

        locn = fleetNameDestruction(enemyEmp, target);

        if (G.setOfActiveFleets.has(target.index) && capture) abortFleet(target, fltID, false);

        destroyFleet(target);
        revChange = rnd(1, 5);
        addGlobalNews(setOf(emp, enemyEmp), target, GLBConq, locn, emp, enemyEmp, 0);
      }

      if (enemyEmp === Indep) {
        changeTotalRevIndex(emp, -rnd(2, 4));
      } else {
        if (hkAttack && target.objTyp === Flt) addNews(enemyEmp, BattleLUNK, locn, 0, 0, 0);
        else addNews(enemyEmp, BattleL, locn, emp, 0, 0);

        reportLosses(enemyEmp, locn, killed);
        changeTotalRevIndex(emp, -rnd(3, 6));
        changeTotalRevIndex(enemyEmp, revChange);
      }

      if (empireConquered) booty = conquerEmpire(emp, enemyEmp);
      break;
    }
    default:
      break;
  }
  return booty;
}

/**
 * DefaultGroup (private): fills `g` (every field except trnTyp) with all the
 * ships of type `thgI`; transports take as many troops as fit (ninjas if the
 * fleet has any, else men). `sh` and `cr` are mutated in place.
 */
function defaultGroup(sh: ShipArray, cr: CargoArray, g: GroupRecord, thgI: ResourceTypes): void {
  g.typ = thgI;
  g.num = sh[thgI];
  sh[thgI] = 0;
  g.trg = NoRes;
  g.pos = DpSpc;
  g.sta = GReady;
  g.flg = false;

  if (g.typ === jtn || g.typ === trn) {
    if (cr[nnj] > 0) {
      let maxMen = thgLmt(round(TrnAdj[g.typ] * g.num * CargoSpace[nnj]));
      maxMen = lesserInt(maxMen, cr[nnj]);
      g.gat = maxMen;
      g.gatTyp = nnj;
      cr[nnj] = cr[nnj] - maxMen;
    } else {
      let maxMen = thgLmt(round(TrnAdj[g.typ] * g.num * CargoSpace[men]));
      maxMen = lesserInt(maxMen, cr[men]);
      g.gat = maxMen;
      g.gatTyp = men;
      cr[men] = cr[men] - maxMen;
    }
  } else {
    g.gat = 0;
  }
}

/**
 * Pascal: PROCEDURE DefaultDistribution(FltID: IDNumber; VAR NoOfGroups: Byte; VAR Gp: GroupArray);
 *
 * Splits the fleet into attack groups: one per warship type present (fgt..jmp,
 * pen, ssp), then one per transport type (jtn, trn) carrying the troops.
 *
 * VAR mapping:
 *  - NoOfGroups  output only → RETURN VALUE.
 *  - `gp`        mutated in place: entries 1..result are overwritten (every
 *                field except trnTyp); entries above are left untouched, as in
 *                Pascal. Pass `newGroupArray()` for a fresh local.
 */
export function defaultDistribution(fltID: IDNumber, gp: GroupArray): number {
  const sh: ShipArray = getShips(fltID);
  const cr: CargoArray = getCargo(fltID);
  let noOfGroups = 0;
  for (let thgI = fgt; thgI <= trn; thgI++) {
    // ThgI IN [fgt..jmp,pen,ssp]
    if (sh[thgI] !== 0 && ((thgI >= fgt && thgI <= jmp) || thgI === pen || thgI === ssp)) {
      noOfGroups = noOfGroups + 1;
      defaultGroup(sh, cr, gp[noOfGroups], thgI);
    }
  }
  for (let thgI = fgt; thgI <= trn; thgI++) {
    if (sh[thgI] !== 0 && (thgI === jtn || thgI === trn)) {
      noOfGroups = noOfGroups + 1;
      defaultGroup(sh, cr, gp[noOfGroups], thgI);
    }
  }
  return noOfGroups;
}

/**
 * Pascal: PROCEDURE GetEnemy(Target: IDNumber; VAR En: EnemyArray);
 *
 * Builds the defender's forces per shell from the target's ships, defenses,
 * troops and its empire's defense settings.
 * VAR mapping: En is output only (FillChar'd first) → returned as a fresh array.
 */
export function getEnemy(target: IDNumber): EnemyArray {
  const en = newEnemyArray();
  const status: Empire = getStatus(target);
  const tech: TechLevel = getTech(target);
  const sh: ShipArray = getShips(target);
  const cr: CargoArray = getCargo(target);

  switch (target.objTyp) {
    case Pln:
    case Base: {
      // (ShellDefDist is used for starbases too; StarbaseDefDist is not consulted.)
      const defenses = getDefenseSettings(status);
      const defns: DefnsArray = getDefns(target);

      for (let posI = DpSpc; posI <= Grnd; posI++) {
        for (let shpI = fgt; shpI <= trn; shpI++) {
          if (status !== Indep || TechDev[tech].has(shpI)) {
            en[posI][shpI] = round((defenses.shellDefDist[posI][shpI] / 100) * sh[shpI]);
          }
        }
      }

      en[Orbit][def] = defns[def];
      en[SbOrb][GDM] = defns[GDM];
      en[SbOrb][ion] = defns[ion];
      en[SbOrb][LAM] = defns[LAM];
      en[Grnd][men] = cr[men];
      en[Grnd][nnj] = cr[nnj];
      break;
    }
    case Flt: {
      let split: number;
      if (sh[jtn] + sh[trn] === 0) split = 1;
      else split = 0.75;

      // PASCAL-BUG: the two independent Rounds can add up to one ship more than the fleet has
      // (e.g. 2 ships → 2 in high orbit + 1 in orbit). RestoreCombatant clamps at zero.
      for (let shpI = fgt; shpI <= trn; shpI++) {
        if (!(shpI === jtn || shpI === trn)) {
          en[HiOrb][shpI] = round(split * sh[shpI]);
          en[Orbit][shpI] = round((1 - split) * sh[shpI]);
        } else {
          en[Orbit][shpI] = sh[shpI];
        }
      }
      break;
    }
    default:
      break;
  }
  return en;
}

/**
 * Pascal: FUNCTION ForcesUnknown(FltID,Target: IDNumber): Boolean;
 *
 * True if the attacker is a small (<=500 hkr) hunter-killer fleet that the
 * target's empire has not scouted (the victim does not learn who attacked).
 */
export function forcesUnknown(fltID: IDNumber, target: IDNumber): boolean {
  const sh: ShipArray = getShips(fltID);
  if (typeOfFleet(fltID) === HKFleet && sh[hkr] <= 500 && !scouted(getStatus(target), fltID)) return true;
  else return false;
}

/**
 * Pascal: FUNCTION HolocaustEffectiveness(FltID,WorldID: IDNumber): Index;
 *
 * 0..100: how effective a holocaust attack by the fleet on the world would be.
 * (No caller in the shipped game.)
 */
export function holocaustEffectiveness(fltID: IDNumber, worldID: IDNumber): Index {
  let df: DefnsArray = getDefns(worldID);
  const sh: ShipArray = getShips(worldID);
  const totalDefense = militaryPower(sh, df);

  df = newResArray();
  const fltSh: ShipArray = getShips(fltID);
  const totalAttack = militaryPower(fltSh, df);

  if (totalDefense === 0) return 100;
  else if (totalAttack < 5000 || totalAttack / totalDefense < 1) return 0;
  else return lesserInt(100, round((10 * totalAttack) / totalDefense));
}

/**
 * Pascal: PROCEDURE HolocaustWorld(Emp: Empire; Effectiveness: Index;
 *                                  WorldID,FltID: IDNumber; VAR Losses: ShipArray;
 *                                  VAR IndusDest: IndusArray; VAR Deaths: Population;
 *                                  VAR Revert: Boolean; VAR Result: HoloResultTypes);
 *
 * Carries out a nuclear attack on the population and industry of a world (or
 * the world surrenders, if independent). (No caller in the shipped game.)
 *
 * VAR mapping: all five VAR parameters are outputs → returned object
 * { losses, indusDest, deaths, revert, result } (fresh arrays).
 * PASCAL-BUG: in the "world surrenders" branch the Pascal never assigns Revert
 * (the port returns `false`) and passes an uninitialised EnemyRev to
 * ChangeTotalRevIndex (the port passes 0; the empire is Indep there, whose
 * total revolution index is never used).
 */
export function holocaustWorld(
  emp: Empire,
  effectiveness: Index,
  worldID: IDNumber,
  fltID: IDNumber,
): { losses: ShipArray; indusDest: IndusArray; deaths: Population; revert: boolean; result: HoloResultTypes } {
  let losses: ShipArray = newResArray();
  const indusDest: IndusArray = newIndusArray();
  let deaths: Population = 0;
  let revert = false; // PASCAL-BUG: unassigned in the surrender branch
  let result: HoloResultTypes;
  let revChange: number;
  let enemyRev = 0; // PASCAL-BUG: uninitialised in the surrender branch
  const enemyEmp: Empire = getStatus(worldID);

  /* WorldSurrenders(Emp,Effectiveness,WorldID) */
  const worldSurrenders = (): boolean => {
    const tech = getTech(worldID);
    const pop = getPopulation(worldID);
    let chanceToSurrender = sqr(effectiveness / 100);

    if (pop > 1000) chanceToSurrender = chanceToSurrender / 2;

    if (tech < PreWrpLvl) return true;
    else if (tech > StrTchLvl) return false;
    // PASCAL-BUG: Random(1) is the INTEGER form and always yields 0 (plain `Random` was surely
    // meant), so the test is always true; the draw is still consumed.
    else if (random(1) <= chanceToSurrender) return true;
    else return false;
  };

  if (enemyEmp === Indep && worldSurrenders()) {
    result = WorldSurrendersHRT;
    conquerWorld(worldID, emp);

    // Change revolution of world
    changeRevIndex(worldID, rnd(20, 45));

    // Change revolution of empire
    if (rnd(1, 100) <= 50) revChange = rnd(15, 25);
    else revChange = -rnd(1, 10);
  } else {
    result = WorldDestroyedHRT;

    /* CalculateDeaths */
    let pop: Population = getPopulation(worldID);
    deaths = round((pop / rnd(850, 1200)) * effectiveness);
    pop = pop - deaths;
    setPopulation(worldID, pop);

    /* CalculateDestruction */
    const indus: IndusArray = getIndus(worldID);
    {
      const percentDamage = effectiveness / rnd(200, 800);
      for (let indI = BioInd; indI <= TriInd; indI++) {
        indusDest[indI] = round(indus[indI] * percentDamage);
        indus[indI] -= indusDest[indI];
      }
    }
    putIndus(worldID, indus);

    setEfficiency(worldID, rnd(1, 10));

    /* RevertTechnology(WorldID,Deaths,Revert) */
    // PASCAL-BUG: Deaths is passed where the procedure expects Effectiveness (an Index).
    if (rnd(1, 100) <= div(deaths, 2)) {
      revert = true;
      setTech(worldID, PreTchLvl);
    } else {
      revert = false;
    }

    /* AttackerLosses(FltID,Effectiveness,Losses) */
    {
      losses = newResArray();
      const percentDamage = (100 - effectiveness) / rnd(600, 1000);
      const sh: ShipArray = getShips(fltID);

      // (The losses are only reported: the Pascal never stores Sh back in the fleet here.)
      for (let shpI: ShipTypes = fgt; shpI <= trn; shpI++) {
        if (shpI !== jtn && shpI !== trn) {
          losses[shpI] = round((sh[shpI] * percentDamage * CombatTable[GDM][shpI]) / 100);
          sh[shpI] -= losses[shpI];
        }
      }

      const fuelCap = fuelCapacity(sh);
      if (getFleetFuel(fltID) > fuelCap) setFleetFuel(fltID, fuelCap);
    }

    // Change revolution of enemy empire
    enemyRev = div(deaths, 7) + rnd(1, 10);
    if (enemyRev > 30) enemyRev = 30;

    // Change revolution of empire
    revChange = div(deaths, 6) + rnd(-15, 3);
    if (revChange > 50) revChange = 50;

    // Send news
    const locn: Location = loc(Limbo, worldID);
    addNews(enemyEmp, WHolo, locn, emp, 0, 0);
    addNews(enemyEmp, DthHolo, locn, deaths, 0, 0);
    for (let indI = BioInd; indI <= TriInd; indI++) {
      // (reports the industry LEFT, Indus[IndI], as in the Pascal)
      if (indusDest[indI] > 0) addNews(enemyEmp, IndDs, locn, indus[indI], indI, 0);
    }
  }

  changeTotalRevIndex(emp, revChange);
  changeTotalRevIndex(enemyEmp, enemyRev);

  return { losses, indusDest, deaths, revert, result };
}

/**
 * Pascal: PROCEDURE LAMAttack(Player: Empire; LAMToUse: Resources; Target: IDNumber;
 *                             VAR ShipsDest: ShipArray; VAR DefnsDest: DefnsArray);
 *
 * `player` fires `lamToUse` LAMs at a fleet or a world; applies the damage,
 * sends news. (The caller removes the LAMs from the launching world.)
 *
 * VAR mapping: ShipsDest and DefnsDest are outputs (both FillChar'd first) →
 * returned object { shipsDest, defnsDest } (fresh arrays).
 * CALLERS BEWARE: several Pascal call sites pass live working variables as the
 * output sinks (NPE00 passes FltSh/NullDf, NPEINTR.ImplementJumpAttackMSN
 * passes EnemySh/EnemyDf) and keep using them afterwards; those callers must
 * assign the returned arrays back to the same variables to stay faithful.
 */
export function lamAttack(
  player: Empire,
  lamToUse: Resources,
  target: IDNumber,
): { shipsDest: ShipArray; defnsDest: DefnsArray } {
  const shipsDest: ShipArray = newResArray();
  const defnsDest: DefnsArray = newResArray();
  let locn: Location = loc(Limbo, target);
  const emp: Empire = getStatus(target);

  if (target.objTyp === Flt) {
    // ASSERT: Target is a fleet.
    const ships: ShipArray = getShips(target);
    let totalShipSpace = 0;
    for (let resI = fgt; resI <= trn; resI++) {
      totalShipSpace = totalShipSpace + ships[resI] * (ProtecNeeded[resI] / 100);
    }
    if (totalShipSpace === 0) totalShipSpace = 1;

    for (let resI = fgt; resI <= trn; resI++) {
      const lamsPerType: Resources = round(lamToUse * ((ships[resI] * (ProtecNeeded[resI] / 100)) / totalShipSpace));
      shipsDest[resI] = lesserInt(trunc((lamsPerType / 100) * CombatTable[LAM][resI]), ships[resI]);
      ships[resI] = ships[resI] - shipsDest[resI];
    }

    if (noShips(ships)) {
      locn = fleetNameDestruction(emp, target);
      addNews(emp, LAMDs, locn, player, 0, 0);
      destroyFleet(target);
    } else {
      addNews(getStatus(target), LAMDm, locn, player, 0, 0);
      const cargo: CargoArray = getCargo(target);
      balanceFleet(ships, cargo);
      putShips(target, ships);
      putCargo(target, cargo);
    }

    for (let resI = fgt; resI <= trn; resI++) {
      if (shipsDest[resI] > 0) addNews(emp, DestDetail, locn, shipsDest[resI], resI, 0);
    }
  } else {
    // ASSERT: Target is a world.
    addNews(emp, LAMDef, locn, player, 0, 0);
    const defns: DefnsArray = getDefns(target);
    let totalDefns = 0;
    for (let resI = LAM; resI <= ion; resI++) totalDefns += defns[resI];
    if (totalDefns === 0) totalDefns = 1;

    for (let resI = LAM; resI <= ion; resI++) {
      const lamsPerType: Resources = round((lamToUse / totalDefns) * defns[resI]);
      defnsDest[resI] = lesserInt(trunc((lamsPerType / 100) * CombatTable[LAM][resI]), defns[resI]);
      defns[resI] -= defnsDest[resI];
      if (defnsDest[resI] > 0) addNews(emp, DestDetail, locn, defnsDest[resI], resI, 0);
    }

    putDefns(target, defns);
  }

  addGlobalNews(setOf(emp, player), target, GLBLAMStrk, locn, player, emp, 0);

  return { shipsDest, defnsDest };
}

/**
 * Pascal: PROCEDURE DestroyConstructionOrGate(Emp: Empire; ForcesUnk: Boolean; TargetID: IDNumber);
 *
 * Destroys the construction site or stargate `targetID` (attacker `emp`),
 * raises the owner's total revolution index and sends the owner the news
 * (anonymous if `forcesUnk`).
 */
export function destroyConstructionOrGate(emp: Empire, forcesUnk: boolean, targetID: IDNumber): void {
  const locn: Location = loc(getCoord(targetID), EmptyQuadrant);
  const enemyEmp: Empire = getStatus(targetID);

  switch (targetID.objTyp) {
    case Con:
      destroyConstruction(targetID);
      changeTotalRevIndex(enemyEmp, rnd(3, 7));
      if (forcesUnk) addNews(enemyEmp, ConDsUNK, locn, 0, 0, 0);
      else addNews(enemyEmp, ConDs, locn, emp, 0, 0);
      break;
    case Gate:
      destroyStargate(targetID);
      changeTotalRevIndex(enemyEmp, rnd(7, 15));
      if (forcesUnk) addNews(enemyEmp, GteDsUNK, locn, 0, 0, 0);
      else addNews(enemyEmp, GteDs, locn, emp, 0, 0);
      break;
    default:
      break;
  }
}
