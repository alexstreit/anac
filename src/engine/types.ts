/**
 * Core types and primitive structures.
 *
 * Translated from TYPES.PAS, GALAXY.PAS and DATASTRC.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Conventions (see PORTING.md):
 *  - Every Pascal enumeration is a numeric TS enum whose members are ALSO
 *    exported as bare constants with their exact Pascal spelling, so
 *    translated code reads like the original (`ships[fgt]`, `Empire1`).
 *  - Arrays indexed by an enum or subrange are plain JS arrays indexed by the
 *    ordinal (holes below the subrange start are simply unused).
 *  - Arrays declared [1..N] are 1-based here too (index 0 unused).
 *  - Pascal SETs are `Set<number>`.
 *  - XYCoord, IDNumber and Location are IMMUTABLE value objects.
 */

/* ---------------------------------------------------------------- constants */

export const MaxNoOfScenarios = 10;
export const MaxNoOfSavedGames = 20;

export const MaxNoOfPlanets = 200;
export const MaxNoOfStarbases = 100;
export const NoOfFleetsPerEmpire = 30;
export const MaxNoOfFleets = 240; // NoOfFleetsPerEmpire * NoOfEmpires
export const MaxNoOfStargates = 50;
export const MaxNoOfConstrSites = 50;
export const MaxNoOfWanderers = 20;
export const MaxNoOfMessages = 10;
export const MaxNoOfNewsItems = 200;

export const NoOfProbesPerEmpire = 10;
export const NoOfNamesPerEmpire = 100;

export const MaxNoOfNPEObjectives = 25;
export const MaxNoOfParameters = 10;

export const MaxResources = 9999;
export const MaxInt = 32767;
export const MaxSizeOfGalaxy = 100;

/* -------------------------------------------------------------------- enums */

export enum Empire { Empire1, Empire2, Empire3, Empire4, Empire5, Empire6, Empire7, Empire8, Indep }
export const { Empire1, Empire2, Empire3, Empire4, Empire5, Empire6, Empire7, Empire8, Indep } = Empire;
export const MaxNoOfEmpires: Empire = Empire8;

export enum Directions { NoDir, No, Ne, Ea, Se, So, Sw, We, Nw }
export const { NoDir, No, Ne, Ea, Se, So, Sw, We, Nw } = Directions;

/** Technology and resources. Subranges below. */
export enum TechnologyTypes {
  NoRes, LAM, def, GDM, ion,
  fgt, hkr, jmp, jtn, pen, ssp, trn,
  men, nnj, amb, che, met, sup, tri,
  SRM, cmm, frt, cmp, out, gte, lnk, dis, ter,
}
export const {
  NoRes, LAM, def, GDM, ion,
  fgt, hkr, jmp, jtn, pen, ssp, trn,
  men, nnj, amb, che, met, sup, tri,
  SRM, cmm, frt, cmp, out, gte, lnk, dis, ter,
} = TechnologyTypes;

export const FirstResource = LAM;
export const LastResource = tri;
export const FirstWarMachine = LAM;
export const LastWarMachine = trn;
/** Number of TechnologyTypes values; the length of every resource-indexed array. */
export const NoOfTechnologyTypes = 28;

// Pascal subranges of TechnologyTypes. All are the same TS type; the subrange
// bounds are documented here and must be respected by loops:
//   ResourceTypes = NoRes..tri     ShipTypes     = fgt..trn
//   RawMTypes     = che..tri       CargoTypes    = men..tri
//   DefnsTypes    = LAM..ion       AttackTypes   = NoRes..nnj
//   ConstrTypes   = SRM..dis       StarbaseTypes = cmm..out
//   StargateTypes = gte..dis
export type ResourceTypes = TechnologyTypes;
export type ShipTypes = TechnologyTypes;
export type RawMTypes = TechnologyTypes;
export type CargoTypes = TechnologyTypes;
export type DefnsTypes = TechnologyTypes;
export type AttackTypes = TechnologyTypes;
export type ConstrTypes = TechnologyTypes;
export type StarbaseTypes = TechnologyTypes;
export type StargateTypes = TechnologyTypes;

export enum TechLevel {
  PreTchLvl, PrimitLvl, PreAtmLvl, AtomicLvl,
  PreWrpLvl, WrpTchLvl, JmpTchLvl, BioTchLvl, StrTchLvl,
  PreGteLvl, GteTchLvl,
}
export const {
  PreTchLvl, PrimitLvl, PreAtmLvl, AtomicLvl,
  PreWrpLvl, WrpTchLvl, JmpTchLvl, BioTchLvl, StrTchLvl,
  PreGteLvl, GteTchLvl,
} = TechLevel;

export enum WorldClass {
  AmbCls, ArdCls, ArtCls, BarCls, ClsJ, ClsK, ClsL, ClsM,
  DrtCls, EthCls, FstCls, GsGCls, HLfCls, IceCls, JngCls,
  OcnCls, ParCls, PsnCls, RnsCls, UndCls, TerCls, VlcCls,
}
export const {
  AmbCls, ArdCls, ArtCls, BarCls, ClsJ, ClsK, ClsL, ClsM,
  DrtCls, EthCls, FstCls, GsGCls, HLfCls, IceCls, JngCls,
  OcnCls, ParCls, PsnCls, RnsCls, UndCls, TerCls, VlcCls,
} = WorldClass;

export enum WorldTypes {
  AgrTyp, AmbTyp, BseTyp, BseSTyp, CapTyp, CheTyp, IndTyp,
  JmpTyp, JmpSTyp, MinTyp, NnjTyp, OutTyp, RawTyp, RawSTyp, StrTyp,
  StrSTyp, TrnTyp, TrnSTyp, RsrTyp, TerTyp, TriTyp,
}
export const {
  AgrTyp, AmbTyp, BseTyp, BseSTyp, CapTyp, CheTyp, IndTyp,
  JmpTyp, JmpSTyp, MinTyp, NnjTyp, OutTyp, RawTyp, RawSTyp, StrTyp,
  StrSTyp, TrnTyp, TrnSTyp, RsrTyp, TerTyp, TriTyp,
} = WorldTypes;

export enum IndusTypes { BioInd, CheInd, MinInd, SYGInd, SYJInd, SYSInd, SYTInd, SupInd, TriInd }
export const { BioInd, CheInd, MinInd, SYGInd, SYJInd, SYSInd, SYTInd, SupInd, TriInd } = IndusTypes;
export const NoOfIndusTypes = 9;

export enum SpecialConditions { AmbAddict, Holocst, Plague, SelfSuff, Virgin }
export const { AmbAddict, Holocst, Plague, SelfSuff, Virgin } = SpecialConditions;

export enum EmpireModifiers {
  /** Empire lost if capital conquered. */
  CentralEMD, Reserved1EMD, Reserved2EMD, Reserved3EMD, Reserved4EMD, Reserved5EMD, Reserved6EMD,
}
export const { CentralEMD } = EmpireModifiers;

export enum FleetTypes { Standard, JumpFleet, HKFleet, Penetrator, AdvWrpFleet }
export const { Standard, JumpFleet, HKFleet, Penetrator, AdvWrpFleet } = FleetTypes;

export enum FleetStatus { FReady, FInTrans, FInactive, FLost }
export const { FReady, FInTrans, FInactive, FLost } = FleetStatus;

export enum ProbeStatus { PReady, PInTrans, PAtDest, PLost }
export const { PReady, PInTrans, PAtDest, PLost } = ProbeStatus;

export enum ObjectTypes { Void, Con, Pln, Base, Gate, BlkHl, Plsr, WrmHl, Flt, DestFlt, Wndr, ArtOBJ }
export const { Void, Con, Pln, Base, Gate, BlkHl, Plsr, WrmHl, Flt, DestFlt, Wndr, ArtOBJ } = ObjectTypes;

export enum NebulaTypes { NoNeb, Nebula, DarkNebula, DenseNebula }
export const { NoNeb, Nebula, DarkNebula, DenseNebula } = NebulaTypes;

export enum ShellPos { DpSpc, HiOrb, Orbit, SbOrb, Grnd }
export const { DpSpc, HiOrb, Orbit, SbOrb, Grnd } = ShellPos;

/* ------------------------------------------------------------ scalar ranges */

/** 0..MaxResources */
export type Resources = number;
/** 0..100 */
export type Index = number;
/** 0..999 */
export type IndusIndex = number;
/** 0..MaxResources */
export type Population = number;
/** 0..9999 warp link frequency */
export type Freq = number;
/** 0..MaxSizeOfGalaxy */
export type Coordinate = number;
/** Bit pairs per industry, see GetISSP/SetISSP in primintr. */
export type SelfSuffConditions = number;

/* --------------------------------------------------- primitive value records */

/** IMMUTABLE. Build with `id()`. Compare with `sameID()`. */
export interface IDNumber {
  readonly objTyp: ObjectTypes;
  readonly index: number;
}

/** IMMUTABLE. Build with `xy()`. Compare with `sameXY()`. */
export interface XYCoord {
  readonly x: Coordinate;
  readonly y: Coordinate;
}

/** IMMUTABLE. Build with `loc()`. Compare with `sameLocation()`. */
export interface Location {
  readonly xy: XYCoord;
  readonly id: IDNumber;
}

export function id(objTyp: ObjectTypes, index: number): IDNumber {
  return Object.freeze({ objTyp, index });
}
export function xy(x: number, y: number): XYCoord {
  return Object.freeze({ x, y });
}
export function loc(xyc: XYCoord, idn: IDNumber): Location {
  return Object.freeze({ xy: xyc, id: idn });
}

export const EmptyQuadrant: IDNumber = id(Void, 0);
export const Limbo: XYCoord = xy(0, 0);
/** A Location with everything zeroed (Pascal FillChar(Loc,SizeOf(Loc),0)). */
export const NoLocation: Location = loc(Limbo, EmptyQuadrant);
export const NoSRMField = Indep * 16;

/* ------------------------------------------------------------------- arrays */

/** Indexed by TechnologyTypes ordinal; valid range fgt..trn. Length NoOfTechnologyTypes. */
export type ShipArray = number[];
/** Indexed by TechnologyTypes ordinal; valid range men..tri. */
export type CargoArray = number[];
/** Indexed by TechnologyTypes ordinal; valid range LAM..ion. */
export type DefnsArray = number[];
/** Indexed by TechnologyTypes ordinal; valid range LAM..tri. */
export type ResourceArray = number[];
export type TotalShipArray = number[];
export type TotalCargoArray = number[];
/** Indexed by IndusTypes. Length NoOfIndusTypes. */
export type IndusArray = number[];
export type IndusRArray = number[];
export type IndusDistArray = number[];

/** A zeroed ShipArray / CargoArray / DefnsArray / ResourceArray. */
export function newResArray(): number[] {
  return new Array<number>(NoOfTechnologyTypes).fill(0);
}
export function newIndusArray(): number[] {
  return new Array<number>(NoOfIndusTypes).fill(0);
}

/* --------------------------------------------------------------------- sets */

export type EmpireSet = Set<Empire>;
/** SET OF Empire1..Empire8 */
export type ScoutSet = Set<Empire>;
export type FleetSet = Set<number>;
export type PlanetSet = Set<number>;
export type TechnologySet = Set<TechnologyTypes>;
export type ResourceSet = Set<TechnologyTypes>;
export type SetOfSpecialConditions = Set<SpecialConditions>;
export type SetOfEmpireModifiers = Set<EmpireModifiers>;

/* ------------------------------------------------------------------- galaxy */

export interface SectorRecord {
  /** ID of object in this sector */
  obj: IDNumber;
  /** set of empires that have a fleet here */
  flts: ScoutSet;
  /** set of empires that know about the mine */
  mineScout: ScoutSet;
  /** low 4 bits = NebulaTypes; high 4 bits = empire whose mine is placed (Indep = none) */
  special: number;
}

export function newSectorRecord(): SectorRecord {
  return { obj: EmptyQuadrant, flts: new Set(), mineScout: new Set(), special: NoSRMField };
}

/* ----------------------------------------------------------------- universe */

export interface PlanetRecord {
  xy: XYCoord;
  emp: Empire;
  scoutedBy: ScoutSet;
  knownBy: ScoutSet;

  cls: WorldClass;
  typ: WorldTypes;
  impExp: SelfSuffConditions;
  tech: TechLevel;
  eff: Index;
  revIndex: Index;
  special: SetOfSpecialConditions;
  terraformTarget: WorldClass;

  pop: Population;
  ships: ShipArray;
  cargo: CargoArray;
  defns: DefnsArray;
  indus: IndusArray;

  triReserve: number;
}

export interface StarbaseRecord {
  xy: XYCoord;
  emp: Empire;
  scoutedBy: ScoutSet;
  knownBy: ScoutSet;

  sTyp: StarbaseTypes;
  typ: WorldTypes;
  tech: TechLevel;
  eff: Index;
  revIndex: Index;
  special: SetOfSpecialConditions;

  pop: Population;
  ships: ShipArray;
  cargo: CargoArray;
  defns: DefnsArray;
  indus: IndusArray;

  /** years until starbase moves */
  move: number;
  dest: XYCoord;
  status: FleetStatus;
}

/** Fleet order program (ORDERS.PAS). */
export enum CommandTypes { NoCOM, DestCOM, TransCOM, RepeatCOM, AbortCOM, SweepCOM, StopCOM, WaitCOM }
export const { NoCOM, DestCOM, TransCOM, RepeatCOM, AbortCOM, SweepCOM, StopCOM, WaitCOM } = CommandTypes;

/** Pascal variant record: `loc` is used by DestCOM; `res`/`trns` by TransCOM. */
export interface CommandRecord {
  typ: CommandTypes;
  loc: Location;
  res: ResourceTypes;
  trns: number;
}

/** Pascal OrderStructure (Len + heap pointer) becomes a plain array of commands (1st command = index 0). */
export type OrderStructure = CommandRecord[];

export interface FleetRecord {
  xy: XYCoord;
  emp: Empire;
  scoutedBy: ScoutSet;

  ships: ShipArray;
  cargo: CargoArray;

  dest: XYCoord;
  status: FleetStatus;

  /**
   * Fuel. Pascal stores FuelHigh*MaxInt+Fuel in a Byte+Integer pair; here it is
   * one number holding the same (integral) value. See get/setFleetFuel.
   */
  fuel: number;

  knownBy: ScoutSet;

  /** next order statement to execute (Pascal NextOrder byte) */
  nextOrder: number;
  /** compiled orders (Pascal OrderData pointer) */
  orders: OrderStructure;

  npeDataIndex: number;
}

export interface StargateRecord {
  xy: XYCoord;
  emp: Empire;
  scoutedBy: ScoutSet;
  knownBy: ScoutSet;

  gTyp: StargateTypes;
  dest: XYCoord;
  /** Warp link frequency, indexed by Empire (Empire1..Indep) */
  wlf: Freq[];
}

export interface ConstrRecord {
  xy: XYCoord;
  emp: Empire;
  scoutedBy: ScoutSet;
  knownBy: ScoutSet;

  cTyp: ConstrTypes;
  timeToCompletion: number;
}

/** Player-defined name (Pascal linked list NameRecord; here an array element). */
export interface NameRecord {
  name: string; // String8
  coord: Location;
}

/** [ShellPos][ShipTypes ordinal] of Index */
export type DefenseDistributionArray = number[][];

export interface DefenseRecord {
  shellDefDist: DefenseDistributionArray;
  starbaseDefDist: DefenseDistributionArray;
}

export interface ProbeRecord {
  dest: XYCoord;
  status: ProbeStatus;
}

export interface EmpireDataRecord {
  inUse: boolean;
  isAPlayer: boolean;
  empireName: string; // String32
  pass: string; // String8

  timeLeft: number;
  capital: IDNumber;

  defenseSettings: DefenseRecord;

  /** [1..NoOfProbesPerEmpire] */
  probe: ProbeRecord[];

  /** Pascal linked list Names..LastName, in list order. */
  names: NameRecord[];

  totalRevIndex: number;

  technologyLevel: TechLevel;
  technology: TechnologySet;

  isAnEmpress: boolean;
  revFactor: number;
  founding: number;
  modifiers: SetOfEmpireModifiers;
}

export interface UniverseRecord {
  /** [1..MaxNoOfPlanets] */
  planet: PlanetRecord[];
  /** [1..MaxNoOfStarbases] */
  starbase: StarbaseRecord[];
  /** [1..MaxNoOfFleets]; null when the slot is free (Pascal nil pointer) */
  fleet: (FleetRecord | null)[];
  /** [1..MaxNoOfStargates] */
  stargate: StargateRecord[];
  /** [1..MaxNoOfConstrSites] */
  constr: ConstrRecord[];
  /** [Empire1..Indep] */
  empireData: EmpireDataRecord[];
}

/* --------------------------------------------------------- zero constructors */

export function newDefenseDistributionArray(): DefenseDistributionArray {
  const a: number[][] = [];
  for (let s = DpSpc; s <= Grnd; s++) a.push(newResArray());
  return a;
}

export function newDefenseRecord(): DefenseRecord {
  return { shellDefDist: newDefenseDistributionArray(), starbaseDefDist: newDefenseDistributionArray() };
}

export function newPlanetRecord(): PlanetRecord {
  return {
    xy: Limbo, emp: Empire1, scoutedBy: new Set(), knownBy: new Set(),
    cls: AmbCls, typ: AgrTyp, impExp: 0, tech: PreTchLvl, eff: 0, revIndex: 0,
    special: new Set(), terraformTarget: AmbCls,
    pop: 0, ships: newResArray(), cargo: newResArray(), defns: newResArray(), indus: newIndusArray(),
    triReserve: 0,
  };
}

export function newStarbaseRecord(): StarbaseRecord {
  return {
    xy: Limbo, emp: Empire1, scoutedBy: new Set(), knownBy: new Set(),
    sTyp: NoRes, typ: AgrTyp, tech: PreTchLvl, eff: 0, revIndex: 0, special: new Set(),
    pop: 0, ships: newResArray(), cargo: newResArray(), defns: newResArray(), indus: newIndusArray(),
    move: 0, dest: Limbo, status: FReady,
  };
}

export function newFleetRecord(): FleetRecord {
  return {
    xy: Limbo, emp: Empire1, scoutedBy: new Set(),
    ships: newResArray(), cargo: newResArray(),
    dest: Limbo, status: FReady, fuel: 0, knownBy: new Set(),
    nextOrder: 0, orders: [], npeDataIndex: 0,
  };
}

export function newStargateRecord(): StargateRecord {
  return {
    xy: Limbo, emp: Empire1, scoutedBy: new Set(), knownBy: new Set(),
    gTyp: NoRes, dest: Limbo, wlf: new Array<number>(Indep + 1).fill(0),
  };
}

export function newConstrRecord(): ConstrRecord {
  return {
    xy: Limbo, emp: Empire1, scoutedBy: new Set(), knownBy: new Set(),
    cTyp: NoRes, timeToCompletion: 0,
  };
}

export function newEmpireDataRecord(): EmpireDataRecord {
  const probe: ProbeRecord[] = [];
  for (let i = 0; i <= NoOfProbesPerEmpire; i++) probe.push({ dest: Limbo, status: PReady });
  return {
    inUse: false, isAPlayer: false, empireName: '', pass: '',
    timeLeft: 0, capital: EmptyQuadrant,
    defenseSettings: newDefenseRecord(),
    probe, names: [],
    totalRevIndex: 0, technologyLevel: PreTchLvl, technology: new Set(),
    isAnEmpress: false, revFactor: 0, founding: 0, modifiers: new Set(),
  };
}

export function newUniverseRecord(): UniverseRecord {
  const u: UniverseRecord = { planet: [], starbase: [], fleet: [], stargate: [], constr: [], empireData: [] };
  for (let i = 0; i <= MaxNoOfPlanets; i++) u.planet.push(newPlanetRecord());
  for (let i = 0; i <= MaxNoOfStarbases; i++) u.starbase.push(newStarbaseRecord());
  for (let i = 0; i <= MaxNoOfFleets; i++) u.fleet.push(null);
  for (let i = 0; i <= MaxNoOfStargates; i++) u.stargate.push(newStargateRecord());
  for (let i = 0; i <= MaxNoOfConstrSites; i++) u.constr.push(newConstrRecord());
  for (let e = Empire1; e <= Indep; e++) u.empireData.push(newEmpireDataRecord());
  return u;
}

/* ------------------------------------------------- news / messages (records) */

/** TEXTSTRC.PAS TextStructure (linked list of lines) is a plain array of lines. */
export type TextStructure = string[];

/** NEWS.PAS NewsRecord. `headline` is a NewsTypes value (enum lives in news.ts). */
export interface NewsRecord {
  headline: number;
  loc1: Location;
  parm1: number;
  parm2: number;
  parm3: number;
}

/** MESS.PAS MessageRecord. */
export interface MessageRecord {
  sender: Empire;
  recipient: ScoutSet;
  readBy: ScoutSet;
  read: boolean;
  intercepted: boolean;
  mesText: TextStructure;
}
