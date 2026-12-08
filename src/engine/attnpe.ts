/**
 * Automatic (non-interactive) attack resolution used by the computer empires.
 *
 * Translated from ATTNPE.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The {$IFDEF Debug} window/ReadLn code is not compiled in the original
 * ({DEFINE Debug} is a comment) and is not ported; the unit has no other
 * screen output.
 */
import { intLmt } from './int';
import {
  AttackTypes, IDNumber, Index, Resources, ShellPos,
  DpSpc, SbOrb, Grnd, NoRes, LAM, fgt, jmp, jtn, pen, ssp, trn, men, nnj,
  Pln, Base, Flt, Con, Gate,
} from './types';
import { CombatTable } from './datacnst';
import { getStatus } from './primintr';
import {
  AttackArray, AttackIntentionTypes, AttackResultTypes, CombatDataRecord, EnemyArray, GroupArray,
  CombatPower, CaptTrnAIT, DestTrnAIT, GAdvc, GDst,
  NoART, AttDestroyedART, AttRetreatsART, DefConqueredART,
  advanceGroups, allGroupsDestroyed, battle, calculateCombatData, defaultDistribution,
  destroyConstructionOrGate, enemySurrenders, forcesUnknown, getEnemy, newAttackArray, newDetailArray,
  newGroupArray, resolveAttack, restoreCombatant,
} from './attack';

/* (EngageStateTypes = ( NoEST, GeneralEST, HKAttackEST, AttackTrnEST ) is declared but never used.) */

interface TargetRecord {
  targTyp: AttackTypes;
  targNum: Resources;
  priority: number;
}
/** ARRAY [1..20] OF TargetRecord (index 0 unused). Not the TargetArray of attack.ts. */
type TargetArray = TargetRecord[];

/**
 * PORT-GUARD: the Pascal battle loops are REPEAT..UNTIL Result<>NoART with no bound. A stalemate
 * is possible in the original (e.g. ground troops forced to target `men` while only a few enemy
 * ninjas are left, too few to be allotted to any single group): neither side can hurt the other,
 * the attacker never retreats because it still has troops, and the DOS game hangs. After this many
 * rounds the port makes the attacker retreat instead of freezing the page.
 */
const MaxEngageRounds = 20000;

/**
 * GetTargetArray: one entry per enemy type present in shell `pos`.
 * VAR mapping: NoOfTargets and Target are outputs → returned { noOfTargets, target }.
 */
function getTargetArray(pos: ShellPos, en: EnemyArray): { noOfTargets: number; target: TargetArray } {
  const target: TargetArray = [{ targTyp: NoRes, targNum: 0, priority: 0 }];
  let noOfTargets = 0;
  for (let attI = LAM; attI <= nnj; attI++) {
    if (en[pos][attI] > 0) {
      noOfTargets++;
      target[noOfTargets] = { targTyp: attI, targNum: en[pos][attI], priority: 0 };
    }
  }
  return { noOfTargets, target };
}

/** PrioritizeTargetArray: `target` is mutated in place. (`attNum` is unused, as in the Pascal.) */
function prioritizeTargetArray(
  attTyp: AttackTypes,
  attNum: Resources,
  intent: AttackIntentionTypes,
  noOfTargets: number,
  target: TargetArray,
): void {
  void attNum;
  for (let i = 1; i <= noOfTargets; i++) {
    const t = target[i];
    let total = (t.targNum / 1000) * (CombatTable[attTyp][t.targTyp] / 100) * CombatPower[t.targTyp];
    if (total < 2) total = 2;
    if (intent === CaptTrnAIT && (t.targTyp === trn || t.targTyp === jtn)) total = 1;
    else if (intent === DestTrnAIT && !(t.targTyp === trn || t.targTyp === jtn)) total = 1;

    t.priority = intLmt(total);
  }
}

/**
 * GetBestTarget: VAR BestTarg is in/out (left alone when there is no target) →
 * passed and returned. Ties go to the LAST target (>=).
 */
function getBestTarget(noOfTargets: number, target: TargetArray, bestTarg: AttackTypes): AttackTypes {
  let highestPriority = 0;
  for (let i = 1; i <= noOfTargets; i++) {
    const t = target[i];
    if (t.priority >= highestPriority) {
      highestPriority = t.priority;
      bestTarg = t.targTyp;
    }
  }
  return bestTarg;
}

/* (PROCEDURE Consolidate has an empty body and no caller.) */

/** AllAdvance: every live warship group above sub-orbit advances. */
function allAdvance(noOfGroups: number, gp: GroupArray): void {
  for (let i = 1; i <= noOfGroups; i++) {
    const g = gp[i];
    // Typ IN [fgt..jmp,pen,ssp]
    if (g.sta !== GDst && g.pos < SbOrb && ((g.typ >= fgt && g.typ <= jmp) || g.typ === pen || g.typ === ssp)) {
      g.sta = GAdvc;
    }
  }
}

/** TrnAdvance: every live fighter/transport group above the ground advances. */
function trnAdvance(noOfGroups: number, gp: GroupArray): void {
  for (let i = 1; i <= noOfGroups; i++) {
    const g = gp[i];
    if (g.sta !== GDst && g.pos < Grnd && (g.typ === fgt || g.typ === jtn || g.typ === trn)) g.sta = GAdvc;
  }
}

/**
 * GroupEngage: one round of battle in every shell, then the groups move.
 * `gp`, `en`, `killed`, `casualties` are mutated in place. VAR Result is
 * in/out → passed and returned.
 */
function groupEngage(
  noOfGroups: number,
  gp: GroupArray,
  en: EnemyArray,
  combatData: CombatDataRecord,
  killed: AttackArray,
  casualties: AttackArray,
  result: AttackResultTypes,
): AttackResultTypes {
  const details = newDetailArray();
  for (let p = DpSpc; p <= Grnd; p++) {
    battle(noOfGroups, gp, en, p, combatData, details, casualties, killed);
  }

  advanceGroups(noOfGroups, gp);

  if (allGroupsDestroyed(noOfGroups, gp)) {
    result = AttDestroyedART;
  } else if (result !== AttRetreatsART) {
    if (enemySurrenders(noOfGroups, gp, en, casualties, killed, combatData)) result = DefConqueredART;
  }
  return result;
}

/** NoMenLeft (nested in FleetRetreats): every live group is still a ship group. */
function noMenLeft(noOfGroups: number, gp: GroupArray): boolean {
  let i = noOfGroups;
  while (i > 0 && (gp[i].sta === GDst || (gp[i].typ >= fgt && gp[i].typ <= trn))) i--;
  return i === 0;
}

/**
 * FleetRetreats: after round 30 a fleet with no troops landed gives up.
 * VAR Result is in/out → passed and returned. `en`, `combatData` and
 * `retrIndex` are not used by the Pascal body (the retreat index has no effect).
 */
function fleetRetreats(
  noOfGroups: number,
  gp: GroupArray,
  engageRound: number,
  result: AttackResultTypes,
): AttackResultTypes {
  if (engageRound > 30 && noMenLeft(noOfGroups, gp)) result = AttRetreatsART;
  if (engageRound > MaxEngageRounds) result = AttRetreatsART; // PORT-GUARD: see MaxEngageRounds
  return result;
}

/** TransportsLeft: every live group is a transport group. */
function transportsLeft(noOfGroups: number, gp: GroupArray): boolean {
  let i = noOfGroups;
  while (i > 0 && (gp[i].sta === GDst || gp[i].typ === jtn || gp[i].typ === trn)) i--;
  return i === 0;
}

/**
 * The Targetting step of FleetEngage (ATTNPE.PAS): gives every live group the best target in
 * its shell and, when nothing can be shot at, orders the warships to advance. Mutates `gp`
 * (trg, sta) only; draws no random numbers. Exported so the player's battle screen can offer
 * the same choices as a suggestion.
 */
export function fleetTargetting(noOfGroups: number, gp: GroupArray, en: EnemyArray, intent: AttackIntentionTypes): void {
  let targetAvailable = false;
  let check = false;
  // PASCAL-BUG: GeneralPos is uninitialised when no group is alive (only possible with an empty
  // fleet; AllAdvance then has nothing to move anyway). (OnSameOrbit is computed but never used.)
  let generalPos: ShellPos = DpSpc;

  for (let i = 1; i <= noOfGroups; i++) {
    const g = gp[i];
    if (g.sta !== GDst) {
      if (!check) {
        generalPos = g.pos;
        check = true;
      }

      const { noOfTargets, target } = getTargetArray(g.pos, en);
      if (noOfTargets > 0) {
        targetAvailable = true;
        prioritizeTargetArray(g.typ, g.num, intent, noOfTargets, target);
        g.trg = getBestTarget(noOfTargets, target, g.trg);
      }
    }
  }

  if (!targetAvailable && generalPos !== SbOrb) allAdvance(noOfGroups, gp);
}

/**
 * FleetEngage: fights a fleet-vs-fleet battle to the end.
 * `gp` and `en` are mutated in place. VAR Casualties, Killed and Result are
 * outputs → returned { casualties, killed, result }.
 */
function fleetEngage(
  noOfGroups: number,
  gp: GroupArray,
  en: EnemyArray,
  combatData: CombatDataRecord,
  retrIndex: Index,
  intent: AttackIntentionTypes,
): { casualties: AttackArray; killed: AttackArray; result: AttackResultTypes } {
  void retrIndex;

  const targetting = (): void => fleetTargetting(noOfGroups, gp, en, intent);

  const killed = newAttackArray();
  const casualties = newAttackArray();
  let result: AttackResultTypes = NoART;
  let engageRound = 0;

  do {
    engageRound++;
    result = fleetRetreats(noOfGroups, gp, engageRound, result);
    targetting();
    result = groupEngage(noOfGroups, gp, en, combatData, killed, casualties, result);
  } while (!(result !== NoART));

  return { casualties, killed, result };
}

/**
 * The Targetting step of WorldEngage (ATTNPE.PAS): as fleetTargetting, but against a world:
 * landed troops fight the defending troops, and when nothing can be shot at the transports
 * (or, failing that, the warships) advance. Mutates `gp` (trg, sta) only; no random numbers.
 */
export function worldTargetting(noOfGroups: number, gp: GroupArray, en: EnemyArray, intent: AttackIntentionTypes): void {
  let targetAvailable = false;
  let check = false;
  // PASCAL-BUG: LowestPos is uninitialised when no group is alive (only possible with an empty
  // fleet; neither advance has anything to move then). (GeneralPos/OnSameOrbit are never used.)
  let lowestPos: ShellPos = DpSpc;

  for (let i = 1; i <= noOfGroups; i++) {
    const g = gp[i];
    if (g.sta !== GDst) {
      if (check) {
        if (g.pos > lowestPos) lowestPos = g.pos;
      } else {
        lowestPos = g.pos;
        check = true;
      }

      const { noOfTargets, target } = getTargetArray(g.pos, en);
      if (noOfTargets > 0) {
        targetAvailable = true;
        prioritizeTargetArray(g.typ, g.num, intent, noOfTargets, target);
        g.trg = getBestTarget(noOfTargets, target, g.trg);
      }

      // (forced even when only ninjas defend: troops on the ground never target nnj)
      if (g.pos === Grnd) g.trg = men;
    }
  }

  if (!targetAvailable) {
    if (lowestPos === SbOrb || transportsLeft(noOfGroups, gp)) trnAdvance(noOfGroups, gp);
    else allAdvance(noOfGroups, gp);
  }
}

/**
 * WorldEngage: fights a fleet-vs-world battle to the end.
 * `gp` and `en` are mutated in place. VAR Casualties, Killed and Result are
 * outputs → returned { casualties, killed, result }.
 */
function worldEngage(
  noOfGroups: number,
  gp: GroupArray,
  en: EnemyArray,
  combatData: CombatDataRecord,
  retrIndex: Index,
  intent: AttackIntentionTypes,
): { casualties: AttackArray; killed: AttackArray; result: AttackResultTypes } {
  void retrIndex;

  const targetting = (): void => worldTargetting(noOfGroups, gp, en, intent);

  const killed = newAttackArray();
  const casualties = newAttackArray();
  let result: AttackResultTypes = NoART;
  let engageRound = 0;

  do {
    engageRound++;
    result = fleetRetreats(noOfGroups, gp, engageRound, result);
    targetting();
    result = groupEngage(noOfGroups, gp, en, combatData, killed, casualties, result);
  } while (!(result !== NoART));

  return { casualties, killed, result };
}

/**
 * Pascal: PROCEDURE NPEAttack(FltID,Target: IDNumber; Intent: AttackIntentionTypes;
 *                             RetrIndex: Index; VAR Result: AttackResultTypes);
 *
 * Fleet `fltID` attacks `target` (planet, starbase, fleet, construction site
 * or stargate) to completion with the given intent; casualties are applied to
 * both sides and ResolveAttack is called. The attacking fleet may be destroyed.
 * (`retrIndex` is passed down but never consulted by the original.)
 *
 * VAR mapping: Result is output only → RETURN VALUE.
 * PASCAL-BUG: if the target is none of Pln/Base/Flt/Con/Gate the Pascal leaves
 * Result unassigned; the port returns NoART.
 */
export function npeAttack(
  fltID: IDNumber,
  target: IDNumber,
  intent: AttackIntentionTypes,
  retrIndex: Index,
): AttackResultTypes {
  let result: AttackResultTypes = NoART; // PASCAL-BUG: unassigned for other target types

  const hkSurprise = forcesUnknown(fltID, target);
  const attEmp = getStatus(fltID);
  // (Pascal also reads DefEmp:=GetStatus(Target), never used.)

  if (target.objTyp === Pln || target.objTyp === Base || target.objTyp === Flt) {
    const combatData = calculateCombatData(attEmp, fltID, target);
    const gp = newGroupArray();
    const noOfGroups = defaultDistribution(fltID, gp);
    const en = getEnemy(target);

    const r = target.objTyp === Flt
      ? fleetEngage(noOfGroups, gp, en, combatData, retrIndex, intent)
      : worldEngage(noOfGroups, gp, en, combatData, retrIndex, intent);
    result = r.result;

    restoreCombatant(fltID, r.casualties);
    restoreCombatant(target, r.killed);

    const capture = intent !== DestTrnAIT;
    resolveAttack(result, fltID, target, hkSurprise, capture, r.casualties, r.killed);
  } else if (target.objTyp === Con || target.objTyp === Gate) {
    destroyConstructionOrGate(attEmp, hkSurprise, target);
    result = DefConqueredART;
  }
  return result;
}
