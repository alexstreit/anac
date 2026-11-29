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
 */
import './attack.css';
import { G } from '../../engine/state';
import {
  AttackTypes, CargoArray, IDNumber, ShellPos, ShipArray,
  Base, CapTyp, Con, DpSpc, Empire1, Empire8, EmptyQuadrant, Flt, Gate, Grnd, HiOrb, Indep,
  LAM, MaxNoOfFleets, NoRes, Orbit, Pln, SbOrb,
  def, fgt, GDM, hkr, id, ion, jtn, men, nnj, trn,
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
import { choose, notice, openDialog, openDialogHandle } from '../dialogs';
import { clear, h, pre } from '../dom';

/* ------------------------------------------------------------------ tables */

/** ATSymb: array[AttackTypes] of Char = '-LDGIFHJTPSRMN' (index = AttackTypes ordinal). */
const ATSymb = '-LDGIFHJTPSRMN';

/** TypN: array[AttackTypes] of String8 (trailing blanks trimmed). */
const TypN: string[] = [
  '', '', '', '', '', 'fgt sq', 'hk', 'jmpshp', 'jmptrn', 'pentr', 'strshp', 'trnspt', 'GAT', 'ninja',
];

/** PosN: array[ShellPos] of String8. */
const PosN: string[] = ['DSp', 'Hi', 'Std', 'Sub', 'Sur'];

/** Full shell names (the enemy window's column header was Deep/High/Orbt/SubO/Grnd). */
const ShellName: string[] = ['Deep space', 'High orbit', 'Orbit', 'Sub-orbit', 'Ground'];

/**
 * The original's range rulers (DrawGrid), per shell:
 *   'Range to attack defenses:  ├ Def ┤  ├ Ion/GDM ┤'
 *   'Range of defenses:  ├── Defense Sat. ─┴ GDM ┤  ├ Ion ┤'
 */
const RangeNote: string[] = [
  '',
  'Range of defenses: Defense Sat.',
  'Range to attack defenses: Def. Range of defenses: Defense Sat., GDM.',
  'Range to attack defenses: Ion/GDM. Range of defenses: Ion.',
  '',
];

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
    buttons: [
      { label: yes, kind: defaultYes ? 'primary' : 'normal', key: 'y', action: () => true },
      { label: no, kind: defaultYes ? 'cancel' : 'primary', key: 'n', action: () => false },
    ],
  });
  return r === true;
}

/** Str(n:width). */
function padNum(n: number, width: number): string {
  return String(n).padStart(width, ' ');
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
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
): Promise<IDNumber | null> {
  const player = G.player;
  const fltN = objectName(player, fltID, LongFormat);
  const intro = fltN + ' awaiting targetting instructions, ' + myLord(player) + '.';

  const targetXY = getCoord(fltID);
  const potentialTarget: IDNumber[] = [];
  const menu: string[] = [];
  const addTarget = (target: IDNumber, emp: number): void => {
    potentialTarget.push(target);
    menu.push(objectName(player, target, LongFormat) + '  (' + empireName(emp) + ')');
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

  const choice = await choose(title, menu, { intro: [intro], width: 'min(94vw, 34rem)' });
  return choice === null ? null : potentialTarget[choice];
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
  for (let i = 1; i <= noOfGroups; i++) gp[i].typ = fgt;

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

  const body = h('div', { class: 'att att-setup' });
  const render = (focusKey?: string): void => {
    clear(body);
    body.appendChild(para([heading, 'Fleet configuration:']));

    // ships and troops not yet assigned to a group (the original's top line)
    const poolHead = h('tr');
    const poolRow = h('tr');
    for (let t = fgt; t <= nnj; t++) {
      poolHead.appendChild(h('th', { class: 'num', scope: 'col' }, t === nnj ? 'ninja legions' : ThingNames[t]));
      poolRow.appendChild(h('td', { class: 'num' }, t <= trn ? sh[t] : cr[t]));
    }
    body.appendChild(h('h4', null, 'Not yet assigned'));
    body.appendChild(h('div', { class: 'att-scroll' }, h('table', { class: 'grid' }, poolHead, poolRow)));

    const tbl = h('table', { class: 'grid' },
      h('tr', null,
        h('th', { scope: 'col' }, 'Group'), h('th', { scope: 'col' }, 'Type'),
        h('th', { scope: 'col' }, 'Ships'), h('th', { scope: 'col' }, ''),
        h('th', { scope: 'col' }, 'Troops carried'), h('th', { scope: 'col' }, '')));
    for (let cg = 1; cg <= noOfGroups; cg++) {
      const g = gp[cg];
      const sel = h('select', {
        'aria-label': 'Type of group ' + cg,
        dataset: { key: 't' + cg },
        onchange: () => {
          loadShips(cg, Number(sel.value), 0);
          render('t' + cg);
        },
      });
      for (let t = fgt; t <= trn; t++) {
        sel.appendChild(h('option', { value: String(t), selected: t === g.typ }, ThingNames[t] + ' (' + sh[t] + ' free)'));
      }
      const num = h('input', {
        type: 'number', class: 'num-input', min: '0', max: String(g.num + sh[g.typ]), value: String(g.num),
        'aria-label': 'Ships in group ' + cg,
        dataset: { key: 'n' + cg },
      });
      const commit = (): void => {
        const want = Math.trunc(Number(num.value));
        // "Add how many to this group": the difference is what the original's + / - entry transferred
        if (num.value.trim() !== '' && Number.isFinite(want) && want - g.num !== 0) loadShips(cg, g.typ, want - g.num);
        render('n' + cg);
      };
      num.addEventListener('change', commit);
      num.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        }
      });
      const isTrn = g.typ === trn || g.typ === jtn;
      tbl.appendChild(h('tr', null,
        h('td', { class: 'num' }, cg + ':'),
        h('td', null, sel),
        h('td', null, num),
        h('td', null, h('button', {
          type: 'button', class: 'btn', dataset: { key: 'a' + cg },
          title: 'Put every unassigned ship of this type in this group',
          onclick: () => {
            loadShips(cg, g.typ, sh[g.typ]);
            render('a' + cg);
          },
        }, 'All')),
        h('td', null, g.gat > 0 ? '(' + g.gat + ' ' + ThingNames[g.gatTyp] + ')' : ''),
        h('td', null, h('span', { class: 'actions' },
          h('button', {
            type: 'button', class: 'btn', disabled: !isTrn, dataset: { key: 'm' + cg },
            onclick: () => {
              loadTransports(cg, men);
              render('m' + cg);
            },
          }, 'Load men'),
          h('button', {
            type: 'button', class: 'btn', disabled: !isTrn, dataset: { key: 'j' + cg },
            onclick: () => {
              loadTransports(cg, nnj);
              render('j' + cg);
            },
          }, 'Load ninja'))),
      ));
    }
    body.appendChild(h('h4', null, 'Groups'));
    body.appendChild(h('div', { class: 'att-scroll' }, tbl));
    body.appendChild(h('p', { class: 'att-note' },
      'Changing the ships of a group unloads its troops. Transports left without troops are loaded '
      + 'automatically (legions first) when the attack begins. Empty groups are ignored.'));
    if (focusKey) body.querySelector<HTMLElement>('[data-key="' + focusKey + '"]')?.focus();
  };
  render();

  const go = await openDialog<boolean>({
    title: 'Attack',
    body,
    width: 'min(96vw, 52rem)',
    buttons: [
      { label: 'Begin attack', kind: 'primary', action: () => true },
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
 * Pascal: DrawScreen + Engage + EraseScreen.
 *
 * One dialog for the whole battle. The original's menu maps as follows:
 *   <E>ngage        → "Engage" with no manoeuvre ordered
 *   <M>ove          → the Move column (Stay/Advance/Retreat per group, same legality rules);
 *                     "Maneuver and engage" replaces the "Maneuver (y/N)" confirmation
 *   <T>arget        → the Target column (takes effect at once, costs no round)
 *   <G>roup status  → the group table (always visible)
 *   <D>etails       → "Engage results" table of the last round (always visible)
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
  const targetName = objectName(player, target, LongFormat);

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

  /* --- elements --- */
  const shellsEl = h('div', { class: 'att-shells' });
  const groupsEl = h('div', { class: 'att-scroll' });
  const enemyEl = h('div', { class: 'att-scroll' });
  const detailsEl = h('div', { class: 'att-scroll' });
  const logEl = h('div', { class: 'att-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Battle log', tabIndex: 0 });
  const actionsEl = h('div', { class: 'actions' });
  const body = h('div', { class: 'att' },
    h('div', null, h('h4', null, 'Battle zone'), h('div', { class: 'att-scroll' }, shellsEl)),
    h('div', { class: 'att-cols' },
      h('div', null, h('h4', null, 'Your groups'), groupsEl),
      h('div', null, h('h4', null, 'Enemy forces'), enemyEl)),
    h('div', { class: 'att-cols' },
      h('div', null, h('h4', null, 'Battle log'), logEl),
      h('div', null, h('h4', null, 'Engage results: ships destroyed by enemy'), detailsEl)),
    actionsEl);

  /** AttReport (lines accumulate; AttReport('') only cleared the line and is dropped). */
  const attReport = (line: string, cls = ''): void => {
    logEl.appendChild(h('p', { class: cls }, line));
    logEl.scrollTop = logEl.scrollHeight;
  };

  const groupLabel = (i: number): string => {
    const g = gp[i];
    return i + ': ' + g.num + ' ' + TypN[g.typ] + ' (' + ATSymb[g.trg] + ')';
  };

  /** Group status text (GroupStatus): Dst / troops carried / Clk. */
  const statusText = (g: GroupRecord): string => {
    if (g.sta === GDst) return 'Dst (destroyed)';
    if (g.typ === hkr && g.flg === false) return 'Clk (cloaked)';
    return '';
  };

  let engageBtn: HTMLButtonElement | null = null;
  const anyOrder = (): boolean => {
    for (let i = 1; i <= noOfGroups; i++) if (gp[i].sta !== GDst && orders[i] !== 'S') return true;
    return false;
  };
  const updateEngageLabel = (): void => {
    if (engageBtn) engageBtn.textContent = anyOrder() ? 'Maneuver and engage (E)' : 'Engage (E)';
  };

  const renderShells = (): void => {
    clear(shellsEl);
    for (let p: ShellPos = DpSpc; p <= Grnd; p++) {
      const mine = h('ul', { 'aria-label': 'Your groups in ' + ShellName[p] });
      for (let i = 1; i <= noOfGroups; i++) {
        if (gp[i].sta !== GDst && gp[i].pos === p) mine.appendChild(h('li', { class: 'own' }, '► ' + groupLabel(i)));
      }
      if (!mine.firstChild) mine.appendChild(h('li', { class: 'dim' }, '—'));

      const foe = h('ul', { 'aria-label': 'Enemy forces in ' + ShellName[p] });
      for (let t = LAM; t <= nnj; t++) {
        if (enemyShown(p, t) && en[p][t] > 0) foe.appendChild(h('li', { class: 'bad' }, '◄ ' + en[p][t] + ' ' + ThingNames[t]));
      }
      if (!foe.firstChild) foe.appendChild(h('li', { class: 'dim' }, '—'));

      const note = obj >= Con && obj <= Gate ? RangeNote[p] : '';
      shellsEl.appendChild(h('section', { class: 'att-shell', 'aria-label': ShellName[p] },
        h('h5', null, ShellName[p], h('span', null, PosN[p])),
        note ? h('p', { class: 'att-range' }, note) : null,
        h('div', { class: 'att-side' }, 'Your groups'), mine,
        h('div', { class: 'att-side' }, 'Enemy'), foe));
    }
    shellsEl.appendChild(h('div', { class: 'att-target' }, targetName));
  };

  const renderGroups = (): void => {
    clear(groupsEl);
    const tbl = h('table', { class: 'grid' },
      h('tr', null,
        h('th', { class: 'num', scope: 'col' }, 'Group'), h('th', { class: 'num', scope: 'col' }, 'No.'),
        h('th', { scope: 'col' }, 'Type'), h('th', { scope: 'col' }, 'Troops'),
        h('th', { scope: 'col' }, 'Position'), h('th', { scope: 'col' }, 'Target'),
        h('th', { scope: 'col' }, 'Move'), h('th', { scope: 'col' }, 'Status')));
    for (let i = 1; i <= noOfGroups; i++) {
      const g = gp[i];
      const dead = g.sta === GDst;

      let targetCell: HTMLElement | string = ATSymb[g.trg];
      if (!dead && !endBattle) {
        const sel = h('select', {
          'aria-label': 'Target of group ' + i,
          onchange: () => {
            g.trg = Number(sel.value); // GroupTarget
            renderShells();
          },
        });
        for (let t = NoRes; t <= nnj; t++) {
          sel.appendChild(h('option', { value: String(t), selected: t === g.trg },
            ATSymb[t] + (t === NoRes ? '' : '  ' + ThingNames[t])));
        }
        targetCell = sel;
      }

      let moveCell: HTMLElement | string = '';
      if (!dead && !endBattle) {
        const adv = canAdvance(g);
        const ret = canRetreat(g);
        if (adv || ret) {
          const sel = h('select', {
            'aria-label': 'Move of group ' + i,
            onchange: () => {
              orders[i] = sel.value as MoveOrder;
              updateEngageLabel();
            },
          });
          sel.appendChild(h('option', { value: 'S', selected: orders[i] === 'S' }, 'Stay'));
          if (adv) sel.appendChild(h('option', { value: 'A', selected: orders[i] === 'A' }, 'Advance to ' + ShellName[g.pos + 1]));
          if (ret) sel.appendChild(h('option', { value: 'R', selected: orders[i] === 'R' }, 'Retreat to ' + ShellName[g.pos - 1]));
          moveCell = sel;
        } else moveCell = h('span', { class: 'dim' }, 'Stay');
      }

      tbl.appendChild(h('tr', { class: dead ? 'att-dead' : '' },
        h('td', { class: 'num' }, i + ':'),
        h('td', { class: 'num' }, g.num),
        h('td', null, TypN[g.typ], ' ', h('span', { class: 'dim' }, ThingNames[g.typ])),
        h('td', null, !dead && (g.typ === trn || g.typ === jtn) ? g.gat + ' ' + ThingNames[g.gatTyp] : ''),
        h('td', null, 'O:' + PosN[g.pos] + ' ', h('span', { class: 'dim' }, ShellName[g.pos])),
        h('td', null, targetCell),
        h('td', null, moveCell),
        h('td', null, statusText(g))));
    }
    groupsEl.appendChild(tbl);
  };

  /** Which enemy numbers the original's enemy window showed (UpdateEnemyWindow). */
  function enemyShown(p: ShellPos, t: AttackTypes): boolean {
    if (t >= fgt && t <= trn) return true;
    if (t === GDM || t === ion || t === LAM) return p === SbOrb;
    if (t === def) return p === Orbit;
    if (t === men || t === nnj) return p === Grnd;
    return false;
  }

  const renderEnemy = (): void => {
    clear(enemyEl);
    const head = h('tr', null, h('th', { scope: 'col' }, ''));
    const shortName = ['Deep', 'High', 'Orbt', 'SubO', 'Grnd'];
    for (let p = DpSpc; p <= Grnd; p++) head.appendChild(h('th', { class: 'num', scope: 'col', title: ShellName[p] }, shortName[p]));
    const tbl = h('table', { class: 'grid' }, head);
    const row = (t: AttackTypes): void => {
      const tr = h('tr', null, h('th', { scope: 'row' }, '<' + ATSymb[t] + '> ' + ThingNames[t]));
      for (let p = DpSpc; p <= Grnd; p++) tr.appendChild(h('td', { class: 'num' }, enemyShown(p, t) ? padNum(en[p][t], 4) : ''));
      tbl.appendChild(tr);
    };
    for (let t = fgt; t <= trn; t++) row(t);
    for (const t of [GDM, def, ion, men, nnj, LAM]) row(t);
    enemyEl.appendChild(tbl);
  };

  /** AttackDetails. */
  const renderDetails = (): void => {
    clear(detailsEl);
    const head = h('tr', null, h('th', { scope: 'col' }, 'Destroyed by'));
    for (let i = 1; i <= noOfGroups; i++) head.appendChild(h('th', { class: 'num', scope: 'col' }, 'Group ' + i));
    const tbl = h('table', { class: 'grid' }, head);
    let any = false;
    for (let t = LAM; t <= nnj; t++) {
      if (details[t][0] !== 0) {
        any = true;
        const tr = h('tr', null, h('th', { scope: 'row' }, ThingNames[t]));
        for (let i = 1; i <= noOfGroups; i++) tr.appendChild(h('td', { class: 'num' }, details[t][i]));
        tbl.appendChild(tr);
      }
    }
    detailsEl.appendChild(any ? tbl : h('p', { class: 'dim' }, roundNo === 0 ? 'No engagement yet.' : 'No losses in the last engagement.'));
  };

  const lossList = (a: AttackArray): string => {
    const parts: string[] = [];
    for (let t = LAM; t <= nnj; t++) if (a[t] > 0) parts.push(a[t] + ' ' + ThingNames[t]);
    return parts.length ? parts.join(', ') : 'none';
  };

  const handle = openDialogHandle<true>({
    title,
    body,
    width: 'min(98vw, 78rem)',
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

  const renderActions = (): void => {
    clear(actionsEl);
    if (endBattle) {
      actionsEl.appendChild(h('span', { class: 'dim' },
        'Casualties: ' + lossList(casualties) + '.  Enemy losses: ' + lossList(killed) + '.'));
      const btn = h('button', { type: 'button', class: 'btn primary', onclick: () => handle.close(true) }, 'Continue');
      actionsEl.appendChild(btn);
      btn.focus();
      return;
    }
    engageBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => doEngage() }, '');
    updateEngageLabel();
    actionsEl.appendChild(engageBtn);
    actionsEl.appendChild(h('button', { type: 'button', class: 'btn', onclick: () => void doRetreat() }, 'Retreat (R)'));
    engageBtn.focus();
  };

  const renderAll = (): void => {
    renderShells();
    renderGroups();
    renderEnemy();
    renderDetails();
    renderActions();
  };

  /** Pascal GroupEngage. */
  const groupEngage = (): void => {
    roundNo++;
    attReport('Round ' + roundNo, 'att-round');
    details = newDetailArray();
    for (let p: ShellPos = DpSpc; p <= Grnd; p++) {
      const groupsDestroyed = battle(noOfGroups, gp, en, p, combatData, details, casualties, killed);
      // GroupsDestroyedSFX
      for (let i = 1; i <= MaxNoOfGroups; i++) {
        if (groupsDestroyed.has(i)) attReport('Group ' + padNum(i, 2) + ' destroyed.');
      }
    }
    advanceGroups(noOfGroups, gp);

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
    }
  }

  /** Pascal GroupRetreat. */
  async function doRetreat(): Promise<void> {
    if (busy || endBattle) return;
    busy = true;
    try {
      if (await yesNo(title, ['Are you sure?'], false)) {
        attReport('ALL GROUPS RETREATING', 'att-big');
        result = AttRetreatsART;
        groupEngage();
        endBattle = true;
      }
    } finally {
      busy = false;
      renderAll();
    }
  }

  attReport(entry);
  renderAll();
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
 * Pascal: PROCEDURE CleanUp(Result; FltID,Target; VAR Casualties,Killed) — applies the losses,
 * tells the player how it ended and resolves the attack.
 */
async function cleanUp(
  ui: UIContext, result: AttackResultTypes, fltID: IDNumber, target: IDNumber,
  casualties: AttackArray, killed: AttackArray, hkSurprise: boolean,
): Promise<void> {
  const player = G.player;
  // PASCAL-BUG: Capture is an uninitialised local unless AskToCapture runs; false here.
  let capture = false;
  let message: string[] | HTMLElement = [];

  restoreCombatant(fltID, casualties);
  restoreCombatant(target, killed);
  ui.refresh();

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
            found.push(ships[shI] + ' ' + ThingNames[shI]);
            oldShips = true;
          }
        }
        if (oldShips) {
          await notice([myLord(player) + ', we have found the following ships in orbit: ', ...found], 'Attack');
        }
      }

      /* EnemyConquered */
      if (target.objTyp === Flt) {
        const sh2 = getShips(target);
        if (!noShips(sh2)) {
          /* AskToCapture */
          const lines = ['You have captured:'];
          for (let shpI = fgt; shpI <= trn; shpI++) {
            if (sh2[shpI] > 0) lines.push('  ' + sh2[shpI] + ' ' + ThingNames[shpI]);
          }
          switch (rnd(1, 3)) {
            case 1:
              lines.push('The commander of the enemy fleet begs Your Majesty to spare his life.');
              break;
            case 2:
              lines.push('Message from enemy commander: "...' + myLord(player) + ', please allow me the honor '
                + 'of death in battle.  Destroy this fleet..."');
              break;
            case 3:
              lines.push('Death in space is the only honorable way for a vanquished enemy.');
              break;
          }
          lines.push('Do you wish to destroy the enemy fleet?');
          capture = !(await yesNo('Attack', lines, false));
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

  const booty = resolveAttack(result, fltID, target, hkSurprise, capture, casualties, killed);
  ui.refresh();

  if (message instanceof HTMLElement || message.length > 0) await notice(message, 'Attack');

  if (booty.size > 0) {
    /* EmpireConquestReport */
    const intro = myLord(player) + ', the following worlds have joined our empire:';
    const names: string[] = [];
    for (let i = 1; i <= G.noOfPlanets; i++) {
      if (booty.has(i)) names.push(objectName(player, id(Pln, i), LongFormat));
    }
    await notice(h('div', null, para([intro]), h('div', { class: 'scroll-body' }, pre(names))), 'Attack');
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
    const target = await getTarget(ui, fltID, 'Attack', (t) => t.objTyp === Con || t.objTyp === Gate);
    if (target === null) return;

    const hkSurprise = forcesUnknown(fltID, target);

    if (target.objTyp === Pln || target.objTyp === Base || target.objTyp === Flt) {
      const fleetName = objectName(player, fltID, LongFormat);
      const targetName = objectName(player, target, LongFormat);
      const heading = fleetName + ' ready to attack ' + targetName + '.';

      let noOfGroups = 0;
      let gp: GroupArray = newGroupArray();
      for (;;) {
        // 'Standard battle configuration (Y/n) ? ' — Esc aborts the attack.
        const ans = await choose('Attack', ['Standard battle configuration', 'Custom battle configuration…'], {
          intro: [heading],
          width: 'min(94vw, 34rem)',
        });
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
    const targetID = await getTarget(ui, fltID, 'Auto Attack', () => false);
    if (targetID === null) return;

    const fleetName = objectName(player, fltID, LongFormat);
    const targetName = objectName(player, targetID, LongFormat);

    // 'Give confirmation order (y/N) ? '
    const ans = await yesNo('Auto Attack',
      [fleetName + ' ready to attack ' + targetName + '.', 'Give confirmation order?'], false);
    if (!ans) return;

    if (targetID.objTyp === Pln || targetID.objTyp === Base || targetID.objTyp === Flt) {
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

      /* CasualtyReport */
      const tbl = h('table', { class: 'grid' });
      for (let shpI = fgt; shpI <= trn; shpI++) {
        tbl.appendChild(h('tr', null,
          h('th', { scope: 'row' }, ThingNames[shpI]),
          h('td', { class: 'num' }, greaterInt(0, oldShips[shpI] - newShips[shpI]))));
      }
      await notice(h('div', { class: 'att' }, para(lines), h('h4', null, 'Casualties:'), h('div', { class: 'att-scroll' }, tbl)),
        'Auto Attack');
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
