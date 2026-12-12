/**
 * Primitive interface between the game data base (G) and the rest of the program.
 *
 * Translated from PRIMINTR.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Conventions used in this module (see PORTING.md):
 *  - Every `GetXxx(Obj; VAR Out)` returns the value. Arrays, sets and records
 *    returned by a getter are always a fresh COPY (Pascal copied into the
 *    caller's variable); the caller may modify them freely.
 *  - Every `PutXxx/SetXxx(Obj; VAR/By-value In)` stores a COPY of an array,
 *    set or record argument; the caller's object is never retained.
 *  - `NameRecordPtr` is `NameRecord | null`: a live reference to the element
 *    inside `G.universe.empireData[emp].names` (nil = null).
 *  - `IDPtr` linked lists are `IDNumber[]`; index 0 is the cell at Root and the
 *    array order is the order a Pascal traversal from Root would visit.
 *  - Parameters called XY / ID / Loc / Def / Class in Pascal are named
 *    `xyc` / `idn` / `locn` / `defSet` / `cls` here, because `xy`, `id`, `loc`
 *    (constructors) and `def` (enum constant) are imported names and `class`
 *    is reserved.
 */
import {
  ConstrTypes, DefenseRecord, DefnsArray, CargoArray, Empire, FleetSet, FleetStatus, FleetTypes, Freq,
  IDNumber, Index, IndusArray, IndusTypes, Location, NameRecord, NebulaTypes, Population,
  ResourceArray, Resources, SetOfEmpireModifiers, SetOfSpecialConditions, ShipArray,
  StarbaseTypes, StargateTypes, TechLevel, TechnologySet, WorldClass, WorldTypes, XYCoord,
} from './types';
import {
  EmptyQuadrant, Limbo, NoLocation, MaxInt, MaxNoOfFleets, MaxResources, NoOfProbesPerEmpire,
  FleetRecord, SectorRecord, id, loc, xy, newResArray, newIndusArray,
  Empire1, Empire8, Indep, NoNeb,
  LAM, ion, fgt, jmp, jtn, pen, ssp, trn, men, nnj, tri, SRM, cmm, gte,
  PrimitLvl, ArtCls, AgrTyp,
  BioInd, CheInd, MinInd, SYGInd, SYTInd, SupInd, TriInd,
  CentralEMD, Standard, JumpFleet, HKFleet, Penetrator, AdvWrpFleet,
  FReady, PReady, PInTrans,
  Void, Con, Pln, Base, Gate, Flt, DestFlt,
} from './types';
import { G, clone } from './state';
import { div, mod, rnd, trunc } from './int';
import { inGalaxy, sameID, sameLocation, sameXY } from './misc';
import { DefaultISSP, InitDefenseRecord, ObjName, TechDev } from './datacnst';

/* ---------------------------------------------------------------- constants */

/** Use these identifiers when calling getName / objectName. */
export const ShortFormat = false;
export const LongFormat = true;

/* ---------------------------------------------------------- private helpers */

/** `Sector[Pos.x]^[Pos.y]`, or null when pos is outside the allocated grid (PORT-GUARD). */
function sectorAt(pos: XYCoord): SectorRecord | null {
  const col = G.sector[pos.x];
  if (col === undefined) return null;
  const sec = col[pos.y];
  return sec === undefined ? null : sec;
}

/** `Universe^.Fleet[Index]^`, or null when the slot is free / out of range (Pascal: nil pointer). */
function fleetAt(index: number): FleetRecord | null {
  const f = G.universe.fleet[index];
  return f === undefined ? null : f;
}

/** STRG.PAS AllUpCase: upper-cases the ASCII letters 'a'..'z' only. */
function allUpcase(strg: string): string {
  return strg.replace(/[a-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 32));
}

/**
 * Turbo Pascal `Val(S, V, Code)` for an integer V: leading blanks, an optional sign, then
 * decimal digits (or `$` + hex digits) and nothing else. `error` is 0 on success (the Pascal
 * returns the position of the offending character; every caller only tests for 0).
 * PASCAL-OVERFLOW: a value outside the 16-bit Integer range is returned as is instead of being
 * wrapped; values that do not fit a LongInt are an error, as in Pascal.
 */
function val(s: string): { value: number; error: number } {
  const m = /^ *([+-]?)(?:\$([0-9A-Fa-f]+)|([0-9]+))$/.exec(s);
  if (m === null) return { value: 0, error: 1 };
  let value = m[2] !== undefined ? parseInt(m[2], 16) : parseInt(m[3], 10);
  if (m[1] === '-') value = -value;
  if (value > 2147483647 || value < -2147483648) return { value: 0, error: 1 };
  return { value, error: 0 };
}

/* ---------------------------------------------------------- QUAD procedures */

/** `FUNCTION GetNebula(Pos: XYCoord): NebulaTypes` — nebula at pos; NoNeb when pos is outside the galaxy. */
export function getNebula(pos: XYCoord): NebulaTypes {
  if (inGalaxy(pos.x, pos.y)) return mod(G.sector[pos.x][pos.y].special, 16) as NebulaTypes;
  return NoNeb;
}

/** `PROCEDURE PutNebula(Pos: XYCoord; Neb: NebulaTypes)` — sets the low 4 bits of the sector's `special`. */
export function putNebula(pos: XYCoord, neb: NebulaTypes): void {
  const sec = sectorAt(pos);
  if (sec === null) return; // PORT-GUARD: Pascal would write outside the Sector array
  sec.special = (sec.special & 0xf0) | neb;
}

/** `PROCEDURE PutMine(Pos: XYCoord; Emp: Empire)` — sets the high 4 bits of the sector's `special` (Indep = no mine). */
export function putMine(pos: XYCoord, emp: Empire): void {
  const sec = sectorAt(pos);
  if (sec === null) return; // PORT-GUARD: Pascal would write outside the Sector array
  sec.special = (sec.special & 0x0f) | (16 * emp);
}

/** `FUNCTION EnemyMine(Pos: XYCoord): Empire` — the empire that has mined pos, or Indep if no mines. */
export function enemyMine(pos: XYCoord): Empire {
  const sec = sectorAt(pos);
  if (sec === null) return Indep; // PORT-GUARD: Pascal would read outside the Sector array
  return div(sec.special, 16) as Empire;
}

/**
 * `PROCEDURE GetObject(Pos: XYCoord; VAR ID: IDNumber)` — the object in the sector.
 * VAR ID is output only → returned.
 */
export function getObject(pos: XYCoord): IDNumber {
  const sec = sectorAt(pos);
  if (sec === null) return EmptyQuadrant; // PORT-GUARD: Pascal would read outside the Sector array
  return sec.obj;
}

/**
 * `PROCEDURE GetFleets(Pos: XYCoord; VAR Flts: FleetSet)` — all active fleets currently at pos.
 * VAR Flts is output only → returned as a NEW set (fleet indices 1..MaxNoOfFleets).
 */
export function getFleets(pos: XYCoord): FleetSet {
  const flts: FleetSet = new Set();
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfActiveFleets.has(i)) {
      const f = G.universe.fleet[i];
      // PORT-GUARD: an active fleet with a nil record would be a nil dereference in Pascal
      if (f !== null && sameXY(pos, f.xy)) flts.add(i);
    }
  }
  return flts;
}

/* ------------------------------------------------------ GET INFO procedures */

/**
 * `procedure GetResources (ObjID: IDNumber; var Resources: ResourceArray)` — defenses, ships and
 * cargo of a planet/base/fleet merged into one array (fleet: defenses zero; other objects: all zero).
 * VAR Resources is output only → returned as a NEW array (length NoOfTechnologyTypes).
 */
export function getResources(objID: IDNumber): ResourceArray {
  const resources: ResourceArray = newResArray();
  switch (objID.objTyp) {
    case Pln: {
      const p = G.universe.planet[objID.index];
      for (let i = LAM; i <= ion; i++) resources[i] = p.defns[i];
      for (let i = fgt; i <= trn; i++) resources[i] = p.ships[i];
      for (let i = men; i <= tri; i++) resources[i] = p.cargo[i];
      break;
    }
    case Base: {
      const b = G.universe.starbase[objID.index];
      for (let i = LAM; i <= ion; i++) resources[i] = b.defns[i];
      for (let i = fgt; i <= trn; i++) resources[i] = b.ships[i];
      for (let i = men; i <= tri; i++) resources[i] = b.cargo[i];
      break;
    }
    case Flt: {
      const f = fleetAt(objID.index);
      if (f === null) break; // PORT-GUARD: nil fleet
      // defenses stay zero
      for (let i = fgt; i <= trn; i++) resources[i] = f.ships[i];
      for (let i = men; i <= tri; i++) resources[i] = f.cargo[i];
      break;
    }
    default:
      break; // all zero
  }
  return resources;
}

/**
 * `procedure PutResources (ObjID: IDNumber; var Resources: ResourceArray)` — sets defenses (not for
 * fleets), ships and cargo of the object from `resources` (COPIES the values; `resources` is not retained).
 * VAR Resources is an input, EXCEPT for the original's quirk: when the object is not a planet,
 * base or fleet the Pascal zero-fills the caller's array; the port does the same in place
 * (`resources.fill(0)`, PASCAL-BUG).
 */
export function putResources(objID: IDNumber, resources: ResourceArray): void {
  switch (objID.objTyp) {
    case Pln: {
      const p = G.universe.planet[objID.index];
      for (let i = LAM; i <= ion; i++) p.defns[i] = resources[i];
      for (let i = fgt; i <= trn; i++) p.ships[i] = resources[i];
      for (let i = men; i <= tri; i++) p.cargo[i] = resources[i];
      break;
    }
    case Base: {
      const b = G.universe.starbase[objID.index];
      for (let i = LAM; i <= ion; i++) b.defns[i] = resources[i];
      for (let i = fgt; i <= trn; i++) b.ships[i] = resources[i];
      for (let i = men; i <= tri; i++) b.cargo[i] = resources[i];
      break;
    }
    case Flt: {
      const f = fleetAt(objID.index);
      if (f === null) break; // PORT-GUARD: nil fleet
      for (let i = fgt; i <= trn; i++) f.ships[i] = resources[i];
      for (let i = men; i <= tri; i++) f.cargo[i] = resources[i];
      break;
    }
    default:
      // PASCAL-BUG: copy-paste from GetResources; a "put" to an object that holds no
      // resources zero-fills the CALLER's array.
      resources.fill(0);
      break;
  }
}

/**
 * `PROCEDURE GetCoord(Obj: IDNumber; VAR XY: XYCoord)` — position of a planet/base/fleet/gate/
 * construction site; Limbo for anything else. VAR XY is output only → returned.
 */
export function getCoord(obj: IDNumber): XYCoord {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].xy;
    case Base: return u.starbase[obj.index].xy;
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? Limbo : f.xy; // PORT-GUARD: nil fleet
    }
    case Gate: return u.stargate[obj.index].xy;
    case Con: return u.constr[obj.index].xy;
    default: return Limbo;
  }
}

/**
 * `PROCEDURE GetShips(Obj: IDNumber; VAR Ships: ShipArray)` — ships of a planet/base/fleet (zeros otherwise).
 * VAR Ships is output only → returns a COPY.
 */
export function getShips(obj: IDNumber): ShipArray {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].ships.slice();
    case Base: return u.starbase[obj.index].ships.slice();
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? newResArray() : f.ships.slice(); // PORT-GUARD: nil fleet
    }
    default: return newResArray();
  }
}

/**
 * `PROCEDURE GetShipsKnown(Player: Empire; Obj: IDNumber; VAR Ships: ShipArray)` — like getShips, but
 * for an independent planet only the ship types its tech level can build are reported.
 * VAR Ships is output only → returns a NEW array (zeros for non planet/base/fleet). `player` is unused
 * by the original.
 */
export function getShipsKnown(player: Empire, obj: IDNumber): ShipArray {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: {
      const tech = getTech(obj);
      const emp = getStatus(obj);
      if (emp !== Indep) return u.planet[obj.index].ships.slice();
      const ships: ShipArray = newResArray();
      for (let shI = fgt; shI <= trn; shI++) {
        if (u.planet[obj.index].ships[shI] > 0 && TechDev[tech].has(shI)) ships[shI] = u.planet[obj.index].ships[shI];
      }
      return ships;
    }
    case Base: return u.starbase[obj.index].ships.slice();
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? newResArray() : f.ships.slice(); // PORT-GUARD: nil fleet
    }
    default: return newResArray();
  }
}

/**
 * `PROCEDURE GetCargo(Obj: IDNumber; VAR Cargo: CargoArray)` — cargo of a planet/base/fleet (zeros otherwise).
 * VAR Cargo is output only → returns a COPY.
 */
export function getCargo(obj: IDNumber): CargoArray {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].cargo.slice();
    case Base: return u.starbase[obj.index].cargo.slice();
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? newResArray() : f.cargo.slice(); // PORT-GUARD: nil fleet
    }
    default: return newResArray();
  }
}

/**
 * `PROCEDURE GetDefns(Obj: IDNumber; VAR Defns: DefnsArray)` — defenses of a planet/base (zeros otherwise).
 * VAR Defns is output only → returns a COPY.
 */
export function getDefns(obj: IDNumber): DefnsArray {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].defns.slice();
    case Base: return u.starbase[obj.index].defns.slice();
    default: return newResArray();
  }
}

/**
 * `PROCEDURE GetIndus(Obj: IDNumber; VAR Indus: IndusArray)` — industry of a planet/base (zeros otherwise).
 * VAR Indus is output only → returns a COPY (length NoOfIndusTypes).
 */
export function getIndus(obj: IDNumber): IndusArray {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].indus.slice();
    case Base: return u.starbase[obj.index].indus.slice();
    default: return newIndusArray();
  }
}

/** `FUNCTION GetTrillum(Obj: IDNumber): Resources` — cargo[tri] of a planet/base/fleet, else 0. */
export function getTrillum(obj: IDNumber): Resources {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].cargo[tri];
    case Base: return u.starbase[obj.index].cargo[tri];
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? 0 : f.cargo[tri]; // PORT-GUARD: nil fleet
    }
    default: return 0;
  }
}

/** `FUNCTION TroopStrength(Obj: IDNumber): Word` — men + 2 * ninja on the object. */
export function troopStrength(obj: IDNumber): number {
  const cr = getCargo(obj);
  return cr[men] + 2 * cr[nnj];
}

/** `FUNCTION GetClass(Obj: IDNumber): WorldClass` — planet class; ArtCls for anything else. */
export function getClass(obj: IDNumber): WorldClass {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].cls;
    case Base: return ArtCls;
    default: return ArtCls;
  }
}

/** `FUNCTION GetTech(Obj: IDNumber): TechLevel` — planet/base tech level; PrimitLvl otherwise. */
export function getTech(obj: IDNumber): TechLevel {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].tech;
    case Base: return G.universe.starbase[obj.index].tech;
    default: return PrimitLvl;
  }
}

/** `FUNCTION GetPopulation(Obj: IDNumber): Population` — planet/base population; 0 otherwise. */
export function getPopulation(obj: IDNumber): Population {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].pop;
    case Base: return G.universe.starbase[obj.index].pop;
    default: return 0;
  }
}

/** `FUNCTION GetEfficiency(Obj: IDNumber): Index` — planet/base efficiency; 0 otherwise. */
export function getEfficiency(obj: IDNumber): Index {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].eff;
    case Base: return G.universe.starbase[obj.index].eff;
    default: return 0;
  }
}

/** `FUNCTION GetStatus(Obj: IDNumber): Empire` — owner of a planet/base/fleet/gate/construction; Indep otherwise. */
export function getStatus(obj: IDNumber): Empire {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].emp;
    case Base: return u.starbase[obj.index].emp;
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? Indep : f.emp; // PORT-GUARD: nil fleet
    }
    case Gate: return u.stargate[obj.index].emp;
    case Con: return u.constr[obj.index].emp;
    default: return Indep;
  }
}

/** `FUNCTION GetType(Obj: IDNumber): WorldTypes` — designation of a planet/base; AgrTyp otherwise. */
export function getType(obj: IDNumber): WorldTypes {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].typ;
    case Base: return G.universe.starbase[obj.index].typ;
    default: return AgrTyp;
  }
}

/** `FUNCTION GetTerraformTarget(Obj: IDNumber): WorldClass` — planet[obj.index].terraformTarget (object type not checked). */
export function getTerraformTarget(obj: IDNumber): WorldClass {
  return G.universe.planet[obj.index].terraformTarget;
}

/**
 * `FUNCTION GetISSP(Obj: IDNumber; Ind: IndusTypes): Byte` — index into the ISSP table (industrial
 * self-sufficiency percentage) for the industry; 6 for Bio and shipyard industries, 0 for bases.
 */
export function getISSP(obj: IDNumber, ind: IndusTypes): number {
  if (ind === BioInd || (ind >= SYGInd && ind <= SYTInd)) return 6;
  switch (obj.objTyp) {
    case Pln: {
      const impExp = G.universe.planet[obj.index].impExp;
      const lo = impExp & 0xff;
      const hi = (impExp >> 8) & 0xff;
      switch (ind) {
        case CheInd: return mod(lo, 16);
        case MinInd: return div(lo, 16);
        case SupInd: return mod(hi, 16);
        case TriInd: return div(hi, 16);
        default: return 0; // unreachable: every IndusTypes value is handled
      }
    }
    case Base: return 0; // Always lowest ISSP
    default: return 0; // PORT-GUARD: function result is undefined in Pascal for other objects
  }
}

/** `FUNCTION GetRevIndex(Obj: IDNumber): Index` — revolution index of a planet/base; 0 otherwise. */
export function getRevIndex(obj: IDNumber): Index {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].revIndex;
    case Base: return G.universe.starbase[obj.index].revIndex;
    default: return 0;
  }
}

/**
 * `PROCEDURE GetSpecial(Obj: IDNumber; VAR Setting: SetOfSpecialConditions)` — special conditions of
 * a planet/base (empty otherwise). VAR Setting is output only → returns a COPY of the set.
 */
export function getSpecial(obj: IDNumber): SetOfSpecialConditions {
  switch (obj.objTyp) {
    case Pln: return new Set(G.universe.planet[obj.index].special);
    case Base: return new Set(G.universe.starbase[obj.index].special);
    default: return new Set();
  }
}

/** `FUNCTION Scouted(Emp: Empire; Obj: IDNumber): Boolean` — true if obj has been scouted by emp. */
export function scouted(emp: Empire, obj: IDNumber): boolean {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].scoutedBy.has(emp);
    case Base: return u.starbase[obj.index].scoutedBy.has(emp);
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? false : f.scoutedBy.has(emp); // PORT-GUARD: nil fleet
    }
    case Gate: return u.stargate[obj.index].scoutedBy.has(emp);
    case Con: return u.constr[obj.index].scoutedBy.has(emp);
    default: return false;
  }
}

/** `FUNCTION Known(Emp: Empire; Obj: IDNumber): Boolean` — true if obj is known by emp. */
export function known(emp: Empire, obj: IDNumber): boolean {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: return u.planet[obj.index].knownBy.has(emp);
    case Base: return u.starbase[obj.index].knownBy.has(emp);
    case Gate: return u.stargate[obj.index].knownBy.has(emp);
    case Con: return u.constr[obj.index].knownBy.has(emp);
    case Flt: {
      const f = fleetAt(obj.index);
      return f === null ? false : f.knownBy.has(emp); // PORT-GUARD: nil fleet
    }
    default: return false;
  }
}

/** `FUNCTION GetConstrType(ConID: IDNumber): ConstrTypes` — type of the construction site; SRM if not a Con. */
export function getConstrType(conID: IDNumber): ConstrTypes {
  if (conID.objTyp === Con) return G.universe.constr[conID.index].cTyp;
  return SRM;
}

/** `FUNCTION GetConstrTimeLeft(ConID: IDNumber): Word` — years to completion; 0 if not a Con. */
export function getConstrTimeLeft(conID: IDNumber): number {
  if (conID.objTyp === Con) return G.universe.constr[conID.index].timeToCompletion;
  return 0;
}

/* ------------------------------------------------------ SET INFO procedures */

/**
 * `PROCEDURE PutShips(Obj: IDNumber; VAR Ships: ShipArray)` — sets the ships of a planet/base/fleet.
 * VAR Ships is an input (VAR for speed) → stores a COPY; `ships` is not modified or retained.
 */
export function putShips(obj: IDNumber, ships: ShipArray): void {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: u.planet[obj.index].ships = ships.slice(); break;
    case Base: u.starbase[obj.index].ships = ships.slice(); break;
    case Flt: {
      const f = fleetAt(obj.index);
      if (f !== null) f.ships = ships.slice(); // PORT-GUARD: nil fleet
      break;
    }
    default: break;
  }
}

/**
 * `PROCEDURE PutCargo(Obj: IDNumber; VAR Cargo: CargoArray)` — sets the cargo of a planet/base/fleet.
 * VAR Cargo is an input → stores a COPY.
 */
export function putCargo(obj: IDNumber, cargo: CargoArray): void {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: u.planet[obj.index].cargo = cargo.slice(); break;
    case Base: u.starbase[obj.index].cargo = cargo.slice(); break;
    case Flt: {
      const f = fleetAt(obj.index);
      if (f !== null) f.cargo = cargo.slice(); // PORT-GUARD: nil fleet
      break;
    }
    default: break;
  }
}

/**
 * `PROCEDURE PutDefns(Obj: IDNumber; VAR Defns: DefnsArray)` — sets the defenses of a planet/base.
 * VAR Defns is an input → stores a COPY.
 */
export function putDefns(obj: IDNumber, defns: DefnsArray): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].defns = defns.slice(); break;
    case Base: G.universe.starbase[obj.index].defns = defns.slice(); break;
    default: break;
  }
}

/**
 * `PROCEDURE PutIndus(Obj: IDNumber; VAR Indus: IndusArray)` — sets the industry of a planet/base.
 * VAR Indus is an input → stores a COPY.
 */
export function putIndus(obj: IDNumber, indus: IndusArray): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].indus = indus.slice(); break;
    case Base: G.universe.starbase[obj.index].indus = indus.slice(); break;
    default: break;
  }
}

/** `PROCEDURE InitializeISSP(Obj: IDNumber)` — planet impExp := DefaultISSP (no-op for non-planets). */
export function initializeISSP(obj: IDNumber): void {
  if (obj.objTyp === Pln) G.universe.planet[obj.index].impExp = DefaultISSP;
}

/** `PROCEDURE SetISSP(Obj: IDNumber; Ind: IndusTypes; ISSPInd: Byte)` — sets the 4-bit ISSP index of Che/Min/Sup/Tri industry of a planet. */
export function setISSP(obj: IDNumber, ind: IndusTypes, isspInd: number): void {
  if (ind === BioInd || (ind >= SYGInd && ind <= SYTInd)) return;
  if (obj.objTyp === Pln) {
    const p = G.universe.planet[obj.index];
    // As in the Pascal, isspInd is ADDED (not masked): callers pass 0..MaxISSP.
    switch (ind) {
      case CheInd: p.impExp = (p.impExp & 0xfff0) + isspInd; break;
      case MinInd: p.impExp = (p.impExp & 0xff0f) + isspInd * 0x10; break;
      case SupInd: p.impExp = (p.impExp & 0xf0ff) + isspInd * 0x100; break;
      case TriInd: p.impExp = (p.impExp & 0x0fff) + isspInd * 0x1000; break;
      default: break;
    }
  }
}

/** `PROCEDURE PutTrillum(Obj: IDNumber; T: Resources)` — sets cargo[tri] of a planet/base/fleet. */
export function putTrillum(obj: IDNumber, t: Resources): void {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln: u.planet[obj.index].cargo[tri] = t; break;
    case Base: u.starbase[obj.index].cargo[tri] = t; break;
    case Flt: {
      const f = fleetAt(obj.index);
      if (f !== null) f.cargo[tri] = t; // PORT-GUARD: nil fleet
      break;
    }
    default: break;
  }
}

/** `PROCEDURE PutTrillumReserves(Obj: IDNumber; NewRes: Word)` — sets a planet's triReserve (no-op otherwise). */
export function putTrillumReserves(obj: IDNumber, newRes: number): void {
  if (obj.objTyp === Pln) G.universe.planet[obj.index].triReserve = newRes;
}

/** `FUNCTION TrillumReserves(Obj: IDNumber): Word` — planet triReserve; MaxResources for a base; 0 otherwise. */
export function trillumReserves(obj: IDNumber): number {
  switch (obj.objTyp) {
    case Pln: return G.universe.planet[obj.index].triReserve;
    case Base: return MaxResources;
    default: return 0;
  }
}

/** `PROCEDURE SetClass(Obj: IDNumber; Class: WorldClass)` — planets only. */
export function setClass(obj: IDNumber, cls: WorldClass): void {
  if (obj.objTyp === Pln) G.universe.planet[obj.index].cls = cls;
}

/** `PROCEDURE SetTech(Obj: IDNumber; Tech: TechLevel)` — planet/base. */
export function setTech(obj: IDNumber, tech: TechLevel): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].tech = tech; break;
    case Base: G.universe.starbase[obj.index].tech = tech; break;
    default: break;
  }
}

/** `PROCEDURE SetPopulation(Obj: IDNumber; Pop: Population)` — planet/base. */
export function setPopulation(obj: IDNumber, pop: Population): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].pop = pop; break;
    case Base: G.universe.starbase[obj.index].pop = pop; break;
    default: break;
  }
}

/** `PROCEDURE SetEfficiency(Obj: IDNumber; Eff: Index)` — planet/base. */
export function setEfficiency(obj: IDNumber, eff: Index): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].eff = eff; break;
    case Base: G.universe.starbase[obj.index].eff = eff; break;
    default: break;
  }
}

/**
 * `PROCEDURE SetStatus(Obj: IDNumber; Emp: Empire)` — changes the owner of a planet/base/construction
 * site and updates G.setOfPlanetsOf / setOfStarbasesOf / setOfConstructionSitesOf. (Not for fleets or gates.)
 */
export function setStatus(obj: IDNumber, emp: Empire): void {
  const u = G.universe;
  const index = obj.index;
  switch (obj.objTyp) {
    case Pln: {
      const oldEmp = u.planet[index].emp;
      u.planet[index].emp = emp;
      G.setOfPlanetsOf[oldEmp].delete(index);
      G.setOfPlanetsOf[emp].add(index);
      break;
    }
    case Base: {
      const oldEmp = u.starbase[index].emp;
      u.starbase[index].emp = emp;
      G.setOfStarbasesOf[oldEmp].delete(index);
      G.setOfStarbasesOf[emp].add(index);
      break;
    }
    case Con: {
      const oldEmp = u.constr[index].emp;
      u.constr[index].emp = emp;
      G.setOfConstructionSitesOf[oldEmp].delete(index);
      G.setOfConstructionSitesOf[emp].add(index);
      break;
    }
    default: break;
  }
}

/** `PROCEDURE SetType(Obj: IDNumber; Typ: WorldTypes)` — planet/base designation. */
export function setType(obj: IDNumber, typ: WorldTypes): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].typ = typ; break;
    case Base: G.universe.starbase[obj.index].typ = typ; break;
    default: break;
  }
}

/** `PROCEDURE ChangeRevIndex(Obj: IDNumber; Chg: Integer)` — adds chg to the revolution index of a planet/base, clamped to 0..100. */
export function changeRevIndex(obj: IDNumber, chg: number): void {
  const u = G.universe;
  let rev: Index;
  switch (obj.objTyp) {
    case Pln: rev = u.planet[obj.index].revIndex; break;
    case Base: rev = u.starbase[obj.index].revIndex; break;
    default: rev = 0; break;
  }

  if (rev + chg > 100) rev = 100;
  else if (rev + chg < 0) rev = 0;
  else rev = rev + chg;

  switch (obj.objTyp) {
    case Pln: u.planet[obj.index].revIndex = rev; break;
    case Base: u.starbase[obj.index].revIndex = rev; break;
    default: break;
  }
}

/**
 * `PROCEDURE SetSpecial(Obj: IDNumber; NewSetting: SetOfSpecialConditions)` — planet/base.
 * Stores a COPY of `newSetting`.
 */
export function setSpecial(obj: IDNumber, newSetting: SetOfSpecialConditions): void {
  switch (obj.objTyp) {
    case Pln: G.universe.planet[obj.index].special = new Set(newSetting); break;
    case Base: G.universe.starbase[obj.index].special = new Set(newSetting); break;
    default: break;
  }
}

/** `PROCEDURE ScoutObject(Emp: Empire; Obj: IDNumber)` — adds emp to scoutedBy and knownBy of a planet/base/gate/construction (NOT fleets). */
export function scoutObject(emp: Empire, obj: IDNumber): void {
  const u = G.universe;
  switch (obj.objTyp) {
    case Pln:
      u.planet[obj.index].scoutedBy.add(emp);
      u.planet[obj.index].knownBy.add(emp);
      break;
    case Base:
      u.starbase[obj.index].scoutedBy.add(emp);
      u.starbase[obj.index].knownBy.add(emp);
      break;
    case Gate:
      u.stargate[obj.index].scoutedBy.add(emp);
      u.stargate[obj.index].knownBy.add(emp);
      break;
    case Con:
      u.constr[obj.index].scoutedBy.add(emp);
      u.constr[obj.index].knownBy.add(emp);
      break;
    default: break;
  }
}

/** `PROCEDURE SetTerraformTarget(Obj: IDNumber; TargetClass: WorldClass)` — planet[obj.index].terraformTarget (object type not checked). */
export function setTerraformTarget(obj: IDNumber, targetClass: WorldClass): void {
  G.universe.planet[obj.index].terraformTarget = targetClass;
}

/* --------------------------------------------------------- FLEET procedures */

/** `PROCEDURE SetNPEDataIndex(FltID: IDNumber; Index: Word)` */
export function setNPEDataIndex(fltID: IDNumber, index: number): void {
  const f = fleetAt(fltID.index);
  if (f !== null) f.npeDataIndex = index; // PORT-GUARD: nil fleet
}

/** `FUNCTION NPEDataIndex(FltID: IDNumber): Word` */
export function npeDataIndex(fltID: IDNumber): number {
  const f = fleetAt(fltID.index);
  return f === null ? 0 : f.npeDataIndex; // PORT-GUARD: nil fleet
}

/** `FUNCTION TypeOfFleet(FltID: IDNumber): FleetTypes` — HKFleet/JumpFleet/Penetrator/AdvWrpFleet/Standard from the ship mix; Standard for non-fleets. */
export function typeOfFleet(fltID: IDNumber): FleetTypes {
  if (fltID.objTyp === Flt) {
    const f = fleetAt(fltID.index);
    if (f === null) return Standard; // PORT-GUARD: nil fleet
    const ships = f.ships;
    if (ships[ssp] + ships[pen] + ships[jmp] + ships[fgt] + ships[jtn] + ships[trn] === 0) return HKFleet;
    else if (ships[ssp] + ships[pen] + ships[fgt] + ships[trn] === 0) return JumpFleet;
    else if (ships[ssp] + ships[jmp] + ships[jtn] + ships[trn] + ships[fgt] === 0) return Penetrator;
    else if (ships[ssp] + ships[fgt] + ships[trn] === 0) return AdvWrpFleet;
    else return Standard;
  }
  return Standard;
}

/** `PROCEDURE SetFleetStatus(FltID: IDNumber; NewStatus: FleetStatus)` — fleet or (moving) starbase. */
export function setFleetStatus(fltID: IDNumber, newStatus: FleetStatus): void {
  switch (fltID.objTyp) {
    case Flt: {
      const f = fleetAt(fltID.index);
      if (f !== null) f.status = newStatus; // PORT-GUARD: nil fleet
      break;
    }
    case Base: G.universe.starbase[fltID.index].status = newStatus; break;
    default: break;
  }
}

/** `FUNCTION GetFleetStatus(FltID: IDNumber): FleetStatus` — fleet or starbase (undefined in Pascal for other objects). */
export function getFleetStatus(fltID: IDNumber): FleetStatus {
  switch (fltID.objTyp) {
    case Flt: {
      const f = fleetAt(fltID.index);
      return f === null ? FReady : f.status; // PORT-GUARD: nil fleet
    }
    case Base: return G.universe.starbase[fltID.index].status;
    default: return FReady; // PORT-GUARD: function result is undefined in Pascal for other objects
  }
}

/** `FUNCTION GetFleetFuel(FltID: IDNumber): Real` — fuel left in the fleet; 0 for non-fleets. */
export function getFleetFuel(fltID: IDNumber): number {
  if (fltID.objTyp === Flt) {
    const f = fleetAt(fltID.index);
    return f === null ? 0 : f.fuel; // PORT-GUARD: nil fleet
  }
  return 0;
}

/**
 * `PROCEDURE SetFleetFuel(FltID: IDNumber; FuelLeft: Real)` — sets the fuel of a fleet. The Pascal
 * stores Trunc'ed integer parts (FuelHigh*MaxInt + Fuel), so the stored value is truncated to an integer.
 */
export function setFleetFuel(fltID: IDNumber, fuelLeft: number): void {
  if (fltID.objTyp === Flt) {
    const f = fleetAt(fltID.index);
    if (f === null) return; // PORT-GUARD: nil fleet
    // PASCAL-OVERFLOW: FuelHigh is a Byte (max 255 * MaxInt); not emulated.
    const fuelHigh = trunc(fuelLeft / MaxInt);
    const fuel = trunc(fuelLeft - 1.0 * fuelHigh * MaxInt);
    f.fuel = fuelHigh * MaxInt + fuel;
  }
}

/* ------------------------------------------------------ STARBASE procedures */

/** `FUNCTION GetBaseType(BaseID: IDNumber): StarbaseTypes` — cmm if not a Base. */
export function getBaseType(baseID: IDNumber): StarbaseTypes {
  if (baseID.objTyp === Base) return G.universe.starbase[baseID.index].sTyp;
  return cmm;
}

/* ------------------------------------------------------ STARGATE procedures */

/** `FUNCTION GetGateType(GateID: IDNumber): StargateTypes` — gte if not a Gate. */
export function getGateType(gateID: IDNumber): StargateTypes {
  if (gateID.objTyp === Gate) return G.universe.stargate[gateID.index].gTyp;
  return gte;
}

/** `FUNCTION GetWarpLinkFreq(Emp: Empire; Obj: IDNumber): Freq` — stargate[obj.index].wlf[emp]. */
export function getWarpLinkFreq(emp: Empire, obj: IDNumber): Freq {
  return G.universe.stargate[obj.index].wlf[emp];
}

/** `PROCEDURE SetWarpLinkFreq(Emp: Empire; Obj: IDNumber; Frequency: Freq)` */
export function setWarpLinkFreq(emp: Empire, obj: IDNumber, frequency: Freq): void {
  G.universe.stargate[obj.index].wlf[emp] = frequency;
}

/* -------------------------------------------------------- EMPIRE procedures */

/**
 * `PROCEDURE GetProbe(Player: Empire; VAR PNum: Word)` — number of the next available (PReady) probe,
 * searching from NoOfProbesPerEmpire downward; 0 if none. VAR PNum is output only → returned.
 */
export function getProbe(player: Empire): number {
  let pNum = NoOfProbesPerEmpire;
  const probe = G.universe.empireData[player].probe;
  while (pNum > 0 && probe[pNum].status !== PReady) pNum--;
  return pNum;
}

/** `PROCEDURE LaunchProbe(Player: Empire; PNum: Byte; Loc: XYCoord)` — probe pNum (from getProbe) is sent to locn. */
export function launchProbe(player: Empire, pNum: number, locn: XYCoord): void {
  const p = G.universe.empireData[player].probe[pNum];
  p.dest = locn;
  p.status = PInTrans;
}

/** `FUNCTION GetTimeLeft(Player: Empire): Integer` */
export function getTimeLeft(player: Empire): number {
  return G.universe.empireData[player].timeLeft;
}

/** `PROCEDURE SetTimeLeft(Player: Empire; Time: Integer)` */
export function setTimeLeft(player: Empire, time: number): void {
  G.universe.empireData[player].timeLeft = time;
}

/** `FUNCTION CentralizedCapital(Emp: Empire): Boolean` — CentralEMD in the empire's modifiers. */
export function centralizedCapital(emp: Empire): boolean {
  return G.universe.empireData[emp].modifiers.has(CentralEMD);
}

/**
 * `PROCEDURE CreateEmpire(Emp; Player,Empress: Boolean; Name: String32; Password: String8;
 *  CapID: IDNumber; Tech: TechLevel; TechSet: TechnologySet; Restlessness: Integer;
 *  NewModifiers: SetOfEmpireModifiers; YearFounded: Word)` — sets up G.universe.empireData[emp]
 * (inUse, timeLeft 1500, defenseSettings := InitDefenseRecord, ...). Stores COPIES of the sets.
 * `name` is truncated to 32 and `password` to 8 characters.
 */
export function createEmpire(
  emp: Empire, player: boolean, empress: boolean,
  name: string, password: string, capID: IDNumber,
  tech: TechLevel, techSet: TechnologySet,
  restlessness: number, newModifiers: SetOfEmpireModifiers, yearFounded: number,
): void {
  const e = G.universe.empireData[emp];
  e.inUse = true;
  e.isAPlayer = player;
  e.isAnEmpress = empress;
  e.empireName = name.slice(0, 32);
  e.pass = password.slice(0, 8);

  e.timeLeft = 1500;
  e.capital = capID;
  e.defenseSettings = clone(InitDefenseRecord);

  e.technologyLevel = tech;
  e.technology = new Set(techSet);

  // Every year the revolution index of all worlds is increased by this amount.
  e.revFactor = restlessness;

  e.modifiers = new Set(newModifiers);
  e.founding = yearFounded;
}

/** `FUNCTION EmpireActive(Emp: Empire): Boolean` — empireData[emp].inUse. */
export function empireActive(emp: Empire): boolean {
  return G.universe.empireData[emp].inUse;
}

/** `FUNCTION EmpireAge(Emp: Empire): Word` — G.year minus the founding year. */
export function empireAge(emp: Empire): number {
  return G.year - G.universe.empireData[emp].founding;
}

/** `FUNCTION EmpirePlayer(Emp: Empire): Boolean` — empireData[emp].isAPlayer. */
export function empirePlayer(emp: Empire): boolean {
  return G.universe.empireData[emp].isAPlayer;
}

/** `FUNCTION Empress(Emp: Empire): Boolean` — empireData[emp].isAnEmpress. */
export function empress(emp: Empire): boolean {
  return G.universe.empireData[emp].isAnEmpress;
}

/** `FUNCTION EmpireName(Emp: Empire): String32` */
export function empireName(emp: Empire): string {
  return G.universe.empireData[emp].empireName;
}

/** `FUNCTION MyLord(Emp: Empire): String32` — a random form of address. Draws ONE random number (Rnd(1,4) for an empress, Rnd(1,6) otherwise). */
export function myLord(emp: Empire): string {
  if (G.universe.empireData[emp].isAnEmpress) {
    switch (rnd(1, 4)) {
      case 1: return 'My Lady';
      case 2: return 'Your Highness';
      case 3: return 'Your Excellency';
      default: return 'My Empress';
    }
  } else {
    switch (rnd(1, 6)) {
      case 1: return 'My Lord';
      case 2: return 'Your Highness';
      case 3: return 'Your Majesty';
      case 4: return 'My Liege';
      case 5: return 'Your Excellency';
      default: return 'Sir';
    }
  }
}

/**
 * `PROCEDURE GetDefenseSettings(Emp: Empire; VAR Def: DefenseRecord)`.
 * VAR Def is output only → returns a deep COPY of the empire's settings.
 */
export function getDefenseSettings(emp: Empire): DefenseRecord {
  return clone(G.universe.empireData[emp].defenseSettings);
}

/**
 * `PROCEDURE SetDefenseSettings(Emp: Empire; VAR Def: DefenseRecord)`.
 * VAR Def is an input (VAR for speed) → stores a deep COPY; `defSet` is not retained
 * (callers pass shared constants such as InitDefenseRecord).
 */
export function setDefenseSettings(emp: Empire, defSet: DefenseRecord): void {
  G.universe.empireData[emp].defenseSettings = clone(defSet);
}

/**
 * `PROCEDURE GetEmpireTechnology(Emp: Empire; VAR Tech: TechLevel; VAR TechSet: TechnologySet)`.
 * Both VARs are outputs → returned as `{ tech, techSet }`; `techSet` is a COPY.
 */
export function getEmpireTechnology(emp: Empire): { tech: TechLevel; techSet: TechnologySet } {
  const e = G.universe.empireData[emp];
  return { tech: e.technologyLevel, techSet: new Set(e.technology) };
}

/** `PROCEDURE SetEmpireTechnology(Emp: Empire; Tech: TechLevel; TechSet: TechnologySet)` — stores a COPY of `techSet`. */
export function setEmpireTechnology(emp: Empire, tech: TechLevel, techSet: TechnologySet): void {
  const e = G.universe.empireData[emp];
  e.technologyLevel = tech;
  e.technology = new Set(techSet);
}

/** `PROCEDURE ChangeTotalRevIndex(Emp: Empire; Inc: Integer)` — totalRevIndex += inc (no clamping). */
export function changeTotalRevIndex(emp: Empire, inc: number): void {
  G.universe.empireData[emp].totalRevIndex += inc;
}

/** `PROCEDURE SetTotalRevIndex(Emp: Empire; NewIndex: Integer)` */
export function setTotalRevIndex(emp: Empire, newIndex: number): void {
  G.universe.empireData[emp].totalRevIndex = newIndex;
}

/** `FUNCTION TotalRevIndex(Emp: Empire): Integer` — totalRevIndex + revFactor; 0 for Indep. */
export function totalRevIndex(emp: Empire): number {
  if (emp !== Indep) return G.universe.empireData[emp].totalRevIndex + G.universe.empireData[emp].revFactor;
  return 0;
}

/** `PROCEDURE GetCapital(Emp: Empire; VAR CapID: IDNumber)` — VAR CapID is output only → returned. */
export function getCapital(emp: Empire): IDNumber {
  return G.universe.empireData[emp].capital;
}

/** `PROCEDURE SetCapital(Emp: Empire; CapID: IDNumber)` */
export function setCapital(emp: Empire, capID: IDNumber): void {
  G.universe.empireData[emp].capital = capID;
}

/** `FUNCTION AbsoluteX(X: Integer): Integer` — relative-to-capital X of the CURRENT player (G.player) → galaxy X. */
export function absoluteX(x: number): number {
  const capXY = getCoord(G.universe.empireData[G.player].capital);
  return x + capXY.x;
}

/** `FUNCTION AbsoluteY(Y: Integer): Integer` — relative Y of G.player → galaxy Y (capital.y - y). */
export function absoluteY(y: number): number {
  const capXY = getCoord(G.universe.empireData[G.player].capital);
  return capXY.y - y;
}

/** `FUNCTION RelativeX(X: Coordinate): Integer` — galaxy X → X relative to G.player's capital. */
export function relativeX(x: number): number {
  const capXY = getCoord(G.universe.empireData[G.player].capital);
  return x - capXY.x;
}

/** `FUNCTION RelativeY(Y: Coordinate): Integer` — galaxy Y → Y relative to G.player's capital (capital.y - y). */
export function relativeY(y: number): number {
  const capXY = getCoord(G.universe.empireData[G.player].capital);
  return capXY.y - y;
}

/* ---------------------------------------------------------- NAME procedures */

/**
 * `FUNCTION ObjectName(Emp: Empire; ObjID: IDNumber; LongFormat: Boolean): String32` —
 * getName(emp, loc(Limbo, objID), longFormat).
 */
export function objectName(emp: Empire, objID: IDNumber, longFormat: boolean): string {
  return getName(emp, loc(Limbo, objID), longFormat);
}

/**
 * `PROCEDURE GetNewName(Player: Empire; VAR NewSlot: NameRecordPtr)` — appends a new (blank) name
 * record at the END of the player's name list and returns a reference to it.
 * VAR NewSlot is output only → returned. Pascal returns nil when the heap is full; the port never
 * runs out of memory, so the result is in practice never null (type kept for fidelity).
 */
export function getNewName(player: Empire): NameRecord | null {
  // Pascal New() leaves the record uninitialised; the port starts it blank.
  const newSlot: NameRecord = { name: '', coord: NoLocation };
  G.universe.empireData[player].names.push(newSlot);
  return newSlot;
}

/**
 * `PROCEDURE GetDefinedName(Emp: Empire; NamePtr: NameRecordPtr; VAR DefName: String16; VAR DefCoord: Location)`
 * — reads a name record. Both VARs are outputs → returned as `{ defName, defCoord }`. `emp` is unused.
 * `namePtr` must not be null.
 */
export function getDefinedName(emp: Empire, namePtr: NameRecord): { defName: string; defCoord: Location } {
  return { defName: namePtr.name, defCoord: namePtr.coord };
}

/**
 * `PROCEDURE DefineName(Emp: Empire; NamePtr: NameRecordPtr; DefName: String16; DefCoord: Location)`
 * — writes name and coord into the record (mutates `namePtr` in place; name truncated to 8 chars,
 * the size of NameRecord.Name). `emp` is unused.
 */
export function defineName(emp: Empire, namePtr: NameRecord, defName: string, defCoord: Location): void {
  // PORT: the original cut names to 8 characters (NameRecord.Name is String8); this port keeps 16.
  namePtr.name = defName.slice(0, 16);
  namePtr.coord = defCoord;
}

/**
 * `PROCEDURE AddName(Player: Empire; VAR Loc: Location; NameVar: String8; VAR Error: Boolean)` —
 * names a location for the player; if the location already has a name the name is replaced,
 * otherwise a new record is appended.
 * VAR Loc is IN/OUT: for Con/Pln/Gate objects the body fills in Loc.XY with the object's coordinates,
 * and callers (NAMES.PAS) use the updated value → passed in and returned as `loc`.
 * VAR Error is output only → returned as `error` (true when no slot could be allocated).
 */
export function addName(player: Empire, locn: Location, nameVar: string): { loc: Location; error: boolean } {
  let error = false;

  if (locn.id.objTyp === Con || locn.id.objTyp === Pln || locn.id.objTyp === Gate) {
    locn = loc(getCoord(locn.id), locn.id);
  }

  let newSlot = location2Index(player, locn);
  if (newSlot === null) newSlot = getNewName(player);

  if (newSlot !== null) defineName(player, newSlot, nameVar.slice(0, 16), locn);
  else error = true; // no empty slot found

  return { loc: locn, error };
}

/** `PROCEDURE DeleteName(Player: Empire; NameToDelete: String32)` — removes the first name that matches case-insensitively (list order otherwise preserved). */
export function deleteName(player: Empire, nameToDelete: string): void {
  const names = G.universe.empireData[player].names;
  nameToDelete = allUpcase(nameToDelete.slice(0, 32));

  for (let i = 0; i < names.length; i++) {
    if (allUpcase(names[i].name) === nameToDelete) {
      // name to delete found
      names.splice(i, 1);
      return;
    }
  }
}

/** `PROCEDURE DeleteAllFleetDestNames(Emp: Empire)` — removes every name whose coord.id.objTyp is DestFlt. */
export function deleteAllFleetDestNames(emp: Empire): void {
  const names = G.universe.empireData[emp].names;
  // In place (the array is the list itself), preserving the order of the survivors.
  let kept = 0;
  for (let i = 0; i < names.length; i++) {
    if (names[i].coord.id.objTyp !== DestFlt) names[kept++] = names[i];
  }
  names.length = kept;
}

/**
 * `PROCEDURE DeleteAllNames(Emp: Empire)` — disposes the whole name list. (The Pascal frees the cells
 * but leaves Names/LastName dangling; the port empties `empireData[emp].names`.)
 */
export function deleteAllNames(emp: Empire): void {
  G.universe.empireData[emp].names.length = 0;
}

/**
 * `PROCEDURE Location2Index(Emp: Empire; Loc: Location; VAR NamePtr: NameRecordPtr)` — the first name
 * record whose coord equals `locn` (sameLocation), or null. VAR NamePtr is output only → returned
 * (live reference into empireData[emp].names).
 */
export function location2Index(emp: Empire, locn: Location): NameRecord | null {
  const names = G.universe.empireData[emp].names;
  for (let i = 0; i < names.length; i++) {
    if (sameLocation(locn, names[i].coord)) return names[i];
  }
  return null;
}

/**
 * `PROCEDURE Name2Index(Emp: Empire; NameToFind: String16; VAR NamePtr: NameRecordPtr)` — the first
 * name record whose name matches `nameToFind` case-insensitively, or null.
 * VAR NamePtr is output only → returned (live reference).
 */
export function name2Index(emp: Empire, nameToFind: string): NameRecord | null {
  nameToFind = allUpcase(nameToFind.slice(0, 16)); // String16 parameter
  const names = G.universe.empireData[emp].names;
  for (let i = 0; i < names.length; i++) {
    if (nameToFind === allUpcase(names[i].name)) return names[i];
  }
  return null;
}

/**
 * `PROCEDURE GetFleetName(Emp: Empire; FltID: IDNumber; VAR Strg: String32)` — 'Fleet<n>' for a DestFlt
 * or one of emp's fleets, 'Enemy<n>' otherwise. VAR Strg is output only → returned.
 */
export function getFleetName(emp: Empire, fltID: IDNumber): string {
  if (fltID.objTyp === DestFlt || G.setOfFleetsOf[emp].has(fltID.index)) return 'Fleet' + String(fltID.index);
  return 'Enemy' + String(fltID.index);
}

/**
 * `PROCEDURE GetCoordName(Coord: XYCoord; VAR Strg: String32)` — 'x,y' relative to the capital of the
 * CURRENT player (G.player). VAR Strg is output only → returned.
 */
export function getCoordName(coord: XYCoord): string {
  const xStr = String(relativeX(coord.x));
  const yStr = String(relativeY(coord.y));
  return xStr + ',' + yStr;
}

/**
 * `PROCEDURE Name2Fleet(Emp: Empire; Strg: String32; VAR ID: IDNumber)` — 'FLEETn'/'ENEMYn'
 * (case-insensitive, 1 <= n <= MaxNoOfFleets) → id(Flt, n); otherwise EmptyQuadrant.
 * VAR ID is output only → returned. `emp` is unused.
 */
export function name2Fleet(emp: Empire, strg: string): IDNumber {
  strg = allUpcase(strg.slice(0, 32));

  const prefix = strg.slice(0, 5);
  if ((prefix === 'ENEMY' || prefix === 'FLEET') && strg.length > 5) {
    const { value: fltIndex, error } = val(strg.slice(5, 5 + 16));
    if (error === 0 && fltIndex > 0 && fltIndex <= MaxNoOfFleets) return id(Flt, fltIndex);
  }
  return EmptyQuadrant;
}

/**
 * `PROCEDURE Name2Coord(Strg: String32; VAR Coord: XYCoord)` — parses 'x,y' relative to G.player's
 * capital; Limbo if it is not a coordinate inside the galaxy. VAR Coord is output only → returned.
 */
export function name2Coord(strg: string): XYCoord {
  strg = strg.slice(0, 32);

  const del = strg.indexOf(','); // 0-based; Pascal Pos is 1-based
  if (del >= 0) {
    const xStr = strg.slice(0, del);
    const yStr = strg.slice(del + 1, del + 1 + 16);
    const vx = val(xStr);
    if (vx.error === 0) {
      const vy = val(yStr);
      if (vy.error === 0) {
        const x = absoluteX(vx.value);
        const y = absoluteY(vy.value);
        if (inGalaxy(x, y)) return xy(x, y);
      }
    }
  }
  return Limbo;
}

/**
 * `PROCEDURE GetName(Emp: Empire; Loc: Location; LongFormat: Boolean; VAR Strg: String32)` — the name
 * emp has given to the location; otherwise the fleet name or the coordinates ('world at 1,9' in long
 * format when the object is known). `locn` is by value (the body's changes to it are local).
 * VAR Strg is output only → returned.
 */
export function getName(emp: Empire, locn: Location, longFormat: boolean): string {
  // `locn` is by value in Pascal: the changes below are local.
  if (locn.id.objTyp === Con || locn.id.objTyp === Pln || locn.id.objTyp === Gate) {
    locn = loc(getCoord(locn.id), locn.id);
  } else if (!sameXY(locn.xy, Limbo)) {
    locn = loc(locn.xy, getObject(locn.xy));
    if (locn.id.objTyp === Base) locn = loc(Limbo, locn.id);
  }

  const namePtr = location2Index(emp, locn);
  if (namePtr === null) {
    if (locn.id.objTyp !== Void) {
      // IsObject
      if (locn.id.objTyp === Flt || locn.id.objTyp === DestFlt) return getFleetName(emp, locn.id);
      const coord = getCoord(locn.id);
      let strg = getCoordName(coord);
      if (longFormat && known(emp, locn.id)) strg = ObjName[locn.id.objTyp] + ' at ' + strg;
      return strg;
    }
    return getCoordName(locn.xy);
  }
  return getDefinedName(emp, namePtr).defName;
}

/**
 * `PROCEDURE GetLocation(Emp: Empire; Strg: String32; VAR Loc: Location)` — converts a defined name,
 * fleet name or coordinate string to a Location; NoLocation (Limbo, EmptyQuadrant) when unrecognised.
 * VAR Loc is output only → returned.
 */
export function getLocation(emp: Empire, strg: string): Location {
  strg = strg.slice(0, 32);
  const namePtr = name2Index(emp, strg);
  if (namePtr === null) {
    // name is not defined
    let locID = name2Fleet(emp, strg);
    let locXY: XYCoord = Limbo;
    if (sameID(locID, EmptyQuadrant)) {
      // name is not a fleet name
      const tempCoord = name2Coord(strg);
      if (!sameXY(tempCoord, Limbo)) {
        // name is an xy coord string
        const tempID = getObject(tempCoord);
        if (!sameID(tempID, EmptyQuadrant)) locID = tempID;
        else locXY = tempCoord;
      }
    }
    return loc(locXY, locID);
  }
  // name is defined
  return getDefinedName(emp, namePtr).defCoord;
}

/* ------------------------------------------------- MISCELLANEOUS procedures */

/**
 * `PROCEDURE AddIDCell(VAR Root: IDPtr; NewID: IDNumber)` — appends newID at the END of the list.
 * VAR Root (list head, nil = empty) is the array itself: mutated in place (`root.push(newID)`).
 * A nil list is an empty array `[]`.
 */
export function addIDCell(root: IDNumber[], newID: IDNumber): void {
  root.push(newID);
}

/**
 * `PROCEDURE DisposeIDList(VAR Root: IDPtr)` — frees the list. The array is emptied in place
 * (`root.length = 0`); calling it is optional in the port.
 */
export function disposeIDList(root: IDNumber[]): void {
  root.length = 0;
}

/** `FUNCTION NextEmpire(Player: Empire): Empire` — the next ACTIVE empire after player, cycling Empire1..Empire8. */
export function nextEmpire(player: Empire): Empire {
  // PORT-GUARD: the Pascal loops forever when no empire is active; give up after one full cycle.
  for (let n = 0; n <= Empire8; n++) {
    if (player === Empire8) player = Empire1;
    else player = player + 1;
    if (empireActive(player)) return player;
  }
  return player;
}
