/**
 * News module: per-empire lists of news items.
 *
 * Translated from NEWS.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Data: the Pascal unit-level `NewsData[Empire1..Empire8]` linked lists are
 * `G.news[emp]` (an array per empire, index 0 = FirstItem, last element = LastItem,
 * i.e. oldest first). `NewsRecordPtr` is `NewsRecord | null` for a single item
 * (a live reference to an element of `G.news[emp]`) and `NewsRecord[]` where the
 * Pascal passes a list head. Walking `p := p^.Next` becomes iterating the array.
 *
 * Not ported: LoadNewsData / SaveNewsData (file I/O; saving serialises G).
 */
import { G } from './state';
import { Empire, EmpireSet, IDNumber, Location, NewsRecord, Empire1, Empire8, Indep } from './types';
import { empireActive, scouted } from './primintr';

export type { NewsRecord } from './types';

/* -------------------------------------------------------------------- types */

/** News types. Ordinals equal the Pascal ordinals (NewsRecord.headline holds one of these). */
export enum NewsTypes {
  NoNews,
  /** (Loc, material) lacks raw material. */
  Lack,
  /** (Loc, 10s of mil) people starve. */
  Starv,
  /** (Loc, NewTech) new tech level. */
  NTech,
  /** (Loc, NewTech) regressed level. */
  RTech,
  /** (Loc, material) lacks raw material. */
  ConsLack,
  /** (Loc, ConsTyp) construction done. */
  ConsDone,
  /** (Loc) world rebels. */
  Rebel,
  /** (Loc, MenKilled) unsuccessful rebellion. */
  URebel,
  /** (Loc) rebellion warning 1 */
  RebelW1,
  /** (Loc) rebellion warning 2 */
  RebelW2,
  /** (Loc) rebellion warning 3 */
  RebelW3,
  /** (Loc) rebellion warning 4 */
  RebelW4,
  /** (Loc) probe ok. */
  POk,
  /** (Loc, NewTech) empire has new technology. */
  NCapTech,
  /** (Loc, NewTech) empire has new tech level. */
  NCapLvl,
  /** (Loc, Emp) enemy empire conquered. */
  BattleL,
  /** (Loc, Emp) enemy empire destroyed. */
  BattleW1,
  /** (Loc, Emp) enemy empire retreated. */
  BattleW2,
  /** (Loc) world addicted to ambrosia. */
  WAddict,
  /** (Loc) world no longer addicted. */
  UAddict,
  /** (Loc, Deaths) addicts die. */
  AddictDie,
  /** (Loc, Deaths) people die from ambrosia riots. */
  RiotsDie,
  /** (Loc, Ind, IndI) industry destroyed. */
  IndDs,
  /** (Loc) world declares independence. */
  DInd,
  /** (Loc, Emp) world has joined other empire. */
  Join,
  /** (Loc) world is now capital. */
  NewCap,
  /** the empire has been conquered. */
  EndEmp,
  /** (Loc) fleet is out of fuel. */
  NoFuel,
  /** (Loc, Emp) world scanned enemy fleet from emp. */
  FltDet,
  /** (Loc, Emp) enemy fleet took damage in mine field. */
  Mines,
  /** (Loc, Emp) fleet was damaged by enemy mines. */
  MinesDm,
  /** (Loc, Emp) fleet destroyed by enemy mines. */
  MinesDs,
  /** (Loc, Emp) construction site destroyed by emp. */
  ConDs,
  /** (Loc, Emp) stargate destroyed by emp. */
  GteDs,
  /** (Loc, Emp) fleet damaged by enemy LAMs. */
  LAMDm,
  /** (Loc, Emp) fleet destroyed by enemy LAMs. */
  LAMDs,
  /** (Loc, Emp) Emp gave ships/cargo to Loc. */
  TrnsShp,
  /** (Num, Typ) detail line. */
  Trns2,
  /** (Emp, Tch) Emp sells technology. */
  NSellTech,
  /** (Loc, Emp) Emp has given you Loc. */
  GInd,
  /** (Loc, Emp) is a new empire. */
  NewPlEmp,
  /** (Loc, material) needs res to build defenses. */
  DefLack,
  /** (Loc, material) needs metals to build ind. */
  IndLack,
  /** (Loc, Emp) probe from emp destroyed at. */
  PCap,
  /** (Loc) probe destroyed at loc. */
  PDest,
  /** (Emp) message received from emp. */
  MessR,
  /** (Loc, Emp) Loc intercepts message from emp. */
  MessI,
  /** (Loc) construction destroyed by unknown. */
  ConDsUNK,
  /** (Loc) gate destroyed by unknown. */
  GteDsUNK,
  /** (Loc) attacked by unknown. */
  BattleW2UNK,
  /** (Loc) unknown destroyed fleet. */
  BattleLUNK,
  /** (Loc, pop) aliens kill population. */
  HLPopKill,
  /** (Loc, men, nnj) aliens attack troops. */
  HLMenKill,
  /** (Loc, nnj) aliens join troops. */
  HLJoin,
  /** (Loc, emp) empire attacks with LAMs. */
  LAMDef,
  /** (Num, Typ) detail line for destruction. */
  DestDetail,
  /** (Loc) is out of fuel. */
  BseFuel,
  /** (Loc) is blocked. */
  BseBlocked,
  /** (Loc) is blocked. */
  FltBlocked,
  /** (Loc) can't gate to dense nebula. */
  NebGate,
  /** (Loc, emp) SRM cleared by emp. */
  SRMClear,
  /** (Loc, emp) base self-destruct by emp. */
  BseSD,
  /** (Loc) fleets destroyed in exp. */
  FltSD,
  /** (Loc, emp) Loc holocausted by emp. */
  WHolo,
  /** (Deaths) deaths from holocaust. */
  DthHolo,
  /** (Loc, emp) fleet stopped by disrupter. */
  Disrupt,
  /** (Loc) Loc has no more trillum. */
  NoTriRes,
  /** (Loc) Loc is very low on trillum reserves */
  TriResWarn1,
  /** (Loc) Loc is low on trillum reserves */
  TriResWarn2,
  /** (Loc) Loc wants troops out */
  MilitRev,
  /** (Loc) Military on Loc quiets rebellion */
  RevControl,
  /** (Loc, Enemy, Emp) Enemy attacks Emp at Loc. Dest */
  GLBDest,
  /** (Loc, Enemy, Emp) Enemy conquers Loc from Emp */
  GLBConq,
  /** (Loc, Enemy, Emp) Enemy conquers Emp capital. */
  GLBCapConq,
  /** (Loc, Emp, Enemy) Emp hits Enemy with LAMs. */
  GLBLAMStrk,
  /** (Loc, Emp) Loc revolts from Emp. */
  GLBRev,
  /** (Loc) Loc discovered by outpost. */
  OutProbe,
  /** (Loc) SRMs cleared by fleet(loc) under orders. */
  OrdersSRMClear,
  /** (Loc) SRMs not found for fleet(loc) under orders. */
  OrdersNoSRMs,
  /** (Loc) Ordered SRM sweep by loc failed - not enough Ssp */
  OrdersNoSSP,
  /** (Loc) Terraforming at Loc failed miserably */
  TerChaos,
  /** (Loc) Terraforming at Loc completed successfully */
  TerSuccess,

  GTech,
  CLost,
  LostP,
  SMnR,

  JumpDm,
  JumpDs,
  ELost,
  TriAcc,
  LostF,
}
export const {
  NoNews, Lack, Starv, NTech, RTech, ConsLack, ConsDone, Rebel, URebel,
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
  GTech, CLost, LostP, SMnR, JumpDm, JumpDs, ELost, TriAcc, LostF,
} = NewsTypes;

/* ---------------------------------------------------------------- constants */

/** Pascal `LocalNews: SET OF NewsTypes`. Shared constant: do not modify. */
export const LocalNews: Set<NewsTypes> = new Set<NewsTypes>([
  Lack, RebelW1, RebelW2, RebelW3, RebelW4, POk, NoFuel, FltDet,
  DefLack, IndLack, PCap, PDest, BseFuel, BseBlocked, FltBlocked,
  NebGate, SRMClear, NoTriRes, TriResWarn1, TriResWarn2, MilitRev,
  RevControl, OutProbe, OrdersSRMClear, OrdersNoSRMs, OrdersNoSSP,
  TerChaos, TerSuccess,
]);

/* --------------------------------------------------------------- procedures */

/**
 * `PROCEDURE AddGlobalNews(Exclude: EmpireSet; Source: IDNumber; Head: NewsTypes; Loc: Location;
 *  Parm1,Parm2,Parm3: Word)` — sends the item to every active empire (Empire1..Empire8, in that
 * order) that is not in `exclude` and has scouted `source`. `exclude` is not modified.
 */
export function addGlobalNews(
  exclude: EmpireSet, source: IDNumber, head: NewsTypes, locn: Location,
  parm1: number, parm2: number, parm3: number,
): void {
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (!exclude.has(emp) && empireActive(emp) && scouted(emp, source)) {
      addNews(emp, head, locn, parm1, parm2, parm3);
    }
  }
}

/**
 * `PROCEDURE AddNews(Player: Empire; Head: NewsTypes; Loc: Location; P1,P2,P3: Integer)` — appends
 * an item at the END of G.news[player]. Does nothing when player is Indep or not an active empire.
 */
export function addNews(player: Empire, head: NewsTypes, locn: Location, p1: number, p2: number, p3: number): void {
  if (player !== Indep && empireActive(player)) {
    // Pascal GetOpenSlot: the new record is linked after LastItem (tail of the list).
    // The original silently dropped the item when the heap was nearly full
    // (IF MaxAvail>20 ... ELSE NewSlot:=Nil); there is no such limit here, so news is never dropped.
    G.news[player].push({ headline: head, loc1: locn, parm1: p1, parm2: p2, parm3: p3 });
  }
}

/** `PROCEDURE EraseNews(Player: Empire)` — empties the player's news list. */
export function eraseNews(player: Empire): void {
  // A new array (not `length = 0`): the Pascal disposes the old records, so a list obtained
  // earlier with getNewsList is dead after this call either way.
  G.news[player] = [];
}

/**
 * `PROCEDURE GetNewsItem(Item: NewsRecordPtr; VAR Head: NewsTypes; VAR Loc: Location; VAR P1,P2,P3: Integer)`
 * — reads the fields of one news item (`item` must not be null).
 * All VARs are outputs → returned as `{ head, loc, p1, p2, p3 }`.
 */
export function getNewsItem(item: NewsRecord): { head: NewsTypes; loc: Location; p1: number; p2: number; p3: number } {
  return { head: item.headline, loc: item.loc1, p1: item.parm1, p2: item.parm2, p3: item.parm3 };
}

/**
 * `PROCEDURE GetNewsList(Emp: Empire; VAR List: NewsRecordPtr)` — the head of the empire's news list.
 * VAR List is output only → returns the empire's LIVE array `G.news[emp]` (NOT a copy; oldest item
 * first; an empty array is Pascal's nil). Items may be modified through it (FleetNameDestruction
 * rewrites `loc1`); callers that only read must not modify the array itself.
 */
export function getNewsList(emp: Empire): NewsRecord[] {
  return G.news[emp];
}
