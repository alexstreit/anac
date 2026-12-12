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
 * screens are replaced by cards: full words instead of column codes, estimate bands
 * in words, meters for levels. The original's abbreviations survive as tooltips and
 * in the "all numbers" tables.
 */
import './worlds.css';
import type { UIContext } from '../ctx';
import { forecastWorld } from '../../engine/update';
import { unrestForecast } from '../next/unrest';
import { h } from '../dom';
import { openDialog, showLines } from '../dialogs';
import { card, section, stat, statGrid, ownerChip, meter, details, cap } from '../next/kit';
import { G } from '../../engine/state';
import {
  Empire, IDNumber, XYCoord, WorldClass, WorldTypes, TechLevel, IndusTypes, FleetStatus, FleetTypes,
  ResourceTypes, ShipArray, CargoArray, DefnsArray, ResourceArray, IndusArray, IndusDistArray,
  MaxResources, MaxNoOfStarbases, EmptyQuadrant, Limbo,
  id, loc, newResArray, newIndusArray,
  LAM, def, ion, fgt, trn, men, nnj, amb, sup, tri, cmm, frt, cmp, out,
  Pln, Base, Flt,
  AmbCls, ParCls, TerCls, HLfCls, AmbTyp, NnjTyp, BseTyp, CapTyp,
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
import { isspSentence } from './design';

/* ------------------------------------------------------------------ tables */

/** CLSCOMM.PAS ClassName: ARRAY [WorldClass] OF String16 */
export const ClassName: string[] = [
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

/** CLSCOMM.PAS FltStatusName: ARRAY [FleetStatus] OF STRING[18] (trailing blanks dropped; "In transit (?)" without its bracket) */
const FltStatusName: string[] = ['At its destination', 'In transit', 'Out of trillum', 'Lost'];

/** CLSCOMM.PAS FltTypeName: ARRAY [FleetTypes] OF STRING[20] */
const FltTypeName: string[] = ['Warpfleet', 'Jumpfleet', 'Hunter-Killer Fleet', 'Stealth Fleet', 'Fast-Warp Fleet'];

/** The original's column heading of every resource (LAM..tri). */
const ResAbbr: string[] = [
  '', 'LAM', 'def', 'GDM', 'ion',
  'fgt', 'hkr', 'jmp', 'jtn', 'pen', 'str', 'trn',
  'men', 'nnj', 'amb', 'che', 'met', 'sup', 'tri',
];

/** Full names of the same resources. */
const ResLabel: string[] = [
  '', 'LAMs', 'Defense satellites', 'GDMs', 'Ion cannons',
  'Fighters', 'Hunter-killers', 'Jumpships', 'Jumptransports', 'Penetrators', 'Starships', 'Transports',
  'Legions', 'Ninja legions', 'Ambrosia', 'Chemicals', 'Metals', 'Supplies', 'Trillum',
];

const IndAbbr: string[] = ['Bio', 'Che', 'Min', 'SY-', 'SY-', 'SY-', 'SY-', 'Sup', 'Tri'];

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

function num(n: number): string {
  return n.toLocaleString('en-US');
}

/** The HiLo band of the revolution index, in words: [word, tone, the original's code and range]. */
function moodWord(rev: number): [string, string, string] {
  switch (hiLo(rev).trim()) {
    case 'no': return ['Content', 'good', 'Revolution index "no": 0 to 10'];
    case 'Lo-': return ['Restless', '', 'Revolution index "Lo-": 11 to 25'];
    case 'Lo+': return ['Unrest', 'warn', 'Revolution index "Lo+": 26 to 50'];
    case 'Hi-': return ['Serious unrest', 'bad', 'Revolution index "Hi-": 51 to 75'];
    case 'Hi+': return ['On the brink of revolt', 'bad', 'Revolution index "Hi+": 76 to 100'];
    default: return ['Unknown', '', ''];
  }
}

/** The YesNo estimate band, in words: [words, the original's code and range]. */
function estimateWords(n: number): [string, string] {
  const t = yesNo(n).trim();
  if (t === 'no') return ['None', '"no": none'];
  if (t === 'yes-') return ['A few hundred', '"yes-": 1 to 500'];
  if (t === 'yes+') return ['Over 9,500', '"yes+": 9,501 to 9,999'];
  const m = /^yes(\d)$/.exec(t);
  if (m) {
    const k = Number(m[1]) * 1000;
    return ['About ' + num(k), '"' + t + '": ' + num(k - 499) + ' to ' + num(k + 500)];
  }
  return ['Beyond counting', '"----": more than 9,999'];
}

function resTitle(resI: ResourceTypes): string {
  return ResAbbr[resI] + ': ' + ThingNames[resI];
}

/** A stat cell for an exact amount (zeros are dimmed). */
function amount(resI: ResourceTypes, n: number): HTMLElement {
  return stat(ResLabel[resI], num(n), n === 0 ? 'cu-zero' : '', resTitle(resI));
}

/** A stat cell for an adviser's estimate. */
function estimate(resI: ResourceTypes, n: number): HTMLElement {
  const [words, code] = estimateWords(n);
  return stat(ResLabel[resI], words, n === 0 ? 'cu-zero' : 'cu-est', resTitle(resI) + ' — estimate ' + code);
}

const FORECAST_NOTE = 'The change under a figure is the forecast for the coming year if nothing is moved in or out: what is built or made, less what is used.';

/** An exact amount with its expected change over the coming year. */
function amountWithChange(resI: ResourceTypes, n: number, change: number): HTMLElement {
  const cell = amount(resI, n);
  if (change !== 0) {
    const short = change < 0 && n + change <= 0;
    cell.appendChild(h('em', {
      class: 'cu-delta ' + (change > 0 ? 'up' : short ? 'short' : 'down'),
      title: short ? 'Expected to run out during the coming year' : 'Expected change over the coming year',
    }, (change > 0 ? '+' : '−') + num(Math.abs(change)) + ' / yr'));
  }
  return cell;
}

function note(text: string): HTMLElement {
  return h('p', { class: 'cu-note' }, text);
}

function sub(title: string): HTMLElement {
  return h('h5', { class: 'cu-subhead' }, title);
}

/** A card with a section heading. */
function block(title: string, ...children: (Node | null | false)[]): HTMLElement {
  return card(section(title), ...children);
}

/** Name of an industry for a heading ("Ship yards", "Food factories"). */
function indusLabel(indI: IndusTypes): string {
  return cap(IndusNames[indI]);
}

interface Col {
  label: string;
  title: string;
}
interface Row {
  label: string;
  title: string;
  cells: (string | null)[];
}

/** A plain table with a row per item; scrolls sideways inside its own box when too wide. */
function dataTable(caption: string, first: string, cols: Col[], rows: (Row | string)[]): HTMLElement {
  const t = h('table', { class: 'cu-table', 'aria-label': caption });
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
    for (const c of r.cells) tr.appendChild(h('td', { class: 'num' + (c === null || c === '0' ? ' cu-zero' : '') }, c ?? ''));
    body.appendChild(tr);
  }
  t.appendChild(body);
  return h('div', { class: 'cu-scroll', tabIndex: 0, role: 'group', 'aria-label': caption }, t);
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
function bigCell(n: number): string {
  if (n <= MaxResources) return String(n);
  return String(round(n / 1000)) + 'K';
}

function trillumReservesStr(triRes: number): string {
  return num(10 * round(triRes / 100)) + ' thousand KTons';
}

/** "27 fighter squadrons, 10 transports" */
function listThings(items: [ResourceTypes, number][]): string {
  return items.map(([r, n]) => num(n) + ' ' + ThingNames[r]).join(', ');
}

/** One row with a name, a figure on the right, an optional level meter and lines of plain text. */
function prodRow(o: {
  name: string; title?: string; right: string; level?: [have: number, optimum: number, label: string];
  lines?: (string | null)[]; flags?: string[];
}): HTMLElement {
  const row = h('div', { class: 'pr-row' },
    h('div', { class: 'pr-head' }, h('strong', { title: o.title ?? '' }, o.name), h('span', null, o.right)));
  if (o.level) {
    const [have, optimum, label] = o.level;
    const m = meter(label);
    m.set(optimum > 0 ? have / optimum : have > 0 ? 1 : 0, '', false);
    m.el.classList.add('pr-meter');
    row.appendChild(m.el);
  }
  for (const l of o.lines ?? []) if (l) row.appendChild(h('p', { class: 'pr-line' }, l));
  for (const f of o.flags ?? []) row.appendChild(h('p', { class: 'pr-flag' }, h('span', { 'aria-hidden': 'true' }, '⚠ '), f));
  return row;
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
  const basics = statGrid(
    stat('Class', ClassName[b.cls]),
    stat('Technology', cap(TechN[b.tech])),
    stat('Population', popStr(b.pop)),
    stat('Efficiency', String(b.eff) + '%', b.eff < 50 ? 'warn' : ''),
    // Additions of this port, from facts the owner already has (the original shows
    // the addiction on the close-up, the terraforming target when the order is given).
    stat('Ambrosia addiction', b.ambAdd ? 'Addicted' : 'None', b.ambAdd ? 'warn' : ''),
    obj.objTyp === Pln && b.cls === TerCls ? stat('Terraforming to', ClassName[getTerraformTarget(obj)]) : null,
    stat('Trillum reserves', trillumReservesStr(p.triRes), '', 'Trillum still in the ground'),
  );
  root.appendChild(card(
    h('div', { class: 'cu-head' }, h('h3', null, cap(b.name)), h('p', { class: 'nx-sub' }, cap(TypeName[b.typ]))),
    basics,
  ));

  // DisplayIndusInfo
  const outpostLike = obj.objTyp === Base && getBaseType(obj) !== cmp;
  const syInd = shipYardInd(p.indus);
  const indCard = block('Industry');
  indCard.appendChild(note('Each industry grows or shrinks toward its optimum level. The bar shows the present level against the optimum.'));
  const absent: string[] = [];
  const indTableRows: Row[] = [];
  for (let indI: IndusTypes = BioInd; indI <= TriInd; indI++) {
    const isSY = indI >= SYGInd && indI <= SYTInd;
    if (isSY && indI !== syInd) continue;
    const abbr = isSY ? 'SY-' + SYLetN[syInd] : IndAbbr[indI];
    const hasISSP = !(indI === BioInd || isSY);
    indTableRows.push({
      label: indusLabel(indI),
      title: abbr + ': ' + IndusNames[indI],
      cells: [
        hasISSP ? String(round(p.isspIndex[indI] * 100)) : null,
        String(round(p.clsAdj[indI])),
        String(round(p.indDist[indI])),
        String(p.optInd[indI]),
        String(p.indus[indI]),
      ],
    });

    const level = p.indus[indI];
    const optimum = p.optInd[indI];
    if (level === 0 && optimum === 0) {
      absent.push(IndusNames[indI]);
      continue;
    }
    // What this industry turns out per year (the Prod column of the original, by industry).
    const made: [ResourceTypes, number][] = [];
    if (level > 0) {
      for (let thgI: ResourceTypes = fgt; thgI <= tri; thgI++) {
        if (ThgAdj[indI][thgI] === 0) continue;
        const n = thgI <= trn ? p.sProd[thgI] : p.cProd[thgI];
        if (n > 0) made.push([thgI, n]);
      }
    }
    const flags: string[] = [];
    if (level < optimum) flags.push(`Below its optimum by ${optimum - level} level${optimum - level === 1 ? '' : 's'}.`);
    let issp: string | null = null;
    if (hasISSP && !outpostLike) {
      const pct = round(p.isspIndex[indI] * 100);
      issp = `Self-sufficiency ${pct}%: ${isspSentence(getISSP(obj, indI))}`;
    }
    indCard.appendChild(prodRow({
      name: indusLabel(indI),
      title: abbr,
      right: `Level ${level} of ${optimum}` + (level > optimum ? ' (above optimum)' : ''),
      level: [level, optimum, `${IndusNames[indI]}: level ${level}, optimum ${optimum}`],
      lines: [
        made.length ? `${isSY ? 'Builds' : 'Makes'} each year: ${listThings(made)}.` : level > 0 ? 'Turns out nothing at present.' : 'Not yet built up.',
        issp,
      ],
      flags,
    }));
  }
  if (absent.length) indCard.appendChild(note('No ' + absent.join(', no ') + ' on this world.'));
  root.appendChild(indCard);

  // DisplayProdInfo: cargo
  const flow = block('Stock and yearly flow');
  flow.appendChild(note('Used = raw materials for what is built, supplies for the population and ambrosia for addicts.'));
  for (let carI: ResourceTypes = men; carI <= tri; carI++) {
    const have = p.cargo[carI];
    const prod = p.cProd[carI];
    const cons = p.cCons[carI];
    const flags: string[] = [];
    if (cons > prod) {
      flags.push(cons > prod + have
        ? `Short: needs ${num(cons - prod)} more a year than it makes, and the stock does not cover it.`
        : `Uses ${num(cons - prod)} more a year than it makes; the difference comes out of the stock.`);
    }
    const parts: string[] = [];
    if (prod > 0) parts.push(`makes ${num(prod)}`);
    if (cons > 0) parts.push(`uses ${num(cons)}`);
    flow.appendChild(prodRow({
      name: ResLabel[carI],
      title: resTitle(carI),
      right: `${num(have)} in stock`,
      lines: [parts.length ? cap(parts.join(', ')) + ' a year' + (prod > 0 && cons > 0 && prod >= cons ? ` (surplus ${num(prod - cons)})` : '') + '.' : null],
      flags,
    }));
  }
  root.appendChild(flow);

  // DisplayProdInfo: ships
  const shipsCard = block('Ships');
  let anyShip = false;
  for (let shpI: ResourceTypes = fgt; shpI <= trn; shpI++) {
    if (p.ships[shpI] === 0 && p.sProd[shpI] === 0) continue;
    anyShip = true;
    shipsCard.appendChild(prodRow({
      name: ResLabel[shpI],
      title: resTitle(shpI),
      right: `${num(p.ships[shpI])} here`,
      lines: [p.sProd[shpI] > 0 ? `Builds ${num(p.sProd[shpI])} a year at the present industry level.` : null],
    }));
  }
  if (!anyShip) shipsCard.appendChild(note('No ships here and none being built.'));
  root.appendChild(shipsCard);

  // DisplayDefnsInfo
  const defCard = block('Defenses');
  defCard.appendChild(note('The garrison builds each defense up to its optimum, which depends on the legions stationed here.'));
  const noDef: string[] = [];
  for (let defI: ResourceTypes = LAM; defI <= ion; defI++) {
    const have = p.defns[defI];
    const optimum = p.dOpt[defI];
    if (have === 0 && optimum === 0) {
      noDef.push(ResLabel[defI]);
      continue;
    }
    defCard.appendChild(prodRow({
      name: ResLabel[defI],
      title: resTitle(defI),
      right: `${num(have)} of ${num(optimum)}`,
      level: [have, optimum, `${ThingNames[defI]}: ${have} in place, optimum ${optimum}`],
      lines: [
        have >= optimum ? 'At or above the optimum; no more are being built.'
          : p.dProd[defI] > 0 ? `Being built: at most ${num(p.dProd[defI])} a year.` : null,
      ],
    }));
  }
  if (noDef.length) defCard.appendChild(note('Not built here: ' + noDef.join(', ') + '.'));
  root.appendChild(defCard);

  // The original's three tables, complete.
  root.appendChild(details('All numbers', () => {
    const prodRows: (Row | string)[] = ['Ships'];
    for (let shpI: ResourceTypes = fgt; shpI <= trn; shpI++) {
      prodRows.push({ label: ResLabel[shpI], title: resTitle(shpI), cells: [String(p.ships[shpI]), String(p.sProd[shpI]), null] });
    }
    prodRows.push('Troops and cargo');
    for (let carI: ResourceTypes = men; carI <= tri; carI++) {
      prodRows.push({ label: ResLabel[carI], title: resTitle(carI), cells: [String(p.cargo[carI]), bigCell(p.cProd[carI]), bigCell(p.cCons[carI])] });
    }
    const defRows: Row[] = [];
    for (let defI: ResourceTypes = LAM; defI <= ion; defI++) {
      defRows.push({ label: ResLabel[defI], title: resTitle(defI), cells: [String(p.defns[defI]), String(p.dOpt[defI]), String(p.dProd[defI])] });
    }
    return h('div', null,
      sub('Industry'),
      dataTable('Industry', 'Industry', [
        { label: 'Self-suff. %', title: 'ISSP: industrial self-sufficiency percentage' },
        { label: 'Class adj. %', title: 'ClsAdj: % of industry that is effective on this class of world' },
        { label: 'Share %', title: 'Dist: optimum industrial distribution' },
        { label: 'Optimum', title: 'Opt: optimum industry level' },
        { label: 'Level', title: 'Indus: current industry level' },
      ], indTableRows),
      note('Class adj. = how effective the industry is on this class of world; Share = its part of the optimum distribution.'),
      sub('Production and consumption per year'),
      dataTable('Production and consumption', 'Item', [
        { label: 'In stock', title: 'Avail: on the world now' },
        { label: 'Made', title: 'Prod: produced per year at the current industry levels' },
        { label: 'Used', title: 'Cons: consumed per year (raw materials, supplies for the population, ambrosia for addicts)' },
      ], prodRows),
      sub('Defenses'),
      dataTable('Defenses', 'Defense', [
        { label: 'In place', title: 'Avail: in place now' },
        { label: 'Optimum', title: 'Opt: the level the garrison builds up to' },
        { label: 'Per year', title: 'Prod: most that can be built per year' },
      ], defRows));
  }));

  return root;
}

/** CLSCOMM.PAS ProductionCom. */
export async function productionCom(ui: UIContext, obj: IDNumber): Promise<void> {
  const el = productionElement(ui, obj);
  ui.message('');
  ui.error('');
  await showLines('Production', el, { width: 'min(94vw, 40rem)' });
}

/* --------------------------------------------------------------- CloseUpCom */

const ESTIMATE_NOTE = 'These are your advisers’ estimates, not exact counts.';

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
  const own = emp === player;

  const root = h('div', { class: 'cu cu-fleet' });
  const UNKNOWN = 'Unknown';

  // PASCAL-BUG (kept): positions are named with GetName(Emp,...), Emp being the fleet's
  // owner, so a foreign fleet's sectors are named with its owner's list of names.
  const posLoc = loc(posXY, EmptyQuadrant);
  const position = getName(emp, posLoc, ShortFormat);

  let status: string;
  if (own || isScouted) status = FltStatusName[fltStatus];
  else status = UNKNOWN;

  let destination: string;
  if (own) destination = getName(emp, loc(destXY, EmptyQuadrant), ShortFormat);
  else if (fltStatus === FReady && isScouted) destination = getName(emp, posLoc, ShortFormat);
  else destination = UNKNOWN;

  const journey = statGrid(
    stat('Where it is', position, '', 'Position'),
    stat('Where it is going', destination, '', 'Destination'),
    stat('Status', status),
    // The original prints the estimate in brackets after "In transit", for the owner only.
    own && fltStatus === FInTrans
      ? stat('Arrives', eda <= 0 ? 'This year' : `In ${eda} year${eda === 1 ? '' : 's'}`, '', 'Estimated years until arrival')
      : null,
    stat('Range', own ? `${range} year${range === 1 ? '' : 's'} of flight` : UNKNOWN, '', 'Years of flight the fuel on board lasts'),
  );
  const journeyCard = block('Journey', journey);
  if (own) {
    // Additions of this port for the owner's own fleets (nothing a foreign empire could learn).
    const sh: ShipArray = newResArray();
    for (let resI: ResourceTypes = fgt; resI <= trn; resI++) sh[resI] = resource[resI];
    const fuel = round(getFleetFuel(fltID));
    const capacity = round(fuelCapacity(sh));
    const m = meter('Fuel on board');
    m.set(capacity > 0 ? fuel / capacity : 0, `Fuel: ${num(fuel)} of ${num(capacity)} on board`, false);
    journeyCard.appendChild(m.el);
    const n = numberOfCommands(getFleetCode(fltID));
    const next = fleetNextStatement(fltID);
    journeyCard.appendChild(h('p', { class: 'cu-line' },
      h('span', null, 'Standing orders: '),
      n === 0 ? 'none.' : next === 0 ? `${n} step${n === 1 ? '' : 's'}, none left to carry out.` : `step ${next} of ${n} is next.`));
  }

  root.appendChild(card(
    h('div', { class: 'cu-head nx-card-head' },
      h('div', null, h('h3', null, cap(nameStr)), h('p', { class: 'nx-sub' }, isScouted ? FltTypeName[fltType] : 'Fleet')),
      isScouted ? ownerChip(emp, player) : null),
  ));
  root.appendChild(journeyCard);

  // DisplayFleetComplement
  const comp = block('Complement');
  if (own) {
    const ships = statGrid();
    for (let resI: ResourceTypes = fgt; resI <= trn; resI++) ships.appendChild(amount(resI, resource[resI]));
    const cargo = statGrid();
    for (let resI: ResourceTypes = men; resI <= tri; resI++) cargo.appendChild(amount(resI, resource[resI]));
    comp.append(sub('Ships'), ships, sub('Troops and cargo'), cargo);
  } else if (isScouted) {
    const ships = statGrid();
    for (let resI: ResourceTypes = fgt; resI <= trn; resI++) ships.appendChild(estimate(resI, resource[resI]));
    comp.append(sub('Ships'), ships, note(ESTIMATE_NOTE), sub('Troops and cargo'), note('Unknown — what a foreign fleet carries cannot be seen.'));
  } else {
    comp.append(note('Unknown — this fleet has not been scouted.'));
  }
  root.appendChild(comp);
  return root;
}

/** DisplayBasicInfo + DisplayCargoInfo + DisplayMilitaryInfo + DisplayBackground. */
/** "−7 to +1" / "+3". */
function rangeText(lo: number, hi: number): string {
  const one = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  return lo === hi ? one(lo) : `${one(lo)} to ${one(hi)}`;
}

/**
 * The owner's view of unrest (not in the original, which shows only a band): the revolution
 * index itself, the garrison against its optimum, and what UPDATE.PAS UpdateRevolution is
 * expected to do to the index at the end of the year.
 */
function unrestBlock(
  obj: IDNumber, b: BasicInfo, next: { cargo: number[]; pop: number; revIndex: number },
): HTMLElement {
  const el = block('Unrest');
  const u = unrestForecast(obj, next);
  const { military, optimum, shocks, lo, hi, empire, endLo, endHi } = u;
  const troopLine = u.garrison === 'none' ? 'The garrison is at or below its optimum, so it neither calms nor provokes.'
    : u.garrison === 'calms' ? `Troops above the optimum calm a world whose index is over 30: ${rangeText(u.tLo, u.tHi)}.`
    : u.garrison === 'resented' ? 'Troops above the optimum on a calm world (index 30 or less) cause resentment: 1 chance in 5 of +5 to +15.'
    : 'Extra troops cause no resentment on a capital or base planet.';

  el.appendChild(statGrid(
    stat('Revolution index', `${b.rev} of 100`, b.rev > 75 ? 'bad' : b.rev > 30 ? 'warn' : '', 'A revolt becomes possible above 75'),
    stat('Expected next year', endLo === endHi ? String(endLo) : `${endLo} to ${endHi}`, endHi > 75 ? 'bad' : endHi > 30 ? 'warn' : 'good'),
    stat('Garrison at year end', num(military), '', 'Legions after this year\u2019s recruits, with each ninja legion counted as five'),
    stat('Garrison optimum', `about ${num(optimum)}`, '', 'For this designation and population; the game varies it by up to 10% each year'),
  ));

  const lines = h('ul', { class: 'cu-unrest' });
  if (shocks !== 0) lines.appendChild(h('li', null, `Shortages, starvation or exhausted trillum this year: ${rangeText(shocks, shocks)}.`));
  lines.appendChild(h('li', null, b.typ === CapTyp
    ? 'A capital calms by 20 to 30 every year.'
    : `Yearly drift: ${rangeText(lo, hi)}` + (empire !== 0 ? ` (the empire-wide unrest figure is ${rangeText(empire, empire)}, applied with up to 50% variation).` : ' (the empire as a whole is calm).')));
  lines.appendChild(h('li', null, troopLine));
  if (b.typ !== CapTyp && endHi > 75) {
    const rebels = Math.max(1, Math.round(Math.sqrt(next.pop) * 65));
    const hold = Math.max(0, Math.min(100, Math.round((military / Math.sqrt(rebels)) * 1.414213)));
    lines.appendChild(h('li', { class: 'bad' },
      `Above 75 the world may revolt, with a chance equal to its index. About ${num(rebels)} rebels would rise; this garrison has roughly a ${hold}% chance of putting them down.`));
  }
  if (obj.objTyp === Pln && b.cls === HLfCls) {
    lines.appendChild(h('li', null, 'Hostile life: in any year the natives may attack and add +5 to +15 (a strong, efficient garrison makes that less likely).'));
  }
  lines.appendChild(h('li', null, 'Not counted: the dice of addiction riots and trillum warnings, and anything fleets move in or out.'));
  el.appendChild(lines);
  return el;
}

function worldCloseUp(player: Empire, obj: IDNumber): HTMLElement {
  const b = getBasicInfo(player, obj);
  const ships = getShipsKnown(player, obj);
  const defns = getDefns(obj);
  const cargo = getCargo(obj);
  const emp = getStatus(obj);
  const isScouted = scouted(player, obj);
  const own = emp === player;

  const root = h('div', { class: 'cu cu-world' });
  // What the coming yearly update will do to the world, for the change under each figure.
  const next = own ? forecastWorld(obj) : null;

  // DisplayBasicInfo: the designation is always shown, the owner only if known.
  root.appendChild(card(
    h('div', { class: 'cu-head nx-card-head' },
      h('div', null, h('h3', null, cap(b.name)), h('p', { class: 'nx-sub' }, cap(TypeName[b.typ]))),
      known(player, obj) ? ownerChip(emp, player) : null),
  ));

  const overview = block('Overview');
  if (isScouted) {
    const [mood, tone, code] = moodWord(b.rev);
    overview.appendChild(statGrid(
      stat('Class', ClassName[b.cls]),
      stat('Designation', cap(TypeName[b.typ])),
      stat('Technology', cap(TechN[b.tech])),
      stat('Population', popStr(b.pop)),
      stat('Efficiency', String(b.eff) + '%', b.eff < 50 ? 'warn' : ''),
      stat('Mood', own ? `${mood} (${b.rev})` : mood, tone, code),
      stat('Ambrosia addiction', b.ambAdd ? 'Addicted' : 'None', b.ambAdd ? 'warn' : '', 'Special condition'),
      // Additions of this port, for the owner only (both are on the owner's production report).
      own && obj.objTyp === Pln && b.cls === TerCls ? stat('Terraforming to', ClassName[getTerraformTarget(obj)]) : null,
      own ? stat('Trillum reserves', trillumReservesStr(trillumReserves(obj)), '', 'Trillum still in the ground') : null,
    ));
  } else {
    overview.appendChild(statGrid(stat('Designation', cap(TypeName[b.typ]))));
    overview.appendChild(note('Unknown: class, technology, population, efficiency, mood and ambrosia addiction. This world has not been scouted.'));
  }
  root.appendChild(overview);

  // DisplayMilitaryInfo.DisplayLevel: exact for the owner, an estimate band if scouted, else unknown.
  const forces = block('Forces');
  if (own || isScouted) {
    const cell = own ? amount : estimate;
    const shipGrid = statGrid();
    for (let resI: ResourceTypes = fgt; resI <= trn; resI++) {
      shipGrid.appendChild(next ? amountWithChange(resI, ships[resI], next.ships[resI] - ships[resI]) : cell(resI, ships[resI]));
    }
    const troopGrid = statGrid();
    for (let resI: ResourceTypes = men; resI <= nnj; resI++) {
      troopGrid.appendChild(next ? amountWithChange(resI, cargo[resI], next.cargo[resI] - cargo[resI]) : cell(resI, cargo[resI]));
    }
    const defGrid = statGrid();
    for (let resI: ResourceTypes = LAM; resI <= ion; resI++) {
      defGrid.appendChild(next ? amountWithChange(resI, defns[resI], next.defns[resI] - defns[resI]) : cell(resI, defns[resI]));
    }
    forces.append(sub('Ships'), shipGrid, sub('Troops'), troopGrid, sub('Defenses'), defGrid);
    if (!own) forces.appendChild(note(ESTIMATE_NOTE));
    else if (next) forces.appendChild(note(FORECAST_NOTE));
  } else {
    forces.appendChild(note('Unknown — ships, troops and defenses cannot be told until the world is scouted.'));
  }

  // DisplayCargoInfo: only the owner sees the cargo.
  const stock = block('Stockpile');
  if (own) {
    const grid = statGrid();
    for (let carI: ResourceTypes = amb; carI <= tri; carI++) {
      grid.appendChild(next ? amountWithChange(carI, cargo[carI], next.cargo[carI] - cargo[carI]) : amount(carI, cargo[carI]));
    }
    stock.appendChild(grid);
    if (next) stock.appendChild(note(FORECAST_NOTE));
  } else {
    stock.appendChild(note('Unknown — only a world’s owner knows what is in its stores.'));
  }
  // Order: overview, stockpile, unrest, forces (the stores are looked at most often).
  root.appendChild(stock);
  if (own && next) root.appendChild(unrestBlock(obj, b, next));
  root.appendChild(forces);

  if (isScouted) {
    const bg = displayBackground(player, obj, false);
    if (bg.found && bg.lines.length > 0) {
      root.appendChild(block('Background', h('p', { class: 'cu-background' }, bg.lines.join('\n'))));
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
  await showLines('Full report', el, { width: 'min(94vw, 40rem)' });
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

/**
 * NAMES.PAS StatusHardcopy. The original printed the report; here the same text
 * is shown and can be downloaded as a text file (or printed from there).
 */
export async function statusHardcopy(ui: UIContext): Promise<void> {
  const player = ui.player;
  const lines = statusReportLines(player);

  const key = (code: string, text: string): HTMLElement => h('li', null, h('code', null, code), ' ', text);
  const legend = details('How to read this report', () => h('div', { class: 'cu-legend' },
    h('p', null, 'Your worlds come first (the capital at the top), then every other world you have scouted. Amounts are in hundreds.'),
    h('ul', null,
      key('Sta', 'owner'), key('C T Tl', 'class, designation, technology level'), key('Pop', 'population in billions'),
      key('am ch mt sp tr', 'ambrosia, chemicals, metals, supplies, trillum'),
      key('MN NJ', 'legions, ninja legions'),
      key('FT HK JM JT PN ST TN', 'fighters, hunter-killers, jumpships, jumptransports, penetrators, starships, transports'),
      key('lm df gd in', 'LAMs, defense satellites, GDMs, ion cannons'),
      key('++', '10,000 or more'),
      key('no', 'foreign world: none'), key('y3', 'foreign world: about 3,000 (an estimate)'),
      key('y+', 'foreign world: over 9,500'), key('--', 'foreign world: unknown'))));
  const report = h('pre', { class: 'lines', tabIndex: 0, 'aria-label': 'Status report' }, lines.join('\n'));
  const fileName =
    (empireName(player).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'empire') +
    '_status_' + String(G.year) + '.txt';
  const done = h('div', { class: 'cu-line', role: 'status' });

  await openDialog<true>({
    title: empireName(player) + ' status: ' + String(G.year),
    body: h('div', { class: 'cu' },
      note('The report is a wide table: swipe it sideways, or download it to read or print elsewhere.'),
      h('div', { class: 'status-report', tabIndex: -1 }, report),
      legend,
      done),
    width: 'min(96vw, 46rem)',
    class: 'nx-sheet-dialog',
    buttons: [
      {
        label: 'Download (.txt)',
        action: () => {
          downloadText(fileName, lines.join('\r\n') + '\r\n');
          done.textContent = 'Saved as ' + fileName + '.';
          return undefined;
        },
      },
      { label: 'Close', kind: 'primary', action: () => true },
    ],
  });

  ui.message('');
}
