/**
 * The redesigned game screen (preview).
 *
 * Phone-first: the map fills the screen, a bottom sheet shows what is selected
 * (or a list), a bottom bar switches views, and "End turn" is always in reach.
 * On a wide screen the sheet docks to the right as a side panel.
 *
 * It extends the classic GameScreen, so command prompting, validation and
 * dispatch are shared; only the presentation differs.
 */
import './next.css';
import { G } from '../../engine/state';
import {
  Empire, IDNumber, XYCoord, id, EmptyQuadrant, Pln, Base, Flt, Gate, Con, FReady, MaxNoOfFleets, fgt, trn, men, nnj, tri,
  Indep, CapTyp,
} from '../../engine/types';
import { TypeName, TypeStr, TechN, ThingNames } from '../../engine/datacnst';
import { sameID, sameXY } from '../../engine/misc';
import {
  getStatus, getType, getTech, getPopulation, getEfficiency, getShips, getCargo, getCoord, known, scouted,
  objectName, empireName, getObject, getBaseType, getGateType, getFleetStatus, getRevIndex, getClass,
} from '../../engine/primintr';
import { estimatedDateOfArrival } from '../../engine/intrface';
import { getFleetDestination } from '../../engine/fleet';
import { fleetNextStatement } from '../../engine/orders';
import {
  Lack, Starv, Rebel, URebel, RebelW1, RebelW2, RebelW3, RebelW4, NoFuel, DefLack, IndLack, ConsLack, FltBlocked,
  BseFuel, BseBlocked, NoTriRes, TriResWarn1, TriResWarn2, MilitRev, FltDet, WAddict, RiotsDie, AddictDie,
} from '../../engine/news';
import { h, clear } from '../dom';
import { GameScreen, GameScreenHost, MENUS, MenuItemDef, Resolved, TurnResult } from '../game';
import type { CommandName } from '../ctx';
import { GalaxyMap, MapCallbacks } from '../map';
import { savePrefs } from '../storage';
import { closeUpElement } from '../commands/worlds';
import { objectActions, objectsAt, worldList, fleetList, newsItems, newsLine, newsTarget, coordText } from '../panels';
import { NextMap, empireColor } from './nextmap';
import { classCard, className } from './classinfo';
import { probesInFlight, probesLeft, coveredByProbe } from './probes';
import { fleetRoute, routeSummary } from './route';
import { routePoints } from './routeplan';
import { segmented } from './kit';
import { renderNewsView, renderEmpiresView, renderNamesView } from './views';
import { renderStock, renderRuns } from './logisticsview';

type View = 'info' | 'worlds' | 'fleets' | 'news' | 'empire' | 'more';
type SheetState = 'peek' | 'half' | 'full';

const WARNINGS = new Set<number>([
  Lack, Starv, Rebel, URebel, RebelW1, RebelW2, RebelW3, RebelW4, NoFuel, DefLack, IndLack, ConsLack, FltBlocked,
  BseFuel, BseBlocked, NoTriRes, TriResWarn1, TriResWarn2, MilitRev, FltDet, WAddict, RiotsDie, AddictDie,
]);

const NAV: { view: View; label: string; icon: string }[] = [
  { view: 'info', label: 'Map', icon: '◎' },
  { view: 'worlds', label: 'Worlds', icon: '●' },
  { view: 'fleets', label: 'Fleets', icon: '➤' },
  { view: 'news', label: 'News', icon: '✉' },
  { view: 'empire', label: 'Empires', icon: '♛' },
  { view: 'more', label: 'More', icon: '≡' },
];

const BaseKind: Record<string, string> = {};

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function unrestWord(rev: number): [string, string] {
  if (rev <= 10) return ['Content', 'good'];
  if (rev <= 25) return ['Restless', ''];
  if (rev <= 50) return ['Unrest', 'warn'];
  if (rev <= 75) return ['Serious unrest', 'bad'];
  return ['On the brink of revolt', 'bad'];
}

function designationLegend(): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  TypeStr.forEach((ch, t) => {
    const key = `${ch} ${TypeName[t]}`;
    if (seen.has(key) || ch === 'X') return;
    seen.add(key);
    parts.push(`${ch} ${TypeName[t]}`);
  });
  return parts.join(', ') + '.';
}

/** Worlds view grouping: 0 owner, 1 technology level, 2 designation. A display preference, not game state. */
let worldGrouping = 0;
/** Worlds view page: 0 the list, 1 stock (logistics matrix), 2 supply runs. */
let worldsPage = 0;

export class NextScreen extends GameScreen {
  // `declare`: these are assigned in build(), which the base constructor calls;
  // a normal field declaration would reset them to undefined afterwards.
  declare private sheetEl: HTMLElement;
  declare private sheetBody: HTMLElement;
  declare private sheetTitle: HTMLElement;
  declare private navEl: HTMLElement;
  declare private yearEl: HTMLElement;
  declare private attnEl: HTMLElement;
  declare private sheetState: SheetState;

  constructor(host: GameScreenHost) {
    super(host);
  }

  protected override createMap(cb: MapCallbacks): GalaxyMap {
    return new NextMap(cb);
  }

  /* ---------------------------------------------------------------- layout */

  protected override build(): HTMLElement {
    this.sheetState = 'half';
    // Elements the shared command code writes to.
    this.menubarEl = h('nav', { hidden: true });
    this.tabsEl = h('div', { hidden: true });
    this.tabBody = h('div', { hidden: true });
    this.workspace = h('div', { hidden: true });
    this.statusEl = h('span', { class: 'nx-empire' });
    this.yearEl = h('span', { class: 'nx-year' });
    this.attnEl = h('button', { type: 'button', class: 'nx-attn', hidden: true, onclick: () => { this.selection = null; this.setView('info', 'half'); } });
    this.msgEl = h('div', { class: 'nx-msg', role: 'status' });
    this.errEl = h('div', { class: 'nx-err', role: 'alert' });
    this.textEl = h('div', { class: 'nx-toast', title: 'Dismiss', onclick: () => { this.msgEl.textContent = ''; this.errEl.textContent = ''; } }, this.msgEl, this.errEl);
    this.promptEl = h('div', { class: 'nx-prompt cmd-prompt', hidden: true });
    this.tipEl = h('div', { class: 'map-tip', hidden: true });
    this.coordEl = h('div', { class: 'nx-coord' });

    const top = h('header', { class: 'nx-top' },
      h('div', { class: 'nx-title' }, this.statusEl, this.yearEl),
      this.attnEl,
      h('button', { type: 'button', class: 'nx-end', title: 'End your turn (Ctrl+Enter)', onclick: () => void this.runCommand('EndCom') }, 'End turn'),
    );

    const tool = (label: string, title: string, fn: () => void): HTMLElement =>
      h('button', { type: 'button', title, 'aria-label': title, onclick: fn }, label);
    const tools = h('div', { class: 'nx-tools' },
      tool('+', 'Zoom in', () => this.zoomBy(2)),
      tool('−', 'Zoom out', () => this.zoomBy(-2)),
      tool('⤢', 'Show the whole galaxy', () => { this.map.fit(); this.rememberZoom(); }),
      tool('⌂', 'Centre on your capital', () => this.centerOnCapital()),
    );
    const mapPane = h('div', { class: 'nx-map map-pane' }, this.map.canvas, tools, this.coordEl, this.tipEl, this.promptEl);

    this.sheetTitle = h('div', { class: 'nx-sheet-title' });
    const handle = h('button', { type: 'button', class: 'nx-handle', 'aria-label': 'Resize panel' }, h('span'));
    this.bindSheetDrag(handle);
    this.sheetBody = h('div', { class: 'nx-sheet-body' });
    this.sheetEl = h('section', { class: 'nx-sheet', dataset: { state: this.sheetState } }, handle, this.sheetTitle, this.sheetBody);

    this.navEl = h('nav', { class: 'nx-nav', 'aria-label': 'Views' });

    return h('div', { class: 'nx game' }, top, h('div', { class: 'nx-main' }, mapPane, this.sheetEl), this.navEl, this.textEl);
  }

  /** Drag the handle (or the title) to resize the sheet; a tap cycles through its three sizes. */
  private bindSheetDrag(handle: HTMLElement): void {
    let startY = 0;
    let startH = 0;
    let moved = false;
    let active = false;
    const parentH = (): number => (this.sheetEl.parentElement?.getBoundingClientRect().height ?? window.innerHeight);
    handle.addEventListener('pointerdown', (ev) => {
      active = true;
      moved = false;
      startY = ev.clientY;
      startH = this.sheetEl.getBoundingClientRect().height;
      handle.setPointerCapture(ev.pointerId);
    });
    handle.addEventListener('pointermove', (ev) => {
      if (!active) return;
      const dy = startY - ev.clientY;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true;
      this.sheetEl.style.transition = 'none';
      this.sheetEl.style.height = `${Math.max(56, Math.min(parentH() - 8, startH + dy))}px`;
    });
    const end = (): void => {
      if (!active) return;
      active = false;
      if (!moved) {
        this.cycleSheet();
        return;
      }
      const hgt = this.sheetEl.getBoundingClientRect().height;
      const frac = hgt / parentH();
      this.sheetEl.style.transition = '';
      this.sheetEl.style.height = '';
      this.setSheet(frac < 0.22 ? 'peek' : frac < 0.7 ? 'half' : 'full');
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.cycleSheet(); }
    });
  }

  private cycleSheet(): void {
    this.setSheet(this.sheetState === 'peek' ? 'half' : this.sheetState === 'half' ? 'full' : 'peek');
  }

  private setSheet(s: SheetState): void {
    this.sheetState = s;
    this.sheetEl.dataset.state = s;
    this.syncMapInset();
  }

  /**
   * How much of the map the sheet covers, in CSS px, for the state it is in (not its
   * momentary height, which is mid-animation right after a change).
   */
  private coveredHeight(): number {
    if (!this.sheetEl.isConnected || getComputedStyle(this.sheetEl).position !== 'absolute') return 0;
    const mainH = this.sheetEl.parentElement?.getBoundingClientRect().height ?? 0;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    // A full-height sheet hides the map anyway: plan the view for when it comes back down.
    return this.sheetState === 'peek' ? 3.6 * rem : mainH * 0.46;
  }

  /** Tell the map how much of it the sheet covers, so it keeps the galaxy in the part you can see. */
  private syncMapInset(): void {
    this.map.viewInsetBottom = this.coveredHeight();
    this.map.requestDraw();
  }

  private setView(v: View, sheet?: SheetState): void {
    this.activeTab = v;
    if (sheet) this.setSheet(sheet);
    this.renderTabs();
  }

  override showTab(idStr: string): void {
    this.setView((idStr === 'names' ? 'more' : idStr) as View, 'half');
  }

  override select(obj: IDNumber): void {
    super.select(obj);
    this.setSheet('half');
    this.keepVisible(getCoord(obj));
  }

  /** Zoom around the selected sector when it is on screen, so it does not slide away. */
  protected override zoomBy(d: number): void {
    const rect = this.map.canvas.getBoundingClientRect();
    const [x, y] = this.map.sectorCenter(this.map.cursor);
    if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) this.map.setZoom(this.map.zoom + d, x, y);
    else this.map.setZoom(this.map.zoom + d);
    this.rememberZoom();
  }

  /** On a phone the sheet covers the lower part of the map: keep the sector above it. */
  private keepVisible(s: XYCoord): void {
    requestAnimationFrame(() => {
      const mapRect = this.map.canvas.getBoundingClientRect();
      if (!mapRect.height) return;
      const visibleH = Math.max(80, mapRect.height - this.coveredHeight());
      const [x, y] = this.map.sectorCenter(s);
      const m = 40;
      let dx = 0;
      let dy = 0;
      if (y > visibleH - m || y < m) dy = y - visibleH / 2;
      if (x > mapRect.width - m || x < m) dx = x - mapRect.width / 2;
      if (dx || dy) this.map.panBy(dx, dy);
    });
  }

  protected override centerOnCapital(): void {
    super.centerOnCapital();
    const cap0 = G.universe.empireData[this.player].capital;
    if (cap0.objTyp === Pln || cap0.objTyp === Base) this.keepVisible(getCoord(cap0));
  }

  protected override async mapClick(s: XYCoord): Promise<void> {
    const picking = !!this.pick;
    await super.mapClick(s);
    if (!picking) {
      if (this.sheetState === 'peek') this.setSheet('half');
      this.keepVisible(s);
    }
  }

  declare private toastTimer: number;
  declare private errTimer: number;
  override error(line: string): void {
    super.error(line);
    this.textEl.hidden = false;
    window.clearTimeout(this.errTimer);
    if (line) this.errTimer = window.setTimeout(() => { this.errEl.textContent = ''; }, 8000);
  }
  override message(line: string): void {
    super.message(line);
    this.textEl.hidden = false;
    window.clearTimeout(this.toastTimer);
    if (line) this.toastTimer = window.setTimeout(() => { this.msgEl.textContent = ''; }, 3500);
  }

  protected override startPick(...args: Parameters<GameScreen['startPick']>): ReturnType<GameScreen['startPick']> {
    // Get the sheet out of the way so the map can be tapped.
    const before = this.sheetState;
    this.setSheet('peek');
    return super.startPick(...args).then((r) => {
      this.setSheet(before);
      return r;
    });
  }

  override playTurn(firstView: boolean): Promise<TurnResult> {
    const p = super.playTurn(firstView);
    this.msgEl.textContent = ''; // the yearly report already greets the player; keep the screen clear
    this.activeTab = 'info';
    this.setSheet('half');
    this.renderTabs();
    return p;
  }

  /* ----------------------------------------------------------------- views */

  override refresh(): void {
    super.refresh();
    this.syncMapInset();
    this.map.overlay.probes = probesInFlight(this.player);
    const routes: { points: XYCoord[]; loop: boolean }[] = [];
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (!G.setOfActiveFleets.has(i) || !G.setOfFleetsOf[this.player].has(i)) continue;
      const rt = fleetRoute(id(Flt, i));
      if (rt) routes.push({ points: routePoints(rt), loop: rt.repeat });
    }
    this.map.overlay.routes = routes;
    this.map.requestDraw();
    this.statusEl.textContent = empireName(this.player);
    this.statusEl.style.setProperty('--emp', empireColor(this.player));
    this.yearEl.textContent = `Year ${G.year}`;
  }

  private attention(): { text: string; target: { xy: XYCoord; id: IDNumber } | null }[] {
    const out: { text: string; target: { xy: XYCoord; id: IDNumber } | null }[] = [];
    const player = this.player;
    try {
      for (const { item, index } of newsItems(player)) {
        if (!WARNINGS.has(item.headline)) continue;
        out.push({ text: newsLine(player, item, index), target: newsTarget(player, item.loc1) });
      }
    } catch (e) {
      console.warn(e);
    }
    // Routes that stop at a world the player no longer owns (nothing is loaded or unloaded there).
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (!G.setOfActiveFleets.has(i) || !G.setOfFleetsOf[player].has(i)) continue;
      const f = id(Flt, i);
      const rt = fleetRoute(f);
      if (!rt) continue;
      const lost = rt.stops.find((st) => getStatus(st.at) !== player);
      if (lost) out.push({ text: `${objectName(player, f, false)}'s route stops at ${objectName(player, lost.at, true)}, which is no longer yours.`, target: { xy: getCoord(f), id: f } });
    }
    // Fleets that have arrived and have nothing further to do.
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (!G.setOfActiveFleets.has(i) || !G.setOfFleetsOf[player].has(i)) continue;
      const f = id(Flt, i);
      if (getFleetStatus(f) === FReady && fleetNextStatement(f) === 0) {
        const at = getObject(getCoord(f));
        if (getStatus(at) === player && (at.objTyp === Pln || at.objTyp === Base)) continue; // parked at home
        out.push({ text: `${objectName(player, f, false)} has arrived and awaits orders.`, target: { xy: getCoord(f), id: f } });
      }
    }
    return out;
  }

  protected override renderTabs(): void {
    if (!this.sheetBody) return;
    const view = (NAV.some((n) => n.view === this.activeTab) ? this.activeTab : 'info') as View;
    const attn = this.attention();

    // nav
    clear(this.navEl);
    for (const n of NAV) {
      const badge = n.view === 'news' ? String(G.news[this.player].length || '') : '';
      this.navEl.appendChild(
        h('button', {
          type: 'button', class: n.view === view ? 'on' : '', 'aria-current': n.view === view ? 'page' : null,
          onclick: () => {
            if (n.view === 'info' && view === 'info') this.cycleSheet();
            else this.setView(n.view, n.view === 'info' ? 'half' : 'full');
          },
        }, h('span', { class: 'nx-nav-icon', 'aria-hidden': 'true' }, n.icon), h('span', null, n.label), badge ? h('span', { class: 'nx-badge' }, badge) : null),
      );
    }
    this.attnEl.hidden = attn.length === 0;
    this.attnEl.textContent = `⚠ ${attn.length}`;
    this.attnEl.title = `${attn.length} thing${attn.length === 1 ? '' : 's'} need${attn.length === 1 ? 's' : ''} your attention`;
    this.attnEl.setAttribute('aria-label', this.attnEl.title);

    const top = this.sheetBody.scrollTop;
    const same = this.sheetBody.dataset.view === view;
    clear(this.sheetBody);
    this.sheetBody.dataset.view = view;
    try {
      switch (view) {
        case 'info': this.renderInfo(attn); break;
        case 'worlds': this.renderWorlds(); break;
        case 'fleets': this.renderFleets(); break;
        case 'more': this.renderMore(); break;
        default: {
          this.sheetTitle.textContent = view === 'news' ? `News of ${G.year}` : 'Empires';
          const host = h('div');
          this.sheetBody.appendChild(host);
          if (view === 'news') renderNewsView(this, host);
          else renderEmpiresView(this, host);
        }
      }
    } catch (e) {
      console.error(e);
      this.sheetBody.appendChild(h('p', { class: 'bad' }, `This view failed to draw: ${(e as Error).message}`));
    }
    if (same) this.sheetBody.scrollTop = top;
  }

  private ownerChip(emp: Empire): HTMLElement {
    const own = emp === this.player;
    return h('span', { class: 'nx-owner', style: { '--emp': empireColor(emp) } as unknown as Record<string, string> },
      h('i', { 'aria-hidden': 'true' }), own ? 'Yours' : emp === Indep ? 'Independent' : empireName(emp));
  }

  private kindOf(obj: IDNumber): string {
    const player = this.player;
    if (obj.objTyp === Flt) return 'Fleet';
    if (obj.objTyp === Gate) return cap(ThingNames[getGateType(obj)] ?? 'Stargate') || 'Stargate';
    if (obj.objTyp === Con) return 'Construction site';
    if (obj.objTyp === Base) return BaseKind[getBaseType(obj)] ?? 'Starbase';
    if (!known(player, obj)) return 'Unexplored world';
    const t = getType(obj);
    return t === CapTyp ? 'Capital world' : cap(TypeName[t]);
  }

  /** A readable title: the player's name for it, or "Star system at 3,-2". */
  private title(obj: IDNumber): string {
    const short = objectName(this.player, obj, false);
    return cap(/^-?\d+,-?\d+$/.test(short.trim()) ? objectName(this.player, obj, true) : short);
  }

  private years(obj: IDNumber): string {
    const n = estimatedDateOfArrival(obj);
    return n <= 0 ? 'this year' : `in ${n} year${n === 1 ? '' : 's'}`;
  }

  /** " · Arid" for a planet whose class the viewer may know (own or scouted), else "". */
  private classOf(obj: IDNumber): string {
    if (obj.objTyp !== Pln) return '';
    if (getStatus(obj) !== this.player && !scouted(this.player, obj)) return '';
    return ` · ${className(getClass(obj))}`;
  }

  private stat(label: string, value: string, cls = ''): HTMLElement {
    return h('div', { class: 'nx-stat' }, h('span', null, label), h('strong', { class: cls }, value));
  }

  /** The headline card for an object, using only what the viewer is allowed to know. */
  private summary(obj: IDNumber, actions: HTMLElement | null = null): HTMLElement {
    const player = this.player;
    const own = getStatus(obj) === player;
    const stats = h('div', { class: 'nx-stats' });
    let routeLine: HTMLElement | null = null;
    if (obj.objTyp === Pln || obj.objTyp === Base) {
      if (own || scouted(player, obj)) {
        stats.append(
          this.stat('Population', `${(getPopulation(obj) / 100).toFixed(1)} bn`),
          this.stat('Technology', cap(TechN[getTech(obj)])),
          this.stat('Efficiency', `${getEfficiency(obj)}%`, getEfficiency(obj) < 50 ? 'warn' : ''),
        );
        const [w, c] = unrestWord(getRevIndex(obj));
        stats.append(this.stat('Mood', w, c));
      }
      if (own) {
        const sh = getShips(obj);
        const cr = getCargo(obj);
        let ships = 0;
        for (let t = fgt; t <= trn; t++) ships += sh[t];
        stats.append(this.stat('Ships', String(ships)), this.stat('Troops', String(cr[men] + cr[nnj])));
      }
    } else if (obj.objTyp === Flt && own) {
      const sh = getShips(obj);
      const cr = getCargo(obj);
      let ships = 0;
      for (let t = fgt; t <= trn; t++) ships += sh[t];
      let cargo = 0;
      for (let t = men; t <= tri; t++) cargo += cr[t];
      const dest = getFleetDestination(obj);
      const here = getCoord(obj);
      const moving = !sameXY(dest, here);
      stats.append(
        this.stat('Ships', String(ships)),
        this.stat('Troops', String(cr[men] + cr[nnj])),
        this.stat('Cargo', String(cargo - cr[men] - cr[nnj])),
        this.stat('Status', moving ? `Arrives ${this.years(obj)}` : 'Arrived', moving ? '' : 'good'),
      );
      if (moving) stats.append(this.stat('Heading for', coordText(dest)));
      const rt = fleetRoute(obj);
      if (rt) routeLine = h('p', { class: 'nx-route-line' }, h('span', { 'aria-hidden': 'true' }, '⟳ '), `Route: ${routeSummary(this, rt)}`);
    }
    return h('div', { class: 'nx-card nx-summary' },
      h('div', { class: 'nx-card-head' },
        h('div', null,
          h('h3', { class: 'nx-title-row' }, this.title(obj),
            h('button', {
              type: 'button', class: 'nx-rename', title: 'Give this a name of your own', 'aria-label': 'Rename',
              onclick: () => void this.runCommand('NAddCom', { obj1: obj }),
            }, '✎ Name')),
          h('p', { class: 'nx-sub' }, `${this.kindOf(obj)}${this.classOf(obj)} · sector ${coordText(getCoord(obj))}`)),
        known(player, obj) || own ? this.ownerChip(getStatus(obj)) : null),
      actions,
      stats.childElementCount ? stats : null,
      routeLine,
    );
  }

  private actionButtons(obj: IDNumber): HTMLElement | null {
    const acts = objectActions(this.player, obj);
    if (!acts.length) return null;
    const primary = new Set<CommandName>(['FLaunchCom', 'FDestCom', 'AttackCom']);
    // The main command first; the row scrolls sideways instead of wrapping.
    acts.sort((a, b) => Number(primary.has(b.cmd)) - Number(primary.has(a.cmd)));
    return h('div', { class: 'nx-actions nx-actions-row', role: 'group', 'aria-label': 'Commands' },
      acts.map((a) => h('button', {
        type: 'button', class: 'nx-act' + (primary.has(a.cmd) ? ' primary' : ''), title: a.title ?? a.label,
        onclick: () => void this.runCommand(a.cmd, a.pre),
      }, a.label)));
  }

  private renderInfo(attn: ReturnType<NextScreen['attention']>): void {
    const sel = this.selection;
    const body = this.sheetBody;
    if (!sel) {
      this.sheetTitle.textContent = attn.length ? 'Needs your attention' : 'Your empire';
      if (attn.length) {
        const list = h('div', { class: 'nx-list' });
        for (const a of attn) {
          list.appendChild(h('button', { type: 'button', class: 'nx-row warn-row', disabled: !a.target, onclick: () => {
            if (!a.target) return;
            if (sameID(a.target.id, EmptyQuadrant)) this.focusSector(a.target.xy);
            else this.select(a.target.id);
          } }, h('span', { 'aria-hidden': 'true' }, '⚠'), h('span', null, a.text)));
        }
        body.appendChild(list);
      }
      body.appendChild(h('p', { class: 'nx-hint' }, 'Tap anything on the map to see it and what you can do with it. Drag to move the map, pinch or use + and − to zoom.'));
      body.appendChild(this.legend());
      return;
    }
    const objs = objectsAt(this.player, sel.xy);
    this.sheetTitle.textContent = `Sector ${coordText(sel.xy)}`;
    if (objs.length > 1) {
      body.appendChild(h('div', { class: 'nx-chips', role: 'group', 'aria-label': 'Also in this sector' },
        objs.map((o) => h('button', { type: 'button', class: 'nx-chip' + (sameID(o, sel.id) ? ' on' : ''), onclick: () => this.select(o) },
          this.title(o)))));
    }
    if (sameID(sel.id, EmptyQuadrant)) {
      const raw = getObject(sel.xy);
      body.appendChild(h('div', { class: 'nx-card' }, h('h3', null, raw.objTyp === Pln ? 'Unexplored world' : 'Empty space'),
        h('p', { class: 'nx-sub' }, raw.objTyp === Pln ? 'Send a probe or a fleet here to find out what it is.' : 'Nothing known in this sector.'),
        coveredByProbe(this.player, sel.xy) ? h('p', { class: 'nx-probe-note' }, '◆ A probe you have already launched will scan this sector.') : null));
      body.appendChild(h('div', { class: 'nx-actions' },
        h('button', { type: 'button', class: 'nx-act primary', onclick: () => void this.runCommand('ProbeCom', { coord: sel.xy }) }, `Send a probe (${probesLeft(this.player)} left)`),
        raw.objTyp !== Pln ? h('button', { type: 'button', class: 'nx-act', onclick: () => void this.runCommand('CAddCom', { coord: sel.xy }) }, 'Build here') : null,
        h('button', { type: 'button', class: 'nx-act', onclick: () => void this.runCommand('NAddCom', { coord: sel.xy }) }, 'Name this sector')));
      return;
    }
    // Commands come first, right under the name, so they are on screen without scrolling.
    body.appendChild(this.summary(sel.id, this.actionButtons(sel.id)));
    if (sel.id.objTyp === Pln || sel.id.objTyp === Base || sel.id.objTyp === Flt) {
      // The whole report, open: it is referred to all the time and scrolling to it is easy.
      const report = closeUpElement(this, sel.id);
      report.classList.add('nx-inline-report');
      body.appendChild(report);
    }
    // What the world's class means comes last: it never changes.
    if (sel.id.objTyp === Pln && (getStatus(sel.id) === this.player || scouted(this.player, sel.id))) {
      body.appendChild(classCard(getClass(sel.id)));
    }
  }

  private legend(): HTMLElement {
    const sw = (cls: string, text: string): HTMLElement => h('li', null, h('i', { class: 'nx-lg ' + cls, 'aria-hidden': 'true' }), text);
    return h('details', { class: 'nx-details' }, h('summary', null, 'Map legend'),
      h('ul', { class: 'nx-legend' },
        sw('world own', 'Your world (white outline); a ring marks a capital'),
        sw('world', 'Another empire’s or an independent world (colour = owner)'),
        sw('unk', 'Unexplored world'),
        h('li', null, h('i', { class: 'nx-lg letter', 'aria-hidden': 'true' }, 'i'), `The letter in a world is its designation: ${designationLegend()}`),
        h('li', null, h('i', { class: 'nx-lg word', 'aria-hidden': 'true' }, 'Aa'), 'The word under a world is its class (shown once you have scouted it); select the world to see what that class is good and bad at'),
        sw('base', 'Starbase'),
        sw('gate', 'Stargate'),
        sw('fleet', 'Fleet — yours at the left of a sector, others at the right'),
        sw('neb', 'Nebula — darker is denser; the densest cannot be entered'),
        sw('mine', 'Minefield'),
        sw('route', 'Green line: a recurring fleet route, with a dot at each stop'),
        sw('probe', 'Area a launched probe will scan (the target sector and those around it); ◆ marks the target'),
      ));
  }

  private listRow(obj: IDNumber, sub: string, right: string, flag = ''): HTMLElement {
    const player = this.player;
    const emp = getStatus(obj);
    return h('button', { type: 'button', class: 'nx-row' + (emp === player ? ' own' : ''), onclick: () => { this.select(obj); this.setView('info', 'half'); } },
      h('i', { class: 'nx-dot', style: { background: empireColor(emp) }, 'aria-hidden': 'true' }),
      h('span', { class: 'nx-row-main' }, h('strong', null, this.title(obj)), h('span', null, sub)),
      h('span', { class: 'nx-row-right' }, flag ? h('span', { class: 'warn' }, flag) : null, right));
  }

  private renderWorlds(): void {
    const player = this.player;
    const list = worldList(player).filter((o) => !sameID(o, EmptyQuadrant));
    const own = list.filter((o) => getStatus(o) === player);
    const other = list.filter((o) => getStatus(o) !== player);
    this.sheetTitle.textContent = `Worlds · ${own.length} yours`;
    this.sheetBody.appendChild(h('div', { class: 'nx-pages', role: 'group', 'aria-label': 'Page' },
      ['List', 'Stock', 'Runs'].map((label, i) => h('button', {
        type: 'button', class: worldsPage === i ? 'on' : '', 'aria-pressed': String(worldsPage === i),
        onclick: () => { worldsPage = i; this.renderTabs(); },
      }, label))));
    if (worldsPage > 0) {
      const host = h('div');
      this.sheetBody.appendChild(host);
      if (worldsPage === 1) renderStock(this, host);
      else renderRuns(this, host);
      return;
    }
    const seg = segmented({
      label: 'Group by', options: ['Owner', 'Technology', 'Designation'], value: worldGrouping,
      onChange: (i) => { worldGrouping = i; this.renderTabs(); },
    });
    seg.el.classList.add('nx-seg-compact');
    this.sheetBody.appendChild(seg.el);
    const sec = (title: string, items: IDNumber[], showOwner: boolean): void => {
      if (!items.length) return;
      this.sheetBody.appendChild(h('h4', { class: 'nx-sec' }, `${title} · ${items.length}`));
      const box = h('div', { class: 'nx-list' });
      for (const o of items) {
        const mine = getStatus(o) === player;
        const [mood, cls] = unrestWord(getRevIndex(o));
        const who = mine ? (showOwner ? 'Yours · ' : '') : `${getStatus(o) === Indep ? 'Independent' : empireName(getStatus(o))} · `;
        // In each grouping, leave out the fact the heading already states.
        const parts = [
          worldGrouping === 2 ? '' : this.kindOf(o),
          this.classOf(o).replace(/^ · /, ''),
          worldGrouping === 1 ? '' : cap(TechN[getTech(o)]),
        ].filter((x) => x !== '');
        box.appendChild(this.listRow(o,
          `${who}${parts.join(' · ')}`,
          `${(getPopulation(o) / 100).toFixed(1)} bn · ${getEfficiency(o)}%`,
          mine && (cls === 'warn' || cls === 'bad') ? mood : ''));
      }
      this.sheetBody.appendChild(box);
    };
    if (worldGrouping === 0) {
      sec('Your worlds', own, false);
      sec('Other worlds you have explored', other, false);
      return;
    }
    // Your own worlds first inside each group, then the others, each in the usual order.
    const all = [...own, ...other];
    const groups = new Map<string, { rank: number; items: IDNumber[] }>();
    for (const o of all) {
      const key = worldGrouping === 1 ? cap(TechN[getTech(o)]) : this.kindOf(o);
      const rank = worldGrouping === 1 ? -getTech(o) : (getType(o) === CapTyp ? -1 : 0);
      if (!groups.has(key)) groups.set(key, { rank, items: [] });
      groups.get(key)!.items.push(o);
    }
    const ordered = [...groups.entries()].sort((a, b) => a[1].rank - b[1].rank || a[0].localeCompare(b[0]));
    for (const [title, g] of ordered) sec(title, g.items, true);
  }

  private renderFleets(): void {
    const player = this.player;
    const list = fleetList(player).filter((o) => o.objTyp === Flt && G.setOfActiveFleets.has(o.index));
    const own = list.filter((o) => getStatus(o) === player);
    const other = list.filter((o) => getStatus(o) !== player);
    this.sheetTitle.textContent = `Fleets · ${own.length} yours`;
    if (own.length) {
      this.sheetBody.appendChild(h('h4', { class: 'nx-sec' }, 'Your fleets'));
      const box = h('div', { class: 'nx-list' });
      for (const o of own) {
        const sh = getShips(o);
        let ships = 0;
        for (let t = fgt; t <= trn; t++) ships += sh[t];
        const dest = getFleetDestination(o);
        const moving = !sameXY(dest, getCoord(o));
        box.appendChild(this.listRow(o, moving ? `To ${coordText(dest)} · arrives ${this.years(o)}` : `At ${coordText(getCoord(o))}`,
          `${ships} ships${fleetRoute(o) ? ' · on a route' : ''}`, moving ? '' : fleetNextStatement(o) === 0 ? 'Idle' : ''));
      }
      this.sheetBody.appendChild(box);
    } else {
      this.sheetBody.appendChild(h('p', { class: 'nx-hint' }, 'You have no fleets in space. Select one of your worlds and choose “Deploy fleet”.'));
    }
    if (other.length) {
      this.sheetBody.appendChild(h('h4', { class: 'nx-sec' }, 'Other fleets sighted'));
      const box = h('div', { class: 'nx-list' });
      for (const o of other) box.appendChild(this.listRow(o, `${scouted(player, o) ? empireName(getStatus(o)) : 'Unknown owner'} · at ${coordText(getCoord(o))}`, ''));
      this.sheetBody.appendChild(box);
    }
  }

  private renderMore(): void {
    this.sheetTitle.textContent = 'All commands';
    for (const m of MENUS) {
      this.sheetBody.appendChild(h('h4', { class: 'nx-sec' }, m.label));
      this.sheetBody.appendChild(h('div', { class: 'nx-actions' },
        m.items.filter((i): i is MenuItemDef => !!i && i.cmd !== 'EndCom').map((i) =>
          h('button', { type: 'button', class: 'nx-act', onclick: () => void this.runCommand(i.cmd) }, cap(i.label.toLowerCase())))));
    }
    this.sheetBody.appendChild(h('h4', { class: 'nx-sec' }, 'Names'));
    const host = h('div');
    this.sheetBody.appendChild(host);
    renderNamesView(this, host);
    this.sheetBody.appendChild(h('h4', { class: 'nx-sec' }, 'Display'));
    const toggle = (label: string, on: boolean, fn: () => void): HTMLElement =>
      h('label', { class: 'nx-toggle' }, h('input', { type: 'checkbox', checked: on, onchange: fn }), label);
    this.sheetBody.appendChild(h('div', { class: 'nx-actions' },
      toggle('World classes on the map', (this.map as NextMap).showClasses, () => { const m = this.map as NextMap; m.showClasses = !m.showClasses; m.requestDraw(); }),
      toggle('Names on the map', this.map.showNames, () => { this.map.showNames = !this.map.showNames; this.host.prefs.showNames = this.map.showNames; savePrefs(this.host.prefs); this.map.requestDraw(); }),
      toggle('Fleet routes', this.map.showCourses, () => { this.map.showCourses = !this.map.showCourses; this.host.prefs.showCourses = this.map.showCourses; savePrefs(this.host.prefs); this.map.requestDraw(); }),
    ));
  }
}
