/**
 * Combat resolution shared by player attacks and NPE attacks.
 *
 * Translated from ATTACK.PAS. API STUB: signatures are final, bodies are not yet translated.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { tbl } from './int';
import {
  AttackTypes, DefnsArray, Empire, IDNumber, Index, IndusArray, ObjectTypes, PlanetSet, Population,
  Resources, ShellPos, ShipArray, ShipTypes, TechLevel,
  DpSpc, Grnd, NoOfTechnologyTypes, NoRes, PreTchLvl, Void, newResArray,
} from './types';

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

/* --------------------------------------------------------------- procedures */

/**
 * Pascal: PROCEDURE AdvanceGroups(NoOfGroups: Word; VAR Gp: GroupArray);
 *
 * Moves every advancing group one shell down and every retreating group one
 * shell up; transports reaching the ground turn into their ground troops.
 * `gp` is mutated in place.
 */
export function advanceGroups(noOfGroups: number, gp: GroupArray): void {
  void noOfGroups; void gp;
  throw new Error('not implemented: advanceGroups');
}

/**
 * Pascal: FUNCTION AllGroupsDestroyed(NoOfGroups: Byte; VAR Gp: GroupArray): Boolean;
 *
 * True if every group 1..noOfGroups has sta = GDst. `gp` is input only.
 */
export function allGroupsDestroyed(noOfGroups: number, gp: GroupArray): boolean {
  void noOfGroups; void gp;
  throw new Error('not implemented: allGroupsDestroyed');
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
  void noOfGroups; void gp; void en; void curPos; void combatData; void details; void casualties; void killed;
  throw new Error('not implemented: battle');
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
  void attacker; void fltID; void targetID;
  throw new Error('not implemented: calculateCombatData');
}

/**
 * Pascal: PROCEDURE ConquerWorld(WorldID: IDNumber; Emp: Empire);
 *
 * Hands `worldID` over to `emp`: changes status, lowers efficiency, adjusts
 * the revolution index, and scouts the sector for the new owner.
 */
export function conquerWorld(worldID: IDNumber, emp: Empire): void {
  void worldID; void emp;
  throw new Error('not implemented: conquerWorld');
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
  void fltID; void gp;
  throw new Error('not implemented: defaultDistribution');
}

/**
 * Pascal: PROCEDURE DestroyConstructionOrGate(Emp: Empire; ForcesUnk: Boolean; TargetID: IDNumber);
 *
 * Destroys the construction site or stargate `targetID` (attacker `emp`),
 * raises the owner's total revolution index and sends the owner the news
 * (anonymous if `forcesUnk`).
 */
export function destroyConstructionOrGate(emp: Empire, forcesUnk: boolean, targetID: IDNumber): void {
  void emp; void forcesUnk; void targetID;
  throw new Error('not implemented: destroyConstructionOrGate');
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
  void noOfGroups; void gp; void en; void casualties; void killed; void combatData;
  throw new Error('not implemented: enemySurrenders');
}

/**
 * Pascal: FUNCTION ForcesUnknown(FltID,Target: IDNumber): Boolean;
 *
 * True if the attacker is a small (<=500 hkr) hunter-killer fleet that the
 * target's empire has not scouted (the victim does not learn who attacked).
 */
export function forcesUnknown(fltID: IDNumber, target: IDNumber): boolean {
  void fltID; void target;
  throw new Error('not implemented: forcesUnknown');
}

/**
 * Pascal: PROCEDURE GetEnemy(Target: IDNumber; VAR En: EnemyArray);
 *
 * Builds the defender's forces per shell from the target's ships, defenses,
 * troops and its empire's defense settings.
 * VAR mapping: En is output only (FillChar'd first) → returned as a fresh array.
 */
export function getEnemy(target: IDNumber): EnemyArray {
  void target;
  throw new Error('not implemented: getEnemy');
}

/**
 * Pascal: FUNCTION HolocaustEffectiveness(FltID,WorldID: IDNumber): Index;
 *
 * 0..100: how effective a holocaust attack by the fleet on the world would be.
 */
export function holocaustEffectiveness(fltID: IDNumber, worldID: IDNumber): Index {
  void fltID; void worldID;
  throw new Error('not implemented: holocaustEffectiveness');
}

/**
 * Pascal: PROCEDURE HolocaustWorld(Emp: Empire; Effectiveness: Index;
 *                                  WorldID,FltID: IDNumber; VAR Losses: ShipArray;
 *                                  VAR IndusDest: IndusArray; VAR Deaths: Population;
 *                                  VAR Revert: Boolean; VAR Result: HoloResultTypes);
 *
 * Carries out a nuclear attack on the population and industry of a world (or
 * the world surrenders, if independent).
 *
 * VAR mapping: all five VAR parameters are outputs → returned object
 * { losses, indusDest, deaths, revert, result } (fresh arrays).
 * PASCAL-BUG (for the translator): in the "world surrenders" branch the Pascal
 * never assigns Revert (return `false`) and passes an uninitialised EnemyRev to
 * ChangeTotalRevIndex.
 */
export function holocaustWorld(
  emp: Empire,
  effectiveness: Index,
  worldID: IDNumber,
  fltID: IDNumber,
): { losses: ShipArray; indusDest: IndusArray; deaths: Population; revert: boolean; result: HoloResultTypes } {
  void emp; void effectiveness; void worldID; void fltID;
  throw new Error('not implemented: holocaustWorld');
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
  void player; void lamToUse; void target;
  throw new Error('not implemented: lamAttack');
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
  void result; void fltID; void target; void hkAttack; void capture; void casualties; void killed;
  throw new Error('not implemented: resolveAttack');
}

/**
 * Pascal: PROCEDURE RestoreCombatant(ObjID: IDNumber; VAR Casualties: AttackArray);
 *
 * Subtracts `casualties` from the ships, troops (men, nnj) and — for worlds —
 * defenses of `objID`; rebalances a fleet's cargo and caps its fuel.
 * `casualties` is input only.
 */
export function restoreCombatant(objID: IDNumber, casualties: AttackArray): void {
  void objID; void casualties;
  throw new Error('not implemented: restoreCombatant');
}
