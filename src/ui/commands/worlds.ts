/**
 * World / fleet information commands and name commands.
 *
 * Translated from CLSCOMM.PAS (CloseUpCom, ProductionCom) and NAMES.PAS
 * (AddNameCommand, DeleteNameCommand, StatusHardcopy).
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The rules (what may be seen of a world or fleet, every formula of the production
 * report, the layout of the status report lines) are the original's. The 80x25
 * screens are replaced by sections, key/value lists and tables; the original's
 * column abbreviations (fgt, ClsAdj, ISSP, ...) are kept as tooltips.
 */
import './worlds.css';
import type { UIContext } from '../ctx';
import { h } from '../dom';
import { openDialog, showLines } from '../dialogs';
import { G } from '../../engine/state';
import {
  Empire, IDNumber, XYCoord, WorldClass, WorldTypes, TechLevel, IndusTypes, FleetStatus, FleetTypes,
  ResourceTypes, ShipArray, CargoArray, DefnsArray, ResourceArray, IndusArray, IndusDistArray,
  MaxResources, MaxNoOfStarbases, EmptyQuadrant, Limbo,
  id, loc, newResArray, newIndusArray,
  LAM, def, ion, fgt, trn, men, nnj, amb, sup, tri, cmm, frt, cmp, out,
  Pln, Base, Flt,
  AmbCls, ParCls, TerCls, AmbTyp, NnjTyp, BseTyp, CapTyp,
  BioInd, SYGInd, SYTInd, TriInd,
  AmbAddict, FReady, FInTrans,
} from '../../engine/types';
import { round, intLmt, greaterInt, sqr, inter } from '../../engine/int';
import { hiLo, yesNo, thgLmt, sameID, shipYardInd, totalProd, fuelCapacity } from '../../engine/misc';
import {
  TypeName, TechN, SYLetN, ClassStr, TypeStr, TechStr, ThingNames, IndusNames,
  ISSP, ClassIndAdj, TechAdj2, TechDev, ThgAdj, RawM, DefAdj, DefBuildRate,
  K4, K6, AmbrosiaAdj, SuppliesPerBillion, DrugsPerBillion,
} from '../../engine/datacnst';
import {
  ShortFormat, LongFormat,
  objectName, getName, getCoord, getCoordName, addName, deleteName,
  getClass, getType, getTech, getPopulation, getEfficiency, getRevIndex, getSpecial, getStatus,
  getShips, getShipsKnown, getCargo, getDefns, getIndus, getResources, getISSP, getBaseType,
  getTerraformTarget, trillumReserves, getEmpireTechnology, getCapital,
  scouted, known, empireName, myLord,
  typeOfFleet, getFleetStatus, getFleetFuel,
} from '../../engine/primintr';
import { getIndustrialDistribution, estimatedRange, estimatedDateOfArrival } from '../../engine/intrface';
import { getFleetDestination } from '../../engine/fleet';
import { getFleetCode, numberOfCommands, fleetNextStatement } from '../../engine/orders';
import { displayBackground } from '../../engine/scena';

/* ------------------------------------------------------------------ tables */

/** CLSCOMM.PAS ClassName: ARRAY [WorldClass] OF String16 */
const ClassName: string[] = [
  'Ambrosia',
  'Arid',
  'Artificial',
  'Barren',
  'Class j',
  'Class k',
  'Class l',
  'Class m',
  'Desert',
  'Earth-like',
  'Forest world',
  'Gas Giant',
  'Hostile life',
  'Ice world',
  'Jungle world',
  'Ocean world',
  'Paradise',
  'Poisonous',
  'Ancient ruins',
  'Underground',
  'Terraforming',
  'Volcanic',
];

/** CLSCOMM.PAS FltStatusName: ARRAY [FleetStatus] OF STRING[18] (trailing blanks dropped) */
const FltStatusName: string[] = ['at destination', 'In transit (?)', 'out of trillum', 'lost'];

/** CLSCOMM.PAS FltTypeName: ARRAY [FleetTypes] OF STRING[20] */
const FltTypeName: string[] = ['Warpfleet', 'Jumpfleet', 'Hunter-Killer Fleet', 'Stealth Fleet', 'Fast-Warp Fleet'];

/** The original's column heading of every resource (LAM..tri). */
const ResAbbr: string[] = [
  '', 'LAM', 'def', 'GDM', 'ion',
  'fgt', 'hkr', 'jmp', 'jtn', 'pen', 'str', 'trn',
  'men', 'nnj', 'amb', 'che', 'met', 'sup', 'tri',
];

/** Short human labels for the same resources. */
const ResLabel: string[] = [
  '', 'LAMs', 'Def. satellites', 'GDMs', 'Ion cannons',
  'Fighters', 'Hunter-killers', 'Jumpships', 'Jumptransports', 'Penetrators', 'Starships', 'Transports',
  'Legions', 'Ninja legions', 'Ambrosia', 'Chemicals', 'Metals', 'Supplies', 'Trillum',
];

const IndAbbr: string[] = ['Bio', 'Che', 'Min', 'SY-', 'SY-', 'SY-', 'SY-', 'Sup', 'Tri'];
const IndLabel: string[] = [
  'Bio-tech', 'Chemical', 'Mining', 'Shipyard', 'Jumpship yard', 'Starship yard', 'Transport yard', 'Supply', 'Trillum',
];

const MASK = '????';

/* ----------------------------------------------------------------- helpers */

/** Pascal AdjustString: exactly `len` characters (truncate or pad with blanks). */
function adjustString(s: string, len: number): string {
  return s.length >= len ? s.slice(0, len) : s.padEnd(len, ' ');
}

/** Pascal Str(x:0:d). */
function fix(x: number, d: number): string {
  const p = Math.pow(10, d);
  return (round(x * p) / p).toFixed(d);
}

/** Population as both screens print it. */
function popStr(pop: number): string {
  if (pop < 100) return String(pop * 10) + ' million';
  return fix(pop / 100, 2) + ' billion';
}

/** What the HiLo band stands for (tooltip). */
function hiLoRange(s: string): string {
  switch (s.trim()) {
    case 'no': return '0 to 10';
    case 'Lo-': return '11 to 25';
    case 'Lo+': return '26 to 50';
    case 'Hi-': return '51 to 75';
    case 'Hi+': return '76 to 100';
    default: return '';
  }
}

/** What the YesNo estimate stands for (tooltip). */
function yesNoRange(s: string): string {
  const t = s.trim();
  if (t === 'no') return 'none';
  if (t === 'yes-') return 'estimate: 1 to 500';
  if (t === 'yes+') return 'estimate: 9501 to 9999';
  const m = /^yes(\d)$/.exec(t);
  if (m) {
    const n = Number(m[1]) * 1000;
    return 'estimate: ' + String(n - 499) + ' to ' + String(n + 500);
  }
  return '';
}

function resTitle(resI: ResourceTypes): string {
  return ResAbbr[resI] + ': ' + ThingNames[resI];
}

interface Cell {
  text: string;
  title?: string;
  zero?: boolean;
}

function numCell(n: number): Cell {
  return { text: String(n), zero: n === 0 };
}

function section(title: string, ...children: (HTMLElement | null)[]): HTMLElement {
  return h('section', null, h('h4', null, title), children);
}

/** A key/value list. `abbr` = the original's label, shown as tooltip. */
function kvList(rows: [label: string, abbr: string, value: string | HTMLElement][]): HTMLElement {
  const dl = h('dl', { class: 'kv' });
  for (const [label, abbr, value] of rows) {
    dl.appendChild(h('dt', abbr ? { title: abbr } : null, label));
    dl.appendChild(h('dd', null, value));
  }
  return dl;
}

/** A wrapping grid of labelled values for a run of resources. */
function statGrid(items: { res: ResourceTypes; cell: Cell }[]): HTMLElement {
  const dl = h('dl', { class: 'cu-stats' });
  for (const it of items) {
    dl.appendChild(
      h(
        'div',
        null,
        h('dt', { title: resTitle(it.res) }, ResLabel[it.res]),
        h('dd', { class: it.cell.zero ? 'cu-zero' : '', title: it.cell.title ?? null }, it.cell.text),
      ),
    );
  }
  return dl;
}

interface Col {
  label: string;
  title: string;
}
interface Row {
  label: string;
  title: string;
  cells: (Cell | null)[];
}

/** A table with a row per item; scrolls sideways when too wide. */
function dataTable(caption: string, first: string, cols: Col[], rows: (Row | string)[]): HTMLElement {
  const t = h('table', { class: 'grid', 'aria-label': caption });
  const head = h('tr', null, h('th', { scope: 'col' }, first));
  for (const c of cols) head.appendChild(h('th', { scope: 'col', class: 'num', title: c.title }, c.label));
  t.appendChild(h('thead', null, head));
  const body = h('tbody');
  for (const r of rows) {
    if (typeof r === 'string') {
      body.appendChild(h('tr', { class: 'cu-group' }, h('th', { scope: 'colgroup', colSpan: cols.length + 1 }, r)));
      continue;
    }
    const tr = h('tr', null, h('th', { scope: 'row', title: r.title }, r.label));
    for (const c of r.cells) {
      if (c === null) tr.appendChild(h('td', { class: 'num cu-zero' }, ''));
      else tr.appendChild(h('td', { class: 'num' + (c.zero ? ' cu-zero' : ''), title: c.title ?? null }, c.text));
    }
    body.appendChild(tr);
  }
  t.appendChild(body);
  return h('div', { class: 'cu-scroll' }, t);
}

/* ------------------------------------------------------------ GetBasicInfo */

interface BasicInfo {
  name: string;
  cls: WorldClass;
  typ: WorldTypes;
  tech: TechLevel;
  pop: number;
  eff: number;
  ambAdd: boolean;
  rev: number;
}

/** CLSCOMM.PAS GetBasicInfo. */
function getBasicInfo(player: Empire, obj: IDNumber): BasicInfo {
  let name = objectName(player, obj, LongFormat);
  if (name.indexOf(',') < 0) {
    const tStr = getCoordName(getCoord(obj));
    name = name + ' (' + tStr + ')';
  }

  const cls = getClass(obj);
  const typ = getType(obj);
  const pop = getPopulation(obj);
  const tech = getTech(obj);
  const eff = getEfficiency(obj);
  const rev = getRevIndex(obj);
  const special = getSpecial(obj);
  const ambAdd = special.has(AmbAddict);
  return { name, cls, typ, tech, pop, eff, ambAdd, rev };
}

/* ------------------------------------------------------------ ProductionCom */

interface ProductionInfo {
  basic: BasicInfo;
  isspIndex: IndusDistArray;
  clsAdj: IndusDistArray;
  indDist: IndusDistArray;
  optInd: IndusArray;
  indus: IndusArray;
  ships: ShipArray;
  cargo: CargoArray;
  sProd: ShipArray;
  cProd: CargoArray;
  cCons: CargoArray;
  triRes: number;
  defns: DefnsArray;
  dOpt: DefnsArray;
  dProd: DefnsArray;
}

/** Everything ProductionCom computes before it draws (GetIndusInfo, GetProdInfo, GetDefnsInfo ...). */
function getProductionInfo(player: Empire, obj: IDNumber): ProductionInfo {
  const basic = getBasicInfo(player, obj);
  const { cls, typ, tech, pop, eff } = basic;

  const special = getSpecial(obj);
  let atip = totalProd(pop, tech);
  if (special.has(AmbAddict)) atip = round(atip * AmbrosiaAdj);

  if (atip > 999) atip = 999;

  let isspIndex: IndusDistArray = newIndusArray();
  let clsAdj: IndusDistArray = newIndusArray();
  let indDist: IndusDistArray = newIndusArray();
  const optInd: IndusArray = newIndusArray();
  let indus: IndusArray = newIndusArray();

  if (obj.objTyp === Base && getBaseType(obj) !== cmp) {
    // GetOutpostInfo: everything zero.
    // PASCAL-BUG: FillChar(ISSPIndex,SizeOf(ISSPIndex),5) fills an array of Real with bytes of 5,
    // i.e. every entry is a denormal-sized real (about 5E-38), which prints as 0.
    isspIndex = newIndusArray();
    clsAdj = newIndusArray();
    indDist = newIndusArray();
    indus = newIndusArray();
  } else {
    // GetIndusInfo
    indDist = getIndustrialDistribution(obj);
    indus = getIndus(obj);

    for (let indI: IndusTypes = BioInd; indI <= TriInd; indI++) {
      isspIndex[indI] = ISSP[getISSP(obj, indI)];
      clsAdj[indI] = ClassIndAdj[cls][indI];
      optInd[indI] = round((atip * indDist[indI] * clsAdj[indI]) / 10000);
      if (optInd[indI] === 0 && indDist[indI] !== 0) optInd[indI] = 1;
    }
  }

  // GetProdInfo
  const triRes = trillumReserves(obj);

  const ip = ((TechAdj2[tech] / 100) * ((eff + 250) / 100)) / K6;
  const technology = inter(getEmpireTechnology(player).techSet, TechDev[tech]);

  const cCons: CargoArray = newResArray();
  const cProd: CargoArray = newResArray();
  const sProd: ShipArray = newResArray();
  for (let indI: IndusTypes = BioInd; indI <= TriInd; indI++) {
    if (indus[indI] > 0) {
      const prodAdj = ip * sqr(indus[indI] + K4);
      for (let thgI: ResourceTypes = fgt; thgI <= tri; thgI++) {
        if (ThgAdj[indI][thgI] !== 0 && technology.has(thgI)) {
          if (thgI >= fgt && thgI <= trn) {
            sProd[thgI] = thgLmt(prodAdj * ThgAdj[indI][thgI]);
          } else {
            cProd[thgI] = intLmt(prodAdj * ThgAdj[indI][thgI]);

            if (thgI === nnj && typ !== NnjTyp) cProd[nnj] = 0;
            else if (thgI === amb && typ !== AmbTyp) cProd[amb] = 0;
            else if (thgI === amb && !(cls === AmbCls || cls === ParCls)) cProd[amb] = 0;
          }
        }
      }
    }
  }

  for (let thgI: ResourceTypes = fgt; thgI <= trn; thgI++) {
    for (let rawI: ResourceTypes = amb; rawI <= tri; rawI++) {
      cCons[rawI] = cCons[rawI] + thgLmt(sProd[thgI] * (RawM[thgI][rawI] / 100));
    }
  }

  for (let thgI: ResourceTypes = amb; thgI <= tri; thgI++) {
    for (let rawI: ResourceTypes = amb; rawI <= tri; rawI++) {
      cCons[rawI] = cCons[rawI] + thgLmt(cProd[thgI] * (RawM[thgI][rawI] / 100));
    }
  }

  cCons[sup] = thgLmt((pop / 100) * SuppliesPerBillion);

  if (special.has(AmbAddict)) cCons[amb] = cCons[amb] + thgLmt((pop / 100) * DrugsPerBillion);

  const ships = getShips(obj);
  const cargo = getCargo(obj);
  const defns = getDefns(obj);

  // GetDefnsInfo(Obj,Pop,Cargo[men],Eff,Defns,DOpt,DProd)
  const dOpt: DefnsArray = newResArray();
  const dProd: DefnsArray = newResArray();
  {
    const legions = cargo[men];
    const defTechnology = inter(getEmpireTechnology(player).techSet, TechDev[getTech(obj)]);

    let buildRate = (legions / 2000) * (1 + (eff - 50) / 100);
    let optimum = legions / 100;
    let bTyp: ResourceTypes = out;

    if (obj.objTyp === Pln) buildRate = buildRate * (pop / 2000);
    else if (obj.objTyp === Base) {
      bTyp = getBaseType(obj);
      if (bTyp === out) optimum = optimum / 4;
      else if (bTyp === cmm || bTyp === frt) {
        optimum = optimum * 4;
        buildRate = buildRate * 4;
      }
    }

    for (let defI: ResourceTypes = LAM; defI <= ion; defI++) {
      if (defTechnology.has(defI)) {
        dOpt[defI] = thgLmt(optimum * DefAdj[defI]);
        const maxBuild = greaterInt(thgLmt(buildRate * DefBuildRate[defI]), 1);
        dProd[defI] = maxBuild;

        if (obj.objTyp === Base && bTyp === out && defI === def) {
          dOpt[defI] = 0;
          dProd[defI] = 0;
        } else if (defI === LAM && !(typ === BseTyp || typ === CapTyp)) {
          dOpt[defI] = 0;
          dProd[defI] = 0;
        }
      } else {
        dProd[defI] = 0;
        dOpt[defI] = 0;
      }
    }
  }

  return { basic, isspIndex, clsAdj, indDist, optInd, indus, ships, cargo, sProd, cProd, cCons, triRes, defns, dOpt, dProd };
}

/** DisplayProdInfo: amounts above MaxResources are printed in thousands ('12K'). */
function bigCell(n: number): Cell {
  if (n <= MaxResources) return numCell(n);
  return { text: String(round(n / 1000)) + 'K', title: String(n) };
}

/**
 * The production report of a world or starbase (CLSCOMM.PAS ProductionCom) as a DOM
 * element, without a dialog. Reads the game state only.
 */
export function productionElement(ui: UIContext, obj: IDNumber): HTMLElement {
  const player = ui.player;
  const p = getProductionInfo(player, obj);
  const b = p.basic;
  const root = h('div', { class: 'cu cu-production' });

  // DisplayBasicInfo
  root.appendChild(h('h3', null, 'Production: ' + b.name));
  const basicRows: [string, string, string | HTMLElement][] = [
    ['Class', 'Class:', ClassName[b.cls]],
    ['Type', 'Type:', TypeName[b.typ]],
    ['Technology', 'Technology:', TechN[b.tech]],
    ['Population', 'Population:', popStr(b.pop)],
    ['Efficiency', 'Efficiency:', String(b.eff) + '%'],
  ];
  // Additions of this port, from facts the owner already has (the original shows
  // the addiction on the close-up, the terraforming target when the order is given).
  basicRows.push(['Ambrosia addiction', 'Amb:', b.ambAdd ? 'yes' : 'no']);
  if (obj.objTyp === Pln && b.cls === TerCls) {
    basicRows.push(['Terraforming to', 'target class', ClassName[getTerraformTarget(obj)]]);
  }
  root.appendChild(kvList(basicRows));

  // DisplayIndusInfo
  const syInd = shipYardInd(p.indus);
  const indRows: Row[] = [];
  for (let indI: IndusTypes = BioInd; indI <= TriInd; indI++) {
    const isSY = indI >= SYGInd && indI <= SYTInd;
    if (!isSY || indI === syInd) {
      const abbr = isSY ? 'SY-' + SYLetN[syInd] : IndAbbr[indI];
      const isspCell: Cell =
        indI === BioInd || isSY
          ? { text: '---', title: 'no self-sufficiency setting for this industry', zero: true }
          : { text: String(round(p.isspIndex[indI] * 100)) };
      indRows.push({
        label: IndLabel[indI],
        title: abbr + ': ' + IndusNames[indI],
        cells: [
          isspCell,
          { text: String(round(p.clsAdj[indI])) },
          { text: String(round(p.indDist[indI])) },
          numCell(p.optInd[indI]),
          numCell(p.indus[indI]),
        ],
      });
    }
  }
  root.appendChild(
    section(
      'Industry',
      dataTable('Industry', 'Industry', [
        { label: 'Self-suff. %', title: 'ISSP: industrial self-sufficiency percentage' },
        { label: 'Class adj. %', title: 'ClsAdj: % of industry that is effective on this class of world' },
        { label: 'Distribution %', title: 'Dist: optimum industrial distribution' },
        { label: 'Optimum', title: 'Opt: optimum industry level' },
        { label: 'Level', title: 'Indus: current industry level' },
      ], indRows),
    ),
  );

  // DisplayProdInfo
  const prodRows: (Row | string)[] = ['Ships'];
  for (let shpI: ResourceTypes = fgt; shpI <= trn; shpI++) {
    prodRows.push({
      label: ResLabel[shpI],
      title: resTitle(shpI),
      cells: [numCell(p.ships[shpI]), numCell(p.sProd[shpI]), null],
    });
  }
  prodRows.push('Troops and cargo');
  for (let carI: ResourceTypes = men; carI <= tri; carI++) {
    prodRows.push({
      label: ResLabel[carI],
      title: resTitle(carI),
      cells: [numCell(p.cargo[carI]), bigCell(p.cProd[carI]), bigCell(p.cCons[carI])],
    });
  }
  root.appendChild(
    section(
      'Production and consumption per year',
      dataTable('Production and consumption', 'Item', [
        { label: 'Available', title: 'Avail: on the world now' },
        { label: 'Production', title: 'Prod: produced per year at the current industry levels' },
        { label: 'Consumption', title: 'Cons: consumed per year (raw materials, supplies for the population, ambrosia for addicts)' },
      ], prodRows),
      kvList([['Trillum reserves', 'Trillum reserves:', String(10 * round(p.triRes / 100)) + ' thousand KTons']]),
    ),
  );

  // DisplayDefnsInfo
  const defRows: Row[] = [];
  for (let defI: ResourceTypes = LAM; defI <= ion; defI++) {
    defRows.push({
      label: ResLabel[defI],
      title: resTitle(defI),
      cells: [numCell(p.defns[defI]), numCell(p.dOpt[defI]), numCell(p.dProd[defI])],
    });
  }
  root.appendChild(
    section(
      'Defenses',
      dataTable('Defenses', 'Defense', [
        { label: 'Available', title: 'Avail: in place now' },
        { label: 'Optimum', title: 'Opt: the level the garrison builds up to' },
        { label: 'Production', title: 'Prod: most that can be built per year' },
      ], defRows),
    ),
  );

  return root;
}

/** CLSCOMM.PAS ProductionCom. */
export async function productionCom(ui: UIContext, obj: IDNumber): Promise<void> {
  const el = productionElement(ui, obj);
  ui.message('');
  ui.error('');
  await showLines('Production', el, { width: 'min(94vw, 46rem)' });
}

/* --------------------------------------------------------------- CloseUpCom */

/** DisplayFleetInfo + DisplayFleetComplement. */
function fleetCloseUp(player: Empire, fltID: IDNumber): HTMLElement {
  // GetFleetInfo
  const nameStr = objectName(player, fltID, LongFormat);
  const range = estimatedRange(fltID);
  const eda = estimatedDateOfArrival(fltID);
  const fltType: FleetTypes = typeOfFleet(fltID);
  const fltStatus: FleetStatus = getFleetStatus(fltID);
  const posXY: XYCoord = getCoord(fltID);
  const destXY: XYCoord = getFleetDestination(fltID);
  const resource: ResourceArray = getResources(fltID);
  const emp = getStatus(fltID);
  const isScouted = scouted(player, fltID);

  const root = h('div', { class: 'cu cu-fleet' });
  root.appendChild(h('h3', null, 'Close Up: ' + nameStr));
  if (isScouted) root.appendChild(h('p', { class: 'cu-sub' }, FltTypeName[fltType] + ' · ' + empireName(emp)));

  // PASCAL-BUG (kept): positions are named with GetName(Emp,...), Emp being the fleet's
  // owner, so a foreign fleet's sectors are named with its owner's list of names.
  const posLoc = loc(posXY, EmptyQuadrant);
  const position = getName(emp, posLoc, ShortFormat);

  let status: string;
  if (emp === player) {
    if (fltStatus === FInTrans) status = 'In transit (' + String(eda) + ')';
    else status = FltStatusName[fltStatus];
  } else if (isScouted) status = FltStatusName[fltStatus];
  else status = '(unknown)';

  let destination: string;
  if (emp === player) destination = getName(emp, loc(destXY, EmptyQuadrant), ShortFormat);
  else if (fltStatus === FReady && isScouted) destination = getName(emp, posLoc, ShortFormat);
  else destination = '(unknown)';

  const rangeStr = emp === player ? String(range) : '(unknown)';

  const rows: [string, string, string | HTMLElement][] = [
    ['Position', 'Position:', position],
    ['Status', 'Status: the number in brackets is the estimated years until arrival', status],
    ['Destination', 'Destination:', destination],
    ['Range', 'Range: years of flight the fuel on board lasts', rangeStr],
  ];
  if (emp === player) {
    // Additions of this port for the owner's own fleets (nothing a foreign empire could learn).
    const sh: ShipArray = newResArray();
    for (let resI: ResourceTypes = fgt; resI <= trn; resI++) sh[resI] = resource[resI];
    rows.push(['Fuel', 'fuel on board / fuel capacity', String(round(getFleetFuel(fltID))) + ' of ' + String(round(fuelCapacity(sh)))]);
    const n = numberOfCommands(getFleetCode(fltID));
    const next = fleetNextStatement(fltID);
    rows.push(['Orders', 'standing orders', n === 0 || next === 0 ? 'none' : 'statement ' + String(next) + ' of ' + String(n) + ' is next']);
  }
  root.appendChild(kvList(rows));

  // DisplayFleetComplement
  const level = (resI: ResourceTypes): Cell => {
    if (emp === player) return numCell(resource[resI]);
    if (scouted(player, fltID) && resI >= fgt && resI <= trn) {
      const s = yesNo(resource[resI]);
      return { text: s.trim(), title: yesNoRange(s), zero: resource[resI] === 0 };
    }
    return { text: MASK, title: 'unknown' };
  };
  const shipItems: { res: ResourceTypes; cell: Cell }[] = [];
  for (let resI: ResourceTypes = fgt; resI <= trn; resI++) shipItems.push({ res: resI, cell: level(resI) });
  const cargoItems: { res: ResourceTypes; cell: Cell }[] = [];
  for (let resI: ResourceTypes = men; resI <= tri; resI++) cargoItems.push({ res: resI, cell: level(resI) });
  root.appendChild(section('Ships', statGrid(shipItems)));
  root.appendChild(section('Troops and cargo', statGrid(cargoItems)));
  return root;
}

/** DisplayBasicInfo + DisplayCargoInfo + DisplayMilitaryInfo + DisplayBackground. */
function worldCloseUp(player: Empire, obj: IDNumber): HTMLElement {
  const b = getBasicInfo(player, obj);
  const ships = getShipsKnown(player, obj);
  const defns = getDefns(obj);
  const cargo = getCargo(obj);
  const emp = getStatus(obj);
  const isScouted = scouted(player, obj);

  const root = h('div', { class: 'cu cu-world' });

  // DisplayBasicInfo: the designation is always shown, the owner only if known.
  root.appendChild(h('h3', null, 'Close Up: ' + b.name));
  root.appendChild(
    h('p', { class: 'cu-sub' }, TypeName[b.typ] + (known(player, obj) ? ' · ' + empireName(emp) : '')),
  );

  const masked = (): HTMLElement => h('span', { class: 'dim', title: 'not scouted' }, MASK);
  const rows: [string, string, string | HTMLElement][] = [];
  if (isScouted) {
    const revStr = hiLo(b.rev);
    rows.push(
      ['Class', 'Cls:', ClassName[b.cls]],
      ['Technology', 'Tech:', TechN[b.tech]],
      ['Population', 'Pop:', popStr(b.pop)],
      ['Efficiency', 'Eff:', String(b.eff) + '%'],
      ['Ambrosia addiction', 'Amb:', b.ambAdd ? 'yes' : 'no'],
      ['Revolution index', 'Rev:', h('span', { title: hiLoRange(revStr) }, revStr.trim())],
    );
    // Addition of this port, for the owner only.
    if (emp === player && obj.objTyp === Pln && b.cls === TerCls) {
      rows.push(['Terraforming to', 'target class', ClassName[getTerraformTarget(obj)]]);
    }
  } else {
    rows.push(
      ['Class', 'Cls:', masked()],
      ['Technology', 'Tech:', masked()],
      ['Population', 'Pop:', masked()],
      ['Efficiency', 'Eff:', masked()],
      ['Ambrosia addiction', 'Amb:', masked()],
      ['Revolution index', 'Rev:', masked()],
    );
  }
  root.appendChild(kvList(rows));

  // DisplayMilitaryInfo.DisplayLevel
  const level = (n: number): Cell => {
    if (emp === player) return numCell(n);
    if (scouted(player, obj)) {
      const s = yesNo(n);
      return { text: s.trim(), title: yesNoRange(s), zero: n === 0 };
    }
    return { text: MASK, title: 'not scouted' };
  };
  const shipItems: { res: ResourceTypes; cell: Cell }[] = [];
  for (let resI: ResourceTypes = fgt; resI <= trn; resI++) shipItems.push({ res: resI, cell: level(ships[resI]) });
  const troopItems: { res: ResourceTypes; cell: Cell }[] = [];
  for (let resI: ResourceTypes = men; resI <= nnj; resI++) troopItems.push({ res: resI, cell: level(cargo[resI]) });
  const defItems: { res: ResourceTypes; cell: Cell }[] = [];
  for (let resI: ResourceTypes = LAM; resI <= ion; resI++) defItems.push({ res: resI, cell: level(defns[resI]) });

  // DisplayCargoInfo: only the owner sees the cargo.
  const cargoItems: { res: ResourceTypes; cell: Cell }[] = [];
  for (let carI: ResourceTypes = amb; carI <= tri; carI++) {
    cargoItems.push({ res: carI, cell: emp === player ? numCell(cargo[carI]) : { text: MASK, title: 'unknown' } });
  }

  root.appendChild(section('Ships', statGrid(shipItems)));
  root.appendChild(section('Troops', statGrid(troopItems)));
  root.appendChild(section('Defenses', statGrid(defItems)));
  root.appendChild(section('Cargo', statGrid(cargoItems)));
  if (emp !== player && isScouted) {
    root.appendChild(
      h('p', { class: 'cu-note' }, 'Scout estimates: "yes-" is under 500, "yes1" to "yes9" are thousands, "yes+" is over 9500.'),
    );
  }

  if (isScouted) {
    const bg = displayBackground(player, obj, false);
    if (bg.found && bg.lines.length > 0) {
      root.appendChild(section('Background', h('pre', { class: 'lines cu-background' }, bg.lines.join('\n'))));
    }
  }
  return root;
}

/**
 * The close-up of a world, starbase or fleet (CLSCOMM.PAS CloseUpCom) as a DOM
 * element, without a dialog. Reads the game state only.
 */
export function closeUpElement(ui: UIContext, obj: IDNumber): HTMLElement {
  if (obj.objTyp === Flt) return fleetCloseUp(ui.player, obj);
  return worldCloseUp(ui.player, obj);
}

/** CLSCOMM.PAS CloseUpCom. */
export async function closeUpCom(ui: UIContext, obj: IDNumber): Promise<void> {
  const el = closeUpElement(ui, obj);
  ui.message('');
  ui.error('');
  await showLines('Close Up', el, { width: 'min(94vw, 46rem)' });
}

/* -------------------------------------------------------------------- NAMES */

/** NAMES.PAS AddNameCommand. */
export async function addNameCommand(ui: UIContext, obj: IDNumber, coord: XYCoord, newName: string): Promise<void> {
  const player = ui.player;
  const locn = loc(coord, obj);
  // capitalize first letter (Pascal UpCase: a..z only)
  let nameVar = newName;
  if (nameVar.length > 0 && nameVar[0] >= 'a' && nameVar[0] <= 'z') {
    nameVar = nameVar[0].toUpperCase() + nameVar.slice(1);
  }

  const { error } = addName(player, locn, nameVar);

  if (!error) {
    ui.message('"' + nameVar + '" has been added to the list, ' + myLord(player) + '.');
    ui.error('');
  } else {
    ui.error('Unfortunately, ' + myLord(player) + ", there isn't room to define another name.");
  }
  // UMAddName(Map^,...) + ActivateLatestStatusWindow
  ui.refresh();
}

/** NAMES.PAS DeleteNameCommand. */
export async function deleteNameCommand(ui: UIContext, nameVar: string): Promise<void> {
  const player = ui.player;
  deleteName(player, nameVar);

  ui.message('"' + nameVar + '" has been deleted from the list, ' + myLord(player) + '.');
  ui.refresh();
}

/** StatusHardcopy.PrintWorldStatus.GetResourceEntry */
function getResourceEntry(player: Empire, emp: Empire, res: ResourceTypes, amt: number): string {
  if (emp !== player) {
    if (res >= amb && res <= tri) return '--';
    if (amt === 0) return 'no';
    if (amt > 9500) return 'y+';
    return 'y' + String(round(amt / 1000));
  }
  if (round(amt / 100) > 99) return '++';
  return String(round(amt / 100)).padStart(2, ' ');
}

/** StatusHardcopy.PrintWorldStatus: one line of the report. */
function worldStatusLine(player: Empire, worldID: IDNumber): string {
  // NameStr and EmpStr are String8 in the original.
  const nameStr = adjustString(getName(player, loc(Limbo, worldID), ShortFormat).slice(0, 8), 8);

  const cls = getClass(worldID);
  const typ = getType(worldID);
  const tl = getTech(worldID);
  const emp = getStatus(worldID);
  const pop = getPopulation(worldID);
  const sh = getShipsKnown(player, worldID);
  const cr = getCargo(worldID);
  const df = getDefns(worldID);
  const empStr = adjustString(empireName(emp).slice(0, 8), 3);

  let line = nameStr + ' ' + empStr + ' ';
  line = line + ClassStr[cls] + ' ';
  line = line + TypeStr[typ] + ' ';
  line = line + TechStr[tl] + ' ';
  line = line + fix(pop / 100, 1).padStart(4, ' ') + ' ';

  for (let resI: ResourceTypes = amb; resI <= tri; resI++) {
    line = line + getResourceEntry(player, emp, resI, cr[resI]) + ' ';
  }

  line = line + getResourceEntry(player, emp, men, cr[men]) + ' ';
  line = line + getResourceEntry(player, emp, nnj, cr[nnj]) + ' ';

  for (let resI: ResourceTypes = fgt; resI <= trn; resI++) {
    line = line + getResourceEntry(player, emp, resI, sh[resI]) + ' ';
  }

  for (let resI: ResourceTypes = LAM; resI <= ion; resI++) {
    line = line + getResourceEntry(player, emp, resI, df[resI]);
    if (resI !== ion) line = line + ' ';
  }

  return line;
}

/** The complete text of the status report StatusHardcopy sends to the printer. */
function statusReportLines(player: Empire): string[] {
  const lines: string[] = [];
  const capID = getCapital(player);

  lines.push(empireName(player) + ' status: ' + String(G.year));
  lines.push('');
  lines.push('PlntName Sta C T Tl  Pop am ch mt sp tr MN NJ FT HK JM JT PN ST TN lm df gd in');
  lines.push('------------------------------------------------------------------------------');
  lines.push(worldStatusLine(player, capID));

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (G.setOfPlanetsOf[player].has(i)) {
      const obj = id(Pln, i);
      if (!sameID(obj, capID)) lines.push(worldStatusLine(player, obj));
    }
  }

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[player].has(i)) {
      const obj = id(Base, i);
      if (!sameID(obj, capID)) lines.push(worldStatusLine(player, obj));
    }
  }

  for (let i = 1; i <= G.noOfPlanets; i++) {
    if (!G.setOfPlanetsOf[player].has(i)) {
      const obj = id(Pln, i);
      if (scouted(player, obj)) lines.push(worldStatusLine(player, obj));
    }
  }

  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfActiveStarbases.has(i) && !G.setOfStarbasesOf[player].has(i)) {
      const obj = id(Base, i);
      if (scouted(player, obj)) lines.push(worldStatusLine(player, obj));
    }
  }

  return lines;
}

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * NAMES.PAS StatusHardcopy. The original printed the report; here the same text
 * is shown and can be downloaded as a text file (or printed from there).
 */
export async function statusHardcopy(ui: UIContext): Promise<void> {
  const player = ui.player;
  const lines = statusReportLines(player);

  const legend = h(
    'p',
    { class: 'cu-note' },
    'Your worlds first (capital at the top), then every other world you have scouted. ' +
      'Amounts are in hundreds ("++" = 10,000 or more). For foreign worlds: "no" = none, ' +
      '"y3" = about 3,000, "y+" = over 9,500, "--" = unknown.',
  );
  const report = h('pre', { class: 'lines', tabIndex: 0, 'aria-label': 'Status report' }, lines.join('\n'));
  const fileName =
    (empireName(player).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'empire') +
    '_status_' + String(G.year) + '.txt';

  await openDialog<true>({
    title: empireName(player) + ' status: ' + String(G.year),
    body: h('div', { class: 'cu' }, h('div', { class: 'scroll-body status-report' }, report), legend),
    width: 'min(96vw, 60rem)',
    buttons: [
      {
        label: 'Download as text file',
        action: () => {
          downloadText(fileName, lines.join('\r\n') + '\r\n');
          return undefined;
        },
      },
      { label: 'Close', kind: 'primary', action: () => true },
    ],
  });

  ui.message('');
}
