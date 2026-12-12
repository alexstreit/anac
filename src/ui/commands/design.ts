/**
 * Empire and world "design" commands: LAM launch, ISSP, technology trade, liberate,
 * designate, terraform, send and read messages.
 *
 * Translated from DESIGN.PAS. The rules, random draws (every MyLord call draws once)
 * and texts are the original's; the text-mode menus and prompts are replaced by sheets
 * of cards.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import './design.css';
import { G } from '../../engine/state';
import {
  Empire, IDNumber, WorldTypes, WorldClass, TechnologyTypes, TechnologySet, EmpireSet, IndusTypes, ResourceTypes,
  id, loc, EmptyQuadrant, Limbo, Pln, Base, Flt,
  MaxNoOfFleets, MaxNoOfStarbases, Empire1, Empire8, Indep,
  LAM, ion, fgt, trn, tri, nnj, amb, ter, cmp,
  BioInd, CheInd, MinInd, SYGInd, SYTInd, SupInd, TriInd,
  AgrTyp, AmbTyp, BseTyp, BseSTyp, CapTyp, IndTyp, JmpTyp, JmpSTyp, MinTyp, NnjTyp, OutTyp,
  RawTyp, RawSTyp, StrTyp, StrSTyp, TrnTyp, TrnSTyp, RsrTyp, TerTyp, TriTyp,
  AmbCls, ArdCls, ArtCls, BarCls, DrtCls, GsGCls, IceCls, OcnCls, ParCls, PsnCls, UndCls, VlcCls,
} from '../../engine/types';
import { diff, inter, round } from '../../engine/int';
import { distance } from '../../engine/misc';
import {
  LongFormat, getDefns, putDefns, objectName, getCoord, getCoordName, known, scouted, getStatus,
  getISSP, setISSP, initializeISSP, getEmpireTechnology, setEmpireTechnology, empireActive,
  empireName, myLord, getFleets, setStatus, getCapital, getTech, getClass, getType, getBaseType,
  getEfficiency,
} from '../../engine/primintr';
import { designateWorld, terraformWorld } from '../../engine/intrface';
import { lamAttack } from '../../engine/attack';
import { addNews, NSellTech, GInd } from '../../engine/news';
import { sendMessage, getMessages, setMessageRead, MessageRecord } from '../../engine/mess';
import {
  ThingNames, TechnologyName, TypeName, IndusNames, PrincipalIndustry, MinTechForType, TechN,
  TechDev, TerraformPotentialClasses, MaxISSP, ISSP, TypeData, ThgAdj,
} from '../../engine/datacnst';
import { h, clear } from '../dom';
import { notice, openDialog, openDialogHandle } from '../dialogs';
import { card, section, stepperRow, stickyFoot, details } from '../next/kit';
import { empireColor } from '../next/nextmap';
import type { UIContext } from '../ctx';

/* ------------------------------------------------------------------ helpers */

/** `Line[1]:=UpCase(Line[1])` */
function upFirst(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}

function paragraphs(lines: string[]): HTMLElement {
  return h('div', { class: 'dlg-text' }, lines.map((l) => h('p', null, l)));
}

function sectors(n: number): string {
  return n === 0 ? 'in the same sector' : `${n} sector${n === 1 ? '' : 's'} away`;
}

/** "a, b and c" */
function listAnd(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/**
 * The original's "(y/N) ?" questions: anything but Y means no. No is the default
 * (focused) answer, so Enter declines as it did in the original. `lines` are the
 * adviser's words; `yes` says what the Yes button does.
 */
async function confirmNo(lines: string[], title: string, yes = 'Yes', no = 'No'): Promise<boolean> {
  const handle = openDialogHandle<boolean>({
    title,
    body: paragraphs(lines),
    class: 'danger',
    buttons: [
      { label: yes, key: 'y', action: () => true },
      { label: no, kind: 'cancel', key: 'n', action: () => false },
    ],
  });
  const btns = handle.window.querySelectorAll<HTMLButtonElement>('.dlg-buttons button');
  btns[btns.length - 1]?.focus();
  return (await handle.promise) === true;
}

interface PickItem {
  title: string;
  /** One or two sentences under the title. */
  text?: string;
  /** Short status at the right ("Current", "3 sectors away"). */
  tag?: string;
  /** Colour of the dot in front (an empire colour). */
  color?: string;
  current?: boolean;
  /** If set the item cannot be chosen; this says why. Such items are listed last. */
  unavailable?: string;
}

/**
 * A sheet of tappable cards (the original's popup menus). Resolves with the index of the
 * chosen item, or null if cancelled.
 */
async function pickCard(title: string, intro: string[], items: PickItem[], opts: { offHeading?: string; width?: string } = {}): Promise<number | null> {
  let handle: ReturnType<typeof openDialogHandle<number>> | null = null;
  const list = h('div', { class: 'ds-list' });
  const off = h('div', { class: 'ds-list' });
  let focus: HTMLElement | undefined;
  const inner = (it: PickItem): (HTMLElement | null)[] => [
    it.color ? h('i', { class: 'nx-dot', style: { background: it.color }, 'aria-hidden': 'true' }) : null,
    h('span', { class: 'ds-main' }, h('strong', null, it.title), it.text ? h('span', null, it.text) : null),
    it.tag ? h('span', { class: 'ds-tag' + (it.current ? ' on' : '') }, it.tag) : null,
  ];
  items.forEach((it, i) => {
    if (it.unavailable !== undefined) {
      off.appendChild(h('div', { class: 'ds-card off' },
        h('span', { class: 'ds-main' }, h('strong', null, it.title), h('span', null, 'Not available: ' + it.unavailable))));
      return;
    }
    const btn = h('button', { type: 'button', class: 'ds-card' + (it.current ? ' current' : ''), onclick: () => handle?.close(i) }, inner(it));
    if (it.current || !focus) focus = btn;
    list.appendChild(btn);
  });
  const body = h('div', { class: 'ds-pick' }, paragraphs(intro), list,
    off.childElementCount ? h('h4', { class: 'nx-sec' }, opts.offHeading ?? 'Not available') : null,
    off.childElementCount ? off : null);
  handle = openDialogHandle<number>({
    title,
    body,
    width: opts.width ?? 'min(94vw, 34rem)',
    class: 'nx-sheet-dialog',
    focus,
    buttons: [{ label: 'Cancel', kind: 'cancel', action: () => -1 }],
  });
  const v = await handle.promise;
  return v === null || v < 0 ? null : v;
}

/** A result shown as a card with an OK button. */
function resultCard(title: string, headline: string, lines: string[]): Promise<void> {
  return notice(h('div', { class: 'ds-result' }, card(h('h3', null, headline), ...lines.map((l) => h('p', null, l)))), title);
}

/* ---------------------------------------------------------------- LaunchLAM */

/**
 * `PROCEDURE LaunchLAM(BaseID: IDNumber)` — fire LAMs from one of the player's worlds at a
 * known enemy fleet, world or starbase within 5 sectors.
 */
export async function launchLAM(ui: UIContext, baseID: IDNumber): Promise<void> {
  const player = ui.player;
  const defns = getDefns(baseID);
  const basN = objectName(player, baseID, LongFormat);

  /* GetTarget */
  const question = 'What target shall we hit, ' + myLord(player) + '?';
  const baseXY = getCoord(baseID);

  /* CreateMenu */
  const potentialTarget: IDNumber[] = [];
  const items: PickItem[] = [];
  const addTarget = (target: IDNumber, emp: Empire): void => {
    potentialTarget.push(target);
    const far = sectors(distance(baseXY, getCoord(target)));
    if (target.objTyp === Flt && !scouted(player, target)) {
      // The owner of an unscouted fleet is not known: no name, no empire colour.
      items.push({ title: 'Enemy fleet at ' + getCoordName(getCoord(target)), text: 'Fleet · owner unknown', tag: far });
    } else {
      const what = target.objTyp === Flt ? 'Fleet' : target.objTyp === Base ? 'Starbase' : 'World';
      items.push({
        title: upFirst(objectName(player, target, LongFormat)),
        text: what + ' · ' + (emp === Indep ? 'independent' : empireName(emp)),
        tag: far,
        color: empireColor(emp),
      });
    }
  };

  const targetFleets = diff(G.setOfActiveFleets, G.setOfFleetsOf[player]);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (targetFleets.has(i)) {
      const objID = id(Flt, i);
      const objXY = getCoord(objID);
      if (known(player, objID) && distance(baseXY, objXY) <= 5) addTarget(objID, getStatus(objID));
    }
  }
  for (let i = 1; i <= G.noOfPlanets; i++) {
    const objID = id(Pln, i);
    const objXY = getCoord(objID);
    const emp = getStatus(objID);
    if (known(player, objID) && emp !== player && distance(baseXY, objXY) <= 5) addTarget(objID, emp);
  }
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfActiveStarbases.has(i)) {
      const objID = id(Base, i);
      const objXY = getCoord(objID);
      const emp = getStatus(objID);
      if (known(player, objID) && emp !== player && distance(baseXY, objXY) <= 5) addTarget(objID, emp);
    }
  }

  if (potentialTarget.length === 0) {
    ui.message('No targets can be reached from ' + basN + ', ' + myLord(player) + '.');
    ui.error('');
    return;
  }

  const pick = await pickCard('Launch LAMs', [
    question,
    'LAMs reach fleets, worlds and starbases you know of within 5 sectors of ' + basN + '. They destroy ships of a fleet, or defenses of a world or starbase.',
  ], items);
  if (pick === null) {
    ui.message('');
    ui.error('');
    return;
  }
  const target = potentialTarget[pick];

  // v2.0: the target's position is read before the attack (the fleet may not survive it).
  const targetXY = getCoord(target);
  const tarN = objectName(player, target, LongFormat);

  /* "There are n LAMs at X.  Launch how many?" */
  const left = h('div', { class: 'nx-meter-text', role: 'status' });
  const count = stepperRow({
    label: 'LAMs to launch',
    note: 'There are ' + defns[LAM] + ' LAMs at ' + basN + '.',
    max: defns[LAM],
    value: 0,
    onChange: (v) => { left.textContent = v === 0 ? 'Nothing will be launched.' : `${v} launched, ${defns[LAM] - v} kept at ${basN}. Launched LAMs are used up.`; },
  });
  left.textContent = 'Nothing will be launched.';
  const a = await openDialog<number>({
    title: 'Launch LAMs',
    body: h('div', { class: 'ds-form' },
      card(h('h3', null, items[pick].title), h('p', { class: 'nx-sub' }, [items[pick].text, items[pick].tag].filter(Boolean).join(' · ')),
        h('p', { class: 'nx-sub' }, 'LAMs at ' + basN + ' targetted on ' + tarN + '.')),
      count.el,
      stickyFoot(left),
    ),
    width: 'min(94vw, 34rem)',
    class: 'nx-sheet-dialog',
    focus: count.input,
    buttons: [
      { label: 'Launch', kind: 'primary', action: () => count.get() },
      { label: 'Cancel', kind: 'cancel', action: () => -1 },
    ],
  });
  if (a === null || a < 0) {
    ui.message('');
    ui.error('');
    return;
  }

  // PORT-GUARD: with 0 LAMs the Pascal never calls LAMAttack and reports from uninitialised
  // ShipsDest/DefnsDest; zeros here.
  let shipsDest: number[] = [];
  let defnsDest: number[] = [];
  const lamToUse = a;
  if (lamToUse > 0) {
    ({ shipsDest, defnsDest } = lamAttack(player, lamToUse, target));
    defns[LAM] = defns[LAM] - a;
    putDefns(baseID, defns);
  }

  const lines: string[] = [];
  if (target.objTyp === Flt) {
    for (let resI = fgt; resI <= trn; resI++) {
      if ((shipsDest[resI] ?? 0) > 0) lines.push(shipsDest[resI] + ' ' + ThingNames[resI] + ' were destroyed.');
    }
    if (lines.length === 0) lines.push('No ships were destroyed.');
  } else {
    for (let resI = LAM; resI <= ion; resI++) {
      if ((defnsDest[resI] ?? 0) > 0) lines.push(defnsDest[resI] + ' ' + ThingNames[resI] + ' were destroyed.');
    }
    if (lines.length === 0) lines.push('No defenses were destroyed.');
  }
  ui.message('');
  ui.error('');
  void targetXY; // UMFleets(TargetXY.x,TargetXY.y,Map^): the refresh redraws the whole map
  ui.refresh();
  await resultCard('Launch LAMs', 'LAMs at ' + basN + ' targetted on ' + tarN + '.',
    [...lines, `${lamToUse} LAM${lamToUse === 1 ? '' : 's'} launched; ${defns[LAM]} left at ${basN}.`]);
}

/* ------------------------------------------------------------ ChangeISSPCom */

/** GetISSPLine's ISSPStr, without the percentage (taken from the ISSP table). */
const ISSPNote: string[] = [
  'imports 99% of need',
  'imports 90% of need',
  'imports 75% of need',
  'imports 50% of need',
  'imports 25% of need',
  'no import/export',
  'exports 33% of production',
  'exports 50% of production',
  'exports 67% of production',
  'exports 75% of production',
  'exports 80% of production',
];

/** What an ISSP setting (index into the ISSP table) means, as a sentence. */
export function isspSentence(setting: number): string {
  return (ISSPNote[setting] ?? '') + '.';
}

/**
 * `PROCEDURE ChangeISSPCom(World: IDNumber)` — change the Industrial Self-Sufficiency
 * Percentage of the four raw-material industries of a world of the empire.
 */
export async function changeISSPCom(ui: UIContext, world: IDNumber): Promise<void> {
  const inds = [CheInd, MinInd, SupInd, TriInd];
  const labels = ['Chemical industry', 'Mining industry', 'Supply industry', 'Trillum industry'];
  const makes = ['chemicals', 'metals', 'supplies', 'trillum'];

  /* GetISSPArray */
  const newISSP = inds.map((ind) => getISSP(world, ind));
  const was = newISSP.slice();

  const rows = inds.map((_, i) => {
    const value = h('output', { class: 'ds-issp-value', 'aria-live': 'polite' });
    const text = h('span', null);
    const less = h('button', { type: 'button', 'aria-label': `${labels[i]}: lower`, onclick: () => set(newISSP[i] - 1) }, '−');
    const more = h('button', { type: 'button', 'aria-label': `${labels[i]}: higher`, onclick: () => set(newISSP[i] + 1) }, '+');
    const paint = (): void => {
      const s = newISSP[i];
      const pct = round(ISSP[s] * 100);
      value.textContent = pct + '%';
      text.textContent = `Makes ${pct}% of the ${makes[i]} this world needs: ${isspSentence(s)}` + (s !== was[i] ? ` (Was ${round(ISSP[was[i]] * 100)}%.)` : '');
      less.disabled = s <= 0;
      more.disabled = s >= MaxISSP;
    };
    function set(v: number): void {
      newISSP[i] = Math.max(0, Math.min(MaxISSP, v));
      paint();
    }
    paint();
    return h('div', { class: 'nx-step-row', role: 'group', 'aria-label': labels[i] },
      h('div', { class: 'nx-step-label' }, h('strong', null, labels[i]), text),
      h('div', { class: 'nx-stepper' }, less, value, more));
  });

  const ok = await openDialog<boolean>({
    title: 'Self-sufficiency: ' + objectName(ui.player, world, LongFormat),
    body: h('div', { class: 'ds-form' },
      h('p', { class: 'nx-sub' },
        'Set how much of its own need each raw-material industry of this world should produce (its ISSP). ' +
        'Below 100% the world imports the rest; above 100% it produces more than it needs and exports the surplus.'),
      rows,
      details('What is the ISSP?', () => h('p', { class: 'ds-def' },
        'The Industrial Self-Sufficiency Percentage of a given industry is defined ' +
        'for all raw material industries as the percent of total raw materials ' +
        'needed by a given world, that are actually produced on that world.  For ' +
        'example, if a world produces 50% of the metals that it needs, its ISSP for ' +
        'the mining industry is said to be 50.')),
    ),
    width: 'min(94vw, 34rem)',
    class: 'nx-sheet-dialog',
    buttons: [
      { label: 'Apply', kind: 'primary', action: () => true },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });
  if (ok === true) {
    /* SetISSPArray */
    inds.forEach((ind, i) => setISSP(world, ind, newISSP[i]));
  }
  ui.message('');
  ui.error('');
  ui.refresh();
}

/* ----------------------------------------------------------- SellTechnology */

/** `PlyTechSet * (TechDev[Tech]-TechDev[Pred(Tech)])` */
function tradableTechnologies(plyTechSet: TechnologySet, tech: number): TechnologySet {
  // PORT-GUARD: Pred(PreTchLvl) is outside the TechDev table (garbage in the Pascal); empty set here.
  const prev: TechnologySet = tech > 0 ? TechDev[tech - 1] : new Set();
  return inter(plyTechSet, diff(TechDev[tech], prev));
}

/**
 * `PROCEDURE SellTechnology` — give one of the player's technologies to another empire:
 * any technology the player has that belongs to the other empire's current tech level.
 */
export async function sellTechnology(ui: UIContext): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  /* GetEmpireToSell */
  const plyTechSet = getEmpireTechnology(player).techSet;
  const potentialEmpire: Empire[] = [];
  for (let empI = Empire1; empI <= Empire8; empI++) {
    if (empireActive(empI) && empI !== player) {
      const { tech } = getEmpireTechnology(empI);
      if (tradableTechnologies(plyTechSet, tech).size > 0) potentialEmpire.push(empI);
    }
  }
  if (potentialEmpire.length === 0) {
    ui.message('Unfortunately, ' + myLord(player) + ', you have nothing that others would want.');
    return;
  }
  const e = await pickCard('Trade technology', [
    'Which empire do you wish to transfer technology to?',
    'You can hand over any technology you have that belongs to the other empire’s present technology level.',
  ], potentialEmpire.map((x) => ({ title: empireName(x), color: empireColor(x) })));
  if (e === null) {
    ui.message('');
    return;
  }
  const emp = potentialEmpire[e];

  /* GetTechnologyToSell */
  const potentialTechnologies = tradableTechnologies(plyTechSet, getEmpireTechnology(emp).tech);
  const potentialTechnology: TechnologyTypes[] = [];
  for (let tchI = LAM; tchI <= ter; tchI++) {
    if (potentialTechnologies.has(tchI)) potentialTechnology.push(tchI);
  }
  const t = await pickCard(
    'Trade technology: ' + empireName(emp),
    ['Which technology do you wish to transfer?'],
    potentialTechnology.map((x) => ({ title: upFirst(TechnologyName[x] + ' technology') })),
  );
  if (t === null) {
    ui.message('');
    return;
  }
  const newTechnology = potentialTechnology[t];
  // A last check before the hand-over (declining is the original's Esc: nothing happens).
  const sure = await confirmNo([
    'Transfer ' + TechnologyName[newTechnology] + ' technology to ' + empireName(emp) + '?',
    'The transfer happens at once and cannot be taken back. ' + empireName(emp) + ' is told of it in the news.',
  ], 'Trade technology', 'Yes, transfer', 'No');
  if (!sure) {
    ui.message('');
    return;
  }

  const { tech, techSet } = getEmpireTechnology(emp);
  techSet.add(newTechnology);
  setEmpireTechnology(emp, tech, techSet);
  addNews(emp, NSellTech, loc(Limbo, EmptyQuadrant), player, newTechnology, 0);
  ui.message('Transfer of ' + TechnologyName[newTechnology] + ' technology to ' + empireName(emp) + ' completed.');
  ui.refresh();
}

/* ------------------------------------------------- GrantIndependenceCommand */

/**
 * `PROCEDURE GrantIndependenceCommand(WorldID: IDNumber)` — make a world independent, or give
 * it to an empire that has a (scouted) fleet in the world's sector.
 */
export async function grantIndependenceCommand(ui: UIContext, worldID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  /* GetNewEmpire */
  const fleets = getFleets(getCoord(worldID));
  const potentialEmpire: Empire[] = [Indep];
  const empiresAdded = new Set<Empire>([player]);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (fleets.has(i)) {
      const fltID = id(Flt, i);
      const fltEmp = getStatus(fltID);
      if (!empiresAdded.has(fltEmp) && scouted(player, fltID)) {
        potentialEmpire.push(fltEmp);
        empiresAdded.add(fltEmp);
      }
    }
  }
  const worldN = objectName(player, worldID, LongFormat);
  const e = await pickCard('Liberate: ' + worldN, [
    'Which empire do you wish to give this world to?',
    potentialEmpire.length === 1
      ? 'You can set it free. To hand it to another empire, that empire must have a fleet you have scouted in this sector.'
      : 'You can set it free, or hand it to an empire that has a fleet in this sector.',
  ], potentialEmpire.map((x) => (x === Indep
    ? {
        title: 'Grant independence',
        text: worldID.objTyp !== Base ? 'It leaves your empire and becomes an independent world.' : 'It leaves your empire and belongs to no empire.',
        color: empireColor(Indep),
      }
    : { title: 'Give to ' + empireName(x), text: 'It has a fleet in this sector. The world becomes part of its empire.', color: empireColor(x) })));
  if (e === null) return;
  const emp = potentialEmpire[e];

  const line = emp === Indep
    ? 'Do you really want to grant independence to ' + worldN + '?'
    : 'Do you really want to give ' + worldN + ' to ' + empireName(emp) + '?';
  const consequence = 'You lose the world at once. Its industries are re-distributed' +
    (emp === Indep && worldID.objTyp !== Base ? ' for an independent world' : '') +
    ' and its self-sufficiency settings are reset.';
  if (!(await confirmNo([line, consequence], 'Liberate', emp === Indep ? 'Yes, set it free' : 'Yes, give it away', 'No, keep it'))) return;

  if (emp === Indep && worldID.objTyp !== Base) designateWorld(worldID, IndTyp);
  else designateWorld(worldID, getType(worldID));
  initializeISSP(worldID);
  setStatus(worldID, emp);
  addNews(emp, GInd, loc(Limbo, worldID), player, 0, 0);
  if (emp === Indep) ui.message(worldN + ' is now independent.');
  else ui.message(worldN + ' is now part of the empire of ' + empireName(emp) + '.');
  ui.refresh();
}

/* --------------------------------------------------------- DesignateCommand */

/** ARRAY [WorldTypes] OF String32 */
const TypeN: string[] = [
  'an agricultural world',
  'an ambrosia world',
  'a base planet',
  'a specialized base planet',
  'the capital of the empire',
  'a chemical factory world',
  'an independent world',
  'a jumpship complex',
  'a specialized jumpship complex',
  'a metal-mining world',
  'a ninja world',
  'an outpost',
  'a mining world',
  'a specialized mining world',
  'a starship complex',
  'a specialized starship complex',
  'a warpship complex',
  'a specialized warpship complex',
  'a research university world',
  'a terraforming world',
  'a trillum-mining world',
];

/** Types that can never be chosen as a designation. */
export const NeverDesignated = new Set<WorldTypes>([OutTyp, BseSTyp, JmpSTyp, StrSTyp, TrnSTyp, RawSTyp, TerTyp]);

/**
 * What a designation does, read off the engine's tables: TypeData (how the world's
 * industry is distributed), PrincipalIndustry and ThgAdj (what each industry turns out).
 */
export function typeDescription(typ: WorldTypes): string {
  const d = TypeData[typ];
  const out: string[] = [];
  if (typ === CapTyp) out.push('The seat of the empire; the present capital becomes a base planet.');
  if (typ === RsrTyp) out.push('Devoted to research.');

  // Production industries (bio-tech labs and the four kinds of ship yard).
  let pi: IndusTypes | null = null;
  for (let indI: IndusTypes = BioInd; indI <= SYTInd; indI++) {
    if ((indI === BioInd || indI >= SYGInd) && d[indI] > 0) pi = indI;
  }
  if (pi !== null) {
    const made: string[] = [];
    for (let thgI: ResourceTypes = fgt; thgI <= tri; thgI++) {
      if (ThgAdj[pi][thgI] === 0) continue;
      if (thgI === nnj && typ !== NnjTyp) continue; // ninjas only on ninja worlds
      if (thgI === amb && typ !== AmbTyp) continue; // ambrosia only on ambrosia worlds
      made.push(ThingNames[thgI]);
    }
    out.push(`Main industry: ${IndusNames[pi]}` + (made.length ? `, ${pi === BioInd ? 'producing' : 'building'} ${listAnd(made)}` : '') +
      (pi === BioInd ? '.' : ' (as far as its technology allows).'));
    out.push('Its other industries are sized only to keep the world in balance.');
  } else {
    // Raw material industries: TypeData gives the share of the industry left after supplies.
    const sup = d[SupInd];
    if (sup >= 2) out.push(`Food factories produce about ${sup} times the supplies its own people need.`);
    const shares: string[] = [];
    for (const indI of [CheInd, MinInd, TriInd]) if (d[indI] > 0) shares.push(`${IndusNames[indI]} ${d[indI]}%`);
    const total = d[CheInd] + d[MinInd] + d[TriInd];
    if (shares.length) {
      out.push((sup >= 2 ? 'Its remaining industry' : 'Apart from food for its own people, its industry') +
        (total < 100 ? ' keeps only small raw-material works: ' : ' is divided: ') + listAnd(shares) + '.');
    }
  }
  if (pi === null && typ !== RsrTyp) {
    out.unshift(`Principal industry: ${typ === RawTyp ? 'raw material mining' : IndusNames[PrincipalIndustry[typ]]}.`);
  }
  return out.join(' ');
}

/**
 * `PROCEDURE DesignateCommand(World: IDNumber)` — redesignate a world. Designating a new
 * capital automatically turns the old one into a base planet (DesignateWorld).
 */
export async function designateCommand(ui: UIContext, world: IDNumber): Promise<void> {
  const player = ui.player;
  const worldN = objectName(player, world, LongFormat);
  const capID = getCapital(player);
  const cls = getClass(world);

  let typ: WorldTypes = AgrTyp;
  let exit = false;
  let ok: boolean;
  do {
    ok = true;
    const intro = [
      myLord(player) + ', ' + worldN + ' is currently ' + TypeN[getType(world)] + '.',
      'What shall its new designation be? All its industries are re-distributed for the new role.',
    ];

    /* GetDesignation: every type a player can designate; those the original left out of
       its menu (tech level, ambrosia class) are listed last, with the reason. */
    const tech = getTech(world);
    const current = getType(world);
    const potentialType: WorldTypes[] = [];
    const items: PickItem[] = [];
    for (let typI = AgrTyp; typI <= TriTyp; typI++) {
      if (NeverDesignated.has(typI)) continue;
      let reason: string | undefined;
      if (!(MinTechForType[typI] <= tech)) reason = `needs ${TechN[MinTechForType[typI]]} technology; this world is ${TechN[tech]}.`;
      else if (!(typI !== AmbTyp || cls === AmbCls || cls === ParCls)) reason = 'only possible on ambrosia or paradise class worlds.';
      potentialType.push(typI);
      items.push({
        title: upFirst(TypeName[typI]),
        text: reason === undefined ? typeDescription(typI) : undefined,
        tag: typI === current ? 'Current' : undefined,
        current: typI === current,
        unavailable: reason,
      });
    }
    const pick = await pickCard('Designate ' + worldN, intro, items, { offHeading: 'Not available for this world' });
    exit = pick === null;

    if (pick !== null) {
      typ = potentialType[pick];
      const sure = 'Yes, designate';
      const back = 'No, choose again';
      if (typ === CapTyp) {
        ok = await confirmNo([
          myLord(player) + ', changing the capital will result in short-term loss of ' +
            'efficiency and increased unrest among the people of the empire.',
          'Are you sure about this order?',
        ], 'Designate', sure, back);
      } else if (world.objTyp === Base && getBaseType(world) === cmp
                 && !(typ === BseTyp || typ === JmpTyp || typ === StrTyp || typ === TrnTyp || typ === NnjTyp)) {
        ok = await confirmNo([
          'But ' + myLord(player) + ', an industrial complex would be wasted on such a trivial designation.',
          'Are you sure that you want to continue?',
        ], 'Designate', sure, back);
      } else if (typ === RsrTyp && getTech(world) < getTech(capID)) {
        ok = await confirmNo([
          'But ' + myLord(player) + ', ' + worldN + ' is not yet as advanced as the capital. ' +
            "As a university world it wouldn't be of much use.",
          'Are you sure that you want to continue?',
        ], 'Designate', sure, back);
      } else if ((typ === MinTyp || typ === RawTyp || typ === TriTyp)
                 && (cls === GsGCls || cls === IceCls || cls === OcnCls || cls === PsnCls)) {
        ok = await confirmNo([
          myLord(player) + ', the environment of ' + worldN + ' is not really suited to large scale mining operations.',
          'Are you sure about this command?',
        ], 'Designate', sure, back);
      } else if (typ === AgrTyp
                 && (cls === ArdCls || cls === ArtCls || cls === BarCls || cls === DrtCls || cls === IceCls
                     || cls === PsnCls || cls === UndCls || cls === VlcCls)) {
        ok = await confirmNo([
          'I hope you will reconsider, ' + myLord(player) + ', ' + worldN + ' would not be an ideal agricultural world.',
          'Are you sure about this command?',
        ], 'Designate', sure, back);
      }
    }
  } while (!ok);

  ui.message('');
  ui.error('');
  if (exit) return;

  if (typ !== getType(world)) designateWorld(world, typ);
  const effStr = String(getEfficiency(world));
  ui.refresh();
  await resultCard('Designate', worldN + ' has been designated as ' + TypeN[typ] + '.',
    ['All industries are being re-distributed.  New efficiency: ' + effStr + '%']);
}

/* --------------------------------------------------------- TerraformCommand */

/** ARRAY [WorldClass] OF String16 */
const ClassN: string[] = [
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

/** `PROCEDURE TerraformCommand(WorldID: IDNumber)` — start terraforming a world to another class (v2.0). */
export async function terraformCommand(ui: UIContext, worldID: IDNumber): Promise<void> {
  const player = ui.player;
  const worldN = objectName(player, worldID, LongFormat);

  let cls: WorldClass = getClass(worldID);
  let exit = false;
  let ok: boolean;
  do {
    ok = true;
    // (In the Pascal GetNewClass writes its choice into the same variable that the header
    // line prints, so after a declined warning the "Current class" line names the class just
    // chosen. The world's real class is shown here.)
    cls = getClass(worldID);
    const intro = [
      myLord(player) + ', ' + worldN + ' is ready for your orders.',
      'Current class: ' + ClassN[cls],
      'To what class shall we terraform it?',
    ];

    /* GetNewClass */
    const potentialClass: WorldClass[] = [];
    for (let i = 1; i <= 10; i++) {
      const classI = TerraformPotentialClasses[cls][i];
      if (classI !== cls) potentialClass.push(classI);
    }
    if (potentialClass.length === 0) {
      // The original shows an empty menu that can only be left.
      await notice([intro[0], intro[1], 'A world of this class cannot be terraformed into any other class.'], 'Terraform');
      exit = true;
    } else {
      const pick = await pickCard('Terraform ' + worldN, intro, potentialClass.map((c) => ({ title: ClassN[c] })));
      exit = pick === null;
      if (pick !== null) {
        cls = potentialClass[pick];
        ok = await confirmNo([
          myLord(player) + ', terraforming will not be complete for several ' +
            'years and industry will stop completely during the process.',
          'Additionally, our dramatic changes to the biosphere could backfire, ' +
            'leaving the planet a desolate wasteland.',
          'Billions of people will likely emigrate from the planet.',
          'I would ask you to consider the lives you will be displacing.',
          'Are you sure about this command?',
        ], 'Terraform to ' + ClassN[cls], 'Yes, begin terraforming', 'No, choose again');
      }
    }
  } while (!ok);

  ui.message('');
  ui.error('');
  if (exit) return;

  if (cls !== getClass(worldID)) terraformWorld(worldID, cls);
  ui.refresh();
  await resultCard('Terraform',
    'All industries on ' + worldN + ' are being dismantled and the process of terraforming has begun.',
    ['Target class: ' + ClassN[cls] + '.']);
}

/* ------------------------------------------------------- SendMessageCommand */

/** The original editor word-wraps; a line holds at most 80 characters (LineStr). */
function wrapLines(lines: string[], width = 80): string[] {
  const out: string[] = [];
  for (let line of lines) {
    while (line.length > width) {
      let cut = line.lastIndexOf(' ', width);
      if (cut <= 0) cut = width;
      out.push(line.slice(0, cut).trimEnd());
      line = line.slice(cut).trimStart();
    }
    out.push(line);
  }
  return out;
}

/** `PROCEDURE SendMessageCommand` — write a message to one or more empires (or to oneself). */
export async function sendMessageCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  /* GetEmpires */
  const potentialEmpire: Empire[] = [];
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp)) potentialEmpire.push(emp);
  }
  if (potentialEmpire.length === 0) return;

  const empires: EmpireSet = new Set();
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const ready = h('p', { class: 'nx-sub', role: 'status' });
  const paintReady = (): void => {
    const names: string[] = [];
    for (let emp = Empire1; emp <= Empire8; emp++) if (empires.has(emp)) names.push(emp === player ? 'yourself' : empireName(emp));
    ready.textContent = names.length === 0 ? 'No one chosen yet.' : 'Ready to send message to ' + listAnd(names) + '.';
  };
  const chips = h('div', { class: 'ds-chips', role: 'group', 'aria-label': 'Send to' },
    potentialEmpire.map((emp) => {
      const chip = h('button', {
        type: 'button', class: 'nx-chip ds-chip', 'aria-pressed': 'false',
        onclick: () => {
          if (empires.has(emp)) empires.delete(emp);
          else empires.add(emp);
          const on = empires.has(emp);
          chip.setAttribute('aria-pressed', String(on));
          chip.classList.toggle('on', on);
          mark.textContent = on ? '✓ ' : '';
          err.textContent = '';
          paintReady();
        },
      });
      const mark = h('span', { 'aria-hidden': 'true' });
      chip.append(h('i', { class: 'nx-dot', style: { background: empireColor(emp) }, 'aria-hidden': 'true' }), mark,
        emp === player ? empireName(emp) + ' (yourself)' : empireName(emp));
      return chip;
    }));
  paintReady();
  const ta = h('textarea', {
    class: 'editor ds-editor', rows: 8, spellcheck: true, 'aria-label': 'Message text',
    placeholder: 'Write your message here.',
  });

  const send = await openDialog<boolean>({
    title: 'Send message',
    body: h('div', { class: 'ds-form' },
      section('Which empire(s) do you wish to send a message to?'),
      chips,
      h('p', { class: 'nx-sub' }, 'A message to yourself is a time capsule from the past.'),
      section('Message (lines longer than 80 characters are wrapped)'),
      ta,
      stickyFoot(ready, err),
    ),
    width: 'min(94vw, 40rem)',
    class: 'nx-sheet-dialog',
    focus: chips.querySelector('button') ?? ta,
    buttons: [
      {
        label: 'Send message', kind: 'primary',
        action: () => {
          if (empires.size === 0) { err.textContent = 'Choose at least one empire.'; return undefined; }
          return true;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });

  if (send === true) {
    const text = ta.value.replace(/\r/g, '').split('\n');
    while (text.length && text[text.length - 1].trim() === '') text.pop();
    sendMessage(player, empires, wrapLines(text));
    ui.message('Message sent, ' + myLord(player) + '.');
  } else if (empires.size === 0) {
    // Left before any empire was chosen (the original's Esc in the list of empires): nothing is said.
    return;
  } else {
    ui.message('Message aborted, ' + myLord(player) + '.');
  }
  ui.refresh();
}

/* ------------------------------------------------------- ReadMessageCommand */

/** DisplayMessage's command line. */
function messageHeading(player: Empire, curMes: number, noOfMes: number, mes: MessageRecord): string {
  const strg1 = noOfMes > 1 ? '(' + curMes + ' of ' + noOfMes + ') ' : '';
  if (mes.intercepted) return strg1 + 'Intercepted message from ' + empireName(mes.sender) + '.';
  if (mes.sender !== player) return strg1 + 'Message from ' + empireName(mes.sender) + '.';
  return strg1 + 'Time capsule from the past.';
}

/**
 * `PROCEDURE ReadMessageCommand` — read this year's messages (most recent first). A message
 * is marked as read by the player when it is displayed; the first one at once.
 */
export async function readMessageCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const message = getMessages(player);
  const noOfMessages = message.length;
  if (noOfMessages === 0) {
    ui.message('You have not received any messages this year, ' + myLord(player) + '.');
    return;
  }

  let curMess = 1;
  const body = h('div', { class: 'ds-reader' });

  const kind = (mes: MessageRecord): string =>
    mes.intercepted ? 'Intercepted message' : mes.sender !== player ? 'Message' : 'Time capsule';
  const from = (mes: MessageRecord): string =>
    mes.sender !== player || mes.intercepted ? 'From ' + empireName(mes.sender) : 'From your own past';

  /** The inbox: every message of the year, most recent first. Shows nothing new, marks nothing. */
  const showInbox = (): void => {
    clear(body);
    const unread = message.filter((m) => !m.readBy.has(player)).length;
    body.appendChild(h('p', { class: 'nx-sub', role: 'status' },
      `${noOfMessages} messages this year, most recent first` + (unread ? `; ${unread} unread.` : '; all read.')));
    const list = h('div', { class: 'ds-list' });
    let first: HTMLElement | null = null;
    message.forEach((mes, i) => {
      const isUnread = !mes.readBy.has(player);
      const btn = h('button', { type: 'button', class: 'ds-card' + (isUnread ? ' unread' : ''), onclick: () => display(i + 1) },
        h('i', { class: 'nx-dot', style: { background: empireColor(mes.sender) }, 'aria-hidden': 'true' }),
        h('span', { class: 'ds-main' }, h('strong', null, `${i + 1}. ${kind(mes)}`), h('span', null, from(mes))),
        h('span', { class: 'ds-tag' + (isUnread ? ' on' : '') }, isUnread ? 'Unread' : 'Read'));
      if (i + 1 === curMess) first = btn;
      list.appendChild(btn);
    });
    body.appendChild(list);
    (first as HTMLElement | null)?.focus();
  };

  /** DisplayMessage + SetMessageRead */
  const display = (n: number): void => {
    curMess = n;
    const mes = message[curMess - 1];
    const line = messageHeading(player, curMess, noOfMessages, mes);
    ui.message(line);
    setMessageRead(player, mes);
    clear(body);
    const text = h('pre', { class: 'ds-text', tabIndex: 0, 'aria-label': 'Message text' }, mes.mesText.join('\n'));
    body.appendChild(card(
      h('div', { class: 'nx-card-head' },
        h('div', null, h('h3', { role: 'status' }, line), h('p', { class: 'nx-sub' }, from(mes))),
        mes.intercepted ? h('span', { class: 'ds-tag on' }, 'Intercepted') : null),
      text));
    if (noOfMessages > 1) {
      const nav = h('div', { class: 'nx-actions ds-nav', role: 'group', 'aria-label': 'Other messages' },
        h('button', { type: 'button', class: 'nx-act', disabled: curMess <= 1, title: 'PgUp', onclick: () => display(curMess - 1) }, '‹ Newer'),
        h('button', { type: 'button', class: 'nx-act', onclick: showInbox }, `All ${noOfMessages} messages`),
        h('button', { type: 'button', class: 'nx-act', disabled: curMess >= noOfMessages, title: 'PgDn', onclick: () => display(curMess + 1) }, 'Older ›'));
      body.appendChild(nav);
    }
    text.focus();
  };

  const pending = openDialog<true>({
    title: 'Messages',
    body,
    width: 'min(94vw, 40rem)',
    class: 'nx-sheet-dialog',
    onKey: (ev) => {
      if (ev.key === 'PageUp' && curMess > 1) { ev.preventDefault(); display(curMess - 1); }
      else if (ev.key === 'PageDown' && curMess < noOfMessages) { ev.preventDefault(); display(curMess + 1); }
      return undefined;
    },
    buttons: [{ label: 'Close', kind: 'primary', action: () => true }],
  });
  display(curMess);
  await pending;
  ui.refresh();
}
