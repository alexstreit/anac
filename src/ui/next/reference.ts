/**
 * The reference: what ships, defenses, designations, world classes, technology levels and
 * constructions are and cost. Not in the original (which left this to the printed manual);
 * every figure is read from the engine's own tables (DATACNST), so it cannot drift from the rules.
 */
import './reference.css';
import { h, clear } from '../dom';
import { showLines } from '../dialogs';
import {
  ResourceTypes, IndusTypes, WorldTypes, TechLevel, WorldClass,
  LAM, def, GDM, ion, fgt, hkr, jmp, jtn, pen, ssp, trn, men, nnj, amb, che, met, sup, tri,
  SRM, cmm, frt, cmp, out, gte, lnk, dis, ter,
  BioInd, SYGInd, SYJInd, SYSInd, SYTInd, TriInd,
  CapTyp, BseTyp, OutTyp, TerTyp, IndTyp, GteTchLvl, PreTchLvl, VlcCls, AmbCls,
} from '../../engine/types';
import {
  MPower, CombatTable, RawM, ThgAdj, TechDev, TechN, TechnologyName, IndusNames, MinTechLevel, MinTechForType,
  OptMilitary, FuelCap, FuelCons, TrnAdj, CargoSpace, FltMovementRate, DefAdj, NewIndRawN, YearsToBuild,
  ConsCargoNeeded, TechAdj2, BasePop, FuelPerTon, TypeName,
} from '../../engine/datacnst';
import { Standard, JumpFleet, HKFleet, Penetrator, AdvWrpFleet } from '../../engine/types';
import { cap, card, stat, statGrid } from './kit';
import { classCard } from './classinfo';
import { NeverDesignated, typeDescription } from '../commands/design';

const Label: string[] = [
  '', 'LAMs', 'Defense satellites', 'GDMs', 'Ion cannons',
  'Fighters', 'Hunter-killers', 'Jumpships', 'Jumptransports', 'Penetrators', 'Starships', 'Transports',
  'Legions', 'Ninja legions', 'Ambrosia', 'Chemicals', 'Metals', 'Supplies', 'Trillum',
];

const About: Record<number, string> = {
  [fgt]: 'Cheap and numerous. Weak one by one, but they screen the rest of a fleet and are the only ships that fight on the ground.',
  [hkr]: 'Fast raiders. A fleet of nothing but hunter-killers moves ten sectors a year.',
  [jmp]: 'The fast warship. Fleets of jumpships (with jumptransports and hunter-killers) move ten sectors a year.',
  [jtn]: 'A transport that keeps up with jumpships. Carries a fifth of what a transport does.',
  [pen]: 'Heavy assault ship, good against defenses and other warships.',
  [ssp]: 'The most powerful ship by far, and the most expensive. Needed to sweep SRM minefields.',
  [trn]: 'Unarmed. Carries troops and cargo: one load each.',
  [LAM]: 'Long-range missiles you launch by command at a world, starbase or fleet within range. Built only on base planets and the capital.',
  [def]: 'Orbital platforms: strong against everything that comes close.',
  [GDM]: 'Ground-to-space missiles: cheap and built quickly, deadly to fighters and transports.',
  [ion]: 'Ground batteries; dearer than GDMs and built more slowly.',
};

/** A label in running text: lower case, except the acronyms. */
function low(t: number): string {
  return t === LAM || t === GDM ? Label[t] : Label[t].toLowerCase();
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** The lowest technology level at which the empire's technology includes `t`. */
function levelOf(t: ResourceTypes): TechLevel | null {
  for (let l: TechLevel = PreTchLvl; l <= GteTchLvl; l++) if (TechDev[l].has(t)) return l;
  return null;
}

function techName(l: TechLevel | null): string {
  return l === null ? 'never' : cap(TechN[l]);
}

function costText(row: number[]): string {
  const parts: string[] = [];
  for (const r of [amb, che, met, tri]) if (row[r] > 0) parts.push(`${row[r].toLocaleString('en-US')} ${low(r)}`);
  return parts.length ? list(parts) : 'nothing';
}

function builtBy(t: ResourceTypes): string {
  const parts: string[] = [];
  for (let i: IndusTypes = BioInd; i <= TriInd; i++) if (ThgAdj[i][t] > 0) parts.push(`${IndusNames[i]} (${ThgAdj[i][t]})`);
  return list(parts);
}

const Fighters: ResourceTypes[] = [LAM, def, GDM, ion, fgt, hkr, jmp, jtn, pen, ssp, trn];

/** The targets a weapon is best against, by CombatTable (100 points destroy one unit). */
function bestAgainst(t: ResourceTypes): string {
  const scored = Fighters.map((d) => ({ d, v: CombatTable[t][d] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3);
  return scored.length ? list(scored.map((x) => `${low(x.d)} (${x.v})`)) : 'nothing — it cannot attack';
}

function threats(t: ResourceTypes): string {
  const scored = Fighters.map((a) => ({ a, v: CombatTable[a][t] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3);
  return list(scored.map((x) => `${low(x.a)} (${x.v})`));
}

function line(label: string, text: string): HTMLElement {
  return h('p', { class: 'ref-line' }, h('strong', null, label + ': '), text);
}

function note(text: string): HTMLElement {
  return h('p', { class: 'ref-note' }, text);
}

function head(title: string, sub = ''): HTMLElement {
  return h('div', { class: 'ref-head' }, h('h3', null, title), sub ? h('span', { class: 'nx-sub' }, sub) : null);
}

/* ------------------------------------------------------------------ pages */

function shipsPage(): HTMLElement {
  const el = h('div', { class: 'ref-page' });
  el.appendChild(note('Costs are for 100 ships, in the units of a world’s stockpile. A yard’s number is its relative output of that ship. In combat, 100 points destroy one unit.'));
  for (let t: ResourceTypes = fgt; t <= trn; t++) {
    const load = TrnAdj[t];
    el.appendChild(card(
      head(Label[t], `from ${techName(levelOf(t))}`),
      h('p', { class: 'ref-about' }, About[t]),
      statGrid(
        stat('Power', String(MPower[t]), '', 'Military power of one ship, 0 to 100'),
        stat('Fuel tank', (FuelCap[t] / 100).toFixed(2)),
        stat('Fuel per sector', (FuelCons[t] / 1000).toFixed(2)),
        stat('Cargo', load > 0 ? `${load} load${load === 1 ? '' : 's'}` : 'None'),
      ),
      line('Cost per 100', costText(RawM[t])),
      line('Built by', builtBy(t)),
      line('Best against', bestAgainst(t)),
      line('Most at risk from', threats(t)),
    ));
  }
  el.appendChild(card(
    head('Fleet speed'),
    h('ul', { class: 'ref-list' },
      h('li', null, `Hunter-killers only: ${FltMovementRate[HKFleet]} sectors a year.`),
      h('li', null, `Jumpships and jumptransports (hunter-killers may come along): ${FltMovementRate[JumpFleet]} sectors a year.`),
      h('li', null, `Penetrators (with or without hunter-killers): ${FltMovementRate[Penetrator]} sectors a year.`),
      h('li', null, `Any mix of hunter-killers, jumpships, jumptransports and penetrators: ${FltMovementRate[AdvWrpFleet]} sectors a year.`),
      h('li', null, `Anything with fighters, transports or starships: ${FltMovementRate[Standard]} sector a year.`)),
  ));
  el.appendChild(card(
    head('Cargo and fuel'),
    line('One transport load holds', list([men, amb, che, met, sup, tri].map((r) => `${CargoSpace[r]} ${low(r)}`)) + ' (ninja legions as legions)'),
    line('Fuel', `one kiloton of trillum gives ${FuelPerTon} units of fuel. Troops and cargo on board add a little to what a fleet burns.`),
  ));
  el.appendChild(combatTable());
  return el;
}

function combatTable(): HTMLElement {
  const all: ResourceTypes[] = [...Fighters, men, nnj];
  const short = ['', 'LAM', 'Sat', 'GDM', 'Ion', 'Fgt', 'HK', 'Jmp', 'JTn', 'Pen', 'SSp', 'Trn', 'Leg', 'Nnj'];
  const table = h('table', { class: 'ref-table' },
    h('thead', null, h('tr', null, h('th', null, 'Attacker ↓ / target →'), all.map((d) => h('th', { title: Label[d] }, short[d])))),
    h('tbody', null, all.map((a) => h('tr', null, h('th', null, Label[a]),
      all.map((d) => h('td', { class: CombatTable[a][d] === 0 ? 'zero' : CombatTable[a][d] >= 100 ? 'hot' : '' }, CombatTable[a][d] === 0 ? '·' : String(CombatTable[a][d])))))));
  return card(head('Combat table'),
    note('Destructive power of each attacker against each target; 100 points destroy one unit. Scroll sideways to see it all.'),
    h('div', { class: 'ref-scroll' }, table));
}

function defensesPage(): HTMLElement {
  const el = h('div', { class: 'ref-page' });
  el.appendChild(note('A world’s garrison builds defenses by itself, up to an optimum that grows with the legions stationed there. Costs are for 100 units.'));
  for (let t: ResourceTypes = LAM; t <= ion; t++) {
    el.appendChild(card(
      head(Label[t], `from ${techName(levelOf(t))}`),
      h('p', { class: 'ref-about' }, About[t]),
      statGrid(
        stat('Power', String(MPower[t])),
        stat('Optimum', `${DefAdj[t]} per 100 legions`, '', 'Outposts keep a quarter of this, command bases and fortresses four times as much'),
      ),
      line('Cost per 100', costText(RawM[t])),
      line('Best against', bestAgainst(t)),
      line('Most at risk from', threats(t)),
    ));
  }
  el.appendChild(card(
    head('Troops'),
    line('Legions', 'recruited from the population up to the garrison optimum of the world’s designation. In ground combat a legion scores '
      + `${CombatTable[men][men]} against legions and ${CombatTable[men][nnj]} against ninjas.`),
    line('Ninja legions', `made only on ninja worlds, from ${techName(levelOf(nnj))} level; 100 need ${costText(RawM[nnj])}. `
      + `Each counts as five legions in a garrison and scores ${CombatTable[nnj][men]} against legions.`),
  ));
  return el;
}

function designationsPage(): HTMLElement {
  const el = h('div', { class: 'ref-page' });
  el.appendChild(note('A designation decides which industries a world builds up. The garrison optimum is the troop strength the world recruits up to; above it, extra troops calm an unruly world but annoy a contented one.'));
  const order: WorldTypes[] = [];
  for (let t = 0; t < TypeName.length; t++) if (!NeverDesignated.has(t) && t !== IndTyp) order.push(t);
  order.sort((a, b) => MinTechForType[a] - MinTechForType[b] || TypeName[a].localeCompare(TypeName[b]));
  for (const t of order) {
    el.appendChild(card(
      head(cap(TypeName[t]), `from ${techName(MinTechForType[t])}`),
      h('p', { class: 'ref-about' }, typeDescription(t)),
      line('Garrison optimum', OptMilitary[t] === 0 ? 'none' : `about ${Math.round((100 / 150) * OptMilitary[t])} legions per billion people`),
      t === CapTyp || t === BseTyp ? line('Special', 'the only designations that build LAMs; extra troops never cause resentment here.') : null,
    ));
  }
  el.appendChild(card(
    head('Not chosen by you'),
    h('ul', { class: 'ref-list' },
      h('li', null, `${cap(TypeName[IndTyp])}: what a world is before you take it, and what it becomes when it revolts.`),
      h('li', null, `${cap(TypeName[TerTyp])}: a world in the middle of being terraformed.`),
      h('li', null, `${cap(TypeName[OutTyp])} and the specialized bases: designations of starbases.`)),
  ));
  el.appendChild(card(
    head('Building up industry'),
    note('A world grows each industry toward the level its designation calls for. Growth uses metals only.'),
    h('ul', { class: 'ref-list' }, IndusNames.map((n, i) => NewIndRawN[i] > 0
      ? h('li', null, `${cap(n)}: ${NewIndRawN[i].toLocaleString('en-US')} metals per 100 levels, from ${techName(MinTechLevel[i])}.`)
      : h('li', null, `${cap(n)}: free, from ${techName(MinTechLevel[i])}.`))),
  ));
  return el;
}

function classesPage(): HTMLElement {
  const el = h('div', { class: 'ref-page' });
  el.appendChild(note('A world’s class never changes unless it is terraformed. It sets how well each industry does there, how many people it can hold and how much trillum is in the ground.'));
  const order: WorldClass[] = [];
  for (let c: WorldClass = AmbCls; c <= VlcCls; c++) order.push(c);
  for (const c of order) el.appendChild(classCard(c));
  return el;
}

function techPage(): HTMLElement {
  const el = h('div', { class: 'ref-page' });
  el.appendChild(note('Your empire has a technology level and so does each world. A world builds only what both allow. The capital and university worlds research the next step; other worlds slowly catch up with the capital.'));
  for (let l: TechLevel = PreTchLvl; l <= GteTchLvl; l++) {
    const gained: string[] = [];
    for (let t: ResourceTypes = LAM; t <= ter; t++) {
      if (TechDev[l].has(t) && (l === PreTchLvl || !TechDev[l - 1].has(t))) gained.push(t <= tri ? low(t) : TechnologyName[t] + (t === ter ? '' : 's'));
    }
    const types: string[] = [];
    for (let t = 0; t < TypeName.length; t++) if (MinTechForType[t] === l && !NeverDesignated.has(t) && t !== IndTyp) types.push(TypeName[t]);
    const indus: string[] = [];
    IndusNames.forEach((n, i) => { if (MinTechLevel[i] === l) indus.push(n); });
    el.appendChild(card(
      head(cap(TechN[l]), `level ${l + 1} of ${GteTchLvl + 1}`),
      statGrid(
        stat('Output', `${TechAdj2[l]}%`, '', 'Production compared with a gate-level world'),
        stat('Typical population', `${(BasePop[l] / 100).toFixed(BasePop[l] < 100 ? 2 : 1)} bn`, '', 'Growth slows above this'),
      ),
      line('New', gained.length ? list(gained) : 'nothing'),
      indus.length ? line('Industries', list(indus)) : null,
      types.length ? line('Designations', list([...new Set(types)])) : null,
    ));
  }
  return el;
}

function constructionPage(): HTMLElement {
  const el = h('div', { class: 'ref-page' });
  el.appendChild(note('Built in empty space with “Build here”. Each year the materials are taken from your fleets waiting at the site; a year without enough of any one of them is a year lost.'));
  const Names: Record<number, [string, string]> = {
    [SRM]: ['SRM minefield', 'Mines a sector against enemy fleets. Sweeping one takes a fleet with at least 100 starships.'],
    [cmm]: ['Command base', 'A starbase that can be moved, with four times the usual defenses.'],
    [frt]: ['Fortress', 'A starbase that can be moved, with four times the usual defenses.'],
    [cmp]: ['Industrial complex', 'A starbase with a population and industry, fed by the raw-material worlds next to it.'],
    [out]: ['Outpost', 'A small starbase; a quarter of the usual defenses and no satellites.'],
    [gte]: ['Stargate', 'A fleet setting out from your stargate arrives at its destination, however far, in a single year (but not inside a dense nebula).'],
    [lnk]: ['Link', 'Like a stargate, but it only sends fleets to another stargate or link.'],
    [dis]: ['Disrupter', 'Stops enemy jumpship and hunter-killer fleets that come within 3 sectors. Within 2 sectors your own slower fleets travel at jump speed.'],
  };
  for (let t: ResourceTypes = SRM; t <= dis; t++) {
    const yrs = YearsToBuild[t];
    el.appendChild(card(
      head(Names[t][0], `from ${techName(levelOf(t))}`),
      h('p', { class: 'ref-about' }, Names[t][1]),
      line('Takes', `${yrs} year${yrs === 1 ? '' : 's'}`),
      line('Each year', costText(ConsCargoNeeded[t])),
    ));
  }
  return el;
}

const Pages: { label: string; build: () => HTMLElement }[] = [
  { label: 'Ships', build: shipsPage },
  { label: 'Defenses', build: defensesPage },
  { label: 'Designations', build: designationsPage },
  { label: 'World classes', build: classesPage },
  { label: 'Technology', build: techPage },
  { label: 'Construction', build: constructionPage },
];

/** The reference as an element: a row of page chips and the chosen page. */
export function referenceElement(start = 0): HTMLElement {
  const body = h('div', { class: 'ref-body' });
  const chips = h('div', { class: 'nx-chips ref-chips', role: 'tablist', 'aria-label': 'Reference pages' });
  const show = (i: number): void => {
    clear(body);
    body.appendChild(Pages[i].build());
    [...chips.children].forEach((c, k) => {
      c.classList.toggle('on', k === i);
      c.setAttribute('aria-selected', String(k === i));
    });
    body.parentElement?.parentElement?.scrollTo?.(0, 0);
  };
  Pages.forEach((p, i) => chips.appendChild(h('button', { type: 'button', class: 'nx-chip', role: 'tab', onclick: () => show(i) }, p.label)));
  const root = h('div', { class: 'ref' }, chips, body);
  show(start);
  return root;
}

export async function showReference(start = 0): Promise<void> {
  await showLines('Reference', referenceElement(start), { width: 'min(96vw, 44rem)', ok: 'Close' });
}
