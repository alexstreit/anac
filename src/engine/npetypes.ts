/**
 * Types for the non-player empires (computer opponents).
 *
 * Translated from NPETYPES.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import {
  Empire, Empire1, Indep, IDNumber, EmptyQuadrant, Index,
  MaxSizeOfGalaxy, NoOfFleetsPerEmpire, MaxNoOfStarbases,
} from './types';

export const MaxNoOfBlocks = Math.trunc(MaxSizeOfGalaxy / 5);

export enum NPEmpireTypes {
  NoNPE,
  /** Pirate empire */
  PirateNPE,
  /** Passive empire, but easy to provoke */
  Kingdom1NPE,
  /** Aggressive empire, attacks others */
  Kingdom2NPE,
  BerserkerNPE,
  GuardianNPE,
  TraderNPE,
}
export const { NoNPE, PirateNPE, Kingdom1NPE, Kingdom2NPE, BerserkerNPE, GuardianNPE, TraderNPE } = NPEmpireTypes;

export interface NPECharacterRecord {
  impGene: Index;
  defGene: Index;
  offGene: Index;
  factorGene: Index;
  randomGene: Index;

  defensive: Index;
  offensive: Index;
  techno: Index;
  provoke: Index;
  imperialist: Index;
  worldPower: Index;
  honorable: Index;
  sphereX: Index;
  clock: number;
  offset: number;
}

export enum MissionTypes {
  NoMSN,
  ReturnMSN,
  HKMSN,
  WaitForTrnMSN,
  AttackTrnMSN,
  AttackWrldMSN,
  BSRKAttackMSN,
  BSRKReturnMSN,
  StackMSN,
  GuardMSN,
  ConquerMSN,
  JumpAttackMSN,
  RefuelMSN,
  SlowAttackMSN,
  RaidTrnMSN,
  SupplyMSN,
  SupplyTrnMSN,
}
export const {
  NoMSN, ReturnMSN, HKMSN, WaitForTrnMSN, AttackTrnMSN, AttackWrldMSN, BSRKAttackMSN, BSRKReturnMSN,
  StackMSN, GuardMSN, ConquerMSN, JumpAttackMSN, RefuelMSN, SlowAttackMSN, RaidTrnMSN, SupplyMSN, SupplyTrnMSN,
} = MissionTypes;

export enum BaseMissionTypes { NoBMS, DefendBMS, AttackBMS, FindHomeBMS, RefuelBMS, WaitForAttackBMS, WanderAroundBMS }
export const { NoBMS, DefendBMS, AttackBMS, FindHomeBMS, RefuelBMS, WaitForAttackBMS, WanderAroundBMS } = BaseMissionTypes;

export interface FleetDataRecord {
  mission: MissionTypes;
  targetID: IDNumber;
  homeBaseID: IDNumber;
  midway: IDNumber;
  waiting: number;
  blockX: number;
  blockY: number;
  /** Fleet index */
  index: number;
}
/** [1..NoOfFleetsPerEmpire] */
export type FleetDataArray = FleetDataRecord[];

export interface BaseDataRecord {
  mission: BaseMissionTypes;
  targetID: IDNumber;
  count: number;
}
/** [1..MaxNoOfStarbases] */
export type BaseDataArray = BaseDataRecord[];

export enum PolicyTypes { NoPLT, NeutralPLT, DefendPLT, HarassPLT, PreemptPLT, ConflictPLT, WarPLT }
export const { NoPLT, NeutralPLT, DefendPLT, HarassPLT, PreemptPLT, ConflictPLT, WarPLT } = PolicyTypes;

export interface StateDeptRecord {
  policy: PolicyTypes;
  attackChance: Index;
  totalMilitary: number;
  worlds: number;
  threatAssess: Index;
  aggressiveness: Index;
  /** positive: NPE has conquered some of its worlds; negative: NPE has worlds to take back. */
  balance: number;
}
/** [Empire1..Indep] */
export type StateDeptArray = StateDeptRecord[];

/** [1..MaxNoOfBlocks][1..MaxNoOfBlocks] */
export type HuntingGroundArray = number[][];

export interface PirateDataRecord {
  fleetData: FleetDataArray;
  huntingGround: HuntingGroundArray;
  /** [Empire1..Indep] */
  sheep: Index[];
}

export interface Kingdom1DataRecord {
  fleetData: FleetDataArray;
  state: StateDeptArray;
  persona: NPECharacterRecord;
}

export interface BerserkerDataRecord {
  fleetData: FleetDataArray;
  baseData: BaseDataArray;
}

export interface GuardianDataRecord {
  fleetData: FleetDataArray;
}

export type NPEData = PirateDataRecord | Kingdom1DataRecord | BerserkerDataRecord | GuardianDataRecord;

export interface NPEDataRecord {
  typ: NPEmpireTypes;
  /** Pascal untyped pointer, cast per `typ`. null = nil. */
  data: NPEData | null;
}

/* --------------------------------------------------------- zero constructors */

export function newFleetDataRecord(): FleetDataRecord {
  return {
    mission: NoMSN, targetID: EmptyQuadrant, homeBaseID: EmptyQuadrant, midway: EmptyQuadrant,
    waiting: 0, blockX: 0, blockY: 0, index: 0,
  };
}

export function newFleetDataArray(): FleetDataArray {
  const a: FleetDataArray = [];
  for (let i = 0; i <= NoOfFleetsPerEmpire; i++) a.push(newFleetDataRecord());
  return a;
}

export function newBaseDataArray(): BaseDataArray {
  const a: BaseDataArray = [];
  for (let i = 0; i <= MaxNoOfStarbases; i++) a.push({ mission: NoBMS, targetID: EmptyQuadrant, count: 0 });
  return a;
}

export function newStateDeptRecord(): StateDeptRecord {
  return { policy: NoPLT, attackChance: 0, totalMilitary: 0, worlds: 0, threatAssess: 0, aggressiveness: 0, balance: 0 };
}

export function newStateDeptArray(): StateDeptArray {
  const a: StateDeptArray = [];
  for (let e: Empire = Empire1; e <= Indep; e++) a.push(newStateDeptRecord());
  return a;
}

export function newNPECharacterRecord(): NPECharacterRecord {
  return {
    impGene: 0, defGene: 0, offGene: 0, factorGene: 0, randomGene: 0,
    defensive: 0, offensive: 0, techno: 0, provoke: 0, imperialist: 0, worldPower: 0, honorable: 0, sphereX: 0,
    clock: 0, offset: 0,
  };
}

export function newHuntingGroundArray(): HuntingGroundArray {
  const a: number[][] = [];
  for (let i = 0; i <= MaxNoOfBlocks; i++) a.push(new Array<number>(MaxNoOfBlocks + 1).fill(0));
  return a;
}
