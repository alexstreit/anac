/**
 * Game constants and balance tables.
 *
 * Translated from DATACNST.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Indexing (see PORTING.md): every table is indexed by the ordinal of the BASE
 * enum. Tables declared over a subrange (`ARRAY [LAM..trn]`) are built with
 * `tbl(lo, [...])`, so entries below the subrange start are holes.
 * Rows typed as CargoArray, and the rows of InitDefenseRecord, are instead dense
 * zero-filled arrays of length NoOfTechnologyTypes, because they have the same
 * shape as (and get copied into) game-state arrays.
 */
import { rangeSet, setOf, tbl, union } from './int';
import {
  NoOfTechnologyTypes,
  // TechnologyTypes
  LAM, def, GDM, ion,
  fgt, hkr, jmp, jtn, pen, ssp, trn,
  men, nnj, amb, che, met, sup, tri,
  SRM, cmm, cmp, out, gte, lnk, dis, ter,
  // TechLevel
  PreTchLvl, PrimitLvl, PreAtmLvl, AtomicLvl,
  PreWrpLvl, WrpTchLvl, JmpTchLvl, BioTchLvl, StrTchLvl, GteTchLvl,
  // WorldClass
  AmbCls, ArdCls, ArtCls, BarCls, ClsJ, ClsK, ClsL, ClsM,
  DrtCls, EthCls, FstCls, GsGCls, HLfCls, IceCls, JngCls,
  OcnCls, ParCls, PsnCls, RnsCls, UndCls, TerCls, VlcCls,
  // IndusTypes
  BioInd, CheInd, MinInd, SYGInd, SYJInd, SYSInd, SYTInd, SupInd, TriInd,
} from './types';
import type {
  CargoArray, DefenseRecord, IndusRArray, IndusTypes, TechLevel, TechnologySet,
  TechnologyTypes, WorldClass,
} from './types';

/** Dense, zero-filled resource-shaped row with `values` placed at lo, lo+1, ... */
function resRow(lo: number, values: number[]): number[] {
  const a = new Array<number>(NoOfTechnologyTypes).fill(0);
  for (let i = 0; i < values.length; i++) a[lo + i] = values[i];
  return a;
}

/** Pascal set constructor mixing single elements and ranges. */
function techSet(...parts: (TechnologyTypes | Set<TechnologyTypes>)[]): TechnologySet {
  let s: TechnologySet = new Set<TechnologyTypes>();
  for (const p of parts) s = union(s, typeof p === 'number' ? setOf(p) : p);
  return s;
}

/* ------------------------------------------- CONSTANTS USED IN CALCULATIONS */

// TIP constants:
//   These constants control the calculation of the TIP. The coefficient and the
//   exponent control the effect that population has on the TIP. Raising either
//   will increase the TIP.
export const K1 = 1.76;
export const K2 = 10;
export const K3 = 0.75;

// AP constants: these relate to the calculation of Absolute Production.
export const K4 = 0.0;
export const K5 = 2.0; // DO NOT Change
export const K6 = 11000.0;

// Industrial Distribution
export const SafetyAdj = 1.05; // Safety margin for distribution

// AMBROSIA CONSTANTS
export const AmbrosiaAdj = 1.45; // increase in industry due to ambrosia addiction.
export const DrugsPerBillion = 11.5; // kilotons of ambrosia needed per billion people.
export const ChanceToAddict = 25; // % chance per year to become addicted.
export const AddictDeathCoeff = 0.12; // 10s of millions of deaths per ton lacking.
export const AddictEffCoeff = 0.9; // points of eff lost per death.
export const AddictRevICoeff = 0.55; // points of rev per death.

// Supply constants: these control the production and consumption of supplies.
export const SuppliesPerBillion = 25; // megatons of supplies needed per billion people.

// Technology: the chance per year that an empire has of obtaining new technology.
export const TechIncCap = 12; // % chance for capital
export const TechIncUnv = 15; // % chance per university world
export const TechIncRns = 5; // % chance per ruins world
export const TechIncUnvRns = 17; // % chance for university on ruins world

export const TechLvlInc = 16; // % chance that world has of increasing tech.

/** ARRAY [TechnologyTypes] OF STRING[18] */
export const TechnologyName: string[] = [
  '', 'LAM', 'defense satellite', 'GDM', 'ion cannon',
  'fighter', 'hunter-killer', 'jumpship', 'jumptransport', 'penetrator',
  'starship', 'transport', 'troop', 'ninja', 'ambrosia', 'chemical',
  'metal', 'supply', 'trillum', 'SRM',
  'command base', 'fortress', 'industrial complex', 'outpost',
  'gate', 'link', 'disrupter', 'terraforming',
];

/** ARRAY [WorldTypes] OF STRING[21] */
export const TypeName: string[] = [
  'agricultural world',
  'ambrosia world',
  'base planet',
  'base planet',
  'capital',
  'chemical planet',
  'independent world',
  'jumpship base',
  'jumpship base',
  'metal mine',
  'ninja world',
  'outpost',
  'raw material mine',
  'raw material mine',
  'starship base',
  'starship base',
  'transport base',
  'transport base',
  'university world',
  'terraforming',
  'trillum mine',
];

/** ARRAY [WorldClass, 1..10] OF WorldClass. Inner rows are 1-based (index 0 unused). */
export const TerraformPotentialClasses: WorldClass[][] = [
  //                 Potential Classes:
  // Class:            1       2       3       4       5       6       7       8       9       10
  /* AmbCls */ tbl(1, [OcnCls,   ClsM,   ClsJ, AmbCls, AmbCls, AmbCls, AmbCls, AmbCls, AmbCls, AmbCls]),
  /* ArdCls */ tbl(1, [DrtCls, ArdCls, ArdCls, ArdCls, ArdCls, ArdCls, ArdCls, ArdCls, ArdCls, ArdCls]),
  /* ArtCls */ tbl(1, [ArtCls, ArtCls, ArtCls, ArtCls, ArtCls, ArtCls, ArtCls, ArtCls, ArtCls, ArtCls]),
  /* BarCls */ tbl(1, [VlcCls, BarCls, BarCls, BarCls, BarCls, BarCls, BarCls, BarCls, BarCls, BarCls]),
  /* ClsJ   */ tbl(1, [  ClsJ,   ClsK,   ClsL,   ClsM, EthCls, PsnCls, OcnCls,   ClsJ,   ClsJ,   ClsJ]),
  /* ClsK   */ tbl(1, [  ClsJ,   ClsK,   ClsL,   ClsM, EthCls, PsnCls, UndCls,   ClsK,   ClsK,   ClsK]),
  /* ClsL   */ tbl(1, [  ClsJ,   ClsK,   ClsL,   ClsM, EthCls, DrtCls, UndCls,   ClsL,   ClsL,   ClsL]),
  /* ClsM   */ tbl(1, [  ClsJ,   ClsK,   ClsL,   ClsM, EthCls, DrtCls, OcnCls,   ClsM,   ClsM,   ClsM]),
  /* DrtCls */ tbl(1, [  ClsL, ArdCls,   ClsM, DrtCls, DrtCls, DrtCls, DrtCls, DrtCls, DrtCls, DrtCls]),
  /* EthCls */ tbl(1, [FstCls, EthCls,   ClsJ,   ClsK,   ClsL,   ClsM, EthCls, EthCls, EthCls, EthCls]),
  /* FstCls */ tbl(1, [EthCls, JngCls, FstCls, FstCls, FstCls, FstCls, FstCls, FstCls, FstCls, FstCls]),
  /* GsGCls */ tbl(1, [PsnCls, GsGCls, GsGCls, GsGCls, GsGCls, GsGCls, GsGCls, GsGCls, GsGCls, GsGCls]),
  /* HLfCls */ tbl(1, [HLfCls, FstCls, EthCls, HLfCls, HLfCls, HLfCls, HLfCls, HLfCls, HLfCls, HLfCls]),
  /* IceCls */ tbl(1, [OcnCls, IceCls, IceCls, IceCls, IceCls, IceCls, IceCls, IceCls, IceCls, IceCls]),
  /* JngCls */ tbl(1, [ParCls, FstCls, JngCls, JngCls, JngCls, JngCls, JngCls, JngCls, JngCls, JngCls]),
  /* OcnCls */ tbl(1, [IceCls, AmbCls, OcnCls, OcnCls, OcnCls, OcnCls, OcnCls, OcnCls, OcnCls, OcnCls]),
  /* ParCls */ tbl(1, [ParCls, JngCls, ParCls, ParCls, ParCls, ParCls, ParCls, ParCls, ParCls, ParCls]),
  /* PsnCls */ tbl(1, [GsGCls,   ClsJ,   ClsK, PsnCls, PsnCls, PsnCls, PsnCls, PsnCls, PsnCls, PsnCls]),
  /* RnsCls */ tbl(1, [EthCls, RnsCls, RnsCls, RnsCls, RnsCls, RnsCls, RnsCls, RnsCls, RnsCls, RnsCls]),
  /* UndCls */ tbl(1, [VlcCls,   ClsK,   ClsL, UndCls, UndCls, UndCls, UndCls, UndCls, UndCls, UndCls]),
  /* TerCls */ tbl(1, [TerCls, TerCls, TerCls, TerCls, TerCls, TerCls, TerCls, TerCls, TerCls, TerCls]),
  /* VlcCls */ tbl(1, [UndCls, BarCls, VlcCls, VlcCls, VlcCls, VlcCls, VlcCls, VlcCls, VlcCls, VlcCls]),
];

/**
 * ARRAY [StarbaseTypes] OF Char (cmm..out). Map symbols.
 * Original CP437 bytes: #254 (■), #240 (≡), #227 (π), 'o'.
 */
export const BaseTypeData: string[] = tbl(cmm, [
  '■', // cmm: CP437 #254 ■
  '≡', // frt: CP437 #240 ≡
  'π', // cmp: CP437 #227 π
  'o', //      out
]);

/**
 * ARRAY [StargateTypes] OF Char (gte..dis). Map symbols.
 * Original bytes: #18, #24, '@'. #18 and #24 are control codes that the PC
 * text screen shows as the CP437 glyphs ↕ and ↑; they are written here as
 * those Unicode characters.
 */
export const GateTypeData: string[] = tbl(gte, [
  '↕', // gte: CP437 #18 ↕
  '↑', // lnk: CP437 #24 ↑
  '@', //      dis
]);

/** ARRAY [ResourceTypes] OF STRING[21] (NoRes..tri) */
export const ThingNames: string[] = [
  /* NUL */ '',
  /* LAM */ 'LAMs',
  /* def */ 'defense satellites',
  /* GDM */ 'GDMs',
  /* ion */ 'ion canons',
  /* fgt */ 'fighter squadrons',
  /* hkr */ 'hunter-killers',
  /* jmp */ 'jumpships',
  /* jtn */ 'jumptransports',
  /* pen */ 'penetrators',
  /* ssp */ 'starships',
  /* trn */ 'transports',
  /* men */ 'legions',
  /* nnj */ 'ninja legions',
  /* amb */ 'kilotons of ambrosia',
  /* che */ 'megatons of chemicals',
  /* met */ 'megatons of metals',
  /* sup */ 'megatons of supplies',
  /* tri */ 'kilotons of trillum',
];

/** ARRAY [IndusTypes] OF STRING[16] */
export const IndusNames: string[] = [
  /* BioInd */ 'bio-tech labs',
  /* CheInd */ 'chemical plants',
  /* MetInd */ 'metal mines',
  /* SYGInd */ 'ship yards',
  /* SYJInd */ 'jumpship yards',
  /* SYSInd */ 'starship yards',
  /* SYTInd */ 'transport yards',
  /* SupInd */ 'food factories',
  /* TriInd */ 'trillum mines',
];

/** ARRAY [ObjectTypes] OF STRING[12] */
export const ObjName: string[] = [
  /* Void */ '',
  /* Con */ 'construction',
  /* Pln */ 'star system',
  /* Base */ 'starbase',
  /* Gate */ 'stargate',
  /* BlkHl */ 'black hole',
  /* Plsr */ 'pulsar',
  /* WrmHl */ 'worm hole',
  /* Flt */ 'fleet',
  /* DestFlt */ '(destroyed)',
  /* Wndr */ 'unknown',
  /* ArtOBJ */ 'artifact',
];

/** ARRAY [WorldTypes] OF Char */
export const TypeStr: string[] = 'aAbBCcijJmNorRsStTUXz'.split('');
/** ARRAY [WorldClass] OF Char */
export const ClassStr: string[] = 'Aa0BjklmDEFGhIJO1P2UXV'.split('');
/** ARRAY [TechLevel] OF STRING[2] */
export const TechStr: string[] = ['pt', ' p', 'pa', ' a', 'pw', ' w', ' j', ' b', ' s', 'pg', ' g'];
/** ARRAY [TechLevel] OF STRING[10] */
export const TechN: string[] = [
  'pre-tech',
  'primitive',
  'pre-atomic',
  'atomic',
  'pre-warp',
  'warp',
  'jump',
  'bio-tech',
  'starship',
  'pre-gate',
  'gate',
];
/** ARRAY [IndusTypes] OF Char */
export const SYLetN: string[] = '---AJST--'.split('');

/** MPower: Military power of individual ships and defenses 0..100. ARRAY [LAM..trn] OF Byte */
export const MPower: number[] = tbl(LAM, [
  // LAM, def, GDM, ion,   fgt, hkr, jmp, jtn, pen, str, trn
     100, 100,  10,  50,     1,  20,  12,   1,  25, 100,   0,
]);

/**
 * CombatTable: ARRAY [AttackTypes,AttackTypes] OF Integer (NoRes..nnj both ways),
 * CombatTable[AttTyp][DefTyp].
 * Index of destructive power of AttTyp vs DefTyp. 100 pts will destroy one unit,
 * 200 will destroy 2, etc. Valid entries should NEVER be 0.
 */
export const CombatTable: number[][] = [
  // Defender:
  //   LAM  def  GDM  ion     fgt  hkr  jmp  jtn  pen  ssp  trn  men  nnj
  [0,   0,   0,   0,   0,      0,   0,   0,   0,   0,   0,   0,   0,   0], // NUL
  [0, 200, 100, 200, 150,    250,  60,  75, 100,  50,  15, 200,   0,   0], // LAM
  [0,   0,   0,   0,   0,     25,  90, 100, 100,  50,   6, 250,   0,   0], // def
  [0,   0,   0,   0,   0,    250, 100, 100, 100,  50,  25,  50,   0,   0], // GDM
  [0,   0,   0,   0,   0,     50,  65,  75,  75,  15,   2, 100,   0,   0], // ion
  [0,   5,   5,   1,  25,     25,  15,   8,  20,  12,   1,  25,   5,   4], // fgt
  [0,  12,  40,  38,  20,     50,  50,  75,  50,  50,   4,  75,   0,   0], // hkr
  [0,   8,  15,  25,  10,    150,  25,  38,  50,  25,   1, 150,   0,   0], // jmp
  [0,   0,   1,   0,   0,     25,   1,   1,   5,   0,   0,  10,   0,   0], // jtn
  [0,  15,  35,  50,  35,     50,  65, 105, 125,  50,   5, 250,   0,   0], // pen
  [0,  45,  90, 200,  50,   1000, 250, 300, 500, 100,  15, 500,   0,   0], // ssp
  [0,   0,   0,   0,   0,     12,   0,   0,   1,   0,   0,   5,   0,   0], // trn
  [0,   0,   0,   0,   0,      5,   0,   0,   0,   0,   0,   0,   7,   2], // men
  [0,   0,   0,   0,   0,      8,   0,   0,   0,   0,   0,   0,  20,  10], // nnj
];

/**
 * WeapEff: ARRAY [AttackTypes] OF Integer.
 * Average effectiveness of weapons per ship type. These values should NEVER be 0.
 */
export const WeapEff: number[] = [
  //    LAM,def GDM ion fgt hkr jmp jtn pen ssp trn men nnj
    0, 100, 150, 100, 30, 30, 100, 100, 10, 150, 100, 10, 100, 100,
];

/** average value of a given ship. ARRAY [AttackTypes] OF Integer */
export const ShipValue: number[] = [
  //  LAM def GDM ion fgt hkr jmp jtn pen ssp trn men nnj
  0,  0,  0,  0,  0,  5, 50, 50, 30, 100, 200, 30, 50, 100,
];

/** how well a given ship can protect others. ARRAY [ShipTypes] OF Integer */
export const ProtecOffered: number[] = tbl(fgt, [
  // fgt hkr jmp jtn pen ssp trn
     5, 10, 10,  1, 50, 100,  0,
]);

/**
 * ProtecNeeded: ARRAY [ShipTypes] OF Integer.
 * A relative measure of stength needed to protect each type of ship.
 * This number should NEVER be 0.
 */
export const ProtecNeeded: number[] = tbl(fgt, [
  // fgt hkr jmp jtn pen ssp trn
     5, 30, 20, 50, 200, 500, 150,
]);

/** average population at 50% eff by tech level. ARRAY [TechLevel] OF Population */
export const BasePop: number[] = [
  // pt    p   pa    a   pw    w    j    b    s   pg    g
      3,  10, 100, 250, 500, 700, 1100, 1700, 2000, 2500, 3000,
];

/** TIP adjustment by technology. ARRAY [TechLevel] OF Index */
export const TechAdj: number[] = [
  // pt   p  pa   a  pw   w   j   b   s  pg   g
     25, 40, 49, 57, 66, 80, 85, 90, 94, 97, 100,
];

/** production adjustment by technology. ARRAY [TechLevel] OF Integer */
export const TechAdj2: number[] = [
  // pt   p  pa   a  pw   w   j   b   s  pg   g
     12, 24, 36, 47, 58, 67, 76, 84, 90, 95, 100,
];

/** Minimum supply industry for self-sufficient worlds, by tech level. ARRAY [TechLevel] OF Index */
export const MinSupInd: number[] = [
  // pt   p  pa   a  pw   w   j   b   s  pg   g
     95, 90, 80, 70, 50, 40, 34, 30, 28, 26, 23,
];

/** minimum tech level required to have the given industry. ARRAY [IndusTypes] OF TechLevel */
export const MinTechLevel: TechLevel[] = [
  //  BioInd    CheInd    MinInd    SYGInd
  BioTchLvl, PreAtmLvl, PrimitLvl, PreWrpLvl,
  //  SYJInd    SYSInd    SYTInd    SupInd    TriInd
  JmpTchLvl, StrTchLvl, WrpTchLvl, PreTchLvl, AtomicLvl,
];

/** Minimum tech level required to designate a world to a certain type. ARRAY [WorldTypes] OF TechLevel */
export const MinTechForType: TechLevel[] = [
  /* AgrTyp  */ PreTchLvl,
  /* AmbTyp  */ BioTchLvl,
  /* BseTyp  */ PreWrpLvl,
  /* BseSTyp */ GteTchLvl,
  /* CapTyp  */ JmpTchLvl,
  /* CheTyp  */ PreAtmLvl,
  /* IndTyp  */ PreTchLvl,
  /* JmpTyp  */ JmpTchLvl,
  /* JmpSTyp */ GteTchLvl,
  /* MinTyp  */ PrimitLvl,
  /* NnjTyp  */ StrTchLvl,
  /* OutTyp  */ GteTchLvl,
  /* RawTyp  */ PrimitLvl,
  /* RawSTyp */ GteTchLvl,
  /* StrTyp  */ BioTchLvl,
  /* StrSTyp */ GteTchLvl,
  /* TrnTyp  */ PreWrpLvl,
  /* TrnSTyp */ GteTchLvl,
  /* RsrTyp  */ JmpTchLvl,
  /* TerTyp  */ WrpTchLvl,
  /* TriTyp  */ AtomicLvl,
];

/** minimum tech level required to have a population on a given planet. ARRAY [WorldClass] OF TechLevel */
export const MinTechForClass: TechLevel[] = [
  /* AmbCls */ PreTchLvl,
  /* ArdCls */ PrimitLvl,
  /* ArtCls */ JmpTchLvl,
  /* BarCls */ PreWrpLvl,
  /* ClsJ   */ PreTchLvl,
  /* ClsK   */ PreTchLvl,
  /* ClsL   */ PreTchLvl,
  /* ClsM   */ PreTchLvl,
  /* DrtCls */ PrimitLvl,
  /* EthCls */ PreTchLvl,
  /* FstCls */ PreTchLvl,
  /* GsGCls */ PreWrpLvl,
  /* HLfCls */ PreAtmLvl,
  /* IceCls */ PreAtmLvl,
  /* JngCls */ PreTchLvl,
  /* OcnCls */ PreWrpLvl,
  /* ParCls */ PreTchLvl,
  /* PsnCls */ AtomicLvl,
  /* RnsCls */ PreTchLvl,
  /* UndCls */ PrimitLvl,
  /* TerCls */ WrpTchLvl,
  /* VlcCls */ PreAtmLvl,
];

/** average trillum reserves for a given class. ARRAY [WorldClass] OF Word */
export const TriResByClass: number[] = [
  /* AmbCls */ 200,
  /* ArdCls */ 350,
  /* ArtCls */ 50,
  /* BarCls */ 1200,
  /* ClsJ   */ 700,
  /* ClsK   */ 800,
  /* ClsL   */ 900,
  /* ClsM   */ 800,
  /* DrtCls */ 1500,
  /* EthCls */ 800,
  /* FstCls */ 500,
  /* GsGCls */ 450,
  /* HLfCls */ 500,
  /* IceCls */ 900,
  /* JngCls */ 600,
  /* OcnCls */ 300,
  /* ParCls */ 600,
  /* PsnCls */ 350,
  /* RnsCls */ 200,
  /* UndCls */ 900,
  /* TerCls */ 800,
  /* VlcCls */ 1100,
];

/** % of industry that is effective by WorldClass (ClsAdj). ARRAY [WorldClass,IndusTypes] OF Integer */
export const ClassIndAdj: number[][] = [
  //            Bio  Che  Min  SYG  SYJ  SYS  SYT  Sup  Tri
  /* AmbCls */ [100, 100,  75, 100, 100, 100, 100, 100,  75],
  /* ArdCls */ [100,  80, 100, 100, 100, 100, 100,  85, 100],
  /* ArtCls */ [100,  40,  40, 250, 200, 300, 300,  40,  40],
  /* BarCls */ [100,  60, 175, 100, 100, 100, 100,  40, 175],
  /* ClsJ   */ [100, 120, 120, 100, 100, 100, 100, 100,  90],
  /* ClsK   */ [100,  90, 120, 100, 100, 100, 100, 100, 100],
  /* ClsL   */ [100, 100, 100, 100, 100, 100, 100,  90, 120],
  /* ClsM   */ [100, 100, 100, 100, 100, 100, 100, 120,  90],
  /* DrtCls */ [100,  60,  80, 100, 100, 100, 100,  60, 190],
  /* EthCls */ [100, 100, 100, 100, 100, 100, 100, 100, 100],
  /* FstCls */ [100, 120, 100, 100, 100, 100, 100, 145, 100],
  /* GsGCls */ [100, 150,  50, 150, 125, 175, 150,  40,  60],
  /* HLfCls */ [100, 100, 100, 100, 100, 100, 100, 100, 100],
  /* IceCls */ [100,  90,  80, 100, 100, 100, 100,  60,  80],
  /* JngCls */ [100, 130, 100, 100, 100, 100, 100, 125, 100],
  /* OcnCls */ [100, 135,  40, 100, 100, 100, 100, 130,  40],
  /* ParCls */ [120, 150, 125, 100, 100, 100, 100, 200, 150],
  /* PsnCls */ [100, 200,  80, 100, 100, 100, 100,  40,  80],
  /* RnsCls */ [100, 100, 100, 100, 100, 100, 100, 100, 100],
  /* UndCls */ [100, 100, 150, 100, 100, 100, 100,  70, 125],
  /* TerCls */ [  1,   1,   1,   1,   1,   1,   1,  10,   1],
  /* VlcCls */ [100, 125, 175, 100, 100, 100, 100,  75, 150],
];

/** %population in military at 50 military index by tech level (in .01%). ARRAY [TechLevel] OF Integer */
export const MilitPer: number[] = [
  // pt   p  pa   a  pw   w   j   b   s  pg   g
      1, 80, 100, 90, 80, 75, 60, 50, 30, 15, 10,
];

/** %population in military by WorldTypes (in .01%). ARRAY [WorldTypes] OF Integer */
export const OptMilitary: number[] = [
  // a   A   b   B   C   c   i   j   J   m   N   o
     5, 100, 200, 200, 200, 10, 80, 100, 100, 20, 150,  0,
  // r   R   s   S   t   T   U   X   z
    20, 20, 150, 150, 80, 80,  1, 10, 30,
];

/** technology development by technological level. ARRAY [TechLevel] OF TechnologySet */
export const TechDev: TechnologySet[] = [
  /* pre-tech   */ techSet(sup),
  /* primitive  */ techSet(men, met, sup),
  /* pre-atomic */ techSet(men, rangeSet(che, sup)),
  /* atomic     */ techSet(GDM, men, rangeSet(che, tri)),
  /* pre-warp   */ techSet(GDM, fgt, men, rangeSet(che, tri)),
  /* warp       */ techSet(GDM, fgt, trn, men, rangeSet(che, tri)),
  /* jump       */ techSet(GDM, ion, fgt, trn, jmp, jtn, men, rangeSet(che, tri)),
  /* bio-tech   */ techSet(rangeSet(def, ion), rangeSet(fgt, pen), trn, men, rangeSet(amb, tri), out),
  /* starship   */ techSet(rangeSet(LAM, trn), rangeSet(men, tri), SRM, cmm, cmp, out),
  /* pre-gate   */ techSet(rangeSet(LAM, tri), rangeSet(SRM, out), lnk, dis),
  /* gate       */ techSet(rangeSet(LAM, ter)),
];

/**
 * Default distribution of defenses by ship type and orbit.
 * InitDefenseRecord: DefenseRecord. The Pascal literal only initialises
 * ShellDefDist; StarbaseDefDist is left all zeros (kept as in the original).
 * Rows are dense, zero-filled, length NoOfTechnologyTypes.
 *
 * NOTE: this is a shared constant. Pascal copies it on assignment; callers
 * MUST clone() it (state.ts) before storing it in game state.
 */
export const InitDefenseRecord: DefenseRecord = {
  shellDefDist: [
    //            fgt hkr jmp jtn pen ssp trn
    resRow(fgt, [   5, 50, 10,   0, 15,  0,   0]), // deep space
    resRow(fgt, [  10, 10, 20,   0, 30, 50,   0]), // high orbit
    resRow(fgt, [  10, 10, 30,   0, 30, 30,   0]), // orbit
    resRow(fgt, [  55, 30, 40,   0, 25, 20,   0]), // sub-orbit
    resRow(fgt, [  20,  0,  0, 100,  0,  0, 100]), // ground
  ],
  starbaseDefDist: [
    resRow(fgt, []), // deep space
    resRow(fgt, []), // high orbit
    resRow(fgt, []), // orbit
    resRow(fgt, []), // sub-orbit
    resRow(fgt, []), // ground
  ],
};

/** Number of units of cargo that will fit in a (trn) transport by cargo type. ARRAY [CargoTypes] OF Integer */
export const CargoSpace: number[] = tbl(men, [
  // men nnj amb che met sup tri
     5,  5, 100,  3,  3,  2, 100,
]);

/** cargo capacity of ships relative to transport = 1. ARRAY [ShipTypes] OF Real */
export const TrnAdj: number[] = tbl(fgt, [
  // fgt hkr jmp  jtn pen ssp trn
     0,  0,  0, 0.2,  0,  0,  1,
]);

export const JumpCargoRatio = 5;

/** Units of fuel to move each unit one space by thing type (in .001 units). ARRAY [fgt..tri] OF Integer */
export const FuelCons: number[] = tbl(fgt, [
  // fgt  hkr  jmp  jtn  pen  ssp  trn  men  nnj  amb  che  met  sup  tri
     10, 1086, 659, 894, 943, 1427, 994,  10,  10,  15,  10,  10,  15,  20,
]);

/** Max. units of fuel that each ship can hold (in .01 units). ARRAY [ShipTypes] OF Integer */
export const FuelCap: number[] = tbl(fgt, [
  // fgt   hkr   jmp   jtn   pen   ssp   trn
      3,  851,  329, 1341, 1886, 2854, 1988,
]);

/** Movement rate of fleet by FleetType in Quadrants per year. ARRAY [FleetTypes] OF Byte */
export const FltMovementRate: number[] = [1, 10, 10, 2, 2];

/**
 * The relative amounts of all things that different industries make.
 * ARRAY [IndusTypes] OF ARRAY [fgt..tri] OF Integer
 */
export const ThgAdj: number[][] = [
  //         fgt hkr jmp jtn pen ssp trn  men nnj  amb  che  met  sup tri
  tbl(fgt, [  0,  0,  0,  0,  0,  0,  0,   0, 10, 175,   0,   0,   0,  0]), // Bio
  tbl(fgt, [  0,  0,  0,  0,  0,  0,  0,   0,  0,   0, 175,   0,   0,  0]), // Che
  tbl(fgt, [  0,  0,  0,  0,  0,  0,  0,   0,  0,   0,   0, 350,   0,  0]), // Min
  tbl(fgt, [ 27,  5,  9,  5,  4,  2, 10,   0,  0,   0,   0,   0,   0,  0]), // SYG
  tbl(fgt, [  0, 25, 50, 30,  0,  0,  0,   0,  0,   0,   0,   0,   0,  0]), // SYJ
  tbl(fgt, [  0,  0,  0,  0, 40, 15,  0,   0,  0,   0,   0,   0,   0,  0]), // SYS
  tbl(fgt, [ 75,  0,  0,  0,  0,  0, 45,   0,  0,   0,   0,   0,   0,  0]), // SYT
  tbl(fgt, [  0,  0,  0,  0,  0,  0,  0,   0,  0,   0,   0,   0, 320,  0]), // Sup
  tbl(fgt, [  0,  0,  0,  0,  0,  0,  0,   0,  0,   0,   0,   0,   0, 75]), // Tri
];

/**
 * The amount of raw material needed to make 100 units of a given thing.
 * ARRAY [ResourceTypes] OF ARRAY [CargoTypes] OF Integer: RawM[thing][men..tri]
 */
export const RawM: number[][] = [
  //        men nnj  amb  che  met sup tri
  tbl(men, [  0,  0,   0,   0,   0,  0,  0]), // none
  tbl(men, [  0,  0,   0,  25,  20,  0,  5]), // LAM
  tbl(men, [  0,  0,   0,  30, 140,  0, 20]), // def
  tbl(men, [  0,  0,   0,  10,  20,  0,  2]), // GDM
  tbl(men, [  0,  0,   0,  25, 150,  0, 10]), // ion
  tbl(men, [  0,  0,   0,   5,  30,  0,  2]), // fgt
  tbl(men, [  0,  0,   0, 100, 110,  0, 18]), // hkr
  tbl(men, [  0,  0,   0,  65,  70,  0, 12]), // jmp
  tbl(men, [  0,  0,   0, 100, 110,  0, 16]), // jtn
  tbl(men, [  0,  0,   0,  95, 275,  0, 20]), // pen
  tbl(men, [  0,  0,   0, 175, 520,  0, 30]), // ssp
  tbl(men, [  0,  0,   0,  90, 600,  0, 10]), // trn
  tbl(men, [  0,  0,   0,   0,   0,  0,  0]), // men
  tbl(men, [  0,  0, 100,  50,   0,  0,  0]), // nnj
  tbl(men, [  0,  0,   0, 110,   0,  0,  0]), // amb
  tbl(men, [  0,  0,   0,   0,   0,  0,  0]), // che
  tbl(men, [  0,  0,   0,   0,   0,  0,  0]), // met
  tbl(men, [  0,  0,   0,   0,   0,  0,  0]), // sup
  tbl(men, [  0,  0,   0,   0,   0,  0,  0]), // tri
];

/**
 * The amount of units of metals needed to build 100 points of industrial
 * development. ARRAY [IndusTypes] OF Integer
 */
export const NewIndRawN: number[] = [
  // Bio  Che  Min   SYG   SYJ   SYS   SYT  Sup  Tri
     100, 500, 100, 1900, 1200, 1500, 1000,   0, 300,
];

/**
 * TypeData: ARRAY [WorldTypes] OF IndusRArray.
 * Specifies how to distribute the industry of a world. The industries are split
 * into two groups, Production Industries (PI) which are Bio, SYG, SYJ, SYS, and
 * SYT, and Raw Material Industries (RI) which include Che, Min, and Tri.
 * Sup industry is special, and is calculated first according to population and
 * the value in the array. The value given indicates how much extra supplies the
 * world will produce (i.e. AgrTyp will produce 10 times as much sup as is needed
 * to support the world.)
 * If all the values for PI are 0 (i.e. AgrTyp) then the values for RI represent
 * the % of industry that is left (all industry not used for sup) that is to be
 * used for that particular industry.
 * If one of the values for PI is not 0, then that value indicates the maximum
 * setting that should be allocated to that industry. The rest of the industries
 * will be accomodated so that the world is balanced.
 */
export const TypeData: IndusRArray[] = [
  // Bio  Che  Min  SYG  SYJ  SYS  SYT   Sup  Tri
  [   0,  40,  40,   0,   0,   0,   0, 10.0,  20], // AgrTyp
  [ 100, 1.2, 5.0,   0,   0,   0,   0,  1.1, 5.0], // AmbTyp
  [   0, 1.2, 1.7, 100,   0,   0,   0,  1.1, 1.7], // BseTyp
  [   0, 0.5, 0.5, 100,   0,   0,   0,  0.5, 0.5], // BseSTyp
  [   0, 2.0, 2.5, 100,   0,   0,   0,  1.5, 2.0], // CapTyp
  [   0,  80,  10,   0,   0,   0,   0,  1.1,  10], // CheTyp
  [   0, 2.0, 2.5, 100,   0,   0,   0,  1.5, 2.0], // IndTyp
  [   0, 1.2, 1.7,   0, 100,   0,   0,  1.1, 1.7], // JmpTyp
  [   0, 0.5, 0.5,   0, 100,   0,   0,  0.5, 0.5], // JmpSTyp
  [   0,  10,  80,   0,   0,   0,   0,  1.1,  10], // MinTyp
  [ 100, 1.2, 5.0,   0,   0,   0,   0,  1.1, 5.0], // NnjTyp
  [   0,   0,   0,   0,   0,   0,   0,    0,   0], // OutTyp
  [   0,  40,  40,   0,   0,   0,   0,  1.1,  20], // RawTyp
  [   0,  40,  40,   0,   0,   0,   0,  0.5,  20], // RawSTyp
  [   0, 1.2, 1.3,   0,   0, 100,   0,  1.1, 1.2], // StrTyp
  [   0, 0.5, 0.5,   0,   0, 100,   0,  0.5, 0.5], // StrSTyp
  [   0, 1.2, 1.7,   0,   0,   0, 100,  1.1, 1.2], // TrnTyp
  [   0, 0.5, 0.5,   0,   0,   0, 100,  0.5, 0.5], // TrnSTyp
  [   0,  10,  10,   0,   0,   0,   0,  1.1,   5], // RsrTyp
  [   0,  10,  10,   0,   0,   0,   0,  1.1,   5], // TerTyp
  [   0,  10,  10,   0,   0,   0,   0,  1.1,  80], // TriTyp
];

/** ARRAY [WorldTypes] OF IndusTypes */
export const PrincipalIndustry: IndusTypes[] = [
  /* AgrTyp  */ SupInd,
  /* AmbTyp  */ BioInd,
  /* BseTyp  */ SYGInd,
  /* BseSTyp */ SYGInd,
  /* CapTyp  */ SYGInd,
  /* CheTyp  */ CheInd,
  /* IndTyp  */ SYGInd,
  /* JmpTyp  */ SYJInd,
  /* JmpSTyp */ SYJInd,
  /* MinTyp  */ MinInd,
  /* NnjTyp  */ BioInd,
  /* OutTyp  */ SYGInd,
  /* RawTyp  */ MinInd,
  /* RawSTyp */ MinInd,
  /* StrTyp  */ SYSInd,
  /* StrSTyp */ SYSInd,
  /* TrnTyp  */ SYTInd,
  /* TrnSTyp */ SYTInd,
  /* RsrTyp  */ MinInd,
  /* TerTyp  */ MinInd,
  /* TriTyp  */ TriInd,
];

export const DefaultISSP = 0x5555;

export const MaxISSP = 10;
export const NormalISSP = 5; // 100%

/**
 * The ISSP of an industry indicates how much over or under need the industry
 * produces. NOTE: Do not change these values without checking with ChangeISSP
 * procedure (esp. GetISSPLine in DisplayISSP.)  ARRAY [0..MaxISSP] OF Real
 */
export const ISSP: number[] = [0.01, 0.10, 0.25, 0.50, 0.75, 1.00, 1.50, 2.00, 3.00, 4.00, 5.00];

/** number of years to build construction. ARRAY [ConstrTypes] OF Byte (SRM..dis) */
export const YearsToBuild: number[] = tbl(SRM, [
  /* SRM */ 2,
  /* cmm */ 6,
  /* frt */ 12,
  /* cmp */ 10,
  /* out */ 3,
  /* gte */ 15,
  /* lnk */ 5,
  /* dis */ 8,
]);

/**
 * material needed per year per thing. ARRAY [ConstrTypes] OF CargoArray (SRM..dis).
 * Each row is a dense CargoArray (length NoOfTechnologyTypes); copy it
 * (`.slice()`) before modifying.
 */
export const ConsCargoNeeded: CargoArray[] = tbl(SRM, [
  //           men  nnj  amb   che   met  sup   tri
  resRow(men, [  0,   0,   0,  110,  500,   0,   80]), // SRM
  resRow(men, [  0,   0,   0,  460, 2300,   0,  180]), // cmm
  resRow(men, [  0,   0,   0,  840, 2870,   0,  250]), // frt
  resRow(men, [  0,   0,   0,  590, 2600,   0,  150]), // cmp
  resRow(men, [  0,   0,   0,  350, 1120,   0,  150]), // out
  resRow(men, [  0,   0,   0, 2530, 3920,   0, 1450]), // gte
  resRow(men, [  0,   0,   0, 1560, 2550,   0,  290]), // lnk
  resRow(men, [  0,   0,   0, 1110, 1180,   0, 1120]), // dis
]);

/** Optimum defenses for 100 men, 20 billion, and 50% eff. ARRAY [DefnsTypes] OF Integer (LAM..ion) */
export const DefAdj: number[] = tbl(LAM, [145, 76, 215, 83]);
/** ARRAY [DefnsTypes] OF Integer (LAM..ion) */
export const DefBuildRate: number[] = tbl(LAM, [220, 50, 250, 95]);

// Typed constants in the Pascal (never assigned anywhere in the original source).
export const FuelPerTon = 265;
export const TriToLaunch = 0;
/** amount of fuel used by standing fleet = FuelCons/SFuelCons */
export const SFuelCons = 10;

/** ARRAY [Directions] OF Integer */
export const DirX: number[] = [0, 0, 1, 1, 1, 0, -1, -1, -1];
/** ARRAY [Directions] OF Integer */
export const DirY: number[] = [0, -1, -1, 0, 1, 1, 1, 0, -1];
