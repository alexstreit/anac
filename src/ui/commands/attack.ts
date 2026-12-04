/**
 * The player's Attack and Auto Attack commands.
 *
 * Translated from ATTCOMM.PAS (interaction redesigned for the browser; rules unchanged).
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * What was dropped from the original presentation: the WarpIn/WarpOut animations, the
 * blinking "group destroyed" effect, the planet/starbase pictures, the star field (its
 * random draws are still made) and the 1-second pause after each AttReport line. AttReport
 * lines accumulate in the battle log instead of replacing each other.
 *
 * Phone-first presentation: the battle is one full-height sheet (a ladder of the five
 * shells, one card per group, a plain-language summary of the last round, the log and a
 * sticky Engage / Retreat footer). Everything shown as a "hint" is read from the same
 * arrays the original screen displayed; nothing is previewed that would need the random
 * engine.
 */
import './attack.css';
import { G } from '../../engine/state';
import {
  AttackTypes, CargoArray, IDNumber, ShellPos, ShipArray,
  Base, CapTyp, Con, DpSpc, Empire1, Empire8, EmptyQuadrant, Flt, Gate, Grnd, Indep,
  LAM, MaxNoOfFleets, NoRes, Orbit, Pln, SbOrb,
  def, fgt, GDM, hkr, id, ion, jtn, men, nnj, pen, ssp, trn,
} from '../../engine/types';
import { greaterInt, lesserInt, rnd, round } from '../../engine/int';
import { noShips, thgLmt } from '../../engine/misc';
import { CargoSpace, ObjName, TechDev, ThingNames, TrnAdj } from '../../engine/datacnst';
import {
  LongFormat, ShortFormat,
  empireActive, empireName, empress, getCargo, getCoord, getFleets, getObject, getRevIndex,
  getShips, getStatus, getTech, getType, myLord, objectName, scouted,
} from '../../engine/primintr';
import { displayBackground } from '../../engine/scena';
import {
  AttackArray, AttackResultTypes, CombatDataRecord, DetailArray, EnemyArray, GroupArray, GroupRecord,
  AttDestroyedART, AttRetreatsART, ConquerAIT, DefConqueredART, GAdvc, GDst, GReady, GRtrt, MaxNoOfGroups, NoART,
  advanceGroups, allGroupsDestroyed, battle, calculateCombatData, defaultDistribution,
  destroyConstructionOrGate, enemySurrenders, forcesUnknown, getEnemy, newAttackArray, newDetailArray,
  newGroupArray, newGroupRecord, resolveAttack, restoreCombatant,
} from '../../engine/attack';
import { npeAttack } from '../../engine/attnpe';
import type { UIContext } from '../ctx';
import { notice, openDialog, openDialogHandle } from '../dialogs';
import { clear, h, pre } from '../dom';
import { cap, card, ownerChip, section, stat, statGrid, stepperRow, stickyFoot, type Stepper } from '../next/kit';

/* ------------------------------------------------------------------ tables */

/** ATSymb: array[AttackTypes] of Char = '-LDGIFHJTPSRMN' (index = AttackTypes ordinal). */
const ATSymb = '-LDGIFHJTPSRMN';

/** TypN: array[AttackTypes] of String8 (trailing blanks trimmed). Shown as secondary text only. */
const TypN: string[] = [
  '', '', '', '', '', 'fgt sq', 'hk', 'jmpshp', 'jmptrn', 'pentr', 'strshp', 'trnspt', 'GAT', 'ninja',
];

/** PosN: array[ShellPos] of String8. Shown as secondary text only. */
const PosN: string[] = ['DSp', 'Hi', 'Std', 'Sub', 'Sur'];

/** Full shell names (the enemy window's column header was Deep/High/Orbt/SubO/Grnd). */
const ShellName: string[] = ['Deep space', 'High orbit', 'Orbit', 'Sub-orbit', 'Ground'];

/**
 * The original's range rulers (DrawGrid) in plain language, per shell:
 *   'Range to attack defenses:  ├ Def ┤  ├ Ion/GDM ┤'
 *   'Range of defenses:  ├── Defense Sat. ─┴ GDM ┤  ├ Ion ┤'
 * (plus what ATTACK.PAS GetTargetArray / InRangeOfDefense do with LAMs and the ground).
 */
const RangeNote: string[] = [
  'Out of range of all defenses except LAMs.',
  'In range of defense satellites (which you cannot hit from here).',
  'In range of satellites and GDMs. Satellites can be hit only from here.',
  'In range of ion cannons. GDMs, LAMs and ion cannons can be hit only from here.',
  'Troops fight the defending legions. Only fighters and transports can land.',
];

/** "in Orbit" / "on the Ground". */
function inShell(p: ShellPos): string {
  return p === Grnd ? 'on the Ground' : 'in ' + ShellName[p];
}

/** Plain names of everything that can fight (ThingNames, with the original's "ion canons" spelled out). */
const Plain: string[] = ThingNames.slice();
Plain[ion] = 'ion cannons';

/* ----------------------------------------------------------------- helpers */

function para(lines: string[]): HTMLElement {
  return h('div', { class: 'dlg-text' }, lines.map((l) => h('p', null, l)));
}

/** A y/n question with the original's default answer. Esc counts as "not Y". */
async function yesNo(
  title: string, body: string[] | HTMLElement, defaultYes: boolean, yes = 'Yes', no = 'No',
): Promise<boolean> {
  const r = await openDialog<boolean>({
    title,
    body: Array.isArray(body) ? para(body) : body,
    width: 'min(96vw, 32rem)',
    buttons: [
      { label: yes, kind: defaultYes ? 'primary' : 'normal', key: 'y', action: () => true },
      { label: no, kind: defaultYes ? 'cancel' : 'primary', key: 'n', action: () => false },
    ],
  });
  return r === true;
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

/** "120 jumpships" / "1 jumpship". */
function qty(n: number, t: AttackTypes): string {
  return fmt(n) + ' ' + (n === 1 ? Plain[t].replace(/s$/, '') : Plain[t]);
}

/** "a, b and c". */
function andList(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

/** The non-zero entries of an AttackArray as "120 jumpships" strings. */
function qtyList(a: AttackArray): string[] {
  const parts: string[] = [];
  for (let t = LAM; t <= nnj; t++) if (a[t] > 0) parts.push(qty(a[t], t));
  return parts;
}

/** A grid of "what was lost" figures, or a dim "None". */
function lossGrid(a: AttackArray): HTMLElement {
  const items: HTMLElement[] = [];
  for (let t = LAM; t <= nnj; t++) if (a[t] > 0) items.push(stat(cap(Plain[t]), fmt(a[t])));
  return items.length ? statGrid(...items) : h('p', { class: 'att-none' }, 'None.');
}

const isTransport = (t: AttackTypes): boolean => t === trn || t === jtn;

interface CardOption {
  title: string;
  /** One sentence saying what choosing this means. */
  desc: string;
  /** Extra line(s) under the description. */
  extra?: Node | null;
  /** Shown at the right of the title (owner chip). */
  tag?: Node | null;
}

/**
 * A menu of large cards, each explaining its option in a sentence (replaces the original's
 * popup menus). Resolves with the chosen index, or null if cancelled (Esc).
 */
async function chooseCard(title: string, intro: string, options: CardOption[]): Promise<number | null> {
  const list = h('div', { class: 'att-opts' });
  const buttons: HTMLButtonElement[] = [];
  const handle = (() => {
    options.forEach((o, i) => {
      const b = h('button', { type: 'button', class: 'att-opt', onclick: () => hd.close(i) },
        h('span', { class: 'att-opt-head' }, h('strong', null, o.title), o.tag ?? null),
        h('span', { class: 'att-opt-desc' }, o.desc),
        o.extra ?? null);
      buttons.push(b);
      list.appendChild(b);
    });
    const hd = openDialogHandle<number>({
      title,
      body: h('div', { class: 'att' }, h('p', { class: 'att-intro' }, intro), list),
      width: 'min(96vw, 34rem)',
      focus: buttons[0],
      buttons: [{ label: 'Cancel', kind: 'cancel', action: () => -1 }],
    });
    return hd;
  })();
  const v = await handle.promise;
  return v === null || v < 0 ? null : v;
}

/* --------------------------------------------------------------- GetTarget */

/**
 * Pascal: PROCEDURE GetTarget(FltID: IDNumber; VAR Target: IDNumber; VAR Exit: Boolean);
 *
 * Returns the target in the fleet's sector (scouted enemy fleets; if there are none, the
 * object in the sector), or null if the player exits.
 * The original always showed the menu; here it is skipped when there is exactly one
 * candidate, unless `askEvenIfSingle(target)` says the menu is the player's only chance
 * to back out.
 */
async function getTarget(
  ui: UIContext, fltID: IDNumber, title: string, askEvenIfSingle: (t: IDNumber) => boolean,
  describe: (t: IDNumber, emp: number) => string,
): Promise<IDNumber | null> {
  void ui;
  const player = G.player;
  const fltN = objectName(player, fltID, LongFormat);
  const intro = fltN + ' awaiting targetting instructions, ' + myLord(player) + '.';

  const targetXY = getCoord(fltID);
  const potentialTarget: IDNumber[] = [];
  const menu: CardOption[] = [];
  const addTarget = (target: IDNumber, emp: number): void => {
    potentialTarget.push(target);
    menu.push({
      title: objectName(player, target, LongFormat),
      desc: describe(target, emp),
      tag: ownerChip(emp, player),
    });
  };

  // add enemy fleets to menu
  const fleetsAtXY = getFleets(targetXY);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (fleetsAtXY.has(i)) {
      const target = id(Flt, i);
      const status = getStatus(target);
      if (status !== player && scouted(player, target)) addTarget(target, status);
    }
  }

  // if no fleets, add object.
  if (potentialTarget.length === 0) {
    const target = getObject(targetXY);
    const status = getStatus(target);
    if (status !== player) addTarget(target, status);
  }

  // PORT-GUARD: the original would show an empty menu (game.ts has already checked 'NoTarget').
  if (potentialTarget.length === 0) return null;
  if (potentialTarget.length === 1 && !askEvenIfSingle(potentialTarget[0])) return potentialTarget[0];

  const choice = await chooseCard(title, intro, menu);
  return choice === null ? null : potentialTarget[choice];
}

/** Whose it is, in words (for the target cards). */
function ownerWords(emp: number): string {
  return emp === Indep ? 'an independent' : 'a ' + empireName(emp);
}

/* --------------------------------------------------------------- GetGroups */

/**
 * Pascal: PROCEDURE GetGroups(FltID: IDNumber; VAR NoOfGp: Byte; VAR Group: GroupArray; VAR Exit: Boolean);
 *
 * Lets the player split the fleet into up to MaxNoOfGroups groups. Returns the groups
 * (warships first, then transports, empty groups dropped), or null if the player goes
 * back to the configuration question (the original had no such exit: Esc ended the
 * editing and started the attack).
 */
async function getGroups(fltID: IDNumber, heading: string): Promise<{ noOfGp: number; group: GroupArray } | null> {
  const gp = newGroupArray();
  const sh: ShipArray = getShips(fltID);
  const cr: CargoArray = getCargo(fltID);
  const noOfGroups = MaxNoOfGroups;

  /** Ship types the fleet has at all (the type selects offer only these). */
  const types: AttackTypes[] = [];
  for (let t = fgt; t <= trn; t++) if (sh[t] > 0) types.push(t);
  for (let i = 1; i <= noOfGroups; i++) gp[i].typ = types[0] ?? fgt;

  /** Pascal LoadShips (without the cursor movement). */
  const loadShips = (cg: number, curTyp: AttackTypes, trans: number): void => {
    const g = gp[cg];
    if (g.typ !== curTyp) {
      if (g.num > 0) {
        sh[g.typ] += g.num;
        g.num = 0;
        if (g.gat > 0) {
          cr[g.gatTyp] += g.gat;
          g.gat = 0;
        }
      }
      g.typ = curTyp;
    }

    if (trans > 0) trans = lesserInt(trans, sh[g.typ]);
    else trans = -lesserInt(-trans, g.num);

    sh[g.typ] = sh[g.typ] - trans;
    g.num = g.num + trans;

    if (g.gat > 0) {
      cr[g.gatTyp] = cr[g.gatTyp] + g.gat;
      g.gat = 0;
    }
  };

  /** Pascal LoadTransports. */
  const loadTransports = (cg: number, typeToLoad: AttackTypes): void => {
    const g = gp[cg];
    if (g.gat > 0) cr[g.gatTyp] = cr[g.gatTyp] + g.gat;

    g.gat = lesserInt(cr[typeToLoad], thgLmt(round(TrnAdj[g.typ] * g.num * CargoSpace[typeToLoad])));
    g.gatTyp = typeToLoad;
    cr[g.gatTyp] = cr[g.gatTyp] - g.gat;
  };

  /** How many group cards are on screen (the rest are empty and can be added). */
  let shown = 1;
  const list = h('div', { class: 'att-setup-list' });
  const poolEl = h('div', { class: 'att-pool', 'aria-live': 'polite' });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const addBtn = h('button', {
    type: 'button', class: 'nx-act', dataset: { key: 'add' },
    onclick: () => {
      shown++;
      // start the new group on a type that still has unassigned ships
      const free = types.find((t) => sh[t] > 0);
      if (free !== undefined) loadShips(shown, free, 0);
      render('t' + shown);
    },
  }, '+ Add another group');

  interface Handle { stepper: Stepper; note: HTMLElement; sel: HTMLSelectElement; troops: HTMLElement | null; loadMen: HTMLButtonElement | null; loadNnj: HTMLButtonElement | null }
  let handles: (Handle | null)[] = [];

  /** Refresh every number on screen without rebuilding (keeps the focus while typing). */
  const sync = (): void => {
    err.textContent = '';
    const left: string[] = [];
    for (const t of types) if (sh[t] > 0) left.push(qty(sh[t], t));
    for (const t of [men, nnj]) if (cr[t] > 0) left.push(qty(cr[t], t));
    clear(poolEl);
    poolEl.appendChild(h('strong', null, 'Not yet assigned: '));
    poolEl.appendChild(document.createTextNode(left.length ? left.join(', ') + '.' : 'nothing — the whole fleet is in groups.'));

    for (let cg = 1; cg <= shown; cg++) {
      const hd = handles[cg];
      if (!hd) continue;
      const g = gp[cg];
      hd.stepper.setMax(g.num + sh[g.typ]);
      hd.note.textContent = sh[g.typ] > 0 ? fmt(sh[g.typ]) + ' more unassigned' : 'none left unassigned';
      for (const opt of Array.from(hd.sel.options)) {
        const t = Number(opt.value);
        opt.textContent = cap(Plain[t]) + ' — ' + fmt(sh[t]) + ' unassigned';
      }
      if (hd.troops) {
        const room = (t: AttackTypes): number => thgLmt(round(TrnAdj[g.typ] * g.num * CargoSpace[t]));
        hd.troops.textContent = g.num === 0
          ? 'Put ships in this group first, then load troops.'
          : g.gat > 0
            ? 'Carrying ' + qty(g.gat, g.gatTyp) + ' (room for ' + fmt(room(g.gatTyp)) + ').'
            : 'No troops aboard yet — room for ' + fmt(room(men)) + '.';
        if (hd.loadMen) hd.loadMen.disabled = g.num === 0 || (cr[men] === 0 && !(g.gat > 0 && g.gatTyp === men));
        if (hd.loadNnj) hd.loadNnj.disabled = g.num === 0 || (cr[nnj] === 0 && !(g.gat > 0 && g.gatTyp === nnj));
      }
    }
    addBtn.hidden = shown >= noOfGroups;
  };

  const render = (focusKey?: string): void => {
    clear(list);
    handles = [];
    for (let cg = 1; cg <= shown; cg++) {
      const g = gp[cg];
      const sel = h('select', {
        class: 'att-select', id: 'att-type-' + cg,
        dataset: { key: 't' + cg },
        onchange: () => {
          loadShips(cg, Number(sel.value), 0);
          render('t' + cg);
        },
      });
      for (const t of types) sel.appendChild(h('option', { value: String(t), selected: t === g.typ }, cap(Plain[t])));

      const stepper = stepperRow({
        label: 'Ships in group ' + cg, max: g.num + sh[g.typ], value: g.num,
        onChange: (v) => {
          // "Add how many to this group": the difference is what the original's + / - entry transferred
          if (v !== g.num) {
            loadShips(cg, g.typ, v - g.num);
            sync();
          }
        },
      });
      const note = stepper.el.querySelector<HTMLElement>('.nx-step-label span') ?? h('span');

      let troops: HTMLElement | null = null;
      let loadMen: HTMLButtonElement | null = null;
      let loadNnj: HTMLButtonElement | null = null;
      let troopRow: HTMLElement | null = null;
      if (isTransport(g.typ)) {
        troops = h('p', { class: 'att-troops' });
        loadMen = h('button', {
          type: 'button', class: 'nx-act', dataset: { key: 'm' + cg },
          onclick: () => {
            loadTransports(cg, men);
            sync();
          },
        }, 'Load legions');
        loadNnj = h('button', {
          type: 'button', class: 'nx-act', dataset: { key: 'j' + cg },
          onclick: () => {
            loadTransports(cg, nnj);
            sync();
          },
        }, 'Load ninja legions');
        troopRow = h('div', { class: 'att-troop-row' }, troops,
          h('div', { class: 'nx-actions', role: 'group', 'aria-label': 'Troops for group ' + cg }, loadMen, loadNnj));
      }

      handles[cg] = { stepper, note, sel, troops, loadMen, loadNnj };
      list.appendChild(card(
        h('div', { class: 'att-setup-head' },
          h('h3', null, 'Group ' + cg),
          h('button', {
            type: 'button', class: 'nx-act att-small', dataset: { key: 'e' + cg },
            title: 'Send every ship and troop of this group back to the unassigned pool',
            onclick: () => {
              loadShips(cg, g.typ, -g.num);
              render('e' + cg);
            },
          }, 'Empty')),
        h('label', { class: 'att-field', for: 'att-type-' + cg }, h('span', null, 'Ship type'), sel),
        stepper.el,
        troopRow));
    }
    sync();
    if (focusKey) body.querySelector<HTMLElement>('[data-key="' + focusKey + '"]')?.focus();
  };

  const body = h('div', { class: 'att att-setup' },
    h('p', { class: 'att-intro' }, heading),
    h('p', { class: 'att-note' },
      'Split the fleet into up to ' + noOfGroups + ' groups. Each group is one kind of ship and gets its own target and '
      + 'move orders in the battle — for example two waves of jumpships, or transports held back until the way is clear.'),
    list,
    addBtn,
    h('p', { class: 'att-note' },
      'Changing the ships of a group unloads its troops. Transports left without troops are loaded '
      + 'automatically (legions first) when the attack begins. Empty groups are ignored. Ships left unassigned '
      + 'stay out of the fight — but if every group is destroyed, the whole fleet is lost.'),
    stickyFoot(poolEl, err));
  render();

  const go = await openDialog<boolean>({
    title: 'Custom battle configuration',
    body,
    width: 'min(96vw, 36rem)',
    focus: body.querySelector<HTMLElement>('[data-key="t1"]') ?? undefined,
    buttons: [
      {
        label: 'Begin attack', kind: 'primary',
        action: () => {
          // PORT: with no ships in any group the original silently did nothing; say so instead.
          for (let i = 1; i <= MaxNoOfGroups; i++) if (gp[i].num > 0) return true;
          err.textContent = 'Put ships in at least one group first, ' + myLord(G.player) + '.';
          return undefined;
        },
      },
      { label: 'Back', kind: 'cancel', action: () => false },
    ],
  });
  if (go !== true) return null;

  const group = newGroupArray();
  let noOfGp = 0;
  for (let i = 1; i <= MaxNoOfGroups; i++) {
    if (gp[i].num > 0 && !(gp[i].typ === trn || gp[i].typ === jtn)) {
      noOfGp++;
      group[noOfGp] = { ...gp[i] };
    }
  }
  for (let i = 1; i <= MaxNoOfGroups; i++) {
    if (gp[i].num > 0 && (gp[i].typ === trn || gp[i].typ === jtn)) {
      noOfGp++;
      group[noOfGp] = { ...gp[i] };
    }
  }

  for (let i = 1; i <= noOfGp; i++) {
    const g = group[i];
    if (cr[men] > 0 && (g.typ === trn || g.typ === jtn) && g.gat === 0) {
      const trans = lesserInt(cr[men], round(CargoSpace[men] * TrnAdj[g.typ] * g.num));
      g.gat = trans;
      g.gatTyp = men;
      cr[men] -= trans;
    } else if (cr[nnj] > 0 && (g.typ === trn || g.typ === jtn) && g.gat === 0) {
      const trans = lesserInt(cr[nnj], round(CargoSpace[nnj] * TrnAdj[g.typ] * g.num));
      g.gat = trans;
      g.gatTyp = nnj;
      cr[nnj] -= trans;
    }
  }
  return { noOfGp, group };
}

/* ------------------------------------------------------------------ Engage */

interface BattleOutcome {
  result: AttackResultTypes;
  casualties: AttackArray;
  killed: AttackArray;
}

type MoveOrder = 'S' | 'A' | 'R';

/**
 * ATTACK.PAS InRangeOfDefense, copied for the "will this group's fire reach?" hint only
 * (the engine keeps its own; this never decides anything).
 */
function inRangeOfDefense(attacker: AttackTypes, target: AttackTypes, attackingFrom: ShellPos): boolean {
  switch (target) {
    case GDM:
    case LAM:
      return attackingFrom === SbOrb;
    case ion:
      return (attackingFrom === SbOrb && attacker !== fgt) || attackingFrom === Grnd;
    case def:
      return attackingFrom === Orbit;
    case men:
    case nnj:
      return attackingFrom === Grnd || (attackingFrom === SbOrb && (attacker === pen || attacker === ssp));
    default:
      return true;
  }
}

/** How a battle works, in one paragraph, from what ATTACK.PAS / ATTCOMM.PAS actually do. */
function explainer(againstFleet: boolean): string {
  const common = 'Your fleet fights in groups, which all start in Deep space. Each round every group fires at the one kind '
    + 'of enemy you chose as its target — only at enemies in the shell it is in — and the enemy there fires back; '
    + 'after the shooting, groups you ordered to advance or fall back move one shell. Changing a target costs nothing. ';
  const tail = 'A group that holds its fire draws less enemy fire while firing groups in the same shell cover it, and '
    + 'hunter-killers that have never fired stay cloaked while they hold fire. Retreat ends the battle after one last exchange of fire.';
  if (againstFleet) {
    return common + 'A battle between fleets is fought in the three upper shells only. It ends when the enemy fleet '
      + 'surrenders (it has lost far more than you, or has nothing left), when all your groups are destroyed, or when you retreat. '
      + tail;
  }
  return common + 'The defenses have fixed ranges: defense satellites can only be hit from Orbit; GDMs, LAMs and ion cannons only '
    + 'from Sub-orbit. Only fighters and transports can go all the way down, and transports that reach the Ground '
    + 'unload their troops, who then fight the defending legions. A world surrenders only to ground troops: you need '
    + 'transports or landed troops still alive, and usually have to beat or far outnumber its legions. The battle also ends '
    + 'when all your groups are destroyed, or when you retreat. ' + tail;
}

/**
 * Pascal: DrawScreen + Engage + EraseScreen.
 *
 * One sheet for the whole battle. The original's menu maps as follows:
 *   <E>ngage        → "Engage" with no manoeuvre ordered
 *   <M>ove          → the move buttons on each group card (Hold/Advance/Fall back, same legality
 *                     rules); "Engage" with orders set replaces the "Maneuver (y/N)" confirmation
 *   <T>arget        → the "Fire at" select on each group card (takes effect at once, costs no round)
 *   <G>roup status  → the group cards (always visible)
 *   <D>etails       → "Who destroyed what" under the last-round summary
 *   <R>etreat       → "Retreat" (asks "Are you sure")
 */
async function engage(
  target: IDNumber, title: string,
  noOfGroups: number, gp: GroupArray, en: EnemyArray, combatData: CombatDataRecord,
): Promise<BattleOutcome> {
  const player = G.player;
  // PASCAL-BUG: Result is an uninitialised local of AttackCommand; GroupEngage tests it
  // (Result<>AttRetreatsART) before it is ever assigned. Starts as NoART here.
  let result: AttackResultTypes = NoART;
  let details: DetailArray = newDetailArray();
  const killed = newAttackArray();
  const casualties = newAttackArray();
  let endBattle = false;
  let roundNo = 0;
  let busy = false;
  const orders: MoveOrder[] = new Array<MoveOrder>(MaxNoOfGroups + 1).fill('S');
  const obj = target.objTyp;
  const againstFleet = combatData.dTyp === Flt;
  const targetName = objectName(player, target, LongFormat);
  /** What the last round cost each side (differences of the running totals; display only). */
  let lastLost = newAttackArray();
  let lastKilled = newAttackArray();
  let lastDestroyed: number[] = [];

  /* --- DrawScreen: the random draws of the original, in its order --- */
  if (!(obj >= Con && obj <= Gate)) {
    // DrawStars: 100 random star positions (not drawn here; the draws are kept so the
    // battle that follows sees the same random sequence).
    for (let i = 1; i <= 100; i++) rnd(1, 720);
  }
  let entry = '';
  switch (rnd(1, 3)) {
    case 1: entry = 'Fleet entering real space...'; break;
    case 2: entry = 'Fleet now coming out of hyperspace...'; break;
    case 3: entry = 'Fleet in combat status...'; break;
  }

  /* --- legality of manoeuvres (GroupMove) --- */
  const canAdvance = (g: GroupRecord): boolean =>
    (g.pos !== Grnd && (combatData.dTyp !== Flt || g.pos !== Orbit))
    && (g.pos !== SbOrb || g.typ === fgt || g.typ === trn || g.typ === jtn);
  const canRetreat = (g: GroupRecord): boolean => !((g.pos === Grnd && g.typ !== fgt) || g.pos === DpSpc);

  /** Which enemy numbers the original's enemy window showed (UpdateEnemyWindow). */
  const enemyShown = (p: ShellPos, t: AttackTypes): boolean => {
    if (t >= fgt && t <= trn) return true;
    if (t === GDM || t === ion || t === LAM) return p === SbOrb;
    if (t === def) return p === Orbit;
    if (t === men || t === nnj) return p === Grnd;
    return false;
  };

  /* --- elements --- */
  const ladderEl = h('ol', { class: 'att-ladder', 'aria-label': 'The shells, from Deep space down to the ' + (againstFleet ? 'enemy fleet' : 'Ground') });
  const groupsEl = h('div', { class: 'att-groups' });
  const bulkEl = h('div', { class: 'nx-actions att-bulk', role: 'group', 'aria-label': 'Orders for all groups' });
  const lastEl = h('div', { class: 'att-last' });
  const logEl = h('div', { class: 'att-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Battle log', tabIndex: 0 });
  const roundEl = h('strong', { class: 'att-round-no' });
  const statusEl = h('span', { class: 'att-foot-status', role: 'status' });
  const footBtns = h('div', { class: 'att-foot-btns' });
  const foot = stickyFoot(h('div', { class: 'att-foot-info' }, roundEl, statusEl), footBtns);
  foot.classList.add('att-foot');

  const body = h('div', { class: 'att att-battle-body' },
    h('details', { class: 'nx-details att-explain' },
      h('summary', null, 'How a battle works'),
      h('p', null, explainer(againstFleet))),
    h('div', { class: 'att-grid' },
      h('section', { class: 'att-col-zone', 'aria-label': 'Battle zone' },
        section('Battle zone'), ladderEl),
      h('section', { class: 'att-col-groups', 'aria-label': 'Your groups' },
        section('Your groups'), bulkEl, groupsEl),
      h('section', { class: 'att-col-after', 'aria-label': 'Last round and battle log' },
        section('Last round'), lastEl,
        h('details', { class: 'nx-details att-logbox', open: true }, h('summary', null, 'Battle log'), logEl))),
    foot);

  /** AttReport (lines accumulate; AttReport('') only cleared the line and is dropped). */
  const attReport = (line: string, cls = ''): void => {
    logEl.appendChild(h('p', { class: cls }, line));
    logEl.scrollTop = logEl.scrollHeight;
  };

  /** "120 jumpships", or for transports "40 jumptransports carrying 4,000 legions". */
  const groupWords = (g: GroupRecord): string =>
    qty(g.num, g.typ) + (isTransport(g.typ) ? (g.gat > 0 ? ' carrying ' + qty(g.gat, g.gatTyp) : ', empty') : '');

  const alive = (i: number): boolean => gp[i].sta !== GDst;
  const movers = (): number => {
    let n = 0;
    for (let i = 1; i <= noOfGroups; i++) if (alive(i) && orders[i] !== 'S') n++;
    return n;
  };

  /* --- the ladder --- */
  const renderLadder = (): void => {
    clear(ladderEl);
    const lastShell = againstFleet ? Orbit : Grnd;
    for (let p: ShellPos = DpSpc; p <= lastShell; p++) {
      const mine = h('div', { class: 'att-chips' });
      for (let i = 1; i <= noOfGroups; i++) {
        const g = gp[i];
        if (alive(i) && g.pos === p) {
          const moving = !endBattle && orders[i] !== 'S';
          mine.appendChild(h('span', { class: 'att-chip own' },
            h('b', { title: 'Group ' + i }, String(i)),
            ' ' + qty(g.num, g.typ),
            isTransport(g.typ) && g.gat > 0 ? h('small', null, ' + ' + qty(g.gat, g.gatTyp)) : null,
            moving ? h('em', { title: orders[i] === 'A' ? 'Ordered to advance' : 'Ordered to fall back' },
              orders[i] === 'A' ? ' ↓' : ' ↑', h('span', { class: 'att-sr' }, orders[i] === 'A' ? ' advancing' : ' falling back')) : null));
        }
      }

      const foe = h('div', { class: 'att-chips' });
      for (let t = LAM; t <= nnj; t++) {
        if (enemyShown(p, t) && en[p][t] > 0) foe.appendChild(h('span', { class: 'att-chip foe' }, qty(en[p][t], t)));
      }

      const note = obj >= Con && obj <= Gate ? RangeNote[p] : '';
      ladderEl.appendChild(h('li', { class: 'att-rung' },
        h('div', { class: 'att-rung-head' }, h('strong', null, ShellName[p]), h('span', { class: 'att-abbr' }, PosN[p]),
          !mine.firstChild && !foe.firstChild ? h('span', { class: 'att-none' }, '· empty') : null),
        mine.firstChild ? h('div', { class: 'att-rung-row' }, h('span', { class: 'att-side' }, 'You'), mine) : null,
        foe.firstChild ? h('div', { class: 'att-rung-row' }, h('span', { class: 'att-side foe' }, 'Enemy'), foe) : null,
        note ? h('p', { class: 'att-rung-hint' }, note) : null));
    }
    ladderEl.appendChild(h('li', { class: 'att-rung-target' }, h('span', { 'aria-hidden': 'true' }, '▼ '), targetName));
  };

  /* --- hints (read-only; nothing here changes the battle) --- */
  /** What this group's fire will do from where it is, as far as the screen's own numbers tell. */
  const targetHint = (g: GroupRecord): { text: string; warn: boolean } => {
    if (g.trg === NoRes) {
      return { text: 'Holding fire.' + (g.typ === hkr && g.flg === false ? ' Stays cloaked.' : ''), warn: false };
    }
    const where = inShell(g.pos);
    if (!inRangeOfDefense(g.typ, g.trg, g.pos)) {
      let why: string;
      if (g.trg === def) why = 'Defense satellites can only be hit from Orbit';
      else if (g.trg === ion && g.typ === fgt && g.pos === SbOrb) why = 'Fighters cannot hurt ion cannons';
      else if (g.trg === men || g.trg === nnj) why = 'Ground troops can only be fought on the Ground';
      else why = cap(Plain[g.trg]) + ' can only be hit from Sub-orbit';
      return { text: 'Out of range: ' + why + ' — this fire will do nothing from ' + (g.pos === Grnd ? 'the Ground' : ShellName[g.pos]) + '.', warn: true };
    }
    const n = en[g.pos][g.trg];
    if (n === 0) return { text: 'No enemy ' + Plain[g.trg] + ' ' + where + ' — this fire will hit nothing.', warn: true };
    return { text: 'Will fire at the ' + qty(n, g.trg) + ' ' + where + '.', warn: false };
  };

  /** What an order will do, in a sentence. */
  const moveHint = (i: number): string => {
    const g = gp[i];
    const adv = canAdvance(g);
    const ret = canRetreat(g);
    if (orders[i] === 'A' && adv) {
      if (g.pos + 1 === Grnd && isTransport(g.typ)) {
        return g.gat > 0
          ? 'After this round it lands: its ' + qty(g.gat, g.gatTyp) + ' fight on the Ground from then on.'
          : 'After this round it lands — but it carries no troops.';
      }
      return 'Fights ' + inShell(g.pos) + ' this round, then moves down to ' + ShellName[g.pos + 1] + '.';
    }
    if (orders[i] === 'R' && ret) return 'Fights ' + inShell(g.pos) + ' this round, then pulls back to ' + ShellName[g.pos - 1] + '.';
    if (!adv && !ret) return 'Troops on the ground cannot be moved; they fight here until the battle ends.';
    if (!adv) {
      if (againstFleet && g.pos === Orbit) return 'Orbit is as far in as a battle between fleets goes.';
      if (g.pos === SbOrb) return 'Only fighters and transports can go down to the Ground.';
      return 'Already on the Ground.';
    }
    return 'Stays ' + inShell(g.pos) + '.';
  };

  /* --- the group cards --- */
  let afterOrderChange: (() => void)[] = [];

  const renderGroups = (): void => {
    clear(groupsEl);
    afterOrderChange = [];
    for (let i = 1; i <= noOfGroups; i++) {
      const g = gp[i];
      const dead = g.sta === GDst;
      const landed = g.typ === men || g.typ === nnj;
      const cloaked = !dead && g.typ === hkr && g.flg === false;

      const head = h('div', { class: 'att-g-head' },
        h('span', { class: 'att-g-no', 'aria-hidden': 'true' }, String(i)),
        h('div', { class: 'att-g-title' },
          h('h3', null, h('span', { class: 'att-sr' }, 'Group ' + i + ': '),
            dead ? cap(Plain[g.typ]) : cap(groupWords(g)),
            TypN[g.typ] ? h('span', { class: 'att-abbr' }, ' ' + TypN[g.typ]) : null),
          h('p', { class: 'nx-sub' },
            dead ? 'Destroyed.'
              : cap(inShell(g.pos))
                + (landed ? ' — landed troops' : '')
                + (cloaked ? ' — cloaked: the enemy ignores it while it holds its fire' : ''))),
        dead ? h('span', { class: 'att-badge bad' }, '✕ Destroyed') : cloaked ? h('span', { class: 'att-badge' }, 'Cloaked') : null);

      if (dead || endBattle) {
        groupsEl.appendChild(h('div', { class: 'nx-card att-g' + (dead ? ' dead' : '') }, head));
        continue;
      }

      /* target (GroupTarget) */
      const hintEl = h('p', { class: 'att-hint' });
      const paintHint = (): void => {
        const t = targetHint(g);
        hintEl.textContent = (t.warn ? '⚠ ' : '') + t.text;
        hintEl.classList.toggle('warn', t.warn);
      };
      const sel = h('select', {
        class: 'att-select', id: 'att-trg-' + i,
        onchange: () => {
          g.trg = Number(sel.value); // GroupTarget
          paintHint();
          renderFoot();
        },
      });
      const opt = (t: AttackTypes): HTMLOptionElement => h('option', { value: String(t), selected: t === g.trg },
        cap(Plain[t]) + (enemyShown(g.pos, t) && en[g.pos][t] > 0 ? ' · ' + fmt(en[g.pos][t]) + ' here' : '') + ' (' + ATSymb[t] + ')');
      sel.appendChild(h('option', { value: String(NoRes), selected: g.trg === NoRes }, 'Hold fire (' + ATSymb[NoRes] + ')'));
      const ships = h('optgroup', { label: 'Enemy ships' });
      for (let t = fgt; t <= trn; t++) ships.appendChild(opt(t));
      const defenses = h('optgroup', { label: 'Defenses' });
      for (const t of [def, GDM, ion, LAM]) defenses.appendChild(opt(t));
      const troops = h('optgroup', { label: 'Ground troops' });
      for (const t of [men, nnj]) troops.appendChild(opt(t));
      sel.appendChild(ships);
      sel.appendChild(defenses);
      sel.appendChild(troops);
      paintHint();

      /* move (GroupMove): only the legal orders are offered */
      const adv = canAdvance(g);
      const ret = canRetreat(g);
      const moveNote = h('p', { class: 'att-hint' });
      let moveEl: HTMLElement;
      if (adv || ret) {
        const seg = h('div', { class: 'att-seg', role: 'group', 'aria-label': 'Move order of group ' + i });
        const btns: { v: MoveOrder; el: HTMLButtonElement }[] = [];
        const add = (v: MoveOrder, label: string, sub: string): void => {
          const b = h('button', {
            type: 'button',
            onclick: () => {
              orders[i] = v;
              ordersChanged();
            },
          }, h('span', null, label), sub ? h('small', null, sub) : null);
          btns.push({ v, el: b });
          seg.appendChild(b);
        };
        add('S', 'Hold', 'stay here');
        if (adv) add('A', 'Advance', '↓ ' + ShellName[g.pos + 1]);
        if (ret) add('R', 'Fall back', '↑ ' + ShellName[g.pos - 1]);
        afterOrderChange.push(() => {
          for (const b of btns) {
            b.el.classList.toggle('on', orders[i] === b.v);
            b.el.setAttribute('aria-pressed', String(orders[i] === b.v));
          }
          moveNote.textContent = moveHint(i);
        });
        moveEl = seg;
      } else {
        moveEl = h('div', { class: 'att-nomove' }, 'Cannot move');
        moveNote.textContent = moveHint(i);
      }

      groupsEl.appendChild(h('div', { class: 'nx-card att-g' },
        head,
        h('label', { class: 'att-field', for: 'att-trg-' + i }, h('span', null, 'Fire at'), sel),
        hintEl,
        h('div', { class: 'att-field att-field-move' }, h('span', { 'aria-hidden': 'true' }, 'Move'), moveEl),
        moveNote));
    }

    /* orders for every group at once */
    clear(bulkEl);
    if (!endBattle) {
      let canAny = false;
      for (let i = 1; i <= noOfGroups; i++) if (alive(i) && canAdvance(gp[i])) canAny = true;
      bulkEl.appendChild(h('button', {
        type: 'button', class: 'nx-act', disabled: !canAny,
        title: 'Order every group that can advance to move one shell down',
        onclick: () => {
          for (let i = 1; i <= noOfGroups; i++) if (alive(i) && canAdvance(gp[i])) orders[i] = 'A';
          ordersChanged();
        },
      }, '↓ All advance'));
      bulkEl.appendChild(h('button', {
        type: 'button', class: 'nx-act',
        title: 'Every group stays where it is',
        onclick: () => {
          orders.fill('S');
          ordersChanged();
        },
      }, 'All hold'));
    }
    for (const f of afterOrderChange) f();
  };

  /* --- last round (AttackDetails) --- */
  /** The original's table had a column per group; here a row per group that lost ships, a column per enemy weapon. */
  const detailsTable = (): HTMLElement => {
    const cols: AttackTypes[] = [];
    for (let t = LAM; t <= nnj; t++) if (details[t][0] !== 0) cols.push(t);
    const head = h('tr', null, h('th', { scope: 'col' }, 'Ships lost to'));
    for (const t of cols) head.appendChild(h('th', { class: 'num', scope: 'col' }, cap(Plain[t])));
    const tbl = h('table', { class: 'grid' }, head);
    for (let i = 1; i <= noOfGroups; i++) {
      if (!cols.some((t) => details[t][i] > 0)) continue;
      const tr = h('tr', null, h('th', { scope: 'row' }, 'Group ' + i));
      for (const t of cols) tr.appendChild(h('td', { class: 'num' }, details[t][i] ? fmt(details[t][i]) : '–'));
      tbl.appendChild(tr);
    }
    return h('div', { class: 'att-scroll' }, tbl);
  };

  const sideLine = (label: string, parts: string[], tone: string): HTMLElement =>
    h('p', { class: 'att-side-line' }, h('span', { class: 'att-side ' + tone }, label),
      parts.length ? andList(parts) + '.' : 'nothing.');

  const roundSentence = (): string =>
    'You lost ' + (qtyList(lastLost).length ? andList(qtyList(lastLost)) : 'nothing')
    + '; the enemy lost ' + (qtyList(lastKilled).length ? andList(qtyList(lastKilled)) : 'nothing') + '.';

  const renderLast = (): void => {
    clear(lastEl);
    if (roundNo === 0) {
      lastEl.appendChild(h('p', { class: 'att-none' },
        'No shots fired yet. Give your groups targets and orders, then press Engage to fight the first round.'));
      return;
    }
    let anyDetail = false;
    for (let t = LAM; t <= nnj; t++) if (details[t][0] !== 0) anyDetail = true;
    const det = anyDetail ? h('details', { class: 'nx-details att-details' },
      h('summary', null, 'Details: what destroyed your ships'), detailsTable()) : null;
    lastEl.appendChild(card(
      h('p', { class: 'att-last-title' }, 'Round ' + roundNo),
      sideLine('You lost', qtyList(lastLost), ''),
      sideLine('Enemy lost', qtyList(lastKilled), 'foe'),
      lastDestroyed.length
        ? h('p', { class: 'att-side-line warn' }, '✕ Group' + (lastDestroyed.length > 1 ? 's ' : ' ') + andList(lastDestroyed.map(String))
          + (lastDestroyed.length > 1 ? ' were' : ' was') + ' destroyed.')
        : null,
      roundNo > 1 ? h('p', { class: 'att-total' },
        'Whole battle so far — you: ' + (qtyList(casualties).join(', ') || 'no losses')
        + '. Enemy: ' + (qtyList(killed).join(', ') || 'no losses') + '.') : null,
      det));
  };

  /* --- footer --- */
  const handle = openDialogHandle<true>({
    title,
    body,
    width: 'min(98vw, 64rem)',
    class: 'att-battle',
    cancelable: false,
    buttons: [],
    onKey: (ev) => {
      const k = ev.key.toLowerCase();
      if (endBattle) return k === ' ' ? true : undefined;
      if (k === 'e') doEngage();
      else if (k === 'r') void doRetreat();
      return undefined;
    },
  });

  const engageBtn = h('button', { type: 'button', class: 'btn primary att-engage', title: 'Fight one round (E)', onclick: () => doEngage() }, 'Engage');
  const retreatBtn = h('button', { type: 'button', class: 'btn', title: 'Break off the attack (R)', onclick: () => void doRetreat() }, 'Retreat');

  /** A world never surrenders while the attacker has neither transports nor landed troops (EnemySurrenders). */
  const cannotConquer = (): boolean => {
    if (againstFleet) return false;
    for (let i = 1; i <= noOfGroups; i++) {
      const t = gp[i].typ;
      if (alive(i) && gp[i].num > 0 && (t === men || t === nnj || t === trn || t === jtn)) return false;
    }
    return true;
  };

  const noneFiring = (): boolean => {
    for (let i = 1; i <= noOfGroups; i++) if (alive(i) && gp[i].trg !== NoRes) return false;
    return true;
  };

  const renderFoot = (): void => {
    if (endBattle) {
      const tone = result === DefConqueredART ? 'good' : result === AttDestroyedART ? 'bad' : 'warn';
      roundEl.textContent = result === DefConqueredART ? '✓ The enemy has surrendered'
        : result === AttDestroyedART ? '✕ All groups destroyed' : '↩ Retreated';
      roundEl.className = 'att-round-no ' + tone;
      statusEl.textContent = 'Battle over after ' + roundNo + ' round' + (roundNo === 1 ? '' : 's') + '.';
      statusEl.classList.remove('warn');
      if (!footBtns.querySelector('.att-continue')) {
        clear(footBtns);
        const btn = h('button', { type: 'button', class: 'btn primary att-continue', onclick: () => handle.close(true) }, 'See the result');
        footBtns.appendChild(btn);
        btn.focus();
      }
      return;
    }
    roundEl.textContent = 'Round ' + (roundNo + 1);
    const n = movers();
    if (cannotConquer()) {
      statusEl.textContent = '⚠ No transports or troops left: this world cannot be taken now. Consider retreating.';
      statusEl.classList.add('warn');
    } else if (noneFiring()) {
      statusEl.textContent = '⚠ Every group is holding fire. Choose targets (“Fire at”) or nobody will shoot.';
      statusEl.classList.add('warn');
    } else {
      statusEl.textContent = n > 0 ? n + ' group' + (n === 1 ? '' : 's') + ' will move after firing.'
        : roundNo > 0 ? 'Last round: ' + roundSentence().replace(/^Y/, 'y') : 'All groups hold position.';
      statusEl.classList.remove('warn');
    }
    if (!engageBtn.isConnected) {
      footBtns.appendChild(retreatBtn);
      footBtns.appendChild(engageBtn);
    }
  };

  function ordersChanged(): void {
    for (const f of afterOrderChange) f();
    renderLadder();
    renderFoot();
  }

  const renderAll = (): void => {
    renderLadder();
    renderGroups();
    renderLast();
    renderFoot();
  };

  /** Pascal GroupEngage. */
  const groupEngage = (): void => {
    roundNo++;
    attReport('Round ' + roundNo, 'att-round');
    const lostBefore = casualties.slice();
    const killedBefore = killed.slice();
    lastDestroyed = [];
    details = newDetailArray();
    for (let p: ShellPos = DpSpc; p <= Grnd; p++) {
      const groupsDestroyed = battle(noOfGroups, gp, en, p, combatData, details, casualties, killed);
      // GroupsDestroyedSFX
      for (let i = 1; i <= MaxNoOfGroups; i++) {
        if (groupsDestroyed.has(i)) {
          lastDestroyed.push(i);
          attReport('Group ' + i + ' destroyed.');
        }
      }
    }
    advanceGroups(noOfGroups, gp);

    lastLost = casualties.map((v, t) => v - lostBefore[t]);
    lastKilled = killed.map((v, t) => v - killedBefore[t]);
    attReport(roundSentence(), 'att-sum');

    if (allGroupsDestroyed(noOfGroups, gp)) {
      attReport('ALL GROUPS DESTROYED', 'att-big');
      endBattle = true;
      result = AttDestroyedART;
    } else if (result !== AttRetreatsART) {
      if (enemySurrenders(noOfGroups, gp, en, casualties, killed, combatData)) {
        attReport('THE ENEMY HAS SURRENDERED', 'att-big');
        endBattle = true;
        result = DefConqueredART;
      }
    }
    orders.fill('S');
  };

  /** After a round: show what happened (the ladder and the summary are at the top of the sheet). */
  const showOutcome = (): void => {
    const scroller = body.parentElement;
    if (scroller) scroller.scrollTop = 0;
    const logBox = logEl.parentElement as HTMLDetailsElement | null;
    if (logBox?.open) logEl.scrollTop = logEl.scrollHeight;
  };

  /** 'E' (no manoeuvre ordered) or 'M' + "Maneuver: Y" (GroupMove, then GroupEngage). */
  function doEngage(): void {
    if (busy || endBattle) return;
    busy = true;
    try {
      // GroupMove: only groups that can move were asked; 'S' sets GReady.
      for (let i = 1; i <= noOfGroups; i++) {
        const g = gp[i];
        if (g.sta !== GDst) {
          const adv = canAdvance(g);
          const ret = canRetreat(g);
          if (adv || ret) {
            if (orders[i] === 'A' && adv) g.sta = GAdvc;
            else if (orders[i] === 'R' && ret) g.sta = GRtrt;
            else g.sta = GReady;
          }
        }
      }
      groupEngage();
    } finally {
      busy = false;
      renderAll();
      showOutcome();
      if (!endBattle) engageBtn.focus();
    }
  }

  /** Pascal GroupRetreat. */
  async function doRetreat(): Promise<void> {
    if (busy || endBattle) return;
    busy = true;
    let fought = false;
    try {
      if (await yesNo('Retreat',
        ['Are you sure?', 'The attack is broken off after one last exchange of fire, and the fleet stays in this sector.'],
        false, 'Yes, retreat', 'No, fight on')) {
        attReport('ALL GROUPS RETREATING', 'att-big');
        result = AttRetreatsART;
        groupEngage();
        endBattle = true;
        fought = true;
      }
    } finally {
      busy = false;
      renderAll();
      if (fought) showOutcome();
    }
  }

  attReport(entry);
  renderAll();
  engageBtn.focus();
  await handle.promise;
  return { result, casualties, killed };
}

/* ----------------------------------------------------------------- CleanUp */

/** Pascal BattleLost: the adviser's comment on a lost battle. */
function battleLost(target: IDNumber): string[] {
  const player = G.player;

  const message1 = (): string[] => {
    const lines = [
      'I\'m sorry, ' + myLord(player) + ', the entire attack force has been destroyed. '
      + 'I hope I do not have to remind you about the repercussion that this '
      + 'loss will have.  Cetain factions within the Empire are already counting '
      + 'on fear to incite rebellion.',
    ];
    let maxRev = 0;
    let maxRevID: IDNumber = EmptyQuadrant;
    for (let i = 1; i <= G.noOfPlanets; i++) {
      if (G.setOfPlanetsOf[player].has(i)) {
        const objID = id(Pln, i);
        if (getRevIndex(objID) > maxRev) {
          maxRevID = objID;
          maxRev = getRevIndex(maxRevID);
        }
      }
    }
    const world = objectName(player, maxRevID, ShortFormat);
    if (maxRev > 20 && world !== '') {
      lines.push('Do not forget that ' + world + ' is quickly growing doubtful of the Empire\'s '
        + 'ability to defend itself.');
    }
    return lines;
  };

  const message2 = (): string[] => [
    myLord(player) + ', I\'m sorry to report that the entire attack force was lost '
    + 'in the battle.  At the risk of offending Your Highness, I would like to '
    + 'point out that an option to retreat was open at all times.  Although '
    + 'sacrifice is something that all your troops know, it is often best to '
    + 'allow them the luxury of living to fight another day.',
  ];

  const message4 = (): string[] => {
    const lines = [myLord(player) + ', the attack force has been totally destroyed by the enemy.'];
    switch (rnd(1, 3)) {
      case 1: lines.push('You must be careful, Your Highness, or greater battles will be lost.'); break;
      case 2: lines.push('Do not think that this defeat will go unnoticed in the Galaxy.'); break;
      case 3: lines.push('You must be careful, other star systems grow suspicious of your defenses.'); break;
    }
    return lines;
  };

  const message3 = (): string[] => {
    // PORT-GUARD: the original loops forever if no other empire is active.
    let other = false;
    for (let e = Empire1; e <= Empire8; e++) if (e !== player && empireActive(e)) other = true;
    if (!other) return message4();
    let e: number;
    do {
      e = rnd(Empire1, Empire8);
    } while (!(e !== player && empireActive(e)));
    return [
      myLord(player) + ', the entire attack force was destroyed in battle. '
      + 'Although I certainly do not question the orders and decision of Your '
      + 'Highness, I should like to mention that this defeat will not go '
      + 'unnoticed in the Galaxy.  Already ' + empireName(e) + ' is starting to '
      + 'believe that this Empire would not be an overly costly target.',
    ];
  };

  const emp = getStatus(target);
  if (emp === Indep) {
    const r = rnd(1, 12);
    if (r === 1) return message1();
    if (r === 2) return message2();
    return message4();
  }
  switch (rnd(1, 4)) {
    case 1: return message1();
    case 2: return message2();
    case 3: return message3();
    default: return message4();
  }
}

/** The proclamation used by EnemyConquered.Message1 and the auto attack's ResultMessage. */
function proclamation(target: IDNumber): string[] {
  const player = G.player;
  const empN = empireName(player);
  return [
    (empress(player)
      ? 'In the name of Her Imperial Majesty, Lady of ' + empN + ', I hereby declare '
      : 'In the name of His Imperial Majesty, Lord of ' + empN + ', I hereby declare ')
    + 'this ' + ObjName[target.objTyp] + ' to be under the sovereign jurisdiction of the '
    + empN + ' Empire.',
  ];
}

/**
 * The card that closes a battle: how it ended, the adviser's (original) words, the losses
 * of both sides by type and whatever was captured.
 */
async function resultCard(o: {
  title: string;
  tone: 'good' | 'bad' | 'warn';
  headline: string;
  sub: string;
  message: string[] | HTMLElement;
  lost: AttackArray;
  lostLabel?: string;
  enemyLost?: AttackArray;
  enemyNote?: string;
  gains?: (Node | null)[];
}): Promise<void> {
  const mark = o.tone === 'good' ? '✓' : o.tone === 'bad' ? '✕' : '↩';
  const gains = (o.gains ?? []).filter((n): n is Node => n !== null);
  const body = h('div', { class: 'att att-result' },
    h('div', { class: 'att-banner ' + o.tone },
      h('span', { class: 'att-banner-mark', 'aria-hidden': 'true' }, mark),
      h('div', null, h('strong', null, o.headline), h('span', null, o.sub))),
    o.message instanceof HTMLElement
      ? h('div', { class: 'att-advisor att-scroll' }, o.message)
      : o.message.length ? h('div', { class: 'att-advisor' }, o.message.map((l) => h('p', null, l))) : null,
    gains.length ? h('div', null, section('Captured'), card(...gains)) : null,
    section(o.lostLabel ?? 'Your losses'), card(lossGrid(o.lost)),
    o.enemyLost ? section('Enemy losses') : null,
    o.enemyLost ? card(lossGrid(o.enemyLost), o.enemyNote ? h('p', { class: 'att-note' }, o.enemyNote) : null) : null);
  await openDialog<true>({
    title: o.title,
    body,
    width: 'min(96vw, 36rem)',
    buttons: [{ label: 'Continue', kind: 'primary', action: () => true }],
    onKey: (ev) => (ev.key === ' ' ? true : undefined),
  });
}

/**
 * Pascal: PROCEDURE CleanUp(Result; FltID,Target; VAR Casualties,Killed) — applies the losses,
 * tells the player how it ended and resolves the attack.
 *
 * The original's separate windows (OldShipsFound, the ending message, EmpireConquestReport)
 * are shown together on one result card after ResolveAttack; AskToCapture is still asked
 * first, because its answer goes into ResolveAttack. Calls and random draws keep their order.
 */
async function cleanUp(
  ui: UIContext, result: AttackResultTypes, fltID: IDNumber, target: IDNumber,
  casualties: AttackArray, killed: AttackArray, hkSurprise: boolean,
): Promise<void> {
  const player = G.player;
  // PASCAL-BUG: Capture is an uninitialised local unless AskToCapture runs; false here.
  let capture = false;
  let message: string[] | HTMLElement = [];
  const targetName = objectName(player, target, LongFormat);
  const fleetName = objectName(player, fltID, LongFormat);
  const gains: (Node | null)[] = [];
  let surrendered: string[] = [];

  restoreCombatant(fltID, casualties);
  restoreCombatant(target, killed);

  switch (result) {
    case AttDestroyedART:
      message = battleLost(target);
      break;
    case AttRetreatsART:
      message = ['The attacking force has retreated, ' + myLord(player) + '.'];
      break;
    case DefConqueredART: {
      /* OldShipsFound */
      if (target.objTyp === Pln && getStatus(target) === Indep) {
        let oldShips = false;
        const found: string[] = [];
        const ships = getShips(target);
        const tech = getTech(target);
        for (let shI = fgt; shI <= trn; shI++) {
          if (!TechDev[tech].has(shI) && ships[shI] > 0) {
            found.push(qty(ships[shI], shI));
            oldShips = true;
          }
        }
        if (oldShips) {
          gains.push(h('p', null, myLord(player) + ', we have found the following ships in orbit: ' + andList(found) + '.'));
        }
      }

      /* EnemyConquered */
      if (target.objTyp === Flt) {
        const sh2 = getShips(target);
        if (!noShips(sh2)) {
          /* AskToCapture */
          const items = h('ul', { class: 'att-list' });
          for (let shpI = fgt; shpI <= trn; shpI++) {
            if (sh2[shpI] > 0) {
              items.appendChild(h('li', null, qty(sh2[shpI], shpI)));
              surrendered.push(qty(sh2[shpI], shpI));
            }
          }
          let plea = '';
          switch (rnd(1, 3)) {
            case 1:
              plea = 'The commander of the enemy fleet begs Your Majesty to spare his life.';
              break;
            case 2:
              plea = 'Message from enemy commander: "...' + myLord(player) + ', please allow me the honor '
                + 'of death in battle.  Destroy this fleet..."';
              break;
            case 3:
              plea = 'Death in space is the only honorable way for a vanquished enemy.';
              break;
          }
          const q = h('div', { class: 'att' },
            h('p', { class: 'att-intro' }, 'You have captured:'), items,
            h('div', { class: 'att-advisor' }, h('p', null, plea)),
            h('p', { class: 'att-intro' }, 'Do you wish to destroy the enemy fleet?'),
            h('p', { class: 'att-note' }, 'If you spare it, its ships and cargo join ' + fleetName + '.'));
          capture = !(await yesNo(targetName + ' has surrendered', q, false, 'Destroy it', 'Spare it and take the ships'));
        }
      }

      // ending message
      const bg = displayBackground(Indep, target, true);
      if (bg.found) message = pre(bg.lines);
      else if (getType(target) !== CapTyp) {
        switch (rnd(1, 3)) {
          case 1:
            message = proclamation(target);
            break;
          case 2: {
            const targetN = objectName(player, target, LongFormat);
            const fltN = objectName(player, fltID, LongFormat);
            message = [
              'Congratulations ' + myLord(player) + ', ' + fltN + ' has succeeded in its attack against '
              + targetN + '.  No doubt some of your enemies will in the future '
              + 'be more careful when challenging this empire.',
            ];
            break;
          }
          case 3:
            message = [
              'Congratulations on your victory, ' + myLord(player) + ', but remember that not '
              + 'all battles will be this easy.',
            ];
            break;
        }
      } else message = proclamation(target);
      break;
    }
    default:
      break;
  }

  // (display only) what the battle itself destroyed, before ResolveAttack adds a surrendered fleet's ships
  const killedInBattle = killed.slice();
  const fleetHadMore = result === AttDestroyedART && !noShips(getShips(fltID));

  const booty = resolveAttack(result, fltID, target, hkSurprise, capture, casualties, killed);
  ui.refresh();

  if (result === DefConqueredART) {
    if (target.objTyp === Flt) {
      if (surrendered.length) {
        gains.unshift(h('p', null, capture
          ? 'The surrendered ships have joined ' + fleetName + ': ' + andList(surrendered) + '.'
          : 'Nothing: the surrendered fleet (' + andList(surrendered) + ') was destroyed on your order.'));
      }
    } else {
      gains.unshift(h('p', null, h('strong', null, cap(targetName)), ' is now part of your empire.'));
    }
  }
  if (booty.size > 0) {
    /* EmpireConquestReport */
    const names = h('ul', { class: 'att-list' });
    for (let i = 1; i <= G.noOfPlanets; i++) {
      if (booty.has(i)) names.appendChild(h('li', null, objectName(player, id(Pln, i), LongFormat)));
    }
    gains.push(h('div', null, h('p', null, myLord(player) + ', the following worlds have joined our empire:'),
      h('div', { class: 'scroll-body' }, names)));
  }

  const enemyNote = killedInBattle[LAM] + killedInBattle[GDM] > 0 ? 'Missiles (LAMs, GDMs) count as lost once they are launched.' : '';
  if (result === DefConqueredART) {
    await resultCard({
      title: 'Attack', tone: 'good',
      headline: 'Victory', sub: cap(targetName) + ' has surrendered to ' + fleetName + '.',
      message, lost: casualties, enemyLost: killedInBattle, enemyNote, gains,
    });
  } else if (result === AttDestroyedART) {
    await resultCard({
      title: 'Attack', tone: 'bad',
      headline: 'Defeat', sub: fleetName + ' was destroyed attacking ' + targetName + '.',
      message, lost: casualties, enemyLost: killedInBattle, enemyNote,
      lostLabel: fleetHadMore ? 'Lost in the battle (the rest of the fleet was lost with it)' : 'Your losses',
    });
  } else if (result === AttRetreatsART) {
    await resultCard({
      title: 'Attack', tone: 'warn',
      headline: 'Retreated', sub: fleetName + ' broke off its attack on ' + targetName + '.',
      message, lost: casualties, enemyLost: killedInBattle, enemyNote,
    });
  }
}

/* ---------------------------------------------------------- AttackCommand */

/**
 * Pascal: PROCEDURE AttackCommand(FltID: IDNumber);
 *
 * fltID: must be a fleet, active, belonging to the player, with a target at its coordinates
 * (checked by game.ts).
 */
export async function attackCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = G.player;
  try {
    // A lone construction site or gate is destroyed without further questions, so the
    // target menu is kept there as the player's chance to back out (as in the original).
    const target = await getTarget(ui, fltID, 'Attack', (t) => t.objTyp === Con || t.objTyp === Gate, (t, emp) => {
      if (t.objTyp === Flt) return 'Fight ' + ownerWords(emp) + ' fleet in this sector, round by round.';
      if (t.objTyp === Con || t.objTyp === Gate) {
        return cap(ownerWords(emp)) + ' ' + ObjName[t.objTyp] + '. There is no battle: choosing it destroys it at once.';
      }
      return 'Fight for ' + ownerWords(emp) + ' ' + ObjName[t.objTyp] + ', round by round, and take it if it surrenders.';
    });
    if (target === null) return;

    const hkSurprise = forcesUnknown(fltID, target);

    if (target.objTyp === Pln || target.objTyp === Base || target.objTyp === Flt) {
      const fleetName = objectName(player, fltID, LongFormat);
      const targetName = objectName(player, target, LongFormat);
      const heading = fleetName + ' ready to attack ' + targetName + '.';

      let noOfGroups = 0;
      let gp: GroupArray = newGroupArray();
      for (;;) {
        // (display only) what the standard configuration would be; DefaultDistribution reads
        // the fleet and fills a scratch array, nothing else.
        const preview = newGroupArray();
        const previewN = defaultDistribution(fltID, preview);
        const previewList = h('ul', { class: 'att-list' });
        for (let i = 1; i <= previewN; i++) {
          const g = preview[i];
          previewList.appendChild(h('li', null, 'Group ' + i + ': ' + qty(g.num, g.typ)
            + (isTransport(g.typ) ? (g.gat > 0 ? ' carrying ' + qty(g.gat, g.gatTyp) : ', empty') : '')));
        }

        // 'Standard battle configuration (Y/n) ? ' — Esc aborts the attack.
        const ans = await chooseCard('Attack', heading, [
          {
            title: 'Standard configuration',
            desc: 'One group for each kind of ship; the transports carry as many troops as fit '
              + '(ninja legions if the fleet has any, otherwise legions).',
            extra: previewN > 0 ? previewList : null,
          },
          {
            title: 'Custom configuration…',
            desc: 'Split the fleet into up to ' + MaxNoOfGroups + ' groups yourself, for example to send ships in waves '
              + 'or to hold part of the fleet out of the fight.',
          },
        ]);
        if (ans === null) return;
        if (ans === 1) {
          const r = await getGroups(fltID, heading);
          if (r === null) continue;
          noOfGroups = r.noOfGp;
          gp = r.group;
        } else {
          gp = newGroupArray();
          noOfGroups = defaultDistribution(fltID, gp);
        }
        break;
      }

      if (noOfGroups > 0) {
        // entries above noOfGroups are never read by the engine, but keep them well-formed
        for (let i = noOfGroups + 1; i <= MaxNoOfGroups; i++) gp[i] = newGroupRecord();
        const combatData = calculateCombatData(player, fltID, target);
        const en = getEnemy(target);

        const out = await engage(target, fleetName + ' attacks ' + targetName, noOfGroups, gp, en, combatData);
        await cleanUp(ui, out.result, fltID, target, out.casualties, out.killed, hkSurprise);
      }
    } else if (target.objTyp === Con || target.objTyp === Gate) {
      /* TakeOverConOrGate */
      const nameStr = objectName(player, target, LongFormat);
      destroyConstructionOrGate(player, hkSurprise, target);
      ui.refresh();
      await notice([nameStr + ' has been destroyed.'], 'Attack');
    }
  } finally {
    ui.refresh();
    ui.message('');
    ui.error('');
  }
}

/* ------------------------------------------------------ AutoAttackCommand */

/** Pascal: PROCEDURE AutoAttackCommand(FltID: IDNumber); */
export async function autoAttackCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = G.player;
  try {
    const targetID = await getTarget(ui, fltID, 'Auto Attack', () => false, (t, emp) =>
      'Let the fleet commander attack ' + ownerWords(emp) + ' ' + (t.objTyp === Flt ? 'fleet' : ObjName[t.objTyp]) + ' on his own.');
    if (targetID === null) return;

    const fleetName = objectName(player, fltID, LongFormat);
    const targetName = objectName(player, targetID, LongFormat);
    const isBattle = targetID.objTyp === Pln || targetID.objTyp === Base || targetID.objTyp === Flt;

    // 'Give confirmation order (y/N) ? '
    const ans = await yesNo('Auto Attack',
      h('div', { class: 'att' },
        h('p', { class: 'att-intro' }, fleetName + ' ready to attack ' + targetName + '.'),
        isBattle ? card(
          h('p', { class: 'att-what' }, 'What will happen'),
          h('p', null, 'The fleet commander fights the whole battle at once, without further orders from you: '
            + 'standard configuration, his own choice of targets, advancing on his own. He may break off and retreat, '
            + 'and the fleet can be destroyed. You will see the result and the casualties afterwards.'),
          h('p', { class: 'att-note' }, 'To direct the battle round by round yourself, cancel and use Attack instead.')) : null,
        h('p', { class: 'att-intro' }, 'Give confirmation order?')),
      false, 'Yes, attack', 'No');
    if (!ans) return;

    if (isBattle) {
      const oldShips = getShips(fltID);
      const result = npeAttack(fltID, targetID, ConquerAIT, 0);
      const newShips = getShips(fltID);
      ui.refresh();

      /* ResultMessage */
      const lines: string[] = [];
      switch (result) {
        case AttDestroyedART:
          lines.push('I\'m sorry, ' + myLord(player) + ', the entire attack force has been destroyed.');
          switch (rnd(1, 2)) {
            case 1: lines.push('Perhaps if you had been there to direct the attack...'); break;
            case 2: lines.push('The fleet commander fought bravely and did not surrender.'); break;
          }
          break;
        case AttRetreatsART:
          lines.push('I\'m sorry, ' + myLord(player) + ', the fleet was forced to retreat.');
          break;
        case DefConqueredART:
          if (targetID.objTyp === Flt) lines.push('The enemy fleet has been destroyed, ' + myLord(player) + '.');
          else lines.push(...proclamation(targetID));
          break;
        default:
          break;
      }

      /* CasualtyReport (ships only, as in the original) */
      const lost = newAttackArray();
      for (let shpI = fgt; shpI <= trn; shpI++) lost[shpI] = greaterInt(0, oldShips[shpI] - newShips[shpI]);

      const won = result === DefConqueredART;
      const destroyed = result === AttDestroyedART;
      await resultCard({
        title: 'Auto Attack',
        tone: won ? 'good' : destroyed ? 'bad' : 'warn',
        headline: won ? 'Victory' : destroyed ? 'Defeat' : result === AttRetreatsART ? 'Retreated' : 'Battle over',
        sub: won
          ? (targetID.objTyp === Flt ? cap(targetName) + ' was destroyed by ' + fleetName + '.' : cap(targetName) + ' is now part of your empire.')
          : destroyed ? fleetName + ' was destroyed attacking ' + targetName + '.'
            : fleetName + ' broke off its attack on ' + targetName + '.',
        message: lines,
        lost,
        lostLabel: 'Casualties (ships)',
      });
    } else if (targetID.objTyp === Con || targetID.objTyp === Gate) {
      // PASCAL-BUG: the v2.0 auto attack only REPORTS the destruction of a construction site
      // or stargate; it never calls NPEAttack / DestroyConstructionOrGate, so the target
      // survives. Ported as is.
      await notice([targetName + ' has been destroyed.'], 'Auto Attack');
    }
  } finally {
    ui.refresh();
    ui.message('');
    ui.error('');
  }
}
