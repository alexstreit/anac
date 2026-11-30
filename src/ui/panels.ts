/**
 * The side panels of the game screen: Info (map selection), Worlds, Fleets, News, Empire, Names.
 *
 * Replaces the original's status windows: STAWIND.PAS (F3 worlds status), FLTWIND.PAS (F5 fleets),
 * NWSWIND.PAS (F7 news), EMPWIND.PAS (F8 empires) and NMSWIND.PAS (F9 names). WHAT each window
 * lists, in which order, and how much of a foreign world or fleet is revealed are game rules:
 * the Initialize*DataArray procedures and the masking of the status-line procedures of
 * INTRFACE.PAS (GetWorldStatus, GetMilitaryStatus, GetFleetPositionStatus, GetFleetStatusLine,
 * GetEmpireStatusLine) are reproduced here column by column.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import './panels.css';
import type { CommandName, CommandParams, UIContext } from './ctx';
import { h } from './dom';
import { closeUpElement } from './commands/worlds';
import { G } from '../engine/state';
import {
  Empire, IDNumber, Location, NameRecord, NewsRecord, XYCoord,
  EmptyQuadrant, Limbo, MaxNoOfFleets, MaxNoOfStarbases, id, loc,
  Empire1, Empire8,
  LAM, ion, fgt, jtn, ssp, trn, men, nnj, amb, tri, cmm, frt, cmp, ter,
  CheInd, MinInd, SupInd, TriInd, AmbAddict, CapTyp, TerTyp, ArtCls, TerCls, WrpTchLvl,
  FReady, FInTrans, NoNeb, Nebula, DarkNebula, DenseNebula,
  Void, Con, Pln, Base, Gate, Flt, DestFlt,
} from '../engine/types';
import { round } from '../engine/int';
import { hiLo, inGalaxy, sameID, sameXY, totalProd, yesNo } from '../engine/misc';
import {
  ClassStr, NormalISSP, TechDev, TechN, TechStr, TechnologyName, ThingNames, TypeName, TypeStr,
} from '../engine/datacnst';
import {
  LongFormat, ShortFormat,
  empireActive, empireAge, empireName, getBaseType, getCapital, getCargo, getClass, getConstrTimeLeft,
  getConstrType, getCoord, getCoordName, getDefns, getEfficiency, getEmpireTechnology, getFleetName,
  getFleets, getGateType, getISSP, getName, getNebula, getObject, getPopulation, getRevIndex, getShips,
  getShipsKnown, getSpecial, getStatus, getTech, getType, known, objectName, relativeX, relativeY,
  scouted,
} from '../engine/primintr';
import { estimatedDateOfArrival, estimatedRange, getEmpireStatus, getNewsLine } from '../engine/intrface';
import { fleetNextStatement } from '../engine/orders';
import { ConsLack, Lack, LocalNews, getNewsList } from '../engine/news';

export interface PanelDef {
  id: string;
  title: string;
  key?: string;
  wide?: boolean;
  badge?(ui: UIContext): string;
  render(ui: UIContext, el: HTMLElement): void;
}

/* ================================================================== helpers */

/** Runs `f`; on an exception returns `fallback` (one bad row must not blank a panel). */
function safe<T>(f: () => T, fallback: T): T {
  try {
    return f();
  } catch (e) {
    console.error(e);
    return fallback;
  }
}

/** Pascal `Str(n/divisor:w:1)` without the padding (rounds halves away from zero; n >= 0). */
function tenths(n: number, divisor: number): string {
  const t = Math.floor((n * 10) / divisor + 0.5);
  return `${Math.floor(t / 10)}.${t % 10}`;
}

/** STRG.PAS OrdinalString. */
function ordinalString(num: number): string {
  const ultim = num % 10;
  const penultim = Math.floor((num % 100) / 10);
  if (penultim === 1 || ultim > 3 || ultim === 0) return 'th';
  if (ultim === 3) return 'rd';
  if (ultim === 2) return 'nd';
  return 'st';
}

/**
 * QSORT.PAS QuickSortD: sorts elements first..last (1-based) of `a` in descending order of `key`.
 * Translated statement by statement because the sort is not stable: the order of equal keys in
 * the status windows is whatever this exact algorithm leaves behind.
 */
function quickSortD<T extends { key: number }>(a: T[], first: number, last: number): void {
  const sortD = (lo: number, hi: number): void => {
    let i = lo;
    let j = hi;
    const x = a[Math.floor((lo + hi) / 2)].key;
    do {
      while (a[i].key > x) i++;
      while (x > a[j].key) j--;
      if (i <= j) {
        const y = a[i];
        a[i] = a[j];
        a[j] = y;
        i++;
        j--;
      }
    } while (i <= j);
    if (lo < j) sortD(lo, j);
    if (i < hi) sortD(i, hi);
  };
  sortD(first - 1, last - 1);
}

/** The TempList / ListMark / SortSection machinery shared by STAWIND and FLTWIND. */
class SectionList {
  readonly list: { key: number; id: IDNumber }[] = [];
  private listMark = 1;

  add(key: number, idn: IDNumber): void {
    this.list.push({ key, id: idn });
  }

  sortSection(): void {
    const listIndex = this.list.length;
    if (listIndex > this.listMark) quickSortD(this.list, this.listMark, listIndex);
    this.listMark = listIndex + 1;
  }
}

/** Objects the player can refer to in a sector (same rule as the map: MAPWIND.PAS GetMapObject). */
export function objectsAt(player: Empire, s: XYCoord): IDNumber[] {
  const out: IDNumber[] = [];
  const obj = getObject(s);
  if ((obj.objTyp === Pln || obj.objTyp === Base || obj.objTyp === Gate || obj.objTyp === Con) && known(player, obj)) out.push(obj);
  const fleets = getFleets(s);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (!fleets.has(i)) continue;
    const f = id(Flt, i);
    if (known(player, f) || scouted(player, f)) out.push(f);
  }
  return out;
}

function isSelected(ui: UIContext, idn: IDNumber): boolean {
  return ui.selection !== null && sameID(ui.selection.id, idn);
}

export function coordText(s: XYCoord): string {
  return `${relativeX(s.x)},${relativeY(s.y)}`;
}

/** Small per-panel UI state (never game state). */
interface TableState {
  view: string;
  sortCol: string | null;
  sortDir: 1 | -1;
  filter: string;
}
const tableState = new Map<string, TableState>();
function stateOf(panel: string, defaultView: string): TableState {
  let s = tableState.get(panel);
  if (!s) {
    s = { view: defaultView, sortCol: null, sortDir: 1, filter: '' };
    tableState.set(panel, s);
  }
  return s;
}

/* ========================================================== sortable tables */

interface Cell {
  text: string;
  /** Sort key. MUST be derived from what is displayed, never from masked data. */
  key: number | string;
  cls?: string;
  title?: string;
  /** colSpan (used for '(out of range)'). */
  span?: number;
}

interface Column {
  id: string;
  label: string;
  title?: string;
  num?: boolean;
}

interface Row {
  id: IDNumber;
  /** Position in the original's list (the default order). */
  order: number;
  own: boolean;
  /** Text marker in the first column, so ownership is not conveyed by colour alone. */
  marker: string;
  markerTitle: string;
  cls: string;
  cells: Cell[];
  /** Set when the row's data could not be read. */
  failed?: string;
}

const txt = (text: string, title?: string): Cell => ({ text, key: text.toLowerCase(), title });
const num = (n: number): Cell => ({ text: String(n), key: n });
const dash = (): Cell => ({ text: '--', key: -1, cls: 'dim' });

/** A masked quantity (MISC.PAS YesNo). The sort key comes from the displayed band only. */
function yn(n: number): Cell {
  const text = yesNo(n).trim();
  let key: number;
  if (text === 'no') key = 0;
  else if (text === 'yes-') key = 250;
  else if (text === 'yes+') key = 9750;
  else if (/^yes[1-9]$/.test(text)) key = Number(text.charAt(3)) * 1000;
  else key = 10000;
  return { text, key, title: ynTitle(text) };
}

function ynTitle(text: string): string {
  if (text === 'no') return 'none';
  if (text === 'yes-') return '1 to 500';
  if (text === 'yes+') return 'more than 9500';
  if (/^yes[1-9]$/.test(text)) return `about ${text.charAt(3)},000`;
  return '';
}

/** Revolution index as HiLo; sortable by band. */
function rev(revI: number): Cell {
  const text = hiLo(revI).trim();
  const key = ['no', 'Lo-', 'Lo+', 'Hi-', 'Hi+'].indexOf(text);
  return { text, key: key < 0 ? 5 : key, cls: key >= 3 ? 'warn' : undefined, title: 'likelihood of revolution' };
}

interface TableSpec {
  panel: string;
  views: { id: string; label: string; columns: Column[] }[];
  /** Builds the rows for a view, in the original's order. */
  rows(view: string): Row[];
  empty: string;
  noun: [string, string];
  filterLabel: string;
}

function compareCells(a: Cell | undefined, b: Cell | undefined): number {
  const ka = a ? a.key : '';
  const kb = b ? b.key : '';
  if (typeof ka === 'number' && typeof kb === 'number') return ka - kb;
  if (typeof ka === 'number') return -1;
  if (typeof kb === 'number') return 1;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

function renderTable(ui: UIContext, el: HTMLElement, spec: TableSpec): void {
  const st = stateOf(spec.panel, spec.views[0].id);
  if (!spec.views.some((v) => v.id === st.view)) st.view = spec.views[0].id;

  const tools = h('div', { class: 'pn-tools' });
  const holder = h('div', { class: 'pn-scroll' });
  const summary = h('div', { class: 'pn-summary dim', 'aria-live': 'polite' });

  const draw = (): void => {
    holder.textContent = '';
    const view = spec.views.find((v) => v.id === st.view) ?? spec.views[0];
    if (st.sortCol !== null && st.sortCol !== '#own' && !view.columns.some((c) => c.id === st.sortCol)) st.sortCol = null;

    let all: Row[];
    try {
      all = spec.rows(view.id);
    } catch (e) {
      console.error(e);
      summary.textContent = '';
      holder.appendChild(h('p', { class: 'bad' }, 'This report is not available.'));
      return;
    }
    if (all.length === 0) {
      summary.textContent = '';
      holder.appendChild(h('p', { class: 'dim' }, spec.empty));
      return;
    }

    const needle = st.filter.trim().toLowerCase();
    let rows = all;
    if (needle !== '') {
      rows = all.filter((r) => (r.marker + ' ' + r.cells.map((c) => c.text).join(' ')).toLowerCase().includes(needle));
    }
    if (st.sortCol !== null) {
      const ci = view.columns.findIndex((c) => c.id === st.sortCol);
      const dir = st.sortDir;
      rows = rows.slice().sort((a, b) => {
        let d: number;
        if (st.sortCol === '#own') d = (a.own ? 0 : 1) - (b.own ? 0 : 1);
        else if (a.failed || b.failed) d = (a.failed ? 1 : 0) - (b.failed ? 1 : 0);
        else d = compareCells(a.cells[ci], b.cells[ci]) * dir;
        if (st.sortCol === '#own') d *= dir;
        return d !== 0 ? d : a.order - b.order;
      });
    }

    const own = all.filter((r) => r.own).length;
    const n = all.length;
    summary.textContent =
      `${n} ${n === 1 ? spec.noun[0] : spec.noun[1]} (${own} own, ${n - own} foreign)` +
      (needle !== '' ? ` — ${rows.length} shown` : '') +
      (st.sortCol === null ? '' : ' — sorted; click the header again to return to the adviser’s order');

    const header = (colId: string, label: string, title: string | undefined, numeric: boolean): HTMLElement => {
      const active = st.sortCol === colId;
      const arrow = active ? (st.sortDir === 1 ? ' ▲' : ' ▼') : '';
      return h('th', {
        class: 'sortable' + (numeric ? ' num' : ''), scope: 'col',
        'aria-sort': active ? (st.sortDir === 1 ? 'ascending' : 'descending') : 'none',
      }, h('button', {
        type: 'button', class: 'pn-sort', title: (title ? title + ' — ' : '') + 'click to sort',
        onclick: () => {
          // ascending → descending → back to the original's order
          if (st.sortCol !== colId) { st.sortCol = colId; st.sortDir = 1; }
          else if (st.sortDir === 1) st.sortDir = -1;
          else { st.sortCol = null; st.sortDir = 1; }
          draw();
        },
      }, label + arrow));
    };

    const table = h('table', { class: 'grid pn-table' });
    const head = h('tr', null, header('#own', 'Own', 'yours or foreign', false));
    for (const c of view.columns) head.appendChild(header(c.id, c.label, c.title, !!c.num));
    table.appendChild(h('thead', null, head));

    const body = h('tbody');
    for (const r of rows) {
      const go = (): void => ui.select(r.id);
      const tr = h('tr', { class: `row ${r.cls}${isSelected(ui, r.id) ? ' sel' : ''}`, onclick: go });
      tr.appendChild(h('td', { class: 'pn-mark', title: r.markerTitle }, r.marker));
      if (r.failed) {
        tr.appendChild(h('td', { class: 'bad', colSpan: view.columns.length }, r.failed));
      } else {
        r.cells.forEach((c, i) => {
          const col = view.columns[i];
          const td = h('td', { class: (col && col.num ? 'num ' : '') + (c.cls ?? ''), title: c.title });
          if (c.span) td.colSpan = c.span;
          if (i === 0) {
            // The name is a real button so the row can be reached and activated by keyboard.
            td.appendChild(h('button', { type: 'button', class: 'pn-name', onclick: (ev: Event) => { ev.stopPropagation(); go(); } }, c.text));
          } else td.textContent = c.text;
          tr.appendChild(td);
        });
      }
      body.appendChild(tr);
    }
    table.appendChild(body);
    holder.appendChild(table);
    if (rows.length === 0) holder.appendChild(h('p', { class: 'dim' }, 'Nothing matches the filter.'));
  };

  if (spec.views.length > 1) {
    const group = h('span', { class: 'pn-views', role: 'group', 'aria-label': 'Columns' });
    const buttons: HTMLButtonElement[] = [];
    for (const v of spec.views) {
      const b = h('button', {
        type: 'button', class: 'mini' + (v.id === st.view ? ' on' : ''), 'aria-pressed': String(v.id === st.view),
        onclick: () => {
          st.view = v.id;
          buttons.forEach((x, i) => {
            const on = spec.views[i].id === st.view;
            x.classList.toggle('on', on);
            x.setAttribute('aria-pressed', String(on));
          });
          draw();
        },
      }, v.label);
      buttons.push(b);
      group.appendChild(b);
    }
    tools.appendChild(group);
  }
  const inputId = `pn-filter-${spec.panel}`;
  const input = h('input', {
    type: 'search', id: inputId, class: 'text-input pn-filter', value: st.filter, placeholder: 'name, empire, …',
    oninput: () => { st.filter = input.value; draw(); },
  });
  tools.appendChild(h('label', { for: inputId, class: 'pn-filter-label' }, spec.filterLabel));
  tools.appendChild(input);

  el.appendChild(tools);
  el.appendChild(summary);
  el.appendChild(holder);
  el.appendChild(h('p', { class: 'pn-legend dim' },
    'own = part of your empire, for. = foreign. yes-/yes1…yes9/yes+ = the adviser’s estimate of a foreign force ',
    '(up to 500 / about 1,000…9,000 / more); -- = unknown.'));
  draw();
}

/* ================================================================== WORLDS */

/**
 * STAWIND.PAS InitializeStatusDataArray: the capital; then the player's other planets and
 * starbases; then the foreign planets and active starbases the player has SCOUTED. Each of the
 * two sections is sorted (QuickSortD) on the first word of its ElementRecord
 * `(Pop: Byte = Hi(population); Tech: TechLevel)`, i.e. on technology level, then population DIV 256.
 */
export function worldList(player: Empire): IDNumber[] {
  const capID = getCapital(player);
  const data: IDNumber[] = [capID];
  const temp = new SectionList();
  const add = (idn: IDNumber): void => {
    temp.add(getTech(idn) * 256 + ((getPopulation(idn) >> 8) & 0xff), idn);
  };

  for (let index = 1; index <= G.noOfPlanets; index++) {
    const idn = id(Pln, index);
    if (G.setOfPlanetsOf[player].has(index) && !sameID(idn, capID)) add(idn);
  }
  for (let index = 1; index <= MaxNoOfStarbases; index++) {
    const idn = id(Base, index);
    if (G.setOfStarbasesOf[player].has(index) && !sameID(idn, capID)) add(idn);
  }
  temp.sortSection();

  for (let index = 1; index <= G.noOfPlanets; index++) {
    const idn = id(Pln, index);
    if (!G.setOfPlanetsOf[player].has(index) && scouted(player, idn)) add(idn);
  }
  for (let index = 1; index <= MaxNoOfStarbases; index++) {
    const idn = id(Base, index);
    if (G.setOfActiveStarbases.has(index) && !G.setOfStarbasesOf[player].has(index) && scouted(player, idn)) add(idn);
  }
  temp.sortSection();

  for (const e of temp.list) data.push(e.id);
  return data;
}

const WORLD_ECON: Column[] = [
  { id: 'name', label: 'World', title: 'name or coordinates' },
  { id: 'sta', label: 'Sta', title: 'empire the world belongs to' },
  { id: 'cls', label: 'C', title: 'class' },
  { id: 'typ', label: 'T', title: 'designation' },
  { id: 'tl', label: 'Tl', title: 'technology level' },
  { id: 'pop', label: 'Pop', title: 'population in billions', num: true },
  { id: 'eff', label: 'Eff', title: 'efficiency %', num: true },
  { id: 'add', label: 'A', title: 'addicted to ambrosia' },
  { id: 'imp', label: 'Impt', title: 'imports (ISSP below 100%): C chemicals, M metals, S supplies, T trillum' },
  { id: 'exp', label: 'Expt', title: 'exports (ISSP above 100%): C chemicals, M metals, S supplies, T trillum' },
  { id: 'rev', label: 'Rev', title: 'likelihood of revolution' },
  { id: 'jtn', label: 'jtn', title: 'jumptransports', num: true },
  { id: 'trn', label: 'trn', title: 'transports', num: true },
  { id: 'amb', label: 'amb', title: 'ambrosia', num: true },
  { id: 'che', label: 'che', title: 'chemicals', num: true },
  { id: 'met', label: 'met', title: 'metals', num: true },
  { id: 'sup', label: 'sup', title: 'supplies', num: true },
  { id: 'tri', label: 'tri', title: 'trillum', num: true },
];

const WORLD_MIL: Column[] = [
  { id: 'name', label: 'World', title: 'name or coordinates' },
  { id: 'sta', label: 'Sta', title: 'empire the world belongs to' },
  { id: 'men', label: 'men', title: 'legions', num: true },
  { id: 'nnj', label: 'ninj', title: 'ninja legions', num: true },
  { id: 'fgt', label: 'fgt', title: 'fighter squadrons', num: true },
  { id: 'hkr', label: 'hkr', title: 'hunter-killers', num: true },
  { id: 'jmp', label: 'jmp', title: 'jumpships', num: true },
  { id: 'jtn', label: 'jtn', title: 'jumptransports', num: true },
  { id: 'pen', label: 'pen', title: 'penetrators', num: true },
  { id: 'str', label: 'str', title: 'starships', num: true },
  { id: 'trn', label: 'trn', title: 'transports', num: true },
  { id: 'LAM', label: 'LAM', title: 'LAMs', num: true },
  { id: 'def', label: 'def', title: 'defense satellites', num: true },
  { id: 'GDM', label: 'GDM', title: 'GDMs', num: true },
  { id: 'ion', label: 'ion', title: 'ion cannons', num: true },
];

/** INTRFACE.PAS GetWorldStatus.GetImportExportStr. */
function importExport(worldID: IDNumber): [string, string] {
  const IndN = 'BCM----ST';
  let tempE = '';
  let tempI = '';
  for (let ind = CheInd; ind <= TriInd; ind++) {
    if (ind === CheInd || ind === MinInd || ind === SupInd || ind === TriInd) {
      const i = getISSP(worldID, ind);
      if (i === NormalISSP) {
        tempE += '-';
        tempI += '-';
      } else if (i > NormalISSP) {
        tempE += IndN.charAt(ind);
        tempI += '-';
      } else {
        tempE += '-';
        tempI += IndN.charAt(ind);
      }
    }
  }
  return [tempI, tempE];
}

function staCell(sta: Empire): Cell {
  return txt(empireName(sta));
}

/** INTRFACE.PAS GetWorldStatus, as columns. */
function worldEconCells(emp: Empire, worldID: IDNumber): Cell[] {
  const cls = getClass(worldID);
  const typ = getType(worldID);
  const tech = getTech(worldID);
  const sta = getStatus(worldID);
  const eff = getEfficiency(worldID);
  const revI = getRevIndex(worldID);
  const pop = getPopulation(worldID);
  const shp = getShipsKnown(emp, worldID);
  const car = getCargo(worldID);
  const special = getSpecial(worldID);
  const [imp, exp] = importExport(worldID);

  const cells: Cell[] = [
    txt(objectName(emp, worldID, ShortFormat)),
    staCell(sta),
    txt(ClassStr[cls] ?? '?'),
    txt(TypeStr[typ] ?? '?', TypeName[typ]),
    { text: (TechStr[tech] ?? '?').trim(), key: tech, title: TechN[tech] },
    // the key is the displayed (rounded) figure
    pop > 9 ? { text: tenths(pop, 100), key: Math.floor(pop / 10 + 0.5) } : { text: '<0.1', key: 0 },
    num(eff),
    special.has(AmbAddict) ? txt('y', 'addicted to ambrosia') : { text: '-', key: '', cls: 'dim' },
    txt(imp),
    txt(exp),
    rev(revI),
  ];
  if (emp === sta) {
    cells.push(num(shp[jtn]), num(shp[trn]));
    for (let thgI = amb; thgI <= tri; thgI++) cells.push(num(car[thgI]));
  } else {
    cells.push(yn(shp[jtn]), yn(shp[trn]));
    for (let thgI = amb; thgI <= tri; thgI++) cells.push(dash());
  }
  return cells;
}

/** INTRFACE.PAS GetMilitaryStatus, as columns. */
function worldMilCells(emp: Empire, worldID: IDNumber): Cell[] {
  const sta = getStatus(worldID);
  const car = getCargo(worldID);
  const defns = getDefns(worldID);
  const cells: Cell[] = [txt(objectName(emp, worldID, ShortFormat)), staCell(sta)];
  if (emp === sta) {
    const shp = getShips(worldID);
    cells.push(num(car[men]), num(car[nnj]));
    for (let b = fgt; b <= trn; b++) cells.push(num(shp[b]));
    for (let c = LAM; c <= ion; c++) cells.push(num(defns[c]));
  } else {
    const shp = getShipsKnown(emp, worldID);
    cells.push(yn(car[men]), yn(car[nnj]));
    for (let b = fgt; b <= trn; b++) cells.push(yn(shp[b]));
    for (let c = LAM; c <= ion; c++) cells.push(yn(defns[c]));
  }
  return cells;
}

function makeRow(player: Empire, idn: IDNumber, order: number, cells: () => Cell[], unscouted = false): Row {
  let own = false;
  try {
    own = getStatus(idn) === player;
    return {
      id: idn, order, own,
      marker: own ? 'own' : unscouted ? 'for.?' : 'for.',
      markerTitle: own ? 'part of your empire' : unscouted ? 'foreign, out of scanner range' : 'foreign',
      cls: own ? 'own' : unscouted ? 'enemy dim' : 'enemy',
      cells: cells(),
    };
  } catch (e) {
    console.error(e);
    return {
      id: idn, order, own, marker: own ? 'own' : '?', markerTitle: '', cls: 'unk', cells: [],
      failed: `${safe(() => objectName(player, idn, ShortFormat), '?')}: no report available`,
    };
  }
}

function renderWorlds(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  renderTable(ui, el, {
    panel: 'worlds',
    views: [
      { id: 'econ', label: 'Status', columns: WORLD_ECON },
      { id: 'mil', label: 'Military', columns: WORLD_MIL },
    ],
    rows: (view) => worldList(player).map((idn, i) =>
      makeRow(player, idn, i, () => (view === 'mil' ? worldMilCells(player, idn) : worldEconCells(player, idn)))),
    empty: 'No worlds.',
    noun: ['world', 'worlds'],
    filterLabel: 'Filter worlds',
  });
}

/* ================================================================== FLEETS */

/**
 * FLTWIND.PAS InitializeFleetDataArray: the player's active fleets; the player's command bases
 * and fortresses; foreign active fleets the player has SCOUTED; foreign active fleets that are
 * not scouted but KNOWN. Each of the four sections is sorted (QuickSortD) on the first word of
 * its ElementRecord, the XYCoord, i.e. on y, then x, descending.
 */
export function fleetList(player: Empire): IDNumber[] {
  const temp = new SectionList();
  const add = (idn: IDNumber): void => {
    const c = getCoord(idn);
    temp.add(c.x + 256 * c.y, idn);
  };
  const isOwn = (i: number): boolean => G.setOfFleetsOf[player].has(i);
  const isEnemy = (i: number): boolean => G.setOfActiveFleets.has(i) && !isOwn(i);

  for (let index = 1; index <= MaxNoOfFleets; index++) {
    if (isOwn(index) && G.setOfActiveFleets.has(index)) add(id(Flt, index));
  }
  temp.sortSection();

  for (let index = 1; index <= MaxNoOfStarbases; index++) {
    const idn = id(Base, index);
    if (G.setOfStarbasesOf[player].has(index)) {
      const bt = getBaseType(idn);
      if (bt === cmm || bt === frt) add(idn);
    }
  }
  temp.sortSection();

  for (let index = 1; index <= MaxNoOfFleets; index++) {
    const idn = id(Flt, index);
    if (isEnemy(index) && scouted(player, idn)) add(idn);
  }
  temp.sortSection();

  for (let index = 1; index <= MaxNoOfFleets; index++) {
    const idn = id(Flt, index);
    if (isEnemy(index) && !scouted(player, idn) && known(player, idn)) add(idn);
  }
  temp.sortSection();

  return temp.list.map((e) => e.id);
}

const FLEET_POS: Column[] = [
  { id: 'name', label: 'Fleet', title: 'fleet or starbase' },
  { id: 'emp', label: 'Empire' },
  { id: 'pos', label: 'Pos', title: 'position' },
  { id: 'des', label: 'Des', title: 'destination' },
  { id: 'status', label: 'Status' },
  { id: 'range', label: 'Range', title: 'years of fuel left', num: true },
  { id: 'orders', label: 'Orders', title: 'the fleet is following standing orders' },
];

const FLEET_LOAD: Column[] = [
  { id: 'name', label: 'Fleet', title: 'fleet or starbase' },
  { id: 'fgt', label: 'fgt', title: 'fighter squadrons', num: true },
  { id: 'hkr', label: 'hk', title: 'hunter-killers', num: true },
  { id: 'jmp', label: 'jmp', title: 'jumpships', num: true },
  { id: 'jtn', label: 'jtn', title: 'jumptransports', num: true },
  { id: 'pen', label: 'pen', title: 'penetrators', num: true },
  { id: 'str', label: 'str', title: 'starships', num: true },
  { id: 'trn', label: 'trn', title: 'transports', num: true },
  { id: 'men', label: 'men', title: 'legions', num: true },
  { id: 'nnj', label: 'ninj', title: 'ninja legions', num: true },
  { id: 'amb', label: 'amb', title: 'ambrosia', num: true },
  { id: 'che', label: 'che', title: 'chemicals', num: true },
  { id: 'met', label: 'met', title: 'metals', num: true },
  { id: 'sup', label: 'sup', title: 'supplies', num: true },
  { id: 'tri', label: 'tri', title: 'trillum', num: true },
];

/** INTRFACE.PAS GetFleetPositionStatus FltStatusName. */
const FltStatusName = ['at destination', 'In transit (?)', 'out of trillum', 'lost'];

/** INTRFACE.PAS GetFleetPositionStatus, as columns. */
function fleetPosCells(emp: Empire, idn: IDNumber): Cell[] {
  let location: XYCoord;
  let destination: XYCoord;
  let fltSta: number;
  let fltEmp: Empire;
  if (idn.objTyp === Flt) {
    const f = G.universe.fleet[idn.index];
    if (!f) throw new Error('no such fleet');
    location = f.xy; destination = f.dest; fltSta = f.status; fltEmp = f.emp;
  } else {
    const b = G.universe.starbase[idn.index];
    location = b.xy; destination = b.dest; fltSta = b.status; fltEmp = b.emp;
  }

  let posName: string;
  let desName: string;
  if (idn.objTyp === Flt) {
    posName = getName(emp, loc(location, EmptyQuadrant), ShortFormat);
    desName = getName(emp, loc(destination, EmptyQuadrant), ShortFormat);
  } else {
    posName = getCoordName(location);
    desName = getCoordName(destination);
  }
  const fltName = objectName(emp, idn, ShortFormat);
  const isScouted = scouted(emp, idn);

  if (fltEmp === emp) {
    const eda = estimatedDateOfArrival(idn);
    const range = estimatedRange(idn);
    const staName = fltSta === FInTrans ? `In transit (${eda})` : FltStatusName[fltSta] ?? '?';
    const orders = idn.objTyp === Flt && fleetNextStatement(idn) !== 0;
    return [
      txt(fltName), txt(empireName(fltEmp)), txt(posName), txt(desName),
      { text: staName, key: fltSta === FInTrans ? `in transit ${String(eda).padStart(4, '0')}` : staName.toLowerCase(), cls: fltSta > FInTrans ? 'warn' : undefined },
      num(range),
      orders ? txt('(orders)') : { text: '', key: '' },
    ];
  }
  return [
    txt(fltName), txt(empireName(fltEmp)), txt(posName),
    fltSta === FReady && isScouted ? txt(posName) : { text: '(unknown)', key: '~', cls: 'dim' },
    isScouted ? txt(FltStatusName[fltSta] ?? '?') : { text: '(out of range)', key: '~', cls: 'dim' },
    { text: '', key: '' },
    { text: '', key: '' },
  ];
}

/** INTRFACE.PAS GetFleetStatusLine, as columns. */
function fleetLoadCells(emp: Empire, idn: IDNumber): Cell[] {
  const sta = getStatus(idn);
  const cells: Cell[] = [txt(objectName(emp, idn, ShortFormat))];
  if (sta === emp) {
    const shp = getShips(idn);
    const car = getCargo(idn);
    for (let thgI = fgt; thgI <= trn; thgI++) cells.push(num(shp[thgI]));
    for (let thgI = men; thgI <= tri; thgI++) cells.push(num(car[thgI]));
  } else if (scouted(emp, idn)) {
    const shp = getShips(idn);
    for (let thgI = fgt; thgI <= trn; thgI++) cells.push(yn(shp[thgI]));
    for (let thgI = men; thgI <= tri; thgI++) cells.push(dash());
  } else {
    cells.push({ text: '(out of range)', key: '~', cls: 'dim', span: FLEET_LOAD.length - 1 });
  }
  return cells;
}

function renderFleets(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  renderTable(ui, el, {
    panel: 'fleets',
    views: [
      { id: 'pos', label: 'Position', columns: FLEET_POS },
      { id: 'load', label: 'Ships & cargo', columns: FLEET_LOAD },
    ],
    rows: (view) => fleetList(player).map((idn, i) =>
      makeRow(player, idn, i, () => (view === 'load' ? fleetLoadCells(player, idn) : fleetPosCells(player, idn)),
        safe(() => getStatus(idn) !== player && !scouted(player, idn), false))),
    empty: 'No fleets have been deployed.',
    noun: ['fleet or base', 'fleets and bases'],
    filterLabel: 'Filter fleets',
  });
}

/* ==================================================================== NEWS */

/**
 * NWSWIND.PAS InitNewsDataArray: first every item whose headline is not in LocalNews, then every
 * item whose headline is, each pass in list order.
 */
export function newsItems(player: Empire): { item: NewsRecord; index: number }[] {
  const list = getNewsList(player);
  const data: { item: NewsRecord; index: number }[] = [];
  list.forEach((item, index) => { if (!LocalNews.has(item.headline)) data.push({ item, index }); });
  list.forEach((item, index) => { if (LocalNews.has(item.headline)) data.push({ item, index }); });
  return data;
}

/**
 * GetNewsLine draws a random number for Lack / ConsLack items (LackArticle picks one of five
 * verbs). The original redrew — and re-rolled — on every repaint; here the wording of such an
 * item is rolled once and remembered, so redrawing a panel does not consume random numbers.
 * This is a display cache, not game state: it is dropped when the player, the year or the news
 * list itself changes. Only the part after the location name is kept, so a name the player
 * gives the place afterwards still shows up.
 */
interface LackCache {
  player: Empire;
  year: number;
  list: NewsRecord[];
  length: number;
  /** by index in the list: the text after the location name, or the whole line. */
  tail: Map<number, { tail: string; whole: boolean }>;
}
let lackCache: LackCache | null = null;

export function newsLine(player: Empire, item: NewsRecord, index: number): string {
  if (item.headline !== Lack && item.headline !== ConsLack) return getNewsLine(player, item);

  const list = getNewsList(player);
  const c = lackCache;
  // The list only grows during a turn; anything else (new turn, loaded game) starts afresh.
  if (!c || c.player !== player || c.year !== G.year || c.list !== list || list.length < c.length) {
    lackCache = { player, year: G.year, list, length: list.length, tail: new Map() };
  } else c.length = list.length;
  const cache = lackCache as LackCache;

  const locN = getName(player, item.loc1, LongFormat);
  let hit = cache.tail.get(index);
  if (!hit) {
    const line = getNewsLine(player, item);
    hit = line.startsWith(locN) ? { tail: line.slice(locN.length), whole: false } : { tail: line, whole: true };
    cache.tail.set(index, hit);
  }
  return hit.whole ? hit.tail : locN + hit.tail;
}

/** Where a news item happened, if it has a place the player can be shown. */
export function newsTarget(player: Empire, where: Location): { xy: XYCoord; id: IDNumber } | null {
  let target: IDNumber = EmptyQuadrant;
  let pos: XYCoord = where.xy;
  const t = where.id.objTyp;
  if (t === Pln || t === Base || t === Gate || t === Con || t === Flt) {
    if (t === Flt && !G.setOfActiveFleets.has(where.id.index)) return sameXY(pos, Limbo) ? null : { xy: pos, id: EmptyQuadrant };
    if (known(player, where.id) || scouted(player, where.id)) target = where.id;
    if (sameXY(pos, Limbo)) pos = getCoord(where.id);
  } else if (t !== Void) {
    if (sameXY(pos, Limbo)) return null;
  }
  if (sameXY(pos, Limbo) || !inGalaxy(pos.x, pos.y)) return null;
  if (sameID(target, EmptyQuadrant)) {
    // a bare sector: show what the player knows to be there
    const here = objectsAt(player, pos);
    if (here.length > 0 && here[0].objTyp !== Flt) target = here[0];
  }
  return { xy: pos, id: target };
}

function renderNews(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  const data = newsItems(player);
  if (data.length === 0) {
    el.appendChild(h('p', { class: 'dim' }, 'No news.'));
    return;
  }
  el.appendChild(h('h3', null, `News of ${G.year}`));
  const listEl = h('ul', { class: 'pn-news' });
  let localStarted = false;
  for (const { item, index } of data) {
    const local = LocalNews.has(item.headline);
    if (local && !localStarted) {
      localStarted = true;
      listEl.appendChild(h('li', { class: 'pn-news-sep', role: 'presentation' }, 'Reports from the provinces'));
    }
    const line = safe(() => newsLine(player, item, index), '(this report could not be read)');
    const target = safe(() => newsTarget(player, item.loc1), null);
    // Detail lines of the original start with three blanks ('   12 fighters destroyed.').
    const detail = line.startsWith('   ');
    const cls = 'pn-news-item' + (detail ? ' pn-news-detail' : '') + (local ? ' pn-news-local' : '');
    if (target) {
      const go = (): void => {
        if (!sameID(target.id, EmptyQuadrant)) ui.select(target.id);
        else ui.focusSector(target.xy);
      };
      listEl.appendChild(h('li', { class: cls },
        h('button', { type: 'button', class: 'pn-news-btn', title: `Show ${coordText(target.xy)} on the map`, onclick: go },
          line.trimStart(), h('span', { class: 'pn-news-where dim' }, ` [${coordText(target.xy)}]`))));
    } else {
      listEl.appendChild(h('li', { class: cls }, line.trimStart()));
    }
  }
  el.appendChild(listEl);
}

/* ================================================================== EMPIRE */

const SHIP_COLS: [string, string][] = [
  ['fgt', 'fighter squadrons'], ['hkr', 'hunter-killers'], ['jmp', 'jumpships'], ['jtn', 'jumptransports'],
  ['pen', 'penetrators'], ['str', 'starships'], ['trn', 'transports'],
];

/** EMPWIND.PAS DrawEmpireWindow + INTRFACE.PAS GetEmpireStatusLine, as a table. */
function empireTable(ui: UIContext): HTMLElement {
  const player = ui.player;
  const table = h('table', { class: 'grid pn-table' });
  const head = h('tr', null,
    h('th', { scope: 'col' }, 'Empire'),
    h('th', { scope: 'col', title: 'technology level of the capital' }, 'Tl'),
    h('th', { scope: 'col', class: 'num', title: 'planets and starbases' }, 'Pln'),
    h('th', { scope: 'col', class: 'num', title: 'ship yard industry' }, 'SInd'),
    h('th', { scope: 'col', class: 'num', title: 'population in billions' }, 'Pop'));
  for (const [label, title] of SHIP_COLS) head.appendChild(h('th', { scope: 'col', class: 'num', title }, label));
  table.appendChild(h('thead', null, head));
  const body = h('tbody');

  const line = (emp: Empire, full: boolean): void => {
    const own = emp === player;
    try {
      // GetEmpireStatusLine
      const capitalID = getCapital(emp);
      const capTech = getTech(capitalID);
      const s = getEmpireStatus(emp);
      const go = (): void => ui.select(capitalID);
      const tr = h('tr', { class: `row ${own ? 'own' : 'enemy'}${isSelected(ui, capitalID) ? ' sel' : ''}`, onclick: go },
        h('td', null,
          h('button', { type: 'button', class: 'pn-name', title: 'Show the capital', onclick: (ev: Event) => { ev.stopPropagation(); go(); } }, empireName(emp)),
          own ? h('span', { class: 'pn-tag' }, ' (you)') : null),
        h('td', { title: TechN[capTech] }, (TechStr[capTech] ?? '?').trim()),
        h('td', { class: 'num' }, String(s.planets)),
        h('td', { class: 'num' }, tenths(s.sInd, 10)),
        h('td', { class: 'num' }, tenths(s.totalPop, 100)));
      for (let shpI = fgt; shpI <= trn; shpI++) {
        tr.appendChild(full
          ? h('td', { class: 'num' }, String(s.totalShips[shpI]))
          : h('td', { class: 'num dim', title: 'unknown: their capital is out of scanner range' }, '----'));
      }
      body.appendChild(tr);
    } catch (e) {
      console.error(e);
      body.appendChild(h('tr', null,
        h('td', null, safe(() => empireName(emp), '?')),
        h('td', { class: 'bad', colSpan: 4 + SHIP_COLS.length }, 'no report available')));
    }
  };

  line(player, true);
  for (let empI = Empire1; empI <= Empire8; empI++) {
    const show = safe(() => {
      if (!empireActive(empI)) return null;
      const capID = getCapital(empI);
      if (known(player, capID) && empI !== player) return scouted(player, capID);
      return null;
    }, null);
    if (show !== null) line(empI, show);
  }
  table.appendChild(body);
  return h('div', { class: 'pn-scroll' }, table);
}

/** PROLOG.PAS SetUpPlayer.EmpireStatus: the player's own summary. */
function empireSummary(player: Empire): HTMLElement {
  let totalWorlds = 0;
  let totalPop = 0;
  let totalEff = 0;
  let totalInd = 0;
  const totalShips: number[] = [];
  for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] = 0;

  // add up totals
  const addWorld = (idn: IDNumber): void => {
    totalWorlds = totalWorlds + 1;
    totalPop = totalPop + getPopulation(idn);
    totalEff = totalEff + getEfficiency(idn);
    totalInd = totalInd + totalProd(getPopulation(idn), getTech(idn));
    const ships = getShips(idn);
    for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] += ships[shpI];
  };
  for (let i = 1; i <= G.noOfPlanets; i++) if (G.setOfPlanetsOf[player].has(i)) addWorld(id(Pln, i));
  for (let i = 1; i <= MaxNoOfStarbases; i++) if (G.setOfStarbasesOf[player].has(i)) addWorld(id(Base, i));
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfFleetsOf[player].has(i) && G.setOfActiveFleets.has(i)) {
      const ships = getShips(id(Flt, i));
      for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] += ships[shpI];
    }
  }

  // get other data
  const { tech, techSet } = getEmpireTechnology(player);
  let avrgEff = 0;
  let avrgInd = 0;
  if (totalWorlds > 0) {
    avrgEff = round(totalEff / totalWorlds);
    avrgInd = round(totalInd / totalWorlds);
  }
  const age = empireAge(player) + 1;
  const name = empireName(player);

  const box = h('div', { class: 'pn-summary-box' });
  box.appendChild(h('p', null,
    `In the year of our Lord ${G.year}, the ${age}${ordinalString(age)} year of your reign, the empire of ${name} consists of ` +
    `${totalWorlds} world${totalWorlds > 1 ? 's' : ''} with a total population of ${tenths(totalPop, 100)} billion. ` +
    `The average industrial production is ${avrgInd} and the average efficiency is ${avrgEff}%.`));

  box.appendChild(h('dl', { class: 'kv' },
    h('dt', null, 'Worlds'), h('dd', null, String(totalWorlds)),
    h('dt', null, 'Population'), h('dd', null, `${tenths(totalPop, 100)} billion`),
    h('dt', null, 'Technology level'), h('dd', null, TechN[tech] ?? '?')));

  // PORT-GUARD: the original indexes TechDev[Pred(Tech)], which is out of range at pre-tech level.
  const below = tech > 0 ? TechDev[tech - 1] : new Set<number>();
  const mastered: string[] = [];
  const older: string[] = [];
  for (let tchI = LAM; tchI <= ter; tchI++) {
    if (!techSet.has(tchI)) continue;
    if (below.has(tchI)) older.push(TechnologyName[tchI]);
    else mastered.push(TechnologyName[tchI]);
  }
  if (mastered.length === 0) {
    box.appendChild(h('p', null, `None of the potential technologies of the ${TechN[tech]} level have been developed.`));
  } else {
    box.appendChild(h('p', null, 'The empire has mastered the following technologies:'));
    box.appendChild(h('ul', { class: 'pn-chips' }, mastered.map((t) => h('li', { class: 'pn-chip-static' }, t))));
  }
  if (older.length > 0) {
    box.appendChild(h('p', { class: 'dim' }, 'Technologies of earlier levels:'));
    box.appendChild(h('ul', { class: 'pn-chips' }, older.map((t) => h('li', { class: 'pn-chip-static dim' }, t))));
  }

  box.appendChild(h('p', null, 'The military force of the empire consists of the following:'));
  const dl = h('dl', { class: 'kv' });
  for (let shpI = fgt; shpI <= trn; shpI++) {
    dl.appendChild(h('dt', null, ThingNames[shpI]));
    dl.appendChild(h('dd', null, String(totalShips[shpI])));
  }
  box.appendChild(dl);
  return box;
}

function renderEmpire(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  el.appendChild(h('h3', null, 'Empires'));
  el.appendChild(safe(() => empireTable(ui), h('p', { class: 'bad' }, 'The empire reports are not available.')));
  el.appendChild(h('p', { class: 'pn-legend dim' },
    'Listed: your empire and every empire whose capital you know. Fleet strengths are reported only for capitals within scanner range.'));
  el.appendChild(h('h4', null, `${safe(() => empireName(player), 'Empire')} Empire Status Report  ${G.year}`));
  el.appendChild(safe(() => empireSummary(player), h('p', { class: 'bad' }, 'The status report is not available.')));
}

/* =================================================================== NAMES */

/**
 * NMSWIND.PAS InitNamesDataArray: the names of fleets first, then every other name, each pass in
 * list order.
 */
function nameList(player: Empire): NameRecord[] {
  const names = G.universe.empireData[player].names.filter((n) => n.name !== '');
  return [...names.filter((n) => n.coord.id.objTyp === Flt), ...names.filter((n) => n.coord.id.objTyp !== Flt)];
}

/** NMSWIND.PAS GetNameLine: what the name refers to. */
function nameRefersTo(player: Empire, n: NameRecord): string {
  if (n.coord.id.objTyp === Flt) return getFleetName(player, n.coord.id);
  if (n.coord.id.objTyp === DestFlt) return '(destroyed)';
  return getCoordName(n.coord.xy);
}

function renderNames(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  const data = safe(() => nameList(player), [] as NameRecord[]);
  if (data.length === 0) {
    el.appendChild(h('p', { class: 'dim' }, 'No names have been defined.'));
    el.appendChild(h('p', { class: 'dim' }, 'Select something on the map and choose “Name” to give it one.'));
    return;
  }
  const table = h('table', { class: 'grid pn-table' });
  table.appendChild(h('thead', null, h('tr', null,
    h('th', { scope: 'col' }, 'Name'), h('th', { scope: 'col' }, 'Refers to'), h('th', { scope: 'col' }, 'Kind'),
    h('th', { scope: 'col' }, h('span', { class: 'pn-sr' }, 'Delete')))));
  const body = h('tbody');
  for (const n of data) {
    const t = n.coord.id.objTyp;
    const refers = safe(() => nameRefersTo(player, n), '?');
    // What a click shows: the fleet, or the sector (and the known object in it).
    const target = safe((): { xy: XYCoord; id: IDNumber } | null => {
      if (t === DestFlt) return null;
      if (t === Flt) return G.setOfActiveFleets.has(n.coord.id.index) ? { xy: getCoord(n.coord.id), id: n.coord.id } : null;
      return newsTarget(player, n.coord);
    }, null);
    const kind = safe(() => {
      if (t === Flt) return 'fleet';
      if (t === DestFlt) return 'lost fleet';
      const o = target && !sameID(target.id, EmptyQuadrant) ? target.id.objTyp : Void;
      return o === Pln ? 'world' : o === Base ? 'starbase' : o === Gate ? 'stargate' : o === Con ? 'construction' : 'sector';
    }, '');
    const go = (): void => {
      if (!target) return;
      if (!sameID(target.id, EmptyQuadrant)) ui.select(target.id);
      else ui.focusSector(target.xy);
    };
    const tr = h('tr', { class: target ? 'row' : 'dim', onclick: target ? go : null },
      h('td', null, target
        ? h('button', { type: 'button', class: 'pn-name', onclick: (ev: Event) => { ev.stopPropagation(); go(); } }, n.name)
        : n.name),
      h('td', null, refers),
      h('td', { class: 'dim' }, kind),
      h('td', { class: 'pn-del' },
        h('button', {
          type: 'button', class: 'mini', title: `Delete the name ${n.name}`, 'aria-label': `Delete the name ${n.name}`,
          onclick: (ev: Event) => { ev.stopPropagation(); void ui.runCommand('NDelCom', { newName: n.name }); },
        }, '× delete')));
    if (target && isSelected(ui, target.id)) tr.classList.add('sel');
    body.appendChild(tr);
  }
  table.appendChild(body);
  el.appendChild(h('div', { class: 'pn-scroll' }, table));
}

/* ==================================================================== INFO */

export interface Action {
  label: string;
  cmd: CommandName;
  pre: CommandParams;
  title?: string;
}

const NebulaName: Record<number, string> = {
  [NoNeb]: '', [Nebula]: 'nebula', [DarkNebula]: 'dark nebula', [DenseNebula]: 'dense nebula',
};

/** Is there a world/base or a scouted other fleet in the fleet's sector (PLAYTURN.PAS NoPlaceToTra)? */
function placeToTransfer(player: Empire, flt: IDNumber): boolean {
  const xy1 = getCoord(flt);
  const obj2 = getObject(xy1);
  if (obj2.objTyp === Pln || obj2.objTyp === Base) return true;
  const fleets = getFleets(xy1);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (i !== flt.index && fleets.has(i) && scouted(player, id(Flt, i))) return true;
  }
  return false;
}

/** PLAYTURN.PAS NoPlaceToRef. */
function placeToRefuel(player: Empire, flt: IDNumber): boolean {
  const xy1 = getCoord(flt);
  const obj2 = getObject(xy1);
  if ((obj2.objTyp === Pln || obj2.objTyp === Base) && getStatus(obj2) === player && getCargo(obj2)[tri] > 0) return true;
  const fleets = getFleets(xy1);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (!fleets.has(i)) continue;
    const f = id(Flt, i);
    if (getStatus(f) === player && getCargo(f)[tri] > 0) return true;
  }
  return false;
}

/** PLAYTURN.PAS NoTarget. */
function hasTarget(player: Empire, flt: IDNumber): boolean {
  const xy1 = getCoord(flt);
  const obj2 = getObject(xy1);
  if (!sameID(obj2, EmptyQuadrant) && getStatus(obj2) !== player) return true;
  const fleets = getFleets(xy1);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (fleets.has(i) && !G.setOfFleetsOf[player].has(i) && scouted(player, id(Flt, i))) return true;
  }
  return false;
}

/** Context actions for the selected object. game.ts validates again and reports errors. */
export function objectActions(player: Empire, obj: IDNumber): Action[] {
  const a: Action[] = [];
  const pre: CommandParams = { obj1: obj };
  const own = getStatus(obj) === player;

  if (obj.objTyp === Flt) {
    if (own && G.setOfActiveFleets.has(obj.index)) {
      a.push({ label: 'Change destination', cmd: 'FDestCom', pre });
      if (safe(() => placeToTransfer(player, obj), true)) {
        a.push({ label: 'Transfer', cmd: 'FTransCom', pre, title: 'Transfer ships and cargo' });
        a.push({ label: 'Abort / join', cmd: 'FAbortCom', pre, title: 'Disband the fleet into the world or fleet here' });
      }
      if (safe(() => placeToRefuel(player, obj), true)) a.push({ label: 'Refuel', cmd: 'FFuelCom', pre });
      a.push({ label: 'Orders', cmd: 'OrderCom', pre, title: 'Write standing orders for the fleet' });
      if (safe(() => fleetNextStatement(obj) !== 0, false)) a.push({ label: 'Cancel orders', cmd: 'CancelOrdCom', pre });
      if (safe(() => hasTarget(player, obj), true)) {
        a.push({ label: 'Attack', cmd: 'AttackCom', pre });
        a.push({ label: 'Auto attack', cmd: 'AutoAttackCom', pre });
      }
      if (safe(() => getShips(obj)[ssp] >= 100, false)) a.push({ label: 'Sweep SRMs', cmd: 'SRMSweepCom', pre });
    }
    a.push({ label: 'Name', cmd: 'NAddCom', pre });
    return a;
  }

  if (obj.objTyp === Pln || obj.objTyp === Base) {
    if (own) {
      a.push({ label: 'Deploy fleet', cmd: 'FLaunchCom', pre: { obj2: obj } });
      a.push({ label: 'Production', cmd: 'ProdInfoCom', pre });
      const typ = getType(obj);
      if (typ !== CapTyp && typ !== TerTyp && !(obj.objTyp === Base && getBaseType(obj) !== cmp)) {
        a.push({ label: 'Designate', cmd: 'DesignateCom', pre, title: 'Change the designation of the world' });
      }
      a.push({ label: 'ISSP', cmd: 'SelfSufCom', pre, title: 'Industrial self-sufficiency percentages' });
      if (safe(() => getDefns(obj)[LAM] > 0, false)) a.push({ label: 'Launch LAMs', cmd: 'LAMCom', pre });
      if (obj.objTyp === Base && safe(() => { const bt = getBaseType(obj); return bt === cmm || bt === frt; }, false)) {
        a.push({ label: 'Move starbase', cmd: 'FDestCom', pre });
      }
      if (obj.objTyp === Pln && safe(() => {
        const cls = getClass(obj);
        return getEmpireTechnology(player).techSet.has(ter) && typ !== CapTyp && cls !== ArtCls && cls !== TerCls && getTech(obj) >= WrpTchLvl;
      }, false)) {
        a.push({ label: 'Terraform', cmd: 'TerraCom', pre });
      }
    } else {
      a.push({ label: 'Probe', cmd: 'ProbeCom', pre: { coord: getCoord(obj) }, title: 'Send a probe to this sector' });
    }
    a.push({ label: 'Name', cmd: 'NAddCom', pre });
    return a;
  }

  if (obj.objTyp === Con && own) a.push({ label: 'Abort construction', cmd: 'CAbortCom', pre });
  if (obj.objTyp === Con || obj.objTyp === Gate) a.push({ label: 'Name', cmd: 'NAddCom', pre });
  return a;
}

function actionBar(ui: UIContext, actions: Action[]): HTMLElement | null {
  if (actions.length === 0) return null;
  return h('div', { class: 'actions', role: 'group', 'aria-label': 'Commands' },
    actions.map((a) => h('button', {
      type: 'button', class: 'btn', title: a.title ?? a.label,
      onclick: () => void ui.runCommand(a.cmd, a.pre),
    }, a.label)));
}

/** A gate or construction site: the close-up command only covers worlds, bases and fleets. */
function minorObject(player: Empire, obj: IDNumber): HTMLElement {
  const dl = h('dl', { class: 'kv' });
  const row = (k: string, v: string): void => {
    dl.appendChild(h('dt', null, k));
    dl.appendChild(h('dd', null, v));
  };
  row('Name', objectName(player, obj, LongFormat));
  row('Empire', empireName(getStatus(obj)));
  if (obj.objTyp === Gate) row('Type', TechnologyName[getGateType(obj)] ?? '?');
  else {
    row('Building', TechnologyName[getConstrType(obj)] ?? '?');
    if (getStatus(obj) === player) row('Years left', String(getConstrTimeLeft(obj)));
  }
  return dl;
}

function chipLabel(player: Empire, o: IDNumber): string {
  const name = safe(() => objectName(player, o, LongFormat), '?');
  const emp = safe(() => empireName(getStatus(o)), '');
  const whose = safe(() => getStatus(o) === player, false) ? 'own' : emp;
  return whose ? `${name} (${whose})` : name;
}

function renderInfo(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  const sel = ui.selection;
  if (!sel) {
    el.appendChild(h('h3', null, 'Nothing selected'));
    el.appendChild(h('ul', { class: 'pn-hint' },
      h('li', null, 'Click a sector on the map to see what is there and what can be done with it.'),
      h('li', null, 'Click the same sector again to step through the world and the fleets in it.'),
      h('li', null, 'Coordinates are counted from your capital.'),
      h('li', null, 'The Worlds, Fleets, News and Names tabs list everything your advisers know; click a line there to find it on the map.')));
    return;
  }

  const s = sel.xy;
  const neb = safe(() => NebulaName[getNebula(s)] ?? '', '');
  el.appendChild(h('h3', null, `Sector ${safe(() => coordText(s), '?')}`, neb ? h('span', { class: 'dim' }, `  ·  ${neb}`) : null));

  const objs = safe(() => objectsAt(player, s), [] as IDNumber[]);
  const selected = sel.id;
  const hasSel = !sameID(selected, EmptyQuadrant);

  // Everything in the sector as chips; the selected one is marked.
  if (objs.length > 1 || (objs.length === 1 && !hasSel)) {
    el.appendChild(h('div', { class: 'pn-chips', role: 'group', 'aria-label': 'In this sector' },
      objs.map((o) => {
        const on = sameID(o, selected);
        const whose = safe(() => getStatus(o) === player, false) ? 'own' : 'enemy';
        return h('button', {
          type: 'button', class: `pn-chip ${whose}${on ? ' on' : ''}`, 'aria-pressed': String(on),
          onclick: () => ui.select(o),
        }, (on ? '▸ ' : '') + chipLabel(player, o));
      })));
  }

  if (hasSel) {
    let body: HTMLElement;
    try {
      body = selected.objTyp === Gate || selected.objTyp === Con ? minorObject(player, selected) : closeUpElement(ui, selected);
    } catch (e) {
      console.error(e);
      body = h('p', { class: 'bad' }, `No close-up of ${safe(() => objectName(player, selected, LongFormat), 'this object')} is available.`);
    }
    el.appendChild(h('div', { class: 'pn-closeup' }, body));
    const bar = actionBar(ui, safe(() => objectActions(player, selected), [] as Action[]));
    if (bar) el.appendChild(bar);
    return;
  }

  // Nothing (known) selected in the sector.
  const there = safe(() => getObject(s), EmptyQuadrant);
  const unexplored = there.objTyp === Pln && !safe(() => known(player, there), true);
  el.appendChild(h('p', { class: 'dim' },
    unexplored ? 'Unexplored world.'
      : objs.length > 0 ? 'Choose one of the above for a close-up.'
        : 'Your advisers know of nothing in this sector.'));
  const actions: Action[] = [{ label: 'Probe', cmd: 'ProbeCom', pre: { coord: s }, title: 'Send a probe to this sector' }];
  // Offered whenever the player knows of no object here (game.ts reports "not empty" otherwise).
  if (!unexplored && !objs.some((o) => o.objTyp !== Flt)) {
    actions.push({ label: 'Build here', cmd: 'CAddCom', pre: { coord: s }, title: 'Begin construction in this sector' });
  }
  actions.push({ label: 'Name', cmd: 'NAddCom', pre: { coord: s }, title: 'Name this sector' });
  const bar = actionBar(ui, actions);
  if (bar) el.appendChild(bar);
}

/* ================================================================== panels */

export const panels: PanelDef[] = [
  { id: 'info', title: 'Info', key: 'F2', render: renderInfo },
  { id: 'worlds', title: 'Worlds', key: 'F3', wide: true, render: renderWorlds },
  { id: 'fleets', title: 'Fleets', key: 'F5', wide: true, render: renderFleets },
  {
    id: 'news', title: 'News', key: 'F7',
    badge: (ui) => {
      const n = safe(() => getNewsList(ui.player).length, 0);
      return n > 0 ? String(n) : '';
    },
    render: renderNews,
  },
  { id: 'empire', title: 'Empire', key: 'F8', wide: true, render: renderEmpire },
  { id: 'names', title: 'Names', key: 'F9', render: renderNames },
];
