/**
 * The game screen: menu bar, galaxy map, side panels and command line, and the
 * command loop of one player's turn.
 *
 * This is the port of PLAYTURN.PAS (command table, parameter prompting and
 * validation, dispatch) and of the parts of DISPLAY.PAS / SWINDOWS.PAS that
 * dealt with the command line. The commands themselves are in ./commands.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G } from '../engine/state';
import {
  Empire, IDNumber, XYCoord, Location, FleetSet, id, loc,
  EmptyQuadrant, Limbo, Void, Con, Pln, Base, Gate, Flt, DestFlt,
  MaxNoOfFleets, NoOfFleetsPerEmpire, CapTyp, TerTyp, cmp, ssp, LAM, ter, WrpTchLvl, ArtCls, TerCls,
} from '../engine/types';
import { sameID, sameXY } from '../engine/misc';
import { diff, inter } from '../engine/int';
import {
  getObject, getFleets, getCoord, getStatus, getShips, getDefns, getTrillum, getType, getTech, getClass,
  getBaseType, getEmpireTechnology, known, scouted, objectName, empireName, myLord, empireAge,
  getLocation, name2Index, getDefinedName, deleteName, deleteAllFleetDestNames, relativeX, relativeY,
} from '../engine/primintr';
import { fleetNextStatement } from '../engine/orders';
import { TriToLaunch } from '../engine/datacnst';
import { h, clear } from './dom';
import { choose, confirm, dialogOpen, promptText, showLines } from './dialogs';
import { GalaxyMap, MapCallbacks } from './map';
import type { UIContext, CommandName, CommandParams } from './ctx';
export type { CommandName, CommandParams } from './ctx';
import { Prefs, savePrefs } from './storage';
import { showReference } from './next/reference';
import { panels, PanelDef } from './panels';
import {
  launchFleetCommand, abortFleetCommand, changeDestinationCommand, transferFleetCommand, refuelFleetCommand,
  launchProbeCommand, mineSweeperCommand, fleetOrdersCommand, fleetCancelOrdersCommand,
} from './commands/fleet';
import { closeUpCom, productionCom, addNameCommand, deleteNameCommand, statusHardcopy } from './commands/worlds';
import {
  changeISSPCom, sellTechnology, sendMessageCommand, launchLAM, designateCommand, grantIndependenceCommand,
  readMessageCommand, terraformCommand,
} from './commands/design';
import {
  abortConstructionCommand, constructCommand, constrStatusCommand, warpLinkFrequencyCommand,
  selfDestructCommand, defenseCommand,
} from './commands/build';
import { attackCommand, autoAttackCommand } from './commands/attack';
import { routeCommand } from './next/route';

/* ------------------------------------------------------------ command table */

type ParameterTypes = 'AllCoordParm' | 'IDParm' | 'IDParm2' | 'XYParm' | 'NameParm' | 'NewNameParm';

type Errors =
  | 'NotAFlt' | 'NotPartOfEmp' | 'InUse' | 'NotInUse' | 'NotEnoughTri' | 'NotMoving' | 'NoPlaceToTra'
  | 'NotScouted' | 'NotKnown' | 'NoTri' | 'NoPlaceToRef' | 'NotAWorld' | 'NotConsSite' | 'NoTarget' | 'NotEmpty'
  | 'IsACap' | 'CapDes' | 'TerDes' | 'OutDes' | 'TerTech' | 'TerCap' | 'TerWrongCls' | 'TerNotWarp' | 'NoLAMs'
  | 'IllName' | 'NameTooLong' | 'DuplicateName' | 'DupFltName' | 'NoStr1' | 'NoOrders' | 'NoFltToTrans'
  | 'NotName' | 'NoObj' | 'UndefCoord' | 'Destroyed';

interface ParmData {
  typ: ParameterTypes;
  question: string;
  errorCond: Errors[];
}

export interface Resolved {
  obj1: IDNumber;
  obj2: IDNumber;
  coord: XYCoord;
  newName: string;
}

const P = (typ: ParameterTypes, question: string, errorCond: Errors[] = []): ParmData => ({ typ, question, errorCond });

/** PLAYTURN.PAS ParameterData + QuestionArray. */
const ParameterData: Partial<Record<CommandName, ParmData[]>> = {
  ProdInfoCom: [P('IDParm', 'Production information for which world? ', ['NotPartOfEmp', 'NotAWorld'])],
  AttackCom: [P('IDParm', 'Which fleet shall we use to attack? ', ['NotAFlt', 'NotPartOfEmp', 'NotInUse', 'NoTarget'])],
  AutoAttackCom: [P('IDParm', 'Which fleet shall we use to attack? ', ['NotAFlt', 'NotPartOfEmp', 'NotInUse', 'NoTarget'])],
  CAbortCom: [P('IDParm', 'Which construction site do you wish to stop? ', ['NotPartOfEmp', 'NotConsSite'])],
  CAddCom: [P('XYParm', 'Where shall we begin construction? ', ['NotEmpty'])],
  DesignateCom: [P('IDParm', 'Which world do you wish to designate? ', ['NotPartOfEmp', 'NotInUse', 'NotAWorld', 'CapDes', 'TerDes', 'OutDes'])],
  FLaunchCom: [
    P('NewNameParm', 'What name shall we use for this fleet? ', ['DupFltName']),
    P('IDParm2', 'Where shall we deploy the fleet from? ', ['NotPartOfEmp', 'NotInUse']),
    P('XYParm', 'What shall its destination be? '),
  ],
  FAbortCom: [P('IDParm', 'Which fleet do you wish to abort/join? ', ['NotPartOfEmp', 'NotInUse', 'NotAFlt', 'NoPlaceToTra'])],
  FDestCom: [
    P('IDParm', 'Change the destination of which fleet/starbase? ', ['NotPartOfEmp', 'NotInUse', 'NotMoving']),
    P('XYParm', 'What shall its new destination be? '),
  ],
  FTransCom: [P('IDParm', 'Which fleet do you wish to transfer? ', ['NotAFlt', 'NotPartOfEmp', 'NotInUse', 'NoPlaceToTra'])],
  FFuelCom: [P('IDParm', 'Which fleet do you wish to refuel? ', ['NotAFlt', 'NotPartOfEmp', 'NotInUse', 'NoPlaceToRef', 'NoTri'])],
  GrantIndepCom: [P('IDParm', 'Which world shall you grant independence to? ', ['NotPartOfEmp', 'NotInUse', 'NotAWorld', 'IsACap'])],
  LAMCom: [P('IDParm', 'Where shall we launch the LAMs from? ', ['NotPartOfEmp', 'NotAWorld', 'NoLAMs'])],
  NAddCom: [
    P('AllCoordParm', 'What do you wish to name? '),
    P('NewNameParm', 'What shall its new name be? ', ['DuplicateName']),
  ],
  NDelCom: [P('NameParm', 'Which name do you wish to delete? ')],
  ProbeCom: [P('XYParm', 'Where shall we send a probe? ')],
  SelfSufCom: [P('IDParm', 'Change ISSP of which world? ', ['NotPartOfEmp', 'NotAWorld'])],
  TerraCom: [P('IDParm', 'Which world do you wish to terraform? ', ['NotPartOfEmp', 'NotInUse', 'NotAWorld', 'TerTech', 'TerCap', 'TerWrongCls', 'TerNotWarp'])],
  InfoCom: [P('IDParm', 'Close up on which world? ', ['NotKnown'])],
  SRMSweepCom: [P('IDParm', 'Sweep SRM field with which fleet? ', ['NotPartOfEmp', 'NotInUse', 'NotAFlt', 'NoStr1'])],
  OrderCom: [P('IDParm', 'Which fleet do you want to order? ', ['NotPartOfEmp', 'NotInUse', 'NotAFlt'])],
  RouteCom: [P('IDParm', 'Set up a route for which fleet? ', ['NotPartOfEmp', 'NotInUse', 'NotAFlt'])],
  CancelOrdCom: [P('IDParm', 'Cancel orders for which fleet? ', ['NotPartOfEmp', 'NotInUse', 'NotAFlt', 'NoOrders'])],
};

/** PLAYTURN.PAS WriteError: '@' is the form of address, '*' the parameter as typed. */
const ErrorText: Record<Errors, string> = {
  NotAFlt: '* is not a fleet, @.',
  NotPartOfEmp: '@, * is not part of %',
  InUse: '* has already been deployed, @.',
  NotInUse: '@, * has not yet been deployed.',
  NotEnoughTri: "There isn't enough trillum on * to launch a fleet, @.",
  NotMoving: 'What an idea!  Unfortunately, @, * is immobile.',
  NoPlaceToTra: 'There is no place to transfer to, @.',
  NoTri: 'There is no trillum on *, @.',
  NoPlaceToRef: 'There is no place to refuel a fleet in this sector, @.',
  NotAWorld: '* is not a world, @.',
  NotConsSite: '* is not a construction site, @.',
  NoTarget: '* has no targets, @.',
  NotEmpty: '* is not empty, @.',
  NotKnown: "There's no information available on *, @.",
  NotScouted: "There's no information available on *, @.",
  IllName: 'I can not use "*" as a name, @.',
  DuplicateName: '"*" is already defined, @.',
  DupFltName: '"*" is already defined, @.',
  NameTooLong: 'That name is too long, please restrict yourself to 16 characters, @.',
  IsACap: "Not your capital, @.  If you wish for a coup d'grace, try abdicating.",
  CapDes: '@ is surely joking!  * is your capital!',
  TerDes: '@, * cannot be designated, for it is being terraformed.',
  OutDes: '@, * cannot be designated, for it has no industrial capacity.',
  TerTech: 'We have not yet developed Terraforming technology, @.',
  TerCap: 'That would be far too great a disruption to administration, @!',
  TerWrongCls: 'That class of planet is not suitable for terraforming, @.',
  TerNotWarp: '@, a planet must be warp-level or above to be terraformed.',
  NotName: 'I have not heard of "*", @.',
  UndefCoord: 'Those coordinates are undefined, @.',
  NoLAMs: 'There are no LAMs at *, @.',
  NoStr1: 'You need at least 100 starships to sweep an SRM field, @.',
  NoOrders: '* has no orders, @.',
  NoFltToTrans: '@, we need to have a fleet in the sector before we can transact.',
  NoObj: 'There is no object at that location, @.',
  Destroyed: '* has been destroyed.',
};

export interface MenuItemDef {
  label: string;
  /** mnemonic letter (must occur in label) */
  key: string;
  cmd: CommandName;
  shortcut?: string;
}
export interface MenuDef {
  label: string;
  key: string;
  items: (MenuItemDef | null)[];
}

/** PLAYTURN.PAS InitializeMainMenu (plus this port's Save/Options/Help entries). */
export const MENUS: MenuDef[] = [
  {
    label: 'Game', key: 'G', items: [
      { label: 'Next turn', key: 'N', cmd: 'EndCom', shortcut: 'Ctrl+Enter' },
      { label: 'Save game', key: 'S', cmd: 'SaveCom' },
      { label: 'Status report', key: 'R', cmd: 'HrdCopyCom' },
      null,
      { label: 'Options', key: 'O', cmd: 'OptionsCom' },
      { label: 'Help', key: 'H', cmd: 'HelpCom', shortcut: 'F1' },
      { label: 'Reference', key: 'R', cmd: 'RefCom' },
      { label: 'About ANACREON', key: 'A', cmd: 'AboutCom' },
      null,
      { label: 'Quit to main menu', key: 'Q', cmd: 'XXXCom' },
    ],
  },
  {
    label: 'Empire', key: 'E', items: [
      { label: 'Send message', key: 'S', cmd: 'MSendCom' },
      { label: 'Read messages', key: 'R', cmd: 'MReadCom' },
      { label: 'Trade technology', key: 'T', cmd: 'STechCom' },
      { label: 'Link frequencies', key: 'L', cmd: 'WarpLinkFreqCom' },
    ],
  },
  {
    label: 'Worlds', key: 'W', items: [
      { label: 'Close up', key: 'C', cmd: 'InfoCom' },
      { label: 'Designate', key: 'D', cmd: 'DesignateCom', shortcut: 'Alt+D' },
      { label: 'Production', key: 'P', cmd: 'ProdInfoCom', shortcut: 'Alt+P' },
      { label: 'ISSP', key: 'I', cmd: 'SelfSufCom' },
      { label: 'Name', key: 'N', cmd: 'NAddCom', shortcut: 'Alt+N' },
      { label: 'Remove name', key: 'R', cmd: 'NDelCom' },
      { label: 'Liberate', key: 'L', cmd: 'GrantIndepCom' },
      { label: 'Self-destruct', key: 'S', cmd: 'SelfDestCom' },
      { label: 'Terraform', key: 'T', cmd: 'TerraCom' },
    ],
  },
  {
    label: 'Fleet', key: 'F', items: [
      { label: 'Deploy', key: 'D', cmd: 'FLaunchCom' },
      { label: 'Change destination', key: 'C', cmd: 'FDestCom' },
      { label: 'Transfer', key: 'T', cmd: 'FTransCom' },
      { label: 'Abort/join', key: 'A', cmd: 'FAbortCom' },
      { label: 'Refuel', key: 'R', cmd: 'FFuelCom' },
      { label: 'SRM sweep', key: 'S', cmd: 'SRMSweepCom' },
      { label: 'route (recurring)', key: 'u', cmd: 'RouteCom' },
      { label: 'Orders', key: 'O', cmd: 'OrderCom' },
      { label: 'caNcel orders', key: 'N', cmd: 'CancelOrdCom' },
      { label: 'Probe', key: 'P', cmd: 'ProbeCom', shortcut: 'Alt+Z' },
    ],
  },
  {
    label: 'Build', key: 'B', items: [
      { label: 'Site status', key: 'S', cmd: 'ConStaCom' },
      { label: 'New construction site', key: 'N', cmd: 'CAddCom' },
      { label: 'Abort construction', key: 'A', cmd: 'CAbortCom' },
    ],
  },
  {
    label: 'Ministry of War', key: 'M', items: [
      { label: 'Attack', key: 'A', cmd: 'AttackCom' },
      { label: 'auTo attack', key: 'T', cmd: 'AutoAttackCom' },
      { label: 'Launch LAMs', key: 'L', cmd: 'LAMCom' },
      { label: 'Defenses', key: 'D', cmd: 'DefnsCom' },
    ],
  },
];

export type TurnResult = 'end' | 'exit';

export interface GameScreenHost {
  prefs: Prefs;
  /** Game > Save game. */
  save(): Promise<void>;
  /** Game > Options. */
  options(): Promise<void>;
  help(): Promise<void>;
  about(): Promise<void>;
}

interface Pick {
  kind: 'sector' | 'object' | 'location';
  resolve: (v: { xy: XYCoord; id: IDNumber; text: string } | null) => void;
  check?: (id: IDNumber) => string | null;
}

export class GameScreen implements UIContext {
  readonly root: HTMLElement;
  protected host: GameScreenHost;
  protected map: GalaxyMap;
  protected menubarEl!: HTMLElement;
  protected statusEl!: HTMLElement;
  protected tabsEl!: HTMLElement;
  protected tabBody!: HTMLElement;
  protected msgEl!: HTMLElement;
  protected errEl!: HTMLElement;
  protected promptEl!: HTMLElement;
  protected textEl!: HTMLElement;
  protected tipEl!: HTMLElement;
  protected coordEl!: HTMLElement;
  protected workspace!: HTMLElement;

  protected busy = false;
  protected pick: Pick | null = null;
  protected turnDone: ((r: TurnResult) => void) | null = null;
  protected activeTab = 'info';
  protected openMenu = -1;
  protected keyHandler: (ev: KeyboardEvent) => void;
  protected docClick: (ev: MouseEvent) => void;

  /** The current selection (shown in the Info panel). */
  selection: { xy: XYCoord; id: IDNumber } | null = null;

  constructor(host: GameScreenHost) {
    this.host = host;
    this.map = this.createMap({
      onClick: (s) => void this.mapClick(s),
      onHover: (s, x, y) => this.mapHover(s, x, y),
      onCursor: (s) => this.showCoord(s),
    });
    this.map.showNames = host.prefs.showNames;
    this.map.showCourses = host.prefs.showCourses;
    this.root = this.build();
    this.keyHandler = (ev) => this.onKey(ev);
    this.docClick = (ev) => {
      if (this.openMenu >= 0 && !(ev.target as HTMLElement).closest('.menu-top')) this.setOpenMenu(-1);
    };
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('mousedown', this.docClick);
  }

  destroy(): void {
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('mousedown', this.docClick);
    this.map.destroy();
    this.root.remove();
  }

  protected createMap(cb: MapCallbacks): GalaxyMap {
    return new GalaxyMap(cb);
  }

  get player(): Empire {
    return G.player;
  }

  /* ---------------------------------------------------------------- layout */

  protected build(): HTMLElement {
    this.menubarEl = h('nav', { class: 'menubar', 'aria-label': 'Commands' });
    MENUS.forEach((m, mi) => {
      const drop = h('div', { class: 'menu-drop', role: 'menu' });
      for (const it of m.items) {
        if (!it) {
          drop.appendChild(h('hr'));
          continue;
        }
        drop.appendChild(
          h('button', {
            type: 'button', role: 'menuitem',
            onclick: () => { this.setOpenMenu(-1); void this.runCommand(it.cmd); },
          }, h('span', null, ...mnemonic(it.label, it.key)), it.shortcut ? h('span', { class: 'kbd' }, it.shortcut) : null),
        );
      }
      this.menubarEl.appendChild(
        h('div', { class: 'menu-top' },
          h('button', {
            type: 'button', 'aria-haspopup': 'true',
            onclick: () => this.setOpenMenu(this.openMenu === mi ? -1 : mi),
            onmouseenter: () => { if (this.openMenu >= 0 && this.openMenu !== mi) this.setOpenMenu(mi); },
          }, ...mnemonic(m.label, m.key)),
          drop,
        ),
      );
    });
    this.statusEl = h('span', { class: 'status' });
    this.menubarEl.appendChild(h('span', { class: 'spacer' }));
    this.menubarEl.appendChild(this.statusEl);
    this.menubarEl.appendChild(
      h('button', { type: 'button', class: 'endturn', title: 'End your turn (Ctrl+Enter)', onclick: () => void this.runCommand('EndCom') }, 'Next turn ►'),
    );

    this.tipEl = h('div', { class: 'map-tip', hidden: true });
    this.coordEl = h('div', { class: 'map-coord' });
    const namesBtn = h('button', { type: 'button', title: 'Show names on the map', class: this.map.showNames ? 'on' : '',
      onclick: () => {
        this.map.showNames = !this.map.showNames;
        namesBtn.classList.toggle('on', this.map.showNames);
        this.host.prefs.showNames = this.map.showNames;
        savePrefs(this.host.prefs);
        this.map.requestDraw();
      } }, 'Abc');
    const courseBtn = h('button', { type: 'button', title: 'Show fleet courses', class: this.map.showCourses ? 'on' : '',
      onclick: () => {
        this.map.showCourses = !this.map.showCourses;
        courseBtn.classList.toggle('on', this.map.showCourses);
        this.host.prefs.showCourses = this.map.showCourses;
        savePrefs(this.host.prefs);
        this.map.requestDraw();
      } }, '┄►');
    const tools = h('div', { class: 'map-tools' },
      h('button', { type: 'button', title: 'Zoom out (-)', onclick: () => this.zoomBy(-2) }, '−'),
      h('button', { type: 'button', title: 'Zoom in (+)', onclick: () => this.zoomBy(2) }, '+'),
      h('button', { type: 'button', title: 'Show the whole galaxy', onclick: () => { this.map.fit(); this.rememberZoom(); } }, '▣'),
      h('button', { type: 'button', title: 'Centre on your capital (Home)', onclick: () => this.centerOnCapital() }, '⌂'),
      namesBtn, courseBtn,
    );
    const mapPane = h('div', { class: 'map-pane' }, this.map.canvas, tools, this.coordEl, this.tipEl);

    this.tabsEl = h('div', { class: 'tabs', role: 'tablist' });
    this.tabBody = h('div', { class: 'tab-body', role: 'tabpanel' });
    const side = h('aside', { class: 'side-pane' }, this.tabsEl, this.tabBody);
    this.workspace = h('div', { class: 'workspace' }, mapPane, side);

    this.msgEl = h('div', { class: 'cmd-msg', role: 'status' });
    this.errEl = h('div', { class: 'cmd-err', role: 'alert' });
    this.textEl = h('div', { class: 'cmd-text' }, this.msgEl, this.errEl);
    this.promptEl = h('div', { class: 'cmd-prompt', hidden: true });
    const cmdline = h('div', { class: 'cmdline' }, h('div', null, this.promptEl, this.textEl));

    return h('div', { class: 'game' }, this.menubarEl, this.workspace, cmdline);
  }

  protected zoomBy(d: number): void {
    this.map.setZoom(this.map.zoom + d);
    this.rememberZoom();
  }
  protected rememberZoom(): void {
    this.host.prefs.mapZoom = this.map.zoom;
    savePrefs(this.host.prefs);
  }

  protected setOpenMenu(i: number): void {
    this.openMenu = i;
    const tops = this.menubarEl.querySelectorAll('.menu-top');
    tops.forEach((t, k) => t.classList.toggle('open', k === i));
    if (i >= 0) (tops[i].querySelector('.menu-drop button') as HTMLElement | null)?.focus();
  }

  protected centerOnCapital(): void {
    const cap = G.universe.empireData[this.player].capital;
    if (cap.objTyp === Pln || cap.objTyp === Base) {
      const p = getCoord(cap);
      this.map.setCursor(p, false);
      this.map.center(p);
    }
  }

  protected showCoord(s: XYCoord): void {
    this.coordEl.textContent = `${relativeX(s.x)},${relativeY(s.y)}`;
  }

  /* ------------------------------------------------------------- UIContext */

  message(line: string): void {
    this.msgEl.textContent = line;
  }

  error(line: string): void {
    this.errEl.textContent = line;
  }

  refresh(): void {
    const age = empireAge(this.player) + 1;
    this.statusEl.textContent = `${empireName(this.player)}  ·  ${G.year} (${age}${ordinal(age)} year of your reign)`;
    this.map.setPlayer(this.player);
    this.map.overlay = { courses: this.courses() };
    this.map.requestDraw();
    if (this.selection && this.selection.id.objTyp === Flt && !G.setOfActiveFleets.has(this.selection.id.index)) {
      this.selection = { xy: this.selection.xy, id: EmptyQuadrant };
    }
    this.renderTabs();
  }

  focusSector(s: XYCoord): void {
    this.map.setCursor(s);
  }

  select(obj: IDNumber): void {
    if (sameID(obj, EmptyQuadrant)) return;
    const p = getCoord(obj);
    this.selection = { xy: p, id: obj };
    this.map.setCursor(p);
    this.activeTab = 'info';
    this.renderTabs();
  }

  pickSector(question: string): Promise<XYCoord | null> {
    return this.startPick('sector', question).then((r) => (r ? r.xy : null));
  }

  async pickObject(question: string, check?: (id: IDNumber) => string | null): Promise<IDNumber | null> {
    for (;;) {
      const r = await this.startPick('object', question, check);
      if (!r) return null;
      const e = check ? check(r.id) : null;
      if (!e) {
        this.error('');
        return r.id;
      }
      this.error(e);
    }
  }

  /* --------------------------------------------------------------- picking */

  protected startPick(kind: Pick['kind'], question: string, check?: (id: IDNumber) => string | null): Promise<{ xy: XYCoord; id: IDNumber; text: string } | null> {
    return new Promise((resolve) => {
      const input = h('input', { type: 'text', class: 'text-input', maxLength: 16, autocomplete: 'off', spellcheck: false, 'aria-label': question, placeholder: kind === 'sector' ? 'e.g. 3,-2 or a name' : 'Name' });
      const finish = (v: { xy: XYCoord; id: IDNumber; text: string } | null): void => {
        this.pick = null;
        this.promptEl.hidden = true;
        this.textEl.hidden = false;
        clear(this.promptEl);
        this.root.classList.remove('picking');
        resolve(v);
      };
      const submit = (): void => {
        const text = input.value.trim();
        if (text === '') return finish(null);
        const r = this.interpretTyped(kind, text);
        if (typeof r === 'string') {
          hint.textContent = r;
          hint.className = 'cmd-err';
          input.select();
          return;
        }
        finish({ ...r, text });
      };
      const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      const tap = touch ? 'Tap' : 'Click';
      const hint = h('span', { class: 'cmd-hint' },
        kind === 'sector'
          ? (touch ? 'Tap a sector on the map. Drag to pan, pinch to zoom.' : 'Click a sector on the map, or type coordinates or a name.')
          : (touch ? 'Tap it on the map.' : `${tap} it on the map, or type its name.`));
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); submit(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(null); }
      });
      /* On a touch screen the map is the way to answer; typing is there on request and never opens the keyboard by itself. */
      const typed = h('span', { class: 'cmd-typed' }, input,
        h('button', { type: 'button', class: 'btn', onclick: submit }, 'OK'));
      const toggle = h('button', {
        type: 'button', class: 'btn cmd-type-toggle',
        onclick: () => { this.promptEl.classList.add('typing'); input.focus(); },
      }, 'Type instead');
      clear(this.promptEl);
      this.promptEl.classList.remove('typing');
      this.promptEl.append(
        h('label', null, question), typed, toggle,
        h('button', { type: 'button', class: 'btn', onclick: () => finish(null) }, 'Cancel'),
        hint,
      );
      this.promptEl.hidden = false;
      this.textEl.hidden = this.errEl.textContent === '';
      this.root.classList.add('picking');
      this.pick = { kind, resolve: finish, check };
      if (!touch) input.focus();
    });
  }

  /** The typed form of a parameter (PLAYTURN InterpretParameter / DISPLAY InterpretObj). Returns an error line on failure. */
  protected interpretTyped(kind: Pick['kind'], text: string): { xy: XYCoord; id: IDNumber } | string {
    const player = this.player;
    const l: Location = getLocation(player, text);
    if (kind === 'object') {
      if (sameID(l.id, EmptyQuadrant)) return this.errText('NoObj', text);
      if ((l.id.objTyp === Base && !G.setOfActiveStarbases.has(l.id.index)) || (l.id.objTyp === Gate && !G.setOfActiveGates.has(l.id.index))) {
        return this.errText('Destroyed', text);
      }
      return { xy: Limbo, id: l.id };
    }
    if (kind === 'sector') {
      if (!sameID(l.id, EmptyQuadrant)) return { xy: getCoord(l.id), id: EmptyQuadrant };
      if (!sameXY(l.xy, Limbo)) return { xy: l.xy, id: EmptyQuadrant };
      return this.errText('UndefCoord', text);
    }
    // location (AllCoordParm)
    if (sameID(l.id, EmptyQuadrant) && sameXY(l.xy, Limbo)) return this.errText('UndefCoord', text);
    if (l.id.objTyp !== Void && !known(player, l.id)) return this.errText('UndefCoord', text);
    return { xy: l.xy, id: l.id };
  }

  /** Objects the player can refer to in a sector (MAPWIND.PAS GetMapObject), plus gates and construction sites. */
  protected objectsAt(s: XYCoord): IDNumber[] {
    const player = this.player;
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

  protected describe(obj: IDNumber): string {
    return `${objectName(this.player, obj, true)}  (${empireName(getStatus(obj))})`;
  }

  protected async mapClick(s: XYCoord): Promise<void> {
    this.showCoord(s);
    const pick = this.pick;
    if (!pick) {
      // Plain click: select what is there.
      const objs = this.objectsAt(s);
      const prev = this.selection;
      let obj: IDNumber = objs[0] ?? EmptyQuadrant;
      if (prev && sameXY(prev.xy, s) && objs.length > 1) {
        // clicking the same sector again cycles through its objects
        const k = objs.findIndex((o) => sameID(o, prev.id));
        obj = objs[(k + 1) % objs.length];
      }
      this.selection = { xy: s, id: obj };
      this.activeTab = 'info';
      this.renderTabs();
      return;
    }
    if (dialogOpen()) return;
    if (pick.kind === 'sector') {
      pick.resolve({ xy: s, id: EmptyQuadrant, text: this.coordText(s) });
      return;
    }
    let objs = this.objectsAt(s);
    if (pick.kind === 'object') {
      if (objs.length === 0) {
        this.error(this.errText('NoObj', ''));
        this.textEl.hidden = false;
        return;
      }
      // If exactly one object in the sector is acceptable, take it without asking.
      if (pick.check && objs.length > 1) {
        const ok = objs.filter((o) => pick.check!(o) === null);
        if (ok.length >= 1) objs = ok;
      }
      let chosen = objs[0];
      if (objs.length > 1) {
        const c = await choose('Which one?', objs.map((o) => this.describe(o)));
        if (c === null || this.pick !== pick) return;
        chosen = objs[c];
      }
      pick.resolve({ xy: s, id: chosen, text: objectName(this.player, chosen, false) });
      return;
    }
    // location: an object or the bare sector
    if (objs.length === 0) {
      pick.resolve({ xy: s, id: EmptyQuadrant, text: this.coordText(s) });
      return;
    }
    const labels = objs.map((o) => this.describe(o));
    const empty = sameID(getObject(s), EmptyQuadrant);
    if (empty) labels.push(`Sector ${this.coordText(s)}`);
    let c: number | null = 0;
    if (labels.length > 1) c = await choose('Which one?', labels);
    if (c === null || this.pick !== pick) return;
    if (c >= objs.length) pick.resolve({ xy: s, id: EmptyQuadrant, text: this.coordText(s) });
    else pick.resolve({ xy: Limbo, id: objs[c], text: objectName(this.player, objs[c], false) });
  }

  protected coordText(s: XYCoord): string {
    return `${relativeX(s.x)},${relativeY(s.y)}`;
  }

  protected mapHover(s: XYCoord | null, cx: number, cy: number): void {
    if (!s) {
      this.tipEl.hidden = true;
      return;
    }
    const lines = [this.coordText(s)];
    for (const o of this.objectsAt(s)) lines.push(this.describe(o));
    const obj = getObject(s);
    if (obj.objTyp === Pln && !known(this.player, obj)) lines.push('Unexplored world');
    this.tipEl.textContent = lines.join('\n');
    this.tipEl.hidden = false;
    const pane = this.tipEl.parentElement!.getBoundingClientRect();
    const tw = this.tipEl.offsetWidth;
    const th = this.tipEl.offsetHeight;
    let x = cx - pane.left + 14;
    let y = cy - pane.top + 14;
    if (x + tw > pane.width) x = Math.max(0, cx - pane.left - tw - 10);
    if (y + th > pane.height) y = Math.max(0, cy - pane.top - th - 10);
    this.tipEl.style.left = `${x}px`;
    this.tipEl.style.top = `${y}px`;
  }

  /** Dashed course lines for the player's moving fleets and bases. */
  protected courses(): { from: XYCoord; to: XYCoord; own: boolean }[] {
    const out: { from: XYCoord; to: XYCoord; own: boolean }[] = [];
    const player = this.player;
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (!G.setOfActiveFleets.has(i) || !G.setOfFleetsOf[player].has(i)) continue;
      const f = G.universe.fleet[i];
      if (f && !sameXY(f.xy, f.dest) && !sameXY(f.dest, Limbo)) out.push({ from: f.xy, to: f.dest, own: true });
    }
    for (const i of G.setOfStarbasesOf[player]) {
      if (!G.setOfActiveStarbases.has(i)) continue;
      const b = G.universe.starbase[i];
      if (!sameXY(b.xy, b.dest) && !sameXY(b.dest, Limbo)) out.push({ from: b.xy, to: b.dest, own: true });
    }
    return out;
  }

  /* ------------------------------------------------------------------ tabs */

  protected renderTabs(): void {
    clear(this.tabsEl);
    for (const p of panels) {
      const badge = p.badge?.(this) ?? '';
      this.tabsEl.appendChild(
        h('button', {
          type: 'button', role: 'tab', class: p.id === this.activeTab ? 'on' : '', title: p.key ? `${p.title} (${p.key})` : p.title,
          'aria-selected': String(p.id === this.activeTab),
          onclick: () => { this.activeTab = p.id; this.renderTabs(); },
        }, p.title, badge ? h('span', { class: 'badge' }, badge) : null),
      );
    }
    const panel: PanelDef = panels.find((p) => p.id === this.activeTab) ?? panels[0];
    this.workspace.classList.toggle('side-wide', !!panel.wide);
    const top = this.tabBody.scrollTop;
    const same = this.tabBody.dataset.panel === panel.id;
    clear(this.tabBody);
    this.tabBody.dataset.panel = panel.id;
    try {
      panel.render(this, this.tabBody);
    } catch (e) {
      this.tabBody.appendChild(h('p', { class: 'bad' }, `This panel failed to draw: ${(e as Error).message}`));
      console.error(e);
    }
    if (same) this.tabBody.scrollTop = top;
  }

  showTab(idStr: string): void {
    if (panels.some((p) => p.id === idStr)) {
      this.activeTab = idStr;
      this.renderTabs();
    }
  }

  /* -------------------------------------------------------------- keyboard */

  protected onKey(ev: KeyboardEvent): void {
    if (dialogOpen() || !this.root.isConnected) return;
    const t = ev.target as HTMLElement;
    const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

    if (ev.key === 'Escape') {
      if (this.openMenu >= 0) this.setOpenMenu(-1);
      else if (this.pick) this.pick.resolve(null);
      return;
    }
    if (this.openMenu >= 0) {
      const items = MENUS[this.openMenu].items.filter((i): i is MenuItemDef => !!i);
      const btns = Array.from(this.menubarEl.querySelectorAll('.menu-top')[this.openMenu].querySelectorAll<HTMLElement>('.menu-drop button'));
      const cur = btns.indexOf(document.activeElement as HTMLElement);
      if (ev.key === 'ArrowDown') { ev.preventDefault(); btns[(cur + 1) % btns.length]?.focus(); return; }
      if (ev.key === 'ArrowUp') { ev.preventDefault(); btns[(cur - 1 + btns.length) % btns.length]?.focus(); return; }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); this.setOpenMenu((this.openMenu + 1) % MENUS.length); return; }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); this.setOpenMenu((this.openMenu - 1 + MENUS.length) % MENUS.length); return; }
      if (ev.key.length === 1) {
        const it = items.find((i) => i.key.toLowerCase() === ev.key.toLowerCase());
        if (it) { ev.preventDefault(); this.setOpenMenu(-1); void this.runCommand(it.cmd); }
        return;
      }
      return;
    }
    if (typing) return;

    if (ev.ctrlKey && ev.key === 'Enter') { ev.preventDefault(); void this.runCommand('EndCom'); return; }
    if (ev.altKey && !ev.ctrlKey) {
      const k = ev.key.toLowerCase();
      const macro: Record<string, CommandName> = { p: 'ProdInfoCom', d: 'DesignateCom', z: 'ProbeCom', n: 'NAddCom' };
      if (macro[k]) { ev.preventDefault(); void this.runCommand(macro[k]); }
      return;
    }
    if (ev.ctrlKey || ev.metaKey) return;
    const fk: Record<string, string> = { F3: 'worlds', F4: 'worlds', F5: 'fleets', F6: 'fleets', F7: 'news', F8: 'empire', F9: 'names', F2: 'info' };
    if (ev.key === 'F1') { ev.preventDefault(); void this.runCommand('HelpCom'); return; }
    if (ev.key === 'F10') { ev.preventDefault(); this.map.canvas.focus(); return; }
    if (fk[ev.key]) { ev.preventDefault(); this.showTab(fk[ev.key]); return; }
    if (ev.key === 'Home' && document.activeElement !== this.map.canvas) { this.centerOnCapital(); return; }
    if (this.busy || document.activeElement === this.map.canvas) return;
    if (ev.key.length === 1) {
      const mi = MENUS.findIndex((m) => m.key.toLowerCase() === ev.key.toLowerCase());
      if (mi >= 0) { ev.preventDefault(); this.setOpenMenu(mi); }
    }
  }

  /* -------------------------------------------------------------- commands */

  protected errText(e: Errors, parm: string): string {
    return ErrorText[e].replace('@', myLord(this.player)).replace('%', empireName(this.player)).replace('*', parm);
  }

  /** PLAYTURN.PAS CheckForObjectErrors. Returns the first error or null. */
  protected checkObject(obj: IDNumber, cond: Errors[]): Errors | null {
    const player = this.player;
    const has = (e: Errors): boolean => cond.includes(e);
    const fleetActive = (o: IDNumber): boolean => G.setOfActiveFleets.has(o.index);

    if (has('NotKnown')) {
      if ((obj.objTyp === Flt && !fleetActive(obj)) || ![Pln, Flt, Base].includes(obj.objTyp) || (!known(player, obj) && !scouted(player, obj))) return 'NotKnown';
    }
    if (has('InUse') && obj.objTyp === Flt && fleetActive(obj)) return 'InUse';
    if (has('NotInUse') && obj.objTyp === Flt && !fleetActive(obj)) return 'NotInUse';
    if (has('NotMoving') && !(obj.objTyp === Flt || obj.objTyp === Base)) return 'NotMoving';
    if (has('NotAFlt') && obj.objTyp !== Flt) return 'NotAFlt';
    if (has('NotAWorld') && !(obj.objTyp === Pln || obj.objTyp === Base)) return 'NotAWorld';
    if (has('NotConsSite') && obj.objTyp !== Con) return 'NotConsSite';
    if (has('NotScouted') && !scouted(player, obj)) return 'NotScouted';
    if (has('NotPartOfEmp') && getStatus(obj) !== player) return 'NotPartOfEmp';
    if (has('NoStr1') && getShips(obj)[ssp] < 100) return 'NoStr1';
    if (has('NoPlaceToTra')) {
      const xy1 = getCoord(obj);
      const obj2 = getObject(xy1);
      if (!(obj2.objTyp === Pln || obj2.objTyp === Base)) {
        const fleets: FleetSet = getFleets(xy1);
        fleets.delete(obj.index);
        let i = MaxNoOfFleets;
        while (i > 0 && (!fleets.has(i) || !scouted(player, id(Flt, i)))) i--;
        if (i === 0) return 'NoPlaceToTra';
      }
    }
    if (has('NoPlaceToRef')) {
      const xy1 = getCoord(obj);
      const obj2 = getObject(xy1);
      // The original reads status/trillum of whatever is in the sector, even nothing.
      const ground = obj2.objTyp === Pln || obj2.objTyp === Base;
      if (!ground || getStatus(obj2) !== player || getTrillum(obj2) === 0) {
        const fleets = getFleets(xy1);
        let found = false;
        for (let i = 1; i <= MaxNoOfFleets && !found; i++) {
          if (!fleets.has(i)) continue;
          const f = id(Flt, i);
          if (getStatus(f) === player && getTrillum(f) > 0) found = true;
        }
        if (!found) return 'NoPlaceToRef';
      }
    }
    if (has('NotEnoughTri') && getTrillum(obj) < TriToLaunch) return 'NotEnoughTri';
    if (has('NoTarget')) {
      const xy1 = getCoord(obj);
      const obj2 = getObject(xy1);
      if (sameID(obj2, EmptyQuadrant) || getStatus(obj2) === player) {
        const fleets = diff(getFleets(xy1), G.setOfFleetsOf[player]);
        let i = MaxNoOfFleets;
        while (i > 0 && (!fleets.has(i) || !scouted(player, id(Flt, i)))) i--;
        if (i === 0) return 'NoTarget';
      }
    }
    if (has('NoLAMs') && getDefns(obj)[LAM] === 0) return 'NoLAMs';
    if (has('IsACap') && getType(obj) === CapTyp) return 'IsACap';
    if (has('CapDes') && getType(obj) === CapTyp) return 'CapDes';
    if (has('TerDes') && getType(obj) === TerTyp) return 'TerDes';
    if (has('OutDes') && obj.objTyp === Base && getBaseType(obj) !== cmp) return 'OutDes';
    if (has('TerTech') && !getEmpireTechnology(player).techSet.has(ter)) return 'TerTech';
    if (has('TerNotWarp') && getTech(obj) < WrpTchLvl) return 'TerNotWarp';
    if (has('TerCap') && getType(obj) === CapTyp) return 'TerCap';
    if (has('TerWrongCls') && (getClass(obj) === ArtCls || getClass(obj) === TerCls)) return 'TerWrongCls';
    if (has('NoOrders') && obj.objTyp === Flt && fleetNextStatement(obj) === 0) return 'NoOrders';
    if (has('NoFltToTrans') && inter(getFleets(getCoord(obj)), G.setOfFleetsOf[player]).size === 0) return 'NoFltToTrans';
    return null;
  }

  /** PLAYTURN.PAS InterpretNewName + CheckForNewNameErrors. */
  protected checkNewName(name: string, cond: Errors[]): Errors | null {
    const player = this.player;
    if (name.length > 16) return 'NameTooLong'; // PORT: 8 in the original
    if (name === '' || name.includes(',')) return 'IllName';
    if (cond.includes('DuplicateName') && name2Index(player, name) !== null) return 'DuplicateName';
    if (cond.includes('DupFltName')) {
      const idx = name2Index(player, name);
      if (idx !== null) {
        const { defCoord } = getDefinedName(player, idx);
        const t = defCoord.id.objTyp;
        if (t !== Flt && t !== DestFlt) return 'DupFltName';
        if (t !== DestFlt && G.setOfActiveFleets.has(defCoord.id.index)) return 'DupFltName';
        deleteName(player, name); // name used by an inactive fleet
      }
    }
    return null;
  }

  /**
   * PLAYTURN.PAS GetParameters: ask for (or validate the supplied) parameters of a command.
   * Returns null if the player backed out or a supplied parameter was invalid.
   */
  protected async getParameters(cmd: CommandName, pre: CommandParams): Promise<Resolved | null> {
    const r: Resolved = { obj1: EmptyQuadrant, obj2: EmptyQuadrant, coord: Limbo, newName: '' };
    const defs = ParameterData[cmd] ?? [];
    const player = this.player;
    for (const d of defs) {
      if (d.typ === 'IDParm' || d.typ === 'IDParm2') {
        const given = d.typ === 'IDParm' ? pre.obj1 : pre.obj2;
        let obj: IDNumber;
        if (given) {
          const e = this.checkObject(given, d.errorCond);
          if (e) {
            this.error(this.errText(e, objectName(player, given, false)));
            return null;
          }
          obj = given;
        } else {
          const picked = await this.pickObject(d.question, (o) => {
            const e = this.checkObject(o, d.errorCond);
            return e ? this.errText(e, objectName(player, o, false)) : null;
          });
          if (!picked) return null;
          obj = picked;
        }
        if (d.typ === 'IDParm') r.obj1 = obj;
        else r.obj2 = obj;
      } else if (d.typ === 'XYParm') {
        for (;;) {
          const c = pre.coord ?? (await this.pickSector(d.question));
          if (!c) return null;
          if (d.errorCond.includes('NotEmpty') && !sameID(getObject(c), EmptyQuadrant)) {
            this.error(this.errText('NotEmpty', this.coordText(c)));
            if (pre.coord) return null;
            continue;
          }
          r.coord = c;
          break;
        }
      } else if (d.typ === 'AllCoordParm') {
        if (pre.obj1) {
          r.obj1 = pre.obj1;
          r.coord = Limbo;
        } else if (pre.coord) {
          r.coord = pre.coord;
        } else {
          const p = await this.startPick('location', d.question);
          if (!p) return null;
          r.obj1 = p.id;
          r.coord = p.xy;
        }
      } else if (d.typ === 'NewNameParm') {
        if (pre.newName !== undefined) {
          const e = this.checkNewName(pre.newName, d.errorCond);
          if (e) {
            this.error(this.errText(e, pre.newName));
            return null;
          }
          r.newName = pre.newName;
        } else {
          const name = await promptText(d.question, {
            title: 'Name', maxLength: 16,
            validate: (s) => {
              const e = this.checkNewName(s.trim(), d.errorCond);
              return e ? this.errText(e, s.trim()) : null;
            },
          });
          if (name === null) return null;
          r.newName = name.trim();
        }
      } else if (d.typ === 'NameParm') {
        if (pre.newName !== undefined) {
          if (name2Index(player, pre.newName) === null) {
            this.error(this.errText('NotName', pre.newName));
            return null;
          }
          r.newName = pre.newName;
        } else {
          const names = G.universe.empireData[player].names.map((n) => n.name).filter((n) => n !== '');
          if (names.length === 0) {
            this.error('You have not named anything yet, ' + myLord(player) + '.');
            return null;
          }
          const c = await choose(d.question, names);
          if (c === null) return null;
          r.newName = names[c];
        }
      }
    }
    return r;
  }

  /** PLAYTURN.PAS TrapCommandErrors. */
  protected trapCommandErrors(cmd: CommandName): boolean {
    if (cmd === 'FLaunchCom') {
      let n = 0;
      for (let i = MaxNoOfFleets; i > 0 && n < NoOfFleetsPerEmpire; i--) if (G.setOfFleetsOf[this.player].has(i)) n++;
      if (n >= NoOfFleetsPerEmpire) {
        this.message(`I'm sorry, ${myLord(this.player)}, there are too many fleets in space already.`);
        return false;
      }
    }
    return true;
  }

  /** Run a command (menu item, shortcut or panel button). Only one command runs at a time. */
  async runCommand(cmd: CommandName, pre: CommandParams = {}): Promise<void> {
    if (this.busy) {
      // A new command while one is waiting for a map pick replaces it.
      if (this.pick) this.pick.resolve(null);
      await Promise.resolve();
      if (this.busy) return;
    }
    if (!this.turnDone) return;
    this.busy = true;
    this.error('');
    this.message('');
    try {
      if (!this.trapCommandErrors(cmd)) return;
      const p = await this.getParameters(cmd, pre);
      if (!p) return;
      await this.dispatch(cmd, p);
    } catch (e) {
      console.error(e);
      this.error(`Something went wrong carrying out that command: ${(e as Error).message}`);
    } finally {
      this.busy = false;
      if (this.root.isConnected) this.refresh();
    }
  }

  /** PLAYTURN.PAS PlayerTakesTurn's CASE. */
  protected async dispatch(cmd: CommandName, p: Resolved): Promise<void> {
    switch (cmd) {
      /* Game */
      case 'AboutCom': return this.host.about();
      case 'HelpCom': return this.host.help();
      case 'RefCom': return showReference();
      case 'OptionsCom': return this.host.options();
      case 'SaveCom': return this.host.save();
      case 'HrdCopyCom': return statusHardcopy(this);
      case 'EndCom': {
        if (!this.host.prefs.confirmEndTurn || (await confirm('Are you ready to end your turn?', { ok: 'End turn', cancel: 'Keep playing' }))) {
          this.finishTurn('end');
        }
        return;
      }
      case 'XXXCom': {
        if (await confirm(['Are you sure you want to exit?', 'You can save first, or continue later from the autosave.'], { ok: 'Exit', cancel: 'Keep playing' })) {
          this.finishTurn('exit');
        }
        return;
      }
      /* Empire */
      case 'MSendCom': return sendMessageCommand(this);
      case 'MReadCom': return readMessageCommand(this);
      case 'STechCom': return sellTechnology(this);
      case 'WarpLinkFreqCom': return warpLinkFrequencyCommand(this);
      /* Worlds */
      case 'InfoCom': return closeUpCom(this, p.obj1);
      case 'DesignateCom': return designateCommand(this, p.obj1);
      case 'ProdInfoCom': return productionCom(this, p.obj1);
      case 'SelfSufCom': return changeISSPCom(this, p.obj1);
      case 'NAddCom': return addNameCommand(this, p.obj1, p.coord, p.newName);
      case 'NDelCom': return deleteNameCommand(this, p.newName);
      case 'GrantIndepCom': return grantIndependenceCommand(this, p.obj1);
      case 'SelfDestCom': return selfDestructCommand(this);
      case 'TerraCom': return terraformCommand(this, p.obj1);
      /* Fleet */
      case 'FLaunchCom': return launchFleetCommand(this, p.newName, p.obj2, p.coord);
      case 'FDestCom': return changeDestinationCommand(this, p.obj1, p.coord);
      case 'FTransCom': return transferFleetCommand(this, p.obj1);
      case 'FAbortCom': return abortFleetCommand(this, p.obj1);
      case 'FFuelCom': return refuelFleetCommand(this, p.obj1);
      case 'SRMSweepCom': return mineSweeperCommand(this, p.obj1);
      case 'OrderCom': return fleetOrdersCommand(this, p.obj1);
      case 'RouteCom': return routeCommand(this, p.obj1);
      case 'CancelOrdCom': return fleetCancelOrdersCommand(this, p.obj1);
      case 'ProbeCom': return launchProbeCommand(this, p.coord);
      /* Build */
      case 'ConStaCom': return constrStatusCommand(this);
      case 'CAddCom': return constructCommand(this, p.coord);
      case 'CAbortCom': return abortConstructionCommand(this, p.obj1);
      /* Ministry of War */
      case 'AttackCom': return attackCommand(this, p.obj1);
      case 'AutoAttackCom': return autoAttackCommand(this, p.obj1);
      case 'LAMCom': return launchLAM(this, p.obj1);
      case 'DefnsCom': return defenseCommand(this);
    }
  }

  protected finishTurn(r: TurnResult): void {
    const done = this.turnDone;
    this.turnDone = null;
    if (this.pick) this.pick.resolve(null);
    done?.(r);
  }

  /* ------------------------------------------------------------- turn loop */

  /**
   * PLAYTURN.PAS PlayerTakesTurn: show the screen for G.player and let them
   * issue commands until they end the turn or exit.
   */
  playTurn(firstView: boolean): Promise<TurnResult> {
    this.selection = null;
    this.error('');
    this.message(`Welcome, ${myLord(this.player)}. Your humble servant awaits your instructions.`);
    this.activeTab = 'news';
    this.refresh();
    requestAnimationFrame(() => {
      if (firstView) {
        this.map.setZoom(this.host.prefs.mapZoom);
      }
      this.centerOnCapital();
    });
    return new Promise<TurnResult>((resolve) => {
      this.turnDone = (r) => {
        // PlayerTakesTurn epilogue.
        deleteAllFleetDestNames(this.player);
        resolve(r);
      };
    });
  }
}

/* ------------------------------------------------------------------ helpers */

function mnemonic(label: string, key: string): (Node | string)[] {
  const i = label.indexOf(key);
  if (i < 0) return [label];
  return [label.slice(0, i), h('span', { class: 'mn' }, label[i]), label.slice(i + 1)];
}

/** STRG.PAS OrdinalString. */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return 'th';
  switch (n % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

export { showLines };
